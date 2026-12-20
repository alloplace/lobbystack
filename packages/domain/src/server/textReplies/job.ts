import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";

import { billingUsageEvents, contacts, conversations, enqueueOutbox, messages, smsConsentEvents, textReplyRuns, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { isReadableTextPicture, textMediaList, type TextReplyOutcome, type TextReplyQuietReason } from "@lobbystack/shared";

import { deploymentAppName } from "../branding";
import { smsConsentOnFile, type SmsConsentOnFile } from "../contactSmsConsent";
import type { DomainContext } from "../context";
import { insertMessageInTransaction } from "../conversations";
import { queueOperatorAlertInTransaction } from "../notifications";
import { isSharedSmsSender, businessSmsNumber } from "../smsSender";
import { isSmsKeyword, loadSmsReachInTransaction, smsStopReplyFrench, unansweredTextAlert } from "../sms";
import { textLoopSigns, type TextReplyAlert, type TextReplyDecisionInput } from "./decide";
import { textCodeInTransaction, type TextCode } from "../textCodes";
import { isFirstTextReply, textReplyHistory, unansweredFileCount, unansweredPictures, unansweredTexts, withEarlierReplies, type TextConversationRow, type TextHistoryMessage } from "./history";
import type { TextMediaFile } from "../textMedia";
import { handToTeamInTransaction } from "./handOff";
import { saveTextPreferenceInTransaction } from "./preference";
import { answeringReceptionistAnswersInTransaction } from "./receptionists";
import { loadTextReplyModeInTransaction } from "./settings";
import { settleTextReplyUsageInTransaction, textReplyUsageKey } from "./usage";

// The reply job's reads and writes (docs/roadmap/sms-ai-replies-design.md,
// "Follow one text through"). The worker's sms.answer job loads the text
// once, decides with decideTextReply, runs the receptionist and saves what
// came of it here: the reply under a lock, or why there's none, with the
// team's alerts. Every outcome is one text_reply_runs row, unique on the
// text, so a job that runs twice never answers twice, and settles the reply's
// usage row (usage.ts): on the reply's segments, or on none.

/** How many of the conversation's latest texts the job reads: enough for 20 after keywords and automatic replies are left out. */
const ROWS_READ = 60;

/**
 * How long a segment held for an older text's reply, with no run saved yet,
 * means that reply is still being written: the model's 45 seconds, the job's
 * tries and its saves, with room. Past it, the job that held it is gone.
 */
const REPLY_IN_FLIGHT_MS = 2 * 60_000;

/** What the reply job needs to know about a text, read in one transaction. */
export type TextReplyWork = {
  messageId: string;
  conversationId: string;
  /** The conversation's receptionist, which answers it (decision 15). */
  receptionistId: string | null;
  texterPhone: string | null;
  /** What decideTextReply reads, but the deployment's switches, cap and model, which the worker adds. */
  decision: Omit<TextReplyDecisionInput, "enabled" | "deploymentDayCap" | "modelConfigured" | "picturesEnabled">;
  /** The texts the receptionist reads, oldest first, ending with this one. */
  history: TextHistoryMessage[];
  /** Whether the reply starts the conversation and says it's an AI (decision 7). */
  firstReply: boolean;
  /** The customer's answer on file about texts about their appointments: the reply asks after a booking only while it's not_asked (preference.ts). */
  textConsent: SmsConsentOnFile;
  /** The code that names who the texts the reply answers are about, a sign's or an MLS® number (textCodes.ts); null when they hold none. */
  textCode: TextCode | null;
  /** The pictures of the customer's texts since the last reply, which the receptionist looks at where it reads pictures (unansweredPictures). */
  pictures: TextMediaFile[];
  /** How many pictures and files those texts came with in all, so the reply knows of those the receptionist doesn't see (unansweredFileCount). */
  unansweredFiles: number;
  /**
   * Whether the reply to an older text of the conversation is still being
   * written: its segment is held and its run isn't saved. The job waits for
   * it, so the two replies never run side by side.
   */
  inFlight: boolean;
  /**
   * The receptionist's replies saved after this text that answered older ones,
   * which it reads after the texts they answered (withEarlierReplies): saving
   * this text's reply doesn't count them as someone replying since.
   */
  seenReplies: string[];
};

/**
 * Reads a text the reply job looks at: the conversation, the setting, the
 * caps' counts, the loop guard's signs and what the receptionist reads. Null
 * when the business has no such text from a customer, or the text already has
 * its run.
 */
export async function loadTextReplyWork(context: DomainContext, input: { businessId: string; messageId: string; hasMedia: boolean; now?: Date }): Promise<TextReplyWork | null> {
  const now = input.now ?? new Date();
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [text] = await tx.select({ id: messages.id, conversationId: messages.conversationId, body: messages.body, media: messages.media, createdAt: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId), eq(messages.direction, "inbound"), eq(messages.channel, "sms")))
      .limit(1);
    if (!text) return null;
    // A text already decided has nothing left to do: a job run again once its run is saved neither holds a segment nor answers.
    const [decided] = await tx.select({ id: textReplyRuns.id }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), eq(textReplyRuns.inboundMessageId, text.id))).limit(1);
    if (decided) return null;
    const [conversation] = await tx.select({ automationState: conversations.automationState, receptionistId: conversations.receptionistId, phone: contacts.phone, smsConsentStatus: contacts.smsConsentStatus, operatorBlockedAt: contacts.operatorBlockedAt })
      .from(conversations)
      .leftJoin(contacts, and(eq(contacts.id, conversations.contactId), eq(contacts.businessId, input.businessId)))
      .where(and(eq(conversations.id, text.conversationId), eq(conversations.businessId, input.businessId)))
      .limit(1);
    if (!conversation) return null;
    const rows = await conversationRows(tx, { businessId: input.businessId, conversationId: text.conversationId });
    const texterPhone = conversation.phone ?? null;
    const later = rows.filter((row) => row.createdAt.getTime() > text.createdAt.getTime());
    const upToText = rows.filter((row) => row.createdAt.getTime() <= text.createdAt.getTime());
    const earlierReplies = await earlierRepliesInTransaction(tx, { businessId: input.businessId, upToText, later });
    const reading = withEarlierReplies(upToText, earlierReplies);
    const files = textMediaList(text.media);
    return {
      messageId: text.id,
      conversationId: text.conversationId,
      receptionistId: conversation.receptionistId,
      texterPhone,
      decision: {
        mode: await loadTextReplyModeInTransaction(tx, input),
        receptionistAnswers: await answeringReceptionistAnswersInTransaction(tx, { businessId: input.businessId, conversationId: text.conversationId }),
        text: { body: text.body, createdAt: text.createdAt, hasMedia: input.hasMedia || files.length > 0, pictures: files.filter((file) => isReadableTextPicture(file.contentType)).length },
        newerText: later.some((row) => row.direction === "inbound" && !isSmsKeyword(row.body)),
        automationState: conversation.automationState,
        texterPhone,
        texterIsOwnNumber: await isDeploymentNumber(tx, texterPhone),
        businessNumber: await businessSmsNumber(tx, input.businessId),
        reachable: (await loadSmsReachInTransaction(tx, { businessId: input.businessId, conversationId: text.conversationId })).ok,
        answered: await answeredCounts(tx, { businessId: input.businessId, conversationId: text.conversationId, now }),
        // Keywords and the team's texts are neither a bot's echo nor the receptionist's replies.
        loop: textLoopSigns(rows.filter((row) => row.direction === "inbound" ? !isSmsKeyword(row.body) : row.aiGenerated)),
      },
      history: textReplyHistory(reading, now),
      firstReply: isFirstTextReply(rows, now),
      textConsent: smsConsentOnFile(conversation.phone ? { smsConsentStatus: conversation.smsConsentStatus, operatorBlockedAt: conversation.operatorBlockedAt } : undefined),
      textCode: await textCodeInTransaction(tx, { businessId: input.businessId, bodies: unansweredTexts(reading) }),
      pictures: unansweredPictures(reading),
      unansweredFiles: unansweredFileCount(reading),
      inFlight: await olderReplyInFlightInTransaction(tx, { businessId: input.businessId, textId: text.id, upToText, now }),
      seenReplies: earlierReplies.map((reply) => reply.row.id),
    };
  });
}

