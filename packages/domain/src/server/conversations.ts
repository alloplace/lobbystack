import { and, asc, desc, eq, gt, ilike, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import { auditLogs, businesses, calls, contacts, conversations, conversationSessions, enqueueOutbox, messages, receptionistProfiles, searchPattern, transcripts, widgetVisitors, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, PROSPECT_DEMO_WIDGET_ID, type RuntimeLocale } from "@lobbystack/shared";
import { getPostHogDistinctIdForBusinessSystem } from "@lobbystack/telemetry";

import { requireBusinessAdmin, requireBusinessMembership } from "../authz";
import { contentExpiryForPlan, isContentRetentionEnabled, resolveBusinessBillingPlan } from "./contentRetentionPolicy";
import { resolveCallOutcome } from "./callOutcome";
import { queueCallTranscriptEmailsInTransaction } from "./callTranscriptEmails";
import { findOrCreateContactByPhone } from "./contacts";
import { buildConversationSessionSummary, extractCallerContext, normalizeCallSummaryLocale, sanitizeGeneratedCallerName, type CallSummaryLocale, type ConversationTranscriptTurn, type GeneratedCallSummary } from "./conversationSummary";
import { queueMessageTranslationInTransaction, queueTranslationInTransaction, saveCallTranslationsInTransaction, type TranslationOutcome } from "./conversationTranslations";
import type { DomainContext } from "./context";
import { queueOperatorAlertInTransaction, type OperatorAlertEventKey } from "./notifications";
import { recordProductEventBestEffort } from "./productEvents";
import { recordReceptionistJoin } from "./receptionistRecords";
import { infoPackagesForCallSummaryInTransaction, type InfoPackageForSummary } from "./infoPackages/requests";
import { emitWebhookEventInTransaction } from "./publicApi/webhooks";
import { loadSmsReachInTransaction, smsHoldError } from "./sms";
import { textRepliesOnInTransaction } from "./textReplies/receptionists";

export { buildConversationSessionSummary, type CallSummaryLocale, type ConversationTranscriptTurn, type GeneratedCallSummary } from "./conversationSummary";

const FACTUAL_OUTCOME_KINDS = new Set(["booked", "booking_in_progress", "message_taking"]);

/**
 * Closes a conversation. Nobody has it after that: a team member's take-over
 * and a visitor's wait for a person end with it, so it leaves Action required.
 */
function closedConversation(now: Date) {
  return { status: "closed", automationState: "ai_active", automationPausedAt: null, automationPausedByUserId: null, teamRequestedAt: null, updatedAt: now };
}

export type CallSummaryInput = {
  conversationId: string;
  locale: CallSummaryLocale;
  disposition: string | null;
  transcript: ConversationTranscriptTurn[];
  /** False when a booking or message already describes the call; the list shows that instead. */
  needsSummary: boolean;
  /** True when the call's contact has no name yet. */
  needsCallerName: boolean;
  /** False for a prospect demo, whose callers aren't the business's: what they asked doesn't go on its unanswered questions. */
  needsUnansweredQuestions: boolean;
  /** Where the call came in, for the unanswered questions it leaves. */
  channel: "voice" | "web_voice";
  /** The info packages the call's receptionist offered, which the summary may find asked for and not sent; none for a prospect demo. */
  packages: InfoPackageForSummary[];
};

/**
 * Read what the worker needs to write a call summary. Returns undefined when
 * the call is already finalized or there is nothing a summary would change.
 * Every call but a prospect demo gets one, for the questions it leaves
 * unanswered, even when a booking or message already describes it.
 */
export async function loadCallSummaryInput(
  context: DomainContext,
  input: { businessId: string; callId: string },
): Promise<CallSummaryInput | undefined> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const row = (await tx.select({
      conversationId: calls.conversationId,
      disposition: calls.disposition,
      contactId: calls.contactId,
      contactName: contacts.name,
      conversationLocale: conversations.locale,
      currentIntent: conversations.currentIntent,
      businessLocale: businesses.defaultLocale,
      transport: calls.transport,
      widgetId: calls.widgetId,
      sessionPurpose: calls.sessionPurpose,
      prospectDemoId: calls.prospectDemoId,
      receptionistId: calls.receptionistId,
    }).from(calls)
      .innerJoin(businesses, eq(businesses.id, calls.businessId))
      .leftJoin(conversations, and(eq(conversations.id, calls.conversationId), eq(conversations.businessId, calls.businessId)))
      .leftJoin(contacts, and(eq(contacts.id, calls.contactId), eq(contacts.businessId, calls.businessId)))
      .where(and(eq(calls.id, input.callId), eq(calls.businessId, input.businessId)))
      .limit(1))[0];
    if (!row?.conversationId) return undefined;
    const session = (await tx.select({ summaryGeneratedAt: conversationSessions.summaryGeneratedAt, summary: conversationSessions.summary }).from(conversationSessions).where(and(eq(conversationSessions.businessId, input.businessId), eq(conversationSessions.callId, input.callId))).limit(1))[0];
    if (session?.summaryGeneratedAt) return undefined;
    const needsSummary = row.currentIntent !== "message_taking" && !FACTUAL_OUTCOME_KINDS.has(resolveCallOutcome({ persisted: session?.summary }).kind);
    const needsCallerName = Boolean(row.contactId) && !row.contactName?.trim();
    const needsUnansweredQuestions = !(row.widgetId === PROSPECT_DEMO_WIDGET_ID || row.sessionPurpose === "prospect_demo" || row.prospectDemoId);
    if (!needsSummary && !needsCallerName && !needsUnansweredQuestions) return undefined;
    const transcript = await tx.select({ speaker: transcripts.speaker, text: transcripts.text }).from(transcripts).where(and(eq(transcripts.businessId, input.businessId), eq(transcripts.callId, input.callId), eq(transcripts.final, true))).orderBy(asc(transcripts.sequence));
    return {
      conversationId: row.conversationId,
      locale: normalizeCallSummaryLocale(row.conversationLocale ?? row.businessLocale),
      disposition: row.disposition,
      transcript,
      needsSummary,
      needsCallerName,
      needsUnansweredQuestions,
      channel: row.transport === "web_voice" ? "web_voice" : "voice",
      packages: needsUnansweredQuestions ? await infoPackagesForCallSummaryInTransaction(tx, { businessId: input.businessId, receptionistId: row.receptionistId }) : [],
    };
  });
}

