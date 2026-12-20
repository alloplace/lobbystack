import { and, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import { DateTime } from "luxon";

import { billingUsageEvents, businesses, contacts, conversations, enqueueOutbox, messages, smsConsentEvents, textReplyRuns, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { isReadableTextPicture, textMediaList, type TextReplyOutcome, type TextReplyQuietReason } from "@lobbystack/shared";

import { deploymentAppName } from "../branding";
import { smsConsentOnFile, type SmsConsentOnFile } from "../contactSmsConsent";
import type { DomainContext } from "../context";
import { insertMessageInTransaction } from "../conversations";
import { queueOperatorAlertInTransaction } from "../notifications";
import { businessSmsNumber } from "../smsSender";
import { isSmsKeyword, loadSmsReachInTransaction, smsStopReplyFrench, unansweredTextAlert } from "../sms";
import { textLoopSigns, type TextReplyAlert, type TextReplyDecisionInput } from "./decide";
import { textCodeInTransaction, type TextCode } from "../textCodes";
import { isFirstTextReply, textReplyHistory, unansweredFileCount, unansweredPictures, unansweredTexts, withEarlierReplies, type TextConversationRow, type TextHistoryMessage } from "./history";
import type { TextMediaFile } from "../textMedia";
import { handToTeamInTransaction } from "./handOff";
import { teamTextToContactSince } from "./teamTexts";
import { isDeploymentNumber } from "./texterNumbers";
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
// usage row (usage.ts): on the reply's segments, or on none. Before the model
// runs, the job marks the run writing (startTextReplyWriting, migration
// 0192), and the outcome replaces the mark: a try that stopped while the model
// wrote leaves the mark, and the next try records the reply as failed instead
// of running the model, and its tools, again.

/** How many of the conversation's latest texts the job reads: enough for 20 after keywords and automatic replies are left out. */
const ROWS_READ = 60;

/**
 * How long a segment held for an older text's reply, with no run saved yet,
 * means that reply is still being written: the model's 45 seconds, the job's
 * tries and its saves, with room. Past it, the job that held it is gone.
 */
const REPLY_IN_FLIGHT_MS = 2 * 60_000;

/** The outcome a run carries while the receptionist's model writes the reply (migration 0192). */
const WRITING = "writing";

/**
 * A text whose reply was being written when the try that wrote it stopped,
 * as when the worker restarted: the model ran, and its tools may have acted,
 * so the job records the reply as failed and the team takes over.
 */
export type TextReplyInterrupted = { interrupted: true; messageId: string; conversationId: string; receptionistId: string | null };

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
 * its run; interrupted when an earlier try was writing its reply and stopped.
 */
export async function loadTextReplyWork(context: DomainContext, input: { businessId: string; messageId: string; hasMedia: boolean; now?: Date }): Promise<TextReplyWork | TextReplyInterrupted | null> {
  const now = input.now ?? new Date();
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [text] = await tx.select({ id: messages.id, conversationId: messages.conversationId, body: messages.body, media: messages.media, createdAt: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId), eq(messages.direction, "inbound"), eq(messages.channel, "sms")))
      .limit(1);
    if (!text) return null;
    // A text already decided has nothing left to do: a job run again once its run is saved neither holds a segment nor answers.
    const [decided] = await tx.select({ outcome: textReplyRuns.outcome }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), eq(textReplyRuns.inboundMessageId, text.id))).limit(1);
    if (decided && decided.outcome !== WRITING) return null;
    const [conversation] = await tx.select({ automationState: conversations.automationState, receptionistId: conversations.receptionistId, phone: contacts.phone, smsConsentStatus: contacts.smsConsentStatus, operatorBlockedAt: contacts.operatorBlockedAt })
      .from(conversations)
      .leftJoin(contacts, and(eq(contacts.id, conversations.contactId), eq(contacts.businessId, input.businessId)))
      .where(and(eq(conversations.id, text.conversationId), eq(conversations.businessId, input.businessId)))
      .limit(1);
    if (!conversation) return null;
    if (decided) return { interrupted: true, messageId: text.id, conversationId: text.conversationId, receptionistId: conversation.receptionistId };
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
        text: { body: text.body, createdAt: text.createdAt, hasMedia: input.hasMedia || files.length > 0, pictures: files.filter((file) => isReadableTextPicture(file.contentType)).length, wordsSinceReply: unansweredTexts(reading).some((body) => body.trim() !== "") },
        newerText: later.some((row) => row.direction === "inbound" && !isSmsKeyword(row.body)),
        automationState: conversation.automationState,
        texterPhone,
        texterIsOwnNumber: await isDeploymentNumber(tx, texterPhone),
        businessNumber: await businessSmsNumber(tx, input.businessId),
        reachable: (await loadSmsReachInTransaction(tx, { businessId: input.businessId, conversationId: text.conversationId })).ok,
        answered: await answeredCounts(tx, { businessId: input.businessId, conversationId: text.conversationId, now }),
        // Keywords and the team's texts are neither a bot's echo nor the
        // receptionist's replies, and what came before the guard last stopped
        // the replies counts no more: the team has read it since.
        loop: textLoopSigns((await sinceLoopStop(tx, { businessId: input.businessId, conversationId: text.conversationId, rows })).filter((row) => row.direction === "inbound" ? !isSmsKeyword(row.body) : row.aiGenerated)),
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
 * was held in the last two minutes and whose outcome isn't saved (a run marked
 * writing has none yet). Every reply the receptionist writes holds its
 * segment first (holdTextReplyUsage), on every plan that lets it write.
 */