/**
 * The receptionist's replies saved after the text that answered older texts
 * in the rows read, each with the text it answered, from the texts' runs.
 */
async function earlierRepliesInTransaction(tx: DatabaseTransaction, input: { businessId: string; upToText: ReadonlyArray<TextConversationRow>; later: ReadonlyArray<TextConversationRow> }): Promise<Array<{ row: TextConversationRow; textId: string }>> {
  const replies = input.later.filter((row) => row.direction === "outbound" && row.aiGenerated);
  if (replies.length === 0) return [];
  const runs = await tx.select({ textId: textReplyRuns.inboundMessageId, replyId: textReplyRuns.replyMessageId }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), inArray(textReplyRuns.replyMessageId, replies.map((row) => row.id))));
  const earlier = new Set(input.upToText.map((row) => row.id));
  return replies.flatMap((row) => {
    const run = runs.find((entry) => entry.replyId === row.id);
    return run && earlier.has(run.textId) ? [{ row, textId: run.textId }] : [];
  });
}

/**
 * Whether the reply to an older text of the conversation is still being
 * written: a customer's text before this one, keywords aside, whose segment
 * was held in the last two minutes and whose run isn't saved. Every reply
 * the receptionist writes holds its segment first (holdTextReplyUsage), on
 * every plan that lets it write.
 */