/** The translations of a call's turns the summary job brought back, each for the revision of the turn it translates. */
export type CallTurnTranslations = { targetLocale: RuntimeLocale; turns: Array<TranslationOutcome & { revision: number }> };

/**
 * Closes a call's conversation with its summary. With translations, saves
 * them with it, so the team's emails after the call hold them; with
 * translateLater, queues a job for the turns still waiting for one.
 */
export async function finalizeConversationSession(
  context: DomainContext,
  input: { businessId: string; callId: string; generated?: GeneratedCallSummary | undefined; translations?: CallTurnTranslations | undefined; translateLater?: boolean | undefined },
): Promise<{ sessionId?: string; finalized: boolean }> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const call = (await tx.select({ conversationId: calls.conversationId, contactId: calls.contactId, disposition: calls.disposition, startedAt: calls.startedAt, endedAt: calls.endedAt }).from(calls).where(and(eq(calls.id, input.callId), eq(calls.businessId, input.businessId))).limit(1).for("update"))[0];
    if (!call?.conversationId) return { finalized: false };
    const conversation = (await tx.select({ summary: conversations.summary, currentIntent: conversations.currentIntent, locale: conversations.locale }).from(conversations).where(and(eq(conversations.id, call.conversationId), eq(conversations.businessId, input.businessId))).limit(1))[0];
    if (!conversation) return { finalized: false };
    const existing = (await tx.select({ id: conversationSessions.id, summaryGeneratedAt: conversationSessions.summaryGeneratedAt, summary: conversationSessions.summary }).from(conversationSessions).where(and(eq(conversationSessions.businessId, input.businessId), eq(conversationSessions.callId, input.callId))).limit(1))[0];
    if (existing?.summaryGeneratedAt) return { sessionId: existing.id, finalized: false };
    const transcript = await tx.select({ speaker: transcripts.speaker, text: transcripts.text }).from(transcripts).where(and(eq(transcripts.businessId, input.businessId), eq(transcripts.callId, input.callId), eq(transcripts.final, true))).orderBy(asc(transcripts.sequence));
    const locale = conversation.locale ?? (await tx.select({ defaultLocale: businesses.defaultLocale }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1))[0]?.defaultLocale;
    const callerContext = extractCallerContext(transcript);
    const callerName = sanitizeGeneratedCallerName(input.generated?.callerName, transcript) ?? callerContext.callerName;
    const factual = resolveCallOutcome({ persisted: existing?.summary });
    const summary = FACTUAL_OUTCOME_KINDS.has(factual.kind) ? factual : buildConversationSessionSummary({ ...conversation, locale: normalizeCallSummaryLocale(locale), generatedSummary: input.generated?.summary, disposition: call.disposition, transcript });
    const now = call.endedAt ?? new Date();
    const session = existing ?? (await tx.insert(conversationSessions).values({ businessId: input.businessId, conversationId: call.conversationId, callId: input.callId, channel: "voice", status: "open", startedAt: call.startedAt }).onConflictDoNothing({ target: conversationSessions.callId, where: sql`${conversationSessions.callId} is not null` }).returning({ id: conversationSessions.id }))[0];
    if (!session) return { finalized: false };
    await tx.update(conversationSessions).set({ status: "closed", closedAt: now, lastMessageAt: now, summaryGeneratedAt: new Date(), summaryKind: summary.kind, summary, updatedAt: new Date() }).where(and(eq(conversationSessions.id, session.id), eq(conversationSessions.businessId, input.businessId)));
    if (call.contactId && callerName) {
      await tx.update(contacts).set({ name: callerName, updatedAt: new Date() }).where(and(eq(contacts.id, call.contactId), eq(contacts.businessId, input.businessId), sql`${contacts.name} is null`));
    }
    const summaryText = summary.kind === "summary" ? summary.summary : summary.kind === "message_taking" ? summary.summary : undefined;
    await tx.update(conversations).set({ ...closedConversation(new Date()), ...(summaryText ? { summary: summaryText } : {}), revision: sql`${conversations.revision} + 1` }).where(and(eq(conversations.id, call.conversationId), eq(conversations.businessId, input.businessId)));
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "conversation", aggregateId: call.conversationId, dedupeKey: `conversation:${call.conversationId}:finalized:${session.id}`, payload: { type: "conversation.updated", entityId: call.conversationId } });
    await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "call.completed", resourceId: input.callId });
    // conversation.updated above refreshes the call's page, translations and all.
    if (input.translations?.turns.length) await saveCallTranslationsInTransaction(tx, { businessId: input.businessId, callId: input.callId, ...input.translations, publish: false });
    if (input.translateLater) await queueTranslationInTransaction(tx, { businessId: input.businessId, target: { callId: input.callId }, key: "after-call" });
    // The team's emails after the call go out once its summary is saved.
    await queueCallTranscriptEmailsInTransaction(tx, { businessId: input.businessId, callId: input.callId, transcript });
    return { sessionId: session.id, finalized: true };
  });
}