async function olderReplyInFlightInTransaction(tx: DatabaseTransaction, input: { businessId: string; textId: string; upToText: ReadonlyArray<TextConversationRow>; now: Date }): Promise<boolean> {
  const since = new Date(input.now.getTime() - REPLY_IN_FLIGHT_MS);
  // However old the text, as a busy worker may only now be answering it.
  const older = input.upToText.filter((row) => row.direction === "inbound" && row.id !== input.textId && !isSmsKeyword(row.body));
  if (older.length === 0) return false;
  const held = await tx.select({ sourceKey: billingUsageEvents.sourceKey }).from(billingUsageEvents)
    .where(and(eq(billingUsageEvents.businessId, input.businessId), inArray(billingUsageEvents.sourceKey, older.map((row) => textReplyUsageKey(row.id))), gt(billingUsageEvents.quantity, 0), gt(billingUsageEvents.createdAt, since)));
  if (held.length === 0) return false;
  const runs = await tx.select({ textId: textReplyRuns.inboundMessageId, outcome: textReplyRuns.outcome }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), inArray(textReplyRuns.inboundMessageId, older.map((row) => row.id))));
  const keys = new Set(held.map((row) => row.sourceKey));
  const done = new Set(runs.filter((run) => run.outcome !== WRITING).map((run) => run.textId));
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

/**
 * The rows the loop guard reads: those after the guard last stopped the
 * replies in the conversation (a loop_repeated or loop_fast run), so a
 * conversation the team gave back, or that came back after 12 quiet hours,
 * isn't stopped again at once by the replies that stopped it before.
 */
async function sinceLoopStop(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; rows: TextConversationRow[] }): Promise<TextConversationRow[]> {
  const [stop] = await tx.select({ at: textReplyRuns.createdAt }).from(textReplyRuns)
    .where(and(eq(textReplyRuns.businessId, input.businessId), eq(textReplyRuns.conversationId, input.conversationId), inArray(textReplyRuns.reason, ["loop_repeated", "loop_fast"])))
    .orderBy(desc(textReplyRuns.createdAt)).limit(1);
  return stop ? input.rows.filter((row) => row.createdAt.getTime() > stop.at.getTime()) : input.rows;
}

/**
 * The replies the receptionist's model wrote, sent or not, in the last hour
 * and day in the conversation and in the last day across the business (a run
 * answered, or one with model_used, migration 0192), so texting while it
 * writes can't run the model without end; and the replies sent in the last
 * day across the whole deployment, which only app.text_replies_answered_since
 * can count (migration 0190): row-level security keeps every other
 * business's runs from this one.
 */