async function olderReplyInFlightInTransaction(tx: DatabaseTransaction, input: { businessId: string; textId: string; upToText: ReadonlyArray<TextConversationRow>; now: Date }): Promise<boolean> {
  const since = new Date(input.now.getTime() - REPLY_IN_FLIGHT_MS);
  // However old the text, as a busy worker may only now be answering it.
  const older = input.upToText.filter((row) => row.direction === "inbound" && row.id !== input.textId && !isSmsKeyword(row.body));
  if (older.length === 0) return false;
  const held = await tx.select({ sourceKey: billingUsageEvents.sourceKey }).from(billingUsageEvents)
    .where(and(eq(billingUsageEvents.businessId, input.businessId), inArray(billingUsageEvents.sourceKey, older.map((row) => textReplyUsageKey(row.id))), gt(billingUsageEvents.quantity, 0), gt(billingUsageEvents.createdAt, since)));
  if (held.length === 0) return false;
  const decided = await tx.select({ textId: textReplyRuns.inboundMessageId }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), inArray(textReplyRuns.inboundMessageId, older.map((row) => row.id))));
  const keys = new Set(held.map((row) => row.sourceKey));
  const done = new Set(decided.map((row) => row.textId));
  return older.some((row) => keys.has(textReplyUsageKey(row.id)) && !done.has(row.id));
}

/** The conversation's latest texts, oldest first. */
async function conversationRows(tx: DatabaseTransaction, input: { businessId: string; conversationId: string }): Promise<TextConversationRow[]> {
  const rows = await tx.select({ id: messages.id, direction: messages.direction, channel: messages.channel, body: messages.body, aiGenerated: messages.aiGenerated, sentByUserId: messages.sentByUserId, media: messages.media, providerMessageId: messages.providerMessageId, createdAt: messages.createdAt })
    .from(messages)
    .where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, input.conversationId), eq(messages.channel, "sms")))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(ROWS_READ);
  return rows.reverse().map((row) => ({ ...row, direction: row.direction === "inbound" ? "inbound" : "outbound" }));
}