export async function getOrCreateConversation(
  context: DomainContext,
  input: { businessId: string; contactPhone: string; channel: string; userId?: string; receptionistId?: string },
): Promise<{ conversationId: string; contactId: string }> {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: input.userId ? "operator" : "worker" }, async (tx) => {
    if (input.userId) {
      await requireBusinessMembership(tx, { userId: input.userId, businessId: input.businessId });
    }
    const { contact, created } = await findOrCreateContactByPhone(tx, { businessId: input.businessId, phone: input.contactPhone });
    if (created) await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "contact.created", resourceId: contact.id });
    const current = await tx.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.businessId, input.businessId), eq(conversations.contactId, contact.id), eq(conversations.channel, input.channel), eq(conversations.status, "open"))).orderBy(desc(conversations.updatedAt)).limit(1);
    // A new conversation records the receptionist it starts with; an open one keeps its own.
    const receptionist = input.receptionistId && isUuid(input.receptionistId) ? { receptionistId: input.receptionistId } : {};
    const conversationId = current[0]?.id ?? (await tx.insert(conversations).values({ businessId: input.businessId, contactId: contact.id, channel: input.channel, status: "open", automationState: "ai_active", ...receptionist }).returning({ id: conversations.id }))[0]?.id;
    if (!conversationId) {
      throw new Error("Conversation could not be created.");
    }
    return { conversationId, contactId: contact.id };
  });
}

type MessageInput = {
  businessId: string; conversationId: string; body: string; direction: "inbound" | "outbound"; channel: "sms" | "dashboard" | "web_chat"; providerMessageId?: string; aiGenerated?: boolean; userId?: string;
  /** compliance_reply: a confirmation an opt-out still lets through, as a STOP's or HELP's reply. */
  providerStatus?: "compliance_reply";
};

/**
 * Saves a message in the caller's transaction and queues its realtime update
 * and, for an outbound text, its delivery. Null when a message with the same
 * provider ID is already saved; nothing is queued then.
 */
export async function insertMessageInTransaction(tx: DatabaseTransaction, input: MessageInput): Promise<string | null> {
  const session = (await tx.select({ id: conversationSessions.id }).from(conversationSessions).where(and(eq(conversationSessions.businessId, input.businessId), eq(conversationSessions.conversationId, input.conversationId), eq(conversationSessions.status, "open"))).orderBy(desc(conversationSessions.startedAt)).limit(1))[0] ?? (await tx.insert(conversationSessions).values({ businessId: input.businessId, conversationId: input.conversationId, channel: input.channel, status: "open" }).returning({ id: conversationSessions.id }))[0];
  const retentionPlan = isContentRetentionEnabled() ? await resolveBusinessBillingPlan(tx, input.businessId) : null;
  const [message] = await tx.insert(messages).values({
    businessId: input.businessId,
    conversationId: input.conversationId,
    conversationSessionId: session?.id,
    direction: input.direction,
    channel: input.channel,
    body: input.body,
    contentExpiresAt: retentionPlan ? contentExpiryForPlan(retentionPlan, "messages") : null,
    providerMessageId: input.providerMessageId,
    ...(input.userId ? { sentByUserId: input.userId } : {}),
    aiGenerated: input.aiGenerated ?? false,
    status: input.direction === "outbound" ? "queued" : "received",
    ...(input.providerStatus ? { providerStatus: input.providerStatus } : {}),
  }).onConflictDoNothing({ target: messages.providerMessageId }).returning({ id: messages.id });
  if (!message) return null;
  // A new message brings an archived conversation back to the Messages list.
  await tx.update(conversations).set({ updatedAt: new Date(), archivedAt: null, revision: conversations.revision }).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId)));
  await enqueueOutbox(tx, {
    topic: "realtime.publish",
    businessId: input.businessId,
    aggregateType: "message",
    aggregateId: message.id,
    dedupeKey: `message:${message.id}:created`,
    // Who wrote it, so the website chat's live updates can pick out a team member's reply.
    payload: { type: "message.upserted", entityId: message.id, conversationId: input.conversationId, direction: input.direction, aiGenerated: input.aiGenerated ?? false },
  });
  await queueMessageTranslationInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, messageId: message.id });
  if (input.direction === "outbound" && input.channel === "sms") {
    await enqueueOutbox(tx, {
      topic: "sms.send",
      businessId: input.businessId,
      aggregateType: "message",
      aggregateId: message.id,
      dedupeKey: `message:${message.id}:send`,
      payload: { messageId: message.id },
    });
  }
  return message.id;
}

/**
 * The newer chat of the visitor a closed website chat belongs to: the chat
 * they have open now. A chat closes when the visitor writes after a day
 * without messages, and their widget shows the new chat from then on, so a
 * reply belongs there.
 */