async function answeredCounts(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; now: Date }): Promise<TextReplyDecisionInput["answered"]> {
  const hourAgo = new Date(input.now.getTime() - 60 * 60_000);
  const dayAgo = new Date(input.now.getTime() - 24 * 60 * 60_000);
  const [counts] = await tx.select({
    conversationHour: sql<number>`count(*) filter (where ${textReplyRuns.conversationId} = ${input.conversationId} and ${textReplyRuns.createdAt} > ${hourAgo})`.mapWith(Number),
    conversationDay: sql<number>`count(*) filter (where ${textReplyRuns.conversationId} = ${input.conversationId})`.mapWith(Number),
    businessDay: sql<number>`count(*)`.mapWith(Number),
  }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), or(eq(textReplyRuns.outcome, "answered"), eq(textReplyRuns.modelUsed, true)), gt(textReplyRuns.createdAt, dayAgo)));
  const deployment = await tx.execute<{ answered: number }>(sql`select app.text_replies_answered_since(${dayAgo.toISOString()}::timestamptz) as answered`);
  return { conversationHour: counts?.conversationHour ?? 0, conversationDay: counts?.conversationDay ?? 0, businessDay: counts?.businessDay ?? 0, deploymentDay: Number(deployment.rows[0]?.answered ?? 0) };
}

type RunKeys = { businessId: string; conversationId: string; messageId: string; receptionistId: string | null };

/**
 * Why a reply failed: the model's request failed or ran out of time, it wrote
 * nothing that could be sent, the business's snapshot couldn't be read, the
 * job failed on every try before the model ran, what the model wrote couldn't
 * be saved, or the try that wrote it stopped before it saved anything
 * (interrupted), as when the worker restarted.
 */
export type TextReplyFailure = "generation_failed" | "generation_timeout" | "empty_reply" | "no_snapshot" | "job_failed" | "save_failed" | "interrupted";

/** What a run records as its reason: why the receptionist stayed quiet or failed, or that the customer asked for a person. */
type TextReplyRunReason = TextReplyQuietReason | TextReplyFailure | "asked_for_person";

/**
 * Records a run, once per text, in place of its writing mark when the model
 * ran, and settles the reply's usage on its segments when a reply was saved,
 * or on none, which gives back the segment held before the receptionist ran.
 * The mark's model_used stays. False when the text already has an outcome:
 * another run of the job decided it, and settled it.
 */
async function recordRunInTransaction(tx: DatabaseTransaction, input: RunKeys & { outcome: TextReplyOutcome; reason?: TextReplyRunReason | undefined; segments?: number | undefined; replyMessageId?: string | undefined }): Promise<boolean> {
  const outcome = { receptionistId: input.receptionistId, outcome: input.outcome, reason: input.reason ?? null, segments: input.segments ?? null, replyMessageId: input.replyMessageId ?? null };
  const [run] = await tx.insert(textReplyRuns).values({ businessId: input.businessId, conversationId: input.conversationId, inboundMessageId: input.messageId, ...outcome })
    .onConflictDoUpdate({ target: textReplyRuns.inboundMessageId, set: outcome, setWhere: eq(textReplyRuns.outcome, WRITING) })
    .returning({ id: textReplyRuns.id });
  if (!run) return false;
  await settleTextReplyUsageInTransaction(tx, { businessId: input.businessId, messageId: input.messageId, segments: input.replyMessageId ? input.segments ?? 0 : 0 });
  return true;
}

/**
 * Marks a text's run writing just before the receptionist's model runs, with
 * model_used, which the caps count. False when the text already has a run: it
 * was decided, or another try of the job is writing its reply right now.
 */
export async function startTextReplyWriting(context: DomainContext, input: RunKeys): Promise<boolean> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [marked] = await tx.insert(textReplyRuns).values({ businessId: input.businessId, conversationId: input.conversationId, inboundMessageId: input.messageId, receptionistId: input.receptionistId, outcome: WRITING, modelUsed: true })
      .onConflictDoNothing({ target: textReplyRuns.inboundMessageId }).returning({ id: textReplyRuns.id });
    return marked !== undefined;
  });
}

/** What the receptionist's tools did, in the team's words, for an alert about a reply that didn't go out. */
const ACTION_WORDS: Readonly<Record<string, string>> = {
  bookAppointment: "booked an appointment",
  requestAppointment: "asked the team for an appointment",
  rescheduleAppointment: "moved an appointment",
  cancelAppointment: "cancelled an appointment",
  requestAppointmentCancellation: "asked the team to cancel an appointment",
  takeMessage: "took a message",
  sendInfoPackage: "emailed an info package",
  shareInfoPackageLink: "shared an info package's link",
};