/** Whether a number is one of the deployment's own, so two businesses' receptionists never answer each other. */
async function isDeploymentNumber(tx: DatabaseTransaction, phone: string | null): Promise<boolean> {
  if (!phone) return false;
  if (isSharedSmsSender(phone)) return true;
  const result = await tx.execute<{ business_id: string | null }>(sql`select app.resolve_business_by_phone(${phone}) as business_id`);
  return Boolean(result.rows[0]?.business_id);
}

/**
 * The receptionist's answers in the last hour and day in the conversation, in
 * the last day across the business, and in the last day across the whole
 * deployment, which only app.text_replies_answered_since can count (migration
 * 0190): row-level security keeps every other business's runs from this one.
 */
async function answeredCounts(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; now: Date }): Promise<TextReplyDecisionInput["answered"]> {
  const hourAgo = new Date(input.now.getTime() - 60 * 60_000);
  const dayAgo = new Date(input.now.getTime() - 24 * 60 * 60_000);
  const [counts] = await tx.select({
    conversationHour: sql<number>`count(*) filter (where ${textReplyRuns.conversationId} = ${input.conversationId} and ${textReplyRuns.createdAt} > ${hourAgo})`.mapWith(Number),
    conversationDay: sql<number>`count(*) filter (where ${textReplyRuns.conversationId} = ${input.conversationId})`.mapWith(Number),
    businessDay: sql<number>`count(*)`.mapWith(Number),
  }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), eq(textReplyRuns.outcome, "answered"), gt(textReplyRuns.createdAt, dayAgo)));
  const deployment = await tx.execute<{ answered: number }>(sql`select app.text_replies_answered_since(${dayAgo.toISOString()}::timestamptz) as answered`);
  return { conversationHour: counts?.conversationHour ?? 0, conversationDay: counts?.conversationDay ?? 0, businessDay: counts?.businessDay ?? 0, deploymentDay: Number(deployment.rows[0]?.answered ?? 0) };
}

type RunKeys = { businessId: string; conversationId: string; messageId: string; receptionistId: string | null };

/**
 * Why a reply failed: the model's request failed or ran out of time, it wrote
 * nothing that could be sent, the business's snapshot couldn't be read, the
 * job failed on every try before the model ran, or what the model wrote
 * couldn't be saved.
 */
export type TextReplyFailure = "generation_failed" | "generation_timeout" | "empty_reply" | "no_snapshot" | "job_failed" | "save_failed";

/** What a run records as its reason: why the receptionist stayed quiet or failed, or that the customer asked for a person. */
type TextReplyRunReason = TextReplyQuietReason | TextReplyFailure | "asked_for_person";

/**
 * Records a run, once per text, and settles the reply's usage on its segments
 * when a reply was saved, or on none, which gives back the segment held before
 * the receptionist ran. False when the text already has a run: another run of
 * the job decided it, and settled it.
 */
async function recordRunInTransaction(tx: DatabaseTransaction, input: RunKeys & { outcome: TextReplyOutcome; reason?: TextReplyRunReason | undefined; segments?: number | undefined; replyMessageId?: string | undefined }): Promise<boolean> {
  const [run] = await tx.insert(textReplyRuns).values({
    businessId: input.businessId,
    conversationId: input.conversationId,
    inboundMessageId: input.messageId,
    receptionistId: input.receptionistId,
    outcome: input.outcome,
    ...(input.reason ? { reason: input.reason } : {}),
    ...(input.segments !== undefined ? { segments: input.segments } : {}),
    ...(input.replyMessageId ? { replyMessageId: input.replyMessageId } : {}),
  }).onConflictDoNothing({ target: textReplyRuns.inboundMessageId }).returning({ id: textReplyRuns.id });
  if (!run) return false;
  await settleTextReplyUsageInTransaction(tx, { businessId: input.businessId, messageId: input.messageId, segments: input.replyMessageId ? input.segments ?? 0 : 0 });
  return true;
}