export async function findNewerWidgetChatInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string }): Promise<string | null> {
  const [chat] = await tx.select({ widgetVisitorId: conversations.widgetVisitorId }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1);
  if (!chat?.widgetVisitorId) return null;
  const [newer] = await tx.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.businessId, input.businessId), eq(conversations.widgetVisitorId, chat.widgetVisitorId), eq(conversations.channel, "web_chat"), eq(conversations.status, "open"), ne(conversations.id, input.conversationId))).orderBy(desc(conversations.updatedAt)).limit(1);
  return newer?.id ?? null;
}

/**
 * Refuses a team member's reply or take-over in a website chat that closed:
 * the visitor's widget no longer shows it, so they would never see the reply.
 */
async function refuseClosedChat(tx: DatabaseTransaction, input: { businessId: string; conversationId: string }): Promise<never> {
  const newerChatId = await findNewerWidgetChatInTransaction(tx, input);
  throw Object.assign(new Error(newerChatId
    ? "This website chat is closed, so the visitor won't see a reply here. They started a new chat: reply there."
    : "This website chat is closed, so the visitor won't see a reply here."), { status: 409, code: "chat_closed" });
}

/**
 * Checks that a team member's reply can reach the conversation's customer:
 * a website chat must be open, and a text must be one the worker would send
 * (see loadSmsReachInTransaction), so a reply the customer would never get is
 * refused with the reason instead of waiting forever. Locks the conversation,
 * so a website chat can't close while the reply is saved.
 */
async function requireReachableConversation(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; channel: MessageInput["channel"] }): Promise<void> {
  const [conversation] = await tx.select({ channel: conversations.channel, status: conversations.status }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1).for("update");
  if (!conversation) throw Object.assign(new Error("Conversation not found."), { status: 404, code: "not_found" });
  if (conversation.channel === "web_chat" && conversation.status !== "open") await refuseClosedChat(tx, input);
  if (input.channel === "sms") {
    const reach = await loadSmsReachInTransaction(tx, input);
    if (!reach.ok) throw smsHoldError(reach.reason);
  }
}

export async function appendMessage(
  context: DomainContext,
  input: MessageInput & { operatorAlert?: { eventKind: OperatorAlertEventKey; subject: string; body: string } },
): Promise<string> {
  const fromTeam = input.userId !== undefined && input.direction === "outbound";
  const { messageId, takeOver } = await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: input.userId ? "operator" : "worker" }, async (tx) => {
    if (input.userId) {
      await requireBusinessMembership(tx, { userId: input.userId, businessId: input.businessId, minimumRole: "scheduler" });
    }
    if (fromTeam) await requireReachableConversation(tx, input);
    const id = await insertMessageInTransaction(tx, input);
    if (!id) {
      if (input.providerMessageId) {
        const existing = (await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.businessId, input.businessId), eq(messages.providerMessageId, input.providerMessageId))).limit(1))[0];
        if (existing) return { messageId: existing.id, takeOver: null };
      }
      throw new Error("Message could not be persisted.");
    }
    if (input.operatorAlert) await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKey: `${input.operatorAlert.eventKind}:${id}`, ...input.operatorAlert });
    // A team member who writes in a website chat, or in a text conversation
    // the receptionist may answer, takes it over, so the AI stops answering
    // alongside them. In any text conversation, they answer a customer
    // waiting for a person, replies off too, so the conversation can come
    // back to the receptionist once they're quiet (teamHandBack.ts).
    const takesOver = fromTeam && (input.channel === "web_chat" || input.channel === "sms");
    const pauseAi = input.channel === "web_chat" || (takesOver && await textRepliesOnInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId }));
    const takeOver = takesOver ? await takeOverChatInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, userId: input.userId!, pauseAi }) : null;
    return { messageId: id, takeOver };
  });
  if (takeOver) await recordTakeOver(context, { businessId: input.businessId, conversationId: input.conversationId, channel: input.channel, ...takeOver });
  return messageId;
}

/** What changed when a team member took a chat: the AI stopped answering, or a visitor waiting for a person got one. */
type ChatTakeOver = { pausedAi: boolean; waitedMs: number | null };

/**
 * Hands a chat to the team member who writes in it: the AI stops answering,
 * and a visitor waiting for a person has someone. Without pauseAi, as in a
 * text conversation while replies are off, only a customer waiting for a
 * person is answered. Null when nothing changed.
 */
async function takeOverChatInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; userId: string; pauseAi: boolean }): Promise<ChatTakeOver | null> {
  const [current] = await tx.select({ automationState: conversations.automationState, teamRequestedAt: conversations.teamRequestedAt }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1).for("update");
  if (!current) return null;
  const pausedAi = input.pauseAi && current.automationState === "ai_active";
  if (!pausedAi && !current.teamRequestedAt) return null;
  const now = new Date();
  await tx.update(conversations).set({ automationState: "human_handoff", automationPausedAt: now, automationPausedByUserId: input.userId, teamRequestedAt: null, updatedAt: now }).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId)));
  await enqueueOutbox(tx, {
    topic: "realtime.publish",
    businessId: input.businessId,
    aggregateType: "conversation",
    aggregateId: input.conversationId,
    dedupeKey: `conversation:${input.conversationId}:automation:human_handoff:${now.getTime()}`,
    payload: { type: "conversation.updated", entityId: input.conversationId },
  });
  return { pausedAi, waitedMs: current.teamRequestedAt ? Math.max(0, now.getTime() - current.teamRequestedAt.getTime()) : null };
}