/** The receptionist's actions as a list the team reads, such as "booked an appointment and took a message"; empty when none is known. */
export function describeTextReplyActions(tools: ReadonlyArray<string> | undefined): string {
  const words = [...new Set((tools ?? []).map((tool) => ACTION_WORDS[tool]).filter((word): word is string => Boolean(word)))];
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** The team's alert for a reply that failed after the receptionist's tools acted, which hands the conversation to the team. */
function failedAfterActingBody(actions: string): string {
  const did = actions ? `after it had already ${actions}` : "after it had already acted on it, such as booking an appointment or taking a message";
  return `Something went wrong while the receptionist wrote a reply to a customer's text, ${did}. No reply was sent, so your team has the conversation now. Open the inbox to see what the customer asked and reply.`;
}

/** The team's alert for a reply whose try stopped while the model wrote it: it may have acted, and nobody knows what it said. */
const INTERRUPTED_BODY = "The receptionist stopped while it was writing a reply to a customer's text, so no reply was sent. It may already have acted on the text, such as booking an appointment or taking a message, so your team has the conversation now. Open the inbox, check the customer's appointments and messages, and reply.";

/** The team's alert when the receptionist acted on a text but its reply couldn't go: the team took over, or the customer can't be texted. */
function actedNotSentBody(actions: string, reason: "team_has_it" | "unreachable"): string {
  const did = actions || "acted on it, such as booking an appointment or taking a message";
  return reason === "team_has_it"
    ? `The receptionist ${did} for a customer who texted, just as your team took the conversation over, so its reply wasn't sent. Open the inbox to tell the customer what was done.`
    : `The receptionist ${did} for a customer who texted, but they can't be texted any more, as after a STOP, so its reply wasn't sent. Open the inbox to see what was done.`;
}

/**
 * The business's own date, in its time zone, that keys an alert sent once a
 * day: a day as the team lives it, not UTC's, which turns in the afternoon in
 * North America. UTC when the business's time zone can't be read.
 */
async function alertDay(tx: DatabaseTransaction, businessId: string, now: Date): Promise<string> {
  const [business] = await tx.select({ timezone: businesses.timezone }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  const local = business?.timezone ? DateTime.fromJSDate(now).setZone(business.timezone) : null;
  return local?.isValid ? local.toISODate() ?? now.toISOString().slice(0, 10) : now.toISOString().slice(0, 10);
}

const CAP_ALERT_BODY: Partial<Record<TextReplyQuietReason, string>> = {
  cap_conversation_hour: "The receptionist wrote as many replies in one conversation as it may in an hour, so the customer's next texts wait for the team for up to an hour. Open the inbox to reply.",
  cap_conversation_day: "The receptionist wrote as many replies in one conversation as it may in a day, so the customer's next texts wait for the team for up to a day. Open the inbox to reply.",
  cap_business_day: "The receptionist wrote as many replies as it may in a day for the business, so new texts wait for the team for up to a day. Open the inbox to reply.",
};

/** The once-a-day alert that the allowance of replies is used up: a pack's lasts the pack's length, a plan's a month. */
function allowanceAlertBody(plan: string | undefined): string {
  const more = plan === "prepaid" ? "with another pack, or on a monthly plan" : "next month, or on another plan or a pack";
  return `The receptionist has used all the replies to texts that the business's plan or pack includes, so new texts wait for the team until more are included: ${more}. Open the inbox to reply.`;
}

/**
 * The team's alert for a text the receptionist didn't answer: today's, the
 * cap's once a conversation a day, the loop guard's once, or, with the
 * allowance used up or the deployment's cap reached, today's beside one a day
 * for the business that says replies are paused.
 */
async function queueQuietAlertInTransaction(tx: DatabaseTransaction, input: RunKeys & { alert: TextReplyAlert; reason: TextReplyQuietReason; now: Date; plan?: string | undefined }): Promise<void> {
  if (input.alert === "today" || input.alert === "allowance" || input.alert === "deployment") await queueOperatorAlertInTransaction(tx, unansweredTextAlert(input.businessId, input.messageId));
  if (input.alert === "allowance") {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:allowance:${await alertDay(tx, input.businessId, input.now)}`, subject: "Text replies paused for the business", body: allowanceAlertBody(input.plan) });
  }
  if (input.alert === "deployment") {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:deployment:${await alertDay(tx, input.businessId, input.now)}`, subject: "Text replies paused for now", body: "The receptionist can't answer texts right now, so new texts wait for the team until it can again. Open the inbox to reply." });
  }
  if (input.alert === "cap") {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:cap:${input.conversationId}:${await alertDay(tx, input.businessId, input.now)}`, subject: "Text replies paused in a conversation", body: CAP_ALERT_BODY[input.reason] ?? "Open the inbox to reply." });
  }
  if (input.alert === "loop") {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:loop:${input.conversationId}:${input.now.getTime()}`, subject: "Text replies stopped in a conversation", body: "The texts in one conversation look like another automated system answering, so the receptionist stopped replying and the team has the conversation. Open the inbox to read it, and reply if it's a person." });
  }
}