/** The team's alert for a reply that failed after the receptionist's tools acted, which hands the conversation to the team. */
const FAILED_AFTER_ACTING_BODY = "Something went wrong while the receptionist wrote a reply to a customer's text, after it had already acted on it, such as booking an appointment or taking a message. No reply was sent, so your team has the conversation now. Open the inbox to see what the customer asked and reply.";

/** The day, in UTC, that keys an alert sent once a conversation a day. */
const alertDay = (now: Date) => now.toISOString().slice(0, 10);

const CAP_ALERT_BODY: Partial<Record<TextReplyQuietReason, string>> = {
  cap_conversation_hour: "The receptionist answered as many texts in one conversation as it may in an hour, so the customer's texts wait for the team until then. Open the inbox to reply.",
  cap_conversation_day: "The receptionist answered as many texts in one conversation as it may in a day, so the customer's texts wait for the team until tomorrow. Open the inbox to reply.",
  cap_business_day: "The receptionist answered as many texts as it may in a day for the business, so new texts wait for the team until tomorrow. Open the inbox to reply.",
};

/**
 * The team's alert for a text the receptionist didn't answer: today's, the
 * cap's once a conversation a day, the loop guard's once, or, with the
 * allowance used up or the deployment's cap reached, today's beside one a day
 * for the business that says replies are paused.
 */
async function queueQuietAlertInTransaction(tx: DatabaseTransaction, input: RunKeys & { alert: TextReplyAlert; reason: TextReplyQuietReason; now: Date }): Promise<void> {
  if (input.alert === "today" || input.alert === "allowance" || input.alert === "deployment") await queueOperatorAlertInTransaction(tx, unansweredTextAlert(input.businessId, input.messageId));
  if (input.alert === "allowance") {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:allowance:${alertDay(input.now)}`, subject: "Text replies paused for the business", body: "The receptionist has used all the replies to texts that the business's plan or pack includes, so new texts wait for the team until more are included: next month, or with another plan or pack. Open the inbox to reply." });
  }
  if (input.alert === "deployment") {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:deployment:${alertDay(input.now)}`, subject: "Text replies paused for now", body: "The receptionist can't answer texts right now, so new texts wait for the team until it can again. Open the inbox to reply." });
  }
  if (input.alert === "cap") {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:cap:${input.conversationId}:${alertDay(input.now)}`, subject: "Text replies paused in a conversation", body: CAP_ALERT_BODY[input.reason] ?? "Open the inbox to reply." });
  }
  if (input.alert === "loop") {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:loop:${input.conversationId}:${input.now.getTime()}`, subject: "Text replies stopped in a conversation", body: "The texts in one conversation look like another automated system answering, so the receptionist stopped replying and the team has the conversation. Open the inbox to read it, and reply if it's a person." });
  }
}

/**
 * Records that the receptionist didn't answer a text, and why, and alerts
 * the team as the decision says. The loop guard also hands the conversation
 * to the team. A failed reply alerts as aiReplyFailed too, beside today's
 * alert, and one that failed after the receptionist's tools acted (acted)
 * hands the conversation to the team: the receptionist can't read back what
 * it did. False when another run of the job already recorded the text.
 */