async function recordTakeOver(context: DomainContext, input: { businessId: string; conversationId: string; channel: string } & ChatTakeOver): Promise<void> {
  if (input.pausedAi) {
    await recordProductEventBestEffort(context, {
      name: "conversation.automation_paused",
      businessId: input.businessId,
      distinctId: getPostHogDistinctIdForBusinessSystem(input.businessId),
      properties: { conversationId: input.conversationId, channel: input.channel },
    });
  }
  if (input.waitedMs !== null) {
    await recordProductEventBestEffort(context, {
      name: "conversation.team_joined",
      businessId: input.businessId,
      distinctId: getPostHogDistinctIdForBusinessSystem(input.businessId),
      properties: { conversationId: input.conversationId, channel: input.channel, waitSeconds: Math.round(input.waitedMs / 1000) },
    });
  }
}

export async function setAutomationState(
  context: DomainContext,
  input: { userId: string; businessId: string; conversationId: string; state: "ai_active" | "human_handoff" },
): Promise<void> {
  const change = await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessMembership(tx, { ...input, minimumRole: "scheduler" });
    const [current] = await tx.select({ channel: conversations.channel, status: conversations.status, automationState: conversations.automationState, teamRequestedAt: conversations.teamRequestedAt }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1).for("update");
    if (!current) return null;
    if (input.state === "human_handoff" && current.channel === "web_chat" && current.status !== "open") await refuseClosedChat(tx, input);
    // The first team member to join keeps the chat: a second Join, as from a
    // screen that still showed the visitor waiting, changes nothing.
    if (input.state === "human_handoff" && current.automationState === "human_handoff" && !current.teamRequestedAt) return null;
    const now = new Date();
    // Either way, a visitor waiting for a person no longer waits: someone joined, or the AI has the chat back.
    await tx.update(conversations).set({ automationState: input.state, automationPausedAt: input.state === "human_handoff" ? now : null, automationPausedByUserId: input.state === "human_handoff" ? input.userId : null, teamRequestedAt: null, updatedAt: now }).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId)));
    await enqueueOutbox(tx, {
      topic: "realtime.publish",
      businessId: input.businessId,
      aggregateType: "conversation",
      aggregateId: input.conversationId,
      dedupeKey: `conversation:${input.conversationId}:automation:${input.state}:${now.getTime()}`,
      payload: { type: "conversation.updated", entityId: input.conversationId },
    });
    return { channel: current.channel, pausedAi: current.automationState === "ai_active", waitedMs: current.teamRequestedAt ? Math.max(0, now.getTime() - current.teamRequestedAt.getTime()) : null };
  });
  if (input.state !== "human_handoff" || !change) return;
  await recordTakeOver(context, { businessId: input.businessId, conversationId: input.conversationId, ...change });
}

/**
 * Archives a conversation, or restores it. Archiving only hides it from the
 * Messages list and Home's Action required: its messages stay, the Messages
 * page's Archived filter lists it, and a new message brings it back. Owners
 * and admins only, since it hides the conversation from the whole team. Null
 * when the business has no such conversation.
 */
export async function setConversationArchived(
  context: DomainContext,
  input: { userId: string; businessId: string; conversationId: string; archived: boolean },
): Promise<{ archivedAt: Date | null } | null> {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    // updatedAt stays as it is: it picks a contact's or visitor's current conversation, which archiving mustn't change.
    const [conversation] = await tx.update(conversations).set({
      // Archiving again keeps the first time.
      archivedAt: input.archived ? sql`coalesce(${conversations.archivedAt}, now())` : null,
      revision: sql`${conversations.revision} + 1`,
    }).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).returning({ id: conversations.id, archivedAt: conversations.archivedAt, revision: conversations.revision });
    if (!conversation) return null;
    await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.userId, eventType: input.archived ? "conversation.archived" : "conversation.restored", entityType: "conversation", entityId: conversation.id });
    // Other open dashboards drop the conversation from their lists, or bring it back.
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "conversation", aggregateId: conversation.id, dedupeKey: `conversation:${conversation.id}:archive:${conversation.revision}`, payload: { type: "conversation.updated", entityId: conversation.id, revision: conversation.revision } });
    return { archivedAt: conversation.archivedAt };
  });
}