/**
 * Records that the receptionist didn't answer a text, and why, and alerts
 * the team as the decision says. The loop guard also hands the conversation
 * to the team. A failed reply alerts as aiReplyFailed too, beside today's
 * alert, and one that failed after the receptionist's tools acted (acted,
 * with the tools it called), or whose try stopped while the model wrote it
 * (interrupted), hands the conversation to the team: the receptionist can't
 * read back what it did. plan: the business's plan, when the allowance of
 * replies is used up, which says when more come. False when another run of
 * the job already recorded the text.
 */
export async function recordQuietTextReply(context: DomainContext, input: RunKeys & ({ outcome: "quiet"; reason: TextReplyQuietReason; alert: TextReplyAlert; plan?: string | undefined } | { outcome: "failed"; reason: TextReplyFailure; acted?: boolean | undefined; tools?: ReadonlyArray<string> | undefined }) & { now?: Date }): Promise<boolean> {
  const now = input.now ?? new Date();
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    if (!await recordRunInTransaction(tx, input)) return false;
    if (input.outcome === "failed") {
      const interrupted = input.reason === "interrupted";
      const handed = (input.acted === true || interrupted) && await handToTeamInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, now, requested: false, whileReceptionistHasIt: true });
      const body = interrupted ? INTERRUPTED_BODY : handed ? failedAfterActingBody(describeTextReplyActions(input.tools)) : "Something went wrong while the receptionist wrote a reply to a customer's text, so none was sent. Open the inbox to reply.";
      await queueOperatorAlertInTransaction(tx, unansweredTextAlert(input.businessId, input.messageId));
      await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "aiReplyFailed", eventKey: `aiReplyFailed:${input.messageId}`, subject: "The receptionist couldn't answer a text", body });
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
 * they gave one, is saved only with a reply that goes, which confirms it. A
 * text someone on the team sent the customer from another conversation since,
 * as from a call's page, counts as someone replying since. When the reply
 * can't go though its tools acted (tools names them), the team hears what
 * was done.
 */