export async function recordQuietTextReply(context: DomainContext, input: RunKeys & ({ outcome: "quiet"; reason: TextReplyQuietReason; alert: TextReplyAlert } | { outcome: "failed"; reason: TextReplyFailure; acted?: boolean | undefined }) & { now?: Date }): Promise<boolean> {
  const now = input.now ?? new Date();
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    if (!await recordRunInTransaction(tx, input)) return false;
    if (input.outcome === "failed") {
      const handed = input.acted === true && await handToTeamInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, now, requested: false, whileReceptionistHasIt: true });
      await queueOperatorAlertInTransaction(tx, unansweredTextAlert(input.businessId, input.messageId));
      await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "aiReplyFailed", eventKey: `aiReplyFailed:${input.messageId}`, subject: "The receptionist couldn't answer a text", body: handed ? FAILED_AFTER_ACTING_BODY : "Something went wrong while the receptionist wrote a reply to a customer's text, so none was sent. Open the inbox to reply." });
      return true;
    }
    if (input.alert === "loop") await handToTeamInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, now, requested: false });
    await queueQuietAlertInTransaction(tx, { ...input, now });
    return true;
  });
}

/** What came of saving a reply: sent, or why not, which the run records. A request for a person with no words to send saves no message. */
export type TextReplySave =
  | { saved: true; replyMessageId: string | null }
  | { saved: false; reason: "duplicate" | Extract<TextReplyQuietReason, "team_has_it" | "newer_text" | "replied_since" | "unreachable"> };

/**
 * Saves the receptionist's reply and queues it to be sent, under a lock on
 * the conversation, once it is sure it still should: the conversation is
 * still the receptionist's, no newer text came in, nobody replied since, the
 * text has no run yet, and the customer can be texted. A reply whose tools
 * acted (acted), as one that booked, goes though a newer text came in or
 * someone replied since, so the customer hears what was done; the newer
 * text's reply reads it after the text it answered, and seen names the
 * replies it read, which aren't someone replying since. A reply that passes
 * the conversation to the team hands it over in the same transaction and
 * alerts the team, with no message when the model wrote nothing to send; any
 * other reply alerts once a conversation a day that the receptionist is
 * answering. The customer's answer about texts about their appointments, when
 * they gave one, is saved only with a reply that goes, which confirms it.
 */
export async function saveTextReply(context: DomainContext, input: RunKeys & { body: string; segments: number; passToTeam?: { reason?: string | undefined } | undefined; textPreference?: "agreed" | "declined" | undefined; acted?: boolean | undefined; seen?: readonly string[] | undefined; now?: Date }): Promise<TextReplySave> {
  const now = input.now ?? new Date();
  if (!input.body && !input.passToTeam) throw new Error("A text reply needs words to send.");
  // The run's keys alone: a quiet run records no segments.
  const keys: RunKeys = { businessId: input.businessId, conversationId: input.conversationId, messageId: input.messageId, receptionistId: input.receptionistId };
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx): Promise<TextReplySave> => {
    const [conversation] = await tx.select({ automationState: conversations.automationState }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1).for("update");
    const [run] = await tx.select({ id: textReplyRuns.id }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), eq(textReplyRuns.inboundMessageId, input.messageId))).limit(1);
    if (run || !conversation) return { saved: false, reason: "duplicate" };
    const quiet = async (reason: Extract<TextReplyQuietReason, "team_has_it" | "newer_text" | "replied_since" | "unreachable">, alert: TextReplyAlert): Promise<TextReplySave> => {
      await recordRunInTransaction(tx, { ...keys, outcome: "quiet", reason });
      await queueQuietAlertInTransaction(tx, { ...keys, alert, reason, now });
      return { saved: false, reason };
    };
    if (conversation.automationState !== "ai_active") return await quiet("team_has_it", "today");
    const [text] = await tx.select({ createdAt: messages.createdAt }).from(messages).where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId))).limit(1);
    const later = text ? (await conversationRows(tx, input)).filter((row) => row.createdAt.getTime() > text.createdAt.getTime()) : [];
    const seen = new Set(input.seen ?? []);
    if (!input.acted && later.some((row) => row.direction === "inbound" && !isSmsKeyword(row.body))) return await quiet("newer_text", "none");
    if (!input.acted && later.some((row) => row.direction === "outbound" && (row.aiGenerated || row.sentByUserId !== null) && !seen.has(row.id))) return await quiet("replied_since", "none");
    if (!(await loadSmsReachInTransaction(tx, input)).ok) return await quiet("unreachable", "today");
    const replyMessageId = input.body ? await insertMessageInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, body: input.body, direction: "outbound", channel: "sms", aiGenerated: true }) : null;
    if (input.body && !replyMessageId) throw new Error("The text reply could not be saved.");
    if (replyMessageId && input.textPreference) await saveTextPreferenceInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, answer: input.textPreference });
    await recordRunInTransaction(tx, { ...keys, outcome: input.passToTeam ? "passed_to_team" : "answered", ...(replyMessageId ? { segments: input.segments, replyMessageId } : {}), ...(input.passToTeam ? { reason: "asked_for_person" as const } : {}) });
    if (input.passToTeam) {
      await handToTeamInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, now, requested: true });
      const reason = input.passToTeam.reason?.replace(/\s+/g, " ").trim().slice(0, 200);
      await queueOperatorAlertInTransaction(tx, {
        businessId: input.businessId,
        eventKind: "pausedSms",
        eventKey: `pausedSms:person:${input.conversationId}:${now.getTime()}`,
        subject: "A customer is asking for a person",
        body: ["Someone texting the business asked to talk with a person. The receptionist told them someone from the team will text them back. Reply from Messages: the receptionist won't answer this conversation until someone does.", reason ? `What they need: ${reason}` : ""].filter(Boolean).join("\n\n"),
      });
    } else {
      await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:ai:${input.conversationId}:${alertDay(now)}`, subject: "New text conversation", body: "Your receptionist is answering a customer's texts. Open the inbox to read the conversation or take it over." });
    }
    return { saved: true, replyMessageId };
  });
}

/** The confirmation of an opt-out the customer asked for in their own words, in English or French: Canada's languages. */
export function assistantOptOutReply(appName: string, language: "en" | "fr"): string {
  return language === "fr" ? smsStopReplyFrench(appName) : `${appName}: You won't get any more texts from this number. Reply START to get them again.`;
}