export async function registerWidgetVisitor(
  context: DomainContext,
  input: { businessId: string; visitorId: string; name?: string; email?: string; phone?: string; metadata?: Record<string, unknown> },
): Promise<{ visitorId: string; contactId: string | null }> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    // Lock the visitor so a chat that starts while it is being linked waits for the link.
    const existing = (await tx.select({ id: widgetVisitors.id, contactId: widgetVisitors.contactId, contactLinkedAt: widgetVisitors.contactLinkedAt, metadata: widgetVisitors.metadata }).from(widgetVisitors).where(and(eq(widgetVisitors.id, input.visitorId), eq(widgetVisitors.businessId, input.businessId))).limit(1).for("update"))[0];
    let contactId = existing?.contactId ?? null;
    const suppliedIdentity = input.email !== undefined || input.phone !== undefined;
    if (!contactId && suppliedIdentity) {
      const contact = (input.email !== undefined ? (await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.businessId, input.businessId), eq(contacts.email, input.email!))).limit(1))[0] : undefined)
        ?? (input.phone ? (await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.businessId, input.businessId), eq(contacts.phone, input.phone))).limit(1))[0] : undefined);
      if (contact) {
        // An anonymous visitor can't prove they own this contact, so link to it but never change it.
        contactId = contact.id;
      } else {
        const [created] = await tx.insert(contacts).values({ businessId: input.businessId, ...(input.name ? { name: input.name } : {}), email: input.email, ...(input.phone ? { phone: input.phone } : {}) }).returning({ id: contacts.id });
        contactId = created?.id ?? null;
        if (contactId) await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "contact.created", resourceId: contactId });
      }
    }
    const mergedMetadata = { ...(typeof existing?.metadata === "object" && existing.metadata !== null ? existing.metadata : {}), ...(input.metadata ?? {}) };
    const newlyLinked = Boolean(contactId) && !existing?.contactId;
    if (existing) {
      await tx.update(widgetVisitors).set({ ...(input.name ? { name: input.name } : {}), email: input.email, ...(input.metadata ? { metadata: mergedMetadata } : {}), ...(contactId ? { contactId } : {}), ...(newlyLinked ? { contactLinkedAt: sql`now()` } : {}), lastSeenAt: new Date(), updatedAt: new Date() }).where(and(eq(widgetVisitors.id, input.visitorId), eq(widgetVisitors.businessId, input.businessId)));
      if (newlyLinked && contactId) {
        // The visitor's chats from before it gave its details belong to this
        // contact. Chats that already have a contact never move, and chats from
        // before an earlier link stay with nobody: they may be a deleted
        // contact's history on a shared browser.
        await tx.update(conversations).set({ contactId }).where(and(
          eq(conversations.businessId, input.businessId),
          eq(conversations.widgetVisitorId, input.visitorId),
          isNull(conversations.contactId),
          ...(existing.contactLinkedAt ? [gt(conversations.createdAt, existing.contactLinkedAt)] : []),
        ));
      }
    } else {
      // A concurrent first registration can insert the visitor between our read
      // and this insert, as when the chat opens in two tabs at once. The
      // conflict update then links the contact itself, so an anonymous insert
      // winning the race can't drop the link, and adds to the other
      // registration's metadata instead of replacing it.
      const [visitor] = await tx.insert(widgetVisitors).values({ id: input.visitorId, businessId: input.businessId, ...(input.name ? { name: input.name } : {}), email: input.email, metadata: mergedMetadata, ...(contactId ? { contactId, contactLinkedAt: sql`now()` } : {}), lastSeenAt: new Date(), updatedAt: new Date() }).onConflictDoUpdate({
        target: widgetVisitors.id,
        set: {
          ...(input.name ? { name: input.name } : {}),
          email: input.email,
          metadata: sql`${widgetVisitors.metadata} || excluded.metadata`,
          ...(contactId ? {
            contactId: sql`coalesce(${widgetVisitors.contactId}, excluded.contact_id)`,
            contactLinkedAt: sql`case when ${widgetVisitors.contactId} is null then now() else ${widgetVisitors.contactLinkedAt} end`,
          } : {}),
          lastSeenAt: new Date(),
          updatedAt: new Date(),
        },
      }).returning({ contactId: widgetVisitors.contactId, contactLinkedAt: widgetVisitors.contactLinkedAt });
      if (visitor?.contactId && visitor.contactId !== contactId) {
        // The other registration linked the visitor first; keep its contact.
        contactId = visitor.contactId;
      } else if (contactId) {
        // Chats the racing registration started belong to this contact.
        await tx.update(conversations).set({ contactId }).where(and(
          eq(conversations.businessId, input.businessId),
          eq(conversations.widgetVisitorId, input.visitorId),
          isNull(conversations.contactId),
        ));
      }
    }
    return { visitorId: input.visitorId, contactId };
  });
}

/**
 * A website chat with no message, or team member taking it over, for this
 * long is over: the visitor's next visit shows an empty chat, and their next
 * message closes the old one and starts a new one, which the receptionist
 * answers. Until then it stays open, so a page left open keeps showing it and
 * still gets a team member's late reply.
 */
export const WIDGET_CHAT_IDLE_CLOSE_MS = 24 * 60 * 60_000;

/**
 * The visitor's open website chat, and whether it went a day without messages
 * or a take-over. A chat without messages yet stays, however old. With lock, a
 * team member's reply or take-over being saved finishes first and counts, and
 * one that comes after sees whether the chat closed.
 */
async function openWidgetChat(tx: DatabaseTransaction, input: { businessId: string; widgetVisitorId: string; now: Date; lock?: boolean }) {
  const query = tx.select({ id: conversations.id, automationState: conversations.automationState, automationPausedAt: conversations.automationPausedAt, receptionistId: conversations.receptionistId }).from(conversations).where(and(eq(conversations.businessId, input.businessId), eq(conversations.widgetVisitorId, input.widgetVisitorId), eq(conversations.channel, "web_chat"), eq(conversations.status, "open"))).orderBy(desc(conversations.updatedAt)).limit(1);
  const [chat] = input.lock ? await query.for("update") : await query;
  if (!chat) return undefined;
  const [lastMessage] = await tx.select({ createdAt: messages.createdAt }).from(messages).where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, chat.id))).orderBy(desc(messages.createdAt)).limit(1);
  // A team member who joins a quiet chat is in it, as if they had written.
  const lastActiveAt = Math.max(lastMessage?.createdAt.getTime() ?? 0, chat.automationState === "human_handoff" ? chat.automationPausedAt?.getTime() ?? 0 : 0);
  return { id: chat.id, automationState: chat.automationState, receptionistId: chat.receptionistId, wentIdle: lastMessage !== undefined && input.now.getTime() - lastActiveAt >= WIDGET_CHAT_IDLE_CLOSE_MS };
}