export async function saveTextReply(context: DomainContext, input: RunKeys & { body: string; segments: number; passToTeam?: { reason?: string | undefined } | undefined; textPreference?: "agreed" | "declined" | undefined; acted?: boolean | undefined; tools?: ReadonlyArray<string> | undefined; seen?: readonly string[] | undefined; now?: Date }): Promise<TextReplySave> {
  const now = input.now ?? new Date();
  if (!input.body && !input.passToTeam) throw new Error("A text reply needs words to send.");
  // The run's keys alone: a quiet run records no segments.
  const keys: RunKeys = { businessId: input.businessId, conversationId: input.conversationId, messageId: input.messageId, receptionistId: input.receptionistId };
  try {
    return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx): Promise<TextReplySave> => {
      const [conversation] = await tx.select({ automationState: conversations.automationState }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1).for("update");
      const [run] = await tx.select({ outcome: textReplyRuns.outcome }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), eq(textReplyRuns.inboundMessageId, input.messageId))).limit(1);
      if ((run && run.outcome !== WRITING) || !conversation) return { saved: false, reason: "duplicate" };
      const quiet = async (reason: Extract<TextReplyQuietReason, "team_has_it" | "newer_text" | "replied_since" | "unreachable">, alert: TextReplyAlert): Promise<TextReplySave> => {
        if (!await recordRunInTransaction(tx, { ...keys, outcome: "quiet", reason })) return { saved: false, reason: "duplicate" };
        await queueQuietAlertInTransaction(tx, { ...keys, alert, reason, now });
        if (input.acted && (reason === "team_has_it" || reason === "unreachable")) {
          await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "aiReplyFailed", eventKey: `aiReplyFailed:${input.messageId}`, subject: "The receptionist acted, but its reply wasn't sent", body: actedNotSentBody(describeTextReplyActions(input.tools), reason) });
        }
        return { saved: false, reason };
      };
      if (conversation.automationState !== "ai_active") return await quiet("team_has_it", "today");
      const [text] = await tx.select({ createdAt: messages.createdAt }).from(messages).where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId))).limit(1);
      const later = text ? (await conversationRows(tx, input)).filter((row) => row.createdAt.getTime() > text.createdAt.getTime()) : [];
      const seen = new Set(input.seen ?? []);
      if (!input.acted && later.some((row) => row.direction === "inbound" && !isSmsKeyword(row.body))) return await quiet("newer_text", "none");
      if (!input.acted && later.some((row) => row.direction === "outbound" && (row.aiGenerated || row.sentByUserId !== null) && !seen.has(row.id))) return await quiet("replied_since", "none");
      if (!input.acted && text && await teamTextToContactSince(tx, { businessId: input.businessId, conversationId: input.conversationId, since: text.createdAt, otherConversationsOnly: true })) return await quiet("replied_since", "none");
      if (!(await loadSmsReachInTransaction(tx, input)).ok) return await quiet("unreachable", "today");
      const replyMessageId = input.body ? await insertMessageInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, body: input.body, direction: "outbound", channel: "sms", aiGenerated: true }) : null;
      if (input.body && !replyMessageId) throw new Error("The text reply could not be saved.");
      if (replyMessageId && input.textPreference) await saveTextPreferenceInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, answer: input.textPreference });
      // Another try of the job recorded the text since the check above: the reply saved here rolls back.
      if (!await recordRunInTransaction(tx, { ...keys, outcome: input.passToTeam ? "passed_to_team" : "answered", ...(replyMessageId ? { segments: input.segments, replyMessageId } : {}), ...(input.passToTeam ? { reason: "asked_for_person" as const } : {}) })) throw new TextReplyAlreadyDecided();
      if (input.passToTeam) {
        await handToTeamInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, now, requested: true });
        const reason = input.passToTeam.reason?.replace(/\s+/g, " ").trim().slice(0, 200);
        // Without words to send, the customer hasn't heard that someone will text back.
        const told = replyMessageId ? "The receptionist told them someone from the team will text them back." : "The receptionist sent them no reply, so they haven't heard yet that someone will text them back.";
        await queueOperatorAlertInTransaction(tx, {
          businessId: input.businessId,
          eventKind: "pausedSms",
          eventKey: `pausedSms:person:${input.conversationId}:${now.getTime()}`,
          subject: "A customer is asking for a person",
          body: [`Someone texting the business asked to talk with a person. ${told} Reply from Messages: the receptionist won't answer this conversation until someone does.`, reason ? `What they need: ${reason}` : ""].filter(Boolean).join("\n\n"),
        });
      } else {
        await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "pausedSms", eventKey: `pausedSms:ai:${input.conversationId}:${await alertDay(tx, input.businessId, now)}`, subject: "New text conversation", body: "Your receptionist is answering a customer's texts. Open the inbox to read the conversation or take it over." });
      }
      return { saved: true, replyMessageId };
    });
  } catch (error) {
    if (error instanceof TextReplyAlreadyDecided) return { saved: false, reason: "duplicate" };
    throw error;
  }
}

/** Thrown inside saveTextReply's transaction, to roll back a reply whose text another try of the job recorded meanwhile. */
class TextReplyAlreadyDecided extends Error {
  constructor() {
    super("Another try of the reply job recorded this text.");
    this.name = "TextReplyAlreadyDecided";
  }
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