/**
 * The customer asked the receptionist, in their own words, to stop texting
 * them: they are opted out of the business's texts as a STOP would, with a
 * consent event, and get one confirmation, which only a compliance reply may
 * still send. One who was already opted out gets none. Nothing else is said
 * and nobody is alerted, as for a STOP. False when another run of the job
 * already recorded the text.
 */
export async function recordAssistantOptOut(context: DomainContext, input: RunKeys & { language: "en" | "fr" }): Promise<boolean> {
  const appName = await deploymentAppName(context.db);
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    if (!await recordRunInTransaction(tx, { ...input, outcome: "quiet", reason: "opted_out" })) return false;
    const [contact] = await tx.select({ id: contacts.id, phone: contacts.phone, consent: contacts.smsConsentStatus, blockedAt: contacts.operatorBlockedAt })
      .from(conversations)
      .innerJoin(contacts, and(eq(contacts.id, conversations.contactId), eq(contacts.businessId, input.businessId)))
      .where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId)))
      .limit(1).for("update");
    if (!contact?.phone || contact.consent === "opted_out") return true;
    const now = new Date();
    const source = "assistant:opt_out_request";
    await tx.update(contacts).set({ smsConsentStatus: "opted_out", smsConsentSource: source, smsConsentUpdatedAt: now, updatedAt: now }).where(and(eq(contacts.id, contact.id), eq(contacts.businessId, input.businessId)));
    await tx.insert(smsConsentEvents).values({ businessId: input.businessId, contactId: contact.id, phone: contact.phone, recipientType: "contact", action: "opted_out", source });
    if (contact.blockedAt) return true;
    // Saved like any automatic reply, which the receptionist never reads back, and sent as a compliance reply.
    await insertMessageInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, body: assistantOptOutReply(appName, input.language), direction: "outbound", channel: "sms", aiGenerated: false, providerStatus: "compliance_reply" });
    return true;
  });
}