/**
 * Whether the visitor's open chat is another receptionist's: a visitor who
 * picks someone else on the business page starts a chat with them. A chat
 * the team has stays the visitor's, whoever they picked.
 */
function chatIsAnotherReceptionists(chat: { automationState: string; receptionistId: string }, receptionistId: string | null | undefined): boolean {
  return Boolean(receptionistId) && chat.receptionistId !== receptionistId && chat.automationState !== "human_handoff";
}

/**
 * The visitor's website chat for their next message: their open chat, or a
 * new one when they have none, it went idle, or it is another receptionist's
 * (receptionistId, the one the page answers with; left out, the chat's own
 * carries on). Returns the chat's receptionist, which answers in it: a chat
 * the team has keeps its own when the visitor moves to another page.
 */
export async function getOrCreateWidgetConversation(
  context: DomainContext,
  input: { businessId: string; widgetVisitorId: string; receptionistId?: string | null | undefined; now?: Date },
): Promise<{ conversationId: string; automationState: "ai_active" | "human_handoff"; receptionistId: string }> {
  const now = input.now ?? new Date();
  const receptionistId = input.receptionistId && isUuid(input.receptionistId) ? input.receptionistId : null;
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    // Locking the visitor makes a concurrent link wait, so a new chat either sees the contact or is claimed by the link.
    // It also makes the visitor's concurrent requests agree on one chat when an idle one is replaced.
    const lockVisitor = async () => (await tx.select({ id: widgetVisitors.id, contactId: widgetVisitors.contactId }).from(widgetVisitors).where(and(eq(widgetVisitors.id, input.widgetVisitorId), eq(widgetVisitors.businessId, input.businessId))).limit(1).for("no key update"))[0];
    let visitor = await lockVisitor();
    if (!visitor) {
      // The widget's session request registers its visitor, but a session
      // issued by the previous version during a deploy didn't.
      await tx.insert(widgetVisitors).values({ id: input.widgetVisitorId, businessId: input.businessId }).onConflictDoNothing();
      visitor = await lockVisitor();
    }
    if (!visitor) throw new Error("Widget visitor not found.");
    let current = await openWidgetChat(tx, { ...input, now, lock: true });
    if (current && (current.wentIdle || chatIsAnotherReceptionists(current, receptionistId))) {
      await tx.update(conversationSessions).set({ status: "closed", closedAt: now, updatedAt: now }).where(and(eq(conversationSessions.businessId, input.businessId), eq(conversationSessions.conversationId, current.id), eq(conversationSessions.status, "open")));
      await tx.update(conversations).set(closedConversation(now)).where(and(eq(conversations.id, current.id), eq(conversations.businessId, input.businessId)));
      await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "conversation", aggregateId: current.id, dedupeKey: `conversation:${current.id}:closed`, payload: { type: "conversation.updated", entityId: current.id } });
      current = undefined;
    }
    // A new chat names the receptionist; the database names the default one when it is left out.
    const chat = current ?? (await tx.insert(conversations).values({ businessId: input.businessId, widgetVisitorId: input.widgetVisitorId, ...(visitor.contactId ? { contactId: visitor.contactId } : {}), ...(receptionistId ? { receptionistId } : {}), channel: "web_chat", status: "open", automationState: "ai_active" }).onConflictDoNothing().returning({ id: conversations.id, receptionistId: conversations.receptionistId }))[0];
    if (!chat) {
      const existing = await tx.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.businessId, input.businessId), eq(conversations.widgetVisitorId, input.widgetVisitorId), eq(conversations.channel, "web_chat"))).orderBy(desc(conversations.updatedAt)).limit(1);
      throw new Error(existing[0] ? "Widget conversation already exists and is closed." : "Conversation could not be created.");
    }
    return { conversationId: chat.id, automationState: current?.automationState === "human_handoff" ? "human_handoff" : "ai_active", receptionistId: chat.receptionistId };
  });
}

/**
 * The chat the visitor's widget shows: their open website chat, and whether it
 * went a day without messages, since their next message starts a new one then.
 * An idle chat is still the visitor's until then, so a team member's late reply
 * in it still reaches a page left open. Unlike getOrCreateWidgetConversation,
 * never creates or closes a chat, so a visitor who only looks leaves nothing
 * behind.
 */
export async function findCurrentWidgetChat(
  context: DomainContext,
  input: { businessId: string; widgetVisitorId: string; receptionistId?: string | null | undefined; now?: Date },
): Promise<{ conversationId: string; idle: boolean } | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const chat = await openWidgetChat(tx, { ...input, now: input.now ?? new Date() });
    // Another receptionist's chat isn't shown: the visitor's next message starts one with this receptionist.
    return chat && !chatIsAnotherReceptionists(chat, input.receptionistId && isUuid(input.receptionistId) ? input.receptionistId : null) ? { conversationId: chat.id, idle: chat.wentIdle } : null;
  });
}

/**
 * The visitor's open website chat, if they have one, however long it went
 * without messages: the widget's live updates follow it, so a team member's
 * late reply still reaches a page left open. Never creates a chat.
 */
export async function findWidgetConversationId(
  context: DomainContext,
  input: { businessId: string; widgetVisitorId: string; receptionistId?: string | null | undefined },
): Promise<string | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [row] = await tx.select({ id: conversations.id, automationState: conversations.automationState, receptionistId: conversations.receptionistId }).from(conversations).where(and(eq(conversations.businessId, input.businessId), eq(conversations.widgetVisitorId, input.widgetVisitorId), eq(conversations.channel, "web_chat"), eq(conversations.status, "open"))).orderBy(desc(conversations.updatedAt)).limit(1);
    // Like findCurrentWidgetChat: another receptionist's chat isn't this page's.
    return row && !chatIsAnotherReceptionists(row, input.receptionistId && isUuid(input.receptionistId) ? input.receptionistId : null) ? row.id : null;
  });
}

export async function loadWidgetChatHistory(
  context: DomainContext,
  input: { businessId: string; conversationId: string },
): Promise<Array<{ id: string; direction: "inbound" | "outbound"; body: string; createdAt: Date }>> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    // The newest 200 messages, oldest first, so the list always ends with the latest turn.
    const rows = await tx.select({ id: messages.id, direction: messages.direction, body: messages.body, createdAt: messages.createdAt }).from(messages).where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, input.conversationId))).orderBy(desc(messages.createdAt)).limit(200);
    return rows.reverse().map((row) => ({ ...row, direction: row.direction === "inbound" ? "inbound" : "outbound" }));
  });
}

// The dashboard's Messages screen. The receptionist that answered each
// conversation; one from before receptionists shows the default.
const conversationFields = { conversationId: conversations.id, contactName: contacts.name, contactPhone: contacts.phone, visitorName: widgetVisitors.name, visitorEmail: widgetVisitors.email, channel: conversations.channel, conversationStatus: conversations.status, automationState: conversations.automationState, teamRequestedAt: conversations.teamRequestedAt, archivedAt: conversations.archivedAt, receptionistId: receptionistProfiles.id, receptionistName: receptionistProfiles.name };
const answeredBy = recordReceptionistJoin(conversations.businessId, conversations.receptionistId);

export type ConversationChannelFilter = "web_chat" | "sms";
export type ConversationListFilters = { businessId: string; limit: number; offset: number; search?: string | undefined; channel?: ConversationChannelFilter | undefined; receptionistId?: string | undefined; archived: boolean };

/**
 * One row per conversation, its latest message, newest first. Archived
 * conversations are left out unless archived is true.
 * It reads one more row than the page to say whether another page follows.
 */
export async function listConversationsInTransaction(tx: DatabaseTransaction, filters: ConversationListFilters) {
  // mediaType: the type of the first picture or file the latest message came with, so the list can name it for a text without words.
  const latest = tx.select({ id: messages.id, body: messages.body, mediaType: sql<string | null>`${messages.media}->0->>'contentType'`.as("media_type"), direction: messages.direction, status: messages.status, createdAt: messages.createdAt })
    .from(messages).where(eq(messages.conversationId, conversations.id)).orderBy(desc(messages.createdAt)).limit(1).as("latest");
  const rows = await tx.select({ id: latest.id, ...conversationFields, body: latest.body, mediaType: latest.mediaType, direction: latest.direction, status: latest.status, createdAt: latest.createdAt })
    .from(conversations).innerJoinLateral(latest, sql`true`)
    .leftJoin(contacts, eq(conversations.contactId, contacts.id))
    .leftJoin(widgetVisitors, eq(conversations.widgetVisitorId, widgetVisitors.id))
    .leftJoin(receptionistProfiles, answeredBy)
    .where(and(
      eq(conversations.businessId, filters.businessId),
      filters.archived ? isNotNull(conversations.archivedAt) : isNull(conversations.archivedAt),
      filters.receptionistId ? eq(conversations.receptionistId, filters.receptionistId) : undefined,
      filters.channel === "web_chat" ? eq(conversations.channel, "web_chat") : filters.channel === "sms" ? ne(conversations.channel, "web_chat") : undefined,
      filters.search ? or(...[contacts.name, contacts.phone, widgetVisitors.name, widgetVisitors.email, latest.body].map((column) => ilike(column, searchPattern(filters.search!)))) : undefined,
    ))
    .orderBy(desc(latest.createdAt), desc(conversations.id)).limit(filters.limit + 1).offset(filters.offset);
  return { messages: rows.slice(0, filters.limit), hasNext: rows.length > filters.limit };
}

/**
 * One thread, archived or not, oldest message first, each message with its
 * translation (docs/features/translations.md), when retention blanks it,
 * whether the receptionist wrote it, and the pictures and files a text came
 * with (messages.media, read with textMediaList).
 * shortcut: returns the newest 500 messages; add "load older" paging if threads grow past that.
 */
export async function readConversationThreadInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string }) {
  const thread = await tx.select({ id: messages.id, ...conversationFields, messageChannel: messages.channel, body: messages.body, direction: messages.direction, status: messages.status, providerStatus: messages.providerStatus, aiGenerated: messages.aiGenerated, media: messages.media, createdAt: messages.createdAt, contentExpiresAt: messages.contentExpiresAt, translation: messages.translation, translationLocale: messages.translationLocale, sourceLocale: messages.sourceLocale })
    .from(messages).innerJoin(conversations, eq(messages.conversationId, conversations.id))
    .leftJoin(contacts, eq(conversations.contactId, contacts.id))
    .leftJoin(widgetVisitors, eq(conversations.widgetVisitorId, widgetVisitors.id))
    .leftJoin(receptionistProfiles, answeredBy)
    .where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, input.conversationId)))
    .orderBy(desc(messages.createdAt)).limit(500);
  return thread.reverse();
}
