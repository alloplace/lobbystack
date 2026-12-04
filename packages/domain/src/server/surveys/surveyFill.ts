import { and, asc, desc, eq, gt, isNull, ne, or } from "drizzle-orm";

import { businesses, calls, conversations, messages, surveyResponses, surveyVersions, transcripts, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, normalizeSpokenLanguage, readSurveyDefinition, type SurveyDefinition, type SurveyFillEntry, type SurveyFillTurn } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { WIDGET_CHAT_IDLE_CLOSE_MS } from "../conversations";
import { adoptChatSurveyContactInTransaction, chatSurveySettleAt, finishChatSurveyResponseInTransaction, writeSurveyAnswersInTransaction, type SurveyResponseStatus } from "./surveyAnswers";
import { sortSurveyResponseInTransaction } from "./surveyCohorts";
import { markSurveyRepeatInTransaction } from "./surveyRepeats";
import { queueSurveyFillInTransaction, surveyDayAt, surveyResponseEndedAt } from "./surveyResponses";
import { emitSurveyResponseEventsInTransaction } from "./surveyWebhooks";

// Settling a response once its conversation is over (docs/features/surveys.md):
// what the worker's survey.fill job reads and writes (apps/worker/src/surveyFill.ts).
//
// A call saves no answer while it runs, so its answers are read from its
// transcript afterwards. loadSurveyFillInput gives the job the call's turns
// and the questions the caller heard, a model proposes what became of each,
// the shared package checks the proposals (surveys/fill.ts), and
// saveCallSurveyFill writes what passed and closes the response.
//
// A chat saves each answer as the visitor gives it, so nothing is read
// afterwards. But nothing says when a visitor has left, and their response
// would stay started for ever. settleChatSurveyResponse closes it once the
// chat is over: a day has passed without a message, after which the
// visitor's next message starts a new chat (../conversations.ts), or the chat
// was closed.

/** What the job needs to read a finished call's answers. */
export type CallSurveyFillInput = {
  kind: "call";
  responseId: string;
  callId: string;
  conversationId: string | null;
  /** The questions of the version the call was given, which may no longer be the survey's current one. */
  definition: SurveyDefinition;
  /** The call's turns that retention keeps, in the order they were said. */
  turns: SurveyFillTurn[];
  /** The day the call started at the business, as YYYY-MM-DD: what "next Friday" and a condition that counts days are counted from. */
  callDay: string;
};

/** A response the job has something to do for: a call's, whose answers are still to read, or a chat's, to settle if its visitor left. */
export type SurveyFillInput = CallSurveyFillInput | { kind: "chat"; responseId: string };

/**
 * What the survey.fill job works on. Undefined when the response isn't one of
 * the business's, and for a call's response that has been read already, as a
 * job delivered twice finds it, or whose call is gone.
 */
export async function loadSurveyFillInput(context: DomainContext, input: { businessId: string; responseId: string }): Promise<SurveyFillInput | undefined> {
  if (!isUuid(input.responseId)) return undefined;
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [response] = await tx.select({ status: surveyResponses.status, channel: surveyResponses.channel, callId: surveyResponses.callId, surveyVersionId: surveyResponses.surveyVersionId })
      .from(surveyResponses).where(and(eq(surveyResponses.id, input.responseId), eq(surveyResponses.businessId, input.businessId))).limit(1);
    if (!response) return undefined;
    if (response.channel === "web_chat") return { kind: "chat" as const, responseId: input.responseId };
    if (response.status !== "started" || !response.callId) return undefined;
    const [call] = await tx.select({ conversationId: calls.conversationId, startedAt: calls.startedAt, timezone: businesses.timezone }).from(calls)
      .innerJoin(businesses, eq(businesses.id, calls.businessId))
      .where(and(eq(calls.id, response.callId), eq(calls.businessId, input.businessId))).limit(1);
    const [version] = await tx.select({ definition: surveyVersions.definition }).from(surveyVersions).where(and(eq(surveyVersions.businessId, input.businessId), eq(surveyVersions.id, response.surveyVersionId))).limit(1);
    if (!call || !version) return undefined;
    const turns = await tx.select({ speaker: transcripts.speaker, text: transcripts.text }).from(transcripts)
      .where(and(eq(transcripts.businessId, input.businessId), eq(transcripts.callId, response.callId), eq(transcripts.final, true), or(isNull(transcripts.expiresAt), gt(transcripts.expiresAt, new Date()))))
      .orderBy(asc(transcripts.sequence));
    return {
      kind: "call" as const,
      responseId: input.responseId,
      callId: response.callId,
      conversationId: call.conversationId,
      definition: readSurveyDefinition(version.definition),
      turns: turns.map((turn) => ({ respondent: turn.speaker === "caller" || turn.speaker === "user", text: turn.text })),
      callDay: surveyDayAt(call.startedAt, call.timezone),
    };
  });
}

/** What a reading of a call left to save: the checked answers, how far the response got, and the language the caller spoke. */
export type CallSurveyFill = {
  businessId: string;
  responseId: string;
  /** The answers the checks kept (the shared package's surveyFill). */
  entries: readonly SurveyFillEntry[];
  status: Exclude<SurveyResponseStatus, "started">;
  /** The language the caller mostly spoke, when the reading could tell. */
  language?: string | null | undefined;
  now?: Date | undefined;
};

/**
 * Saves what was read from a finished call and closes its response: the
 * answers, how far it got, the language, and when the call ended. A response
 * is read once: true when this call saved it, false when it was settled
 * already, as by the same job delivered twice, or isn't a call's response of
 * this business. The response's person is the call's as the call ended: a
 * call can learn who its caller is after it has started, as when a caller
 * from a browser gives a number, and the response then follows the call from
 * the nameless contact it started with. The response is then looked at once
 * more for a response of the same person that counts in its place
 * (surveyRepeats.ts), and sorted into its survey's cohorts (surveyCohorts.ts).
 * Last, its webhook events are recorded (surveyWebhooks.ts).
 */
export async function saveCallSurveyFillInTransaction(tx: DatabaseTransaction, input: CallSurveyFill): Promise<boolean> {
  if (!isUuid(input.responseId)) return false;
  const [response] = await tx.select({ id: surveyResponses.id, status: surveyResponses.status, callId: surveyResponses.callId, contactId: surveyResponses.contactId }).from(surveyResponses)
    .where(and(eq(surveyResponses.id, input.responseId), eq(surveyResponses.businessId, input.businessId), ne(surveyResponses.channel, "web_chat"))).limit(1).for("update");
  if (!response || response.status !== "started") return false;
  const now = input.now ?? new Date();
  const call = response.callId
    ? (await tx.select({ endedAt: calls.endedAt, contactId: calls.contactId }).from(calls).where(and(eq(calls.id, response.callId), eq(calls.businessId, input.businessId))).limit(1))[0]
    : undefined;
  await writeSurveyAnswersInTransaction(tx, { businessId: input.businessId, responseId: response.id, entries: input.entries, now });
  await tx.update(surveyResponses)
    .set({
      status: input.status,
      language: normalizeSpokenLanguage(input.language),
      endedAt: surveyResponseEndedAt(call?.endedAt ?? now),
      contactId: call?.contactId ?? response.contactId ?? null,
      updatedAt: now,
    })
    .where(and(eq(surveyResponses.id, response.id), eq(surveyResponses.businessId, input.businessId)));
  await markSurveyRepeatInTransaction(tx, { businessId: input.businessId, responseId: response.id });
  const joins = await sortSurveyResponseInTransaction(tx, { businessId: input.businessId, responseId: response.id });
  await emitSurveyResponseEventsInTransaction(tx, { businessId: input.businessId, responseId: response.id, ended: true, joins });
  return true;
}

/** Saves a call's reading as the worker. See saveCallSurveyFillInTransaction. */
export async function saveCallSurveyFill(context: DomainContext, input: CallSurveyFill): Promise<boolean> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await saveCallSurveyFillInTransaction(tx, input));
}

/** What a look at a chat's response found. */
export type ChatSurveySettled =
  /** The chat is over. `changed` when this look gave the response its last status; otherwise the visitor, or an earlier look, had. */
  | { outcome: "settled"; status: SurveyResponseStatus; changed: boolean }
  /** The chat can still go on, so the response is looked at again at `lookAt`, which this look queued. */
  | { outcome: "waiting"; lookAt: Date };

/**
 * Looks at a website chat's response, and settles it when the chat is over:
 * partial when the visitor answered, skipped or left unclear some question,
 * declined when none came up, as when they stop it themselves, and ended with
 * the chat's last message. A chat is over once it was closed, or went a day
 * without a message or a team member's take-over, as the widget counts it
 * (openWidgetChat in ../conversations.ts).
 *
 * While the chat can go on, the response is left as it is and looked at again
 * later, whatever its status: a visitor who stopped can go on, and one who
 * finished can change an answer that brings a new question. Once the chat is
 * over, a response takes the person the chat came to know after it started,
 * also when the visitor had ended it themselves, and is then looked at once
 * more for a response of that person that counts in its place
 * (surveyRepeats.ts). A condition that counts days counts them from the day
 * the response started at the business, as the chat did and as its cohorts
 * do. Undefined when the response isn't a website chat's response of this
 * business.
 */
export async function settleChatSurveyResponseInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string; now?: Date | undefined }): Promise<ChatSurveySettled | undefined> {
  if (!isUuid(input.responseId)) return undefined;
  const now = input.now ?? new Date();
  const [response] = await tx.select({ id: surveyResponses.id, status: surveyResponses.status, startedAt: surveyResponses.startedAt, conversationId: surveyResponses.conversationId, surveyVersionId: surveyResponses.surveyVersionId }).from(surveyResponses)
    .where(and(eq(surveyResponses.id, input.responseId), eq(surveyResponses.businessId, input.businessId), eq(surveyResponses.channel, "web_chat"))).limit(1).for("update");
  if (!response) return undefined;
  const chat = response.conversationId
    ? (await tx.select({ status: conversations.status, automationState: conversations.automationState, automationPausedAt: conversations.automationPausedAt, timezone: businesses.timezone }).from(conversations)
      .innerJoin(businesses, eq(businesses.id, conversations.businessId))
      .where(and(eq(conversations.id, response.conversationId), eq(conversations.businessId, input.businessId))).limit(1))[0]
    : undefined;
  const [lastMessage] = chat && response.conversationId
    ? await tx.select({ createdAt: messages.createdAt }).from(messages).where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, response.conversationId))).orderBy(desc(messages.createdAt)).limit(1)
    : [];
  // A team member who joins a quiet chat is in it, as if they had written.
  const lastActiveAt = new Date(Math.max(response.startedAt.getTime(), lastMessage?.createdAt.getTime() ?? 0, chat?.automationState === "human_handoff" ? chat.automationPausedAt?.getTime() ?? 0 : 0));
  // A chat that is gone, as after the visitor's records were deleted, is over too.
  const over = !chat || chat.status !== "open" || now.getTime() - lastActiveAt.getTime() >= WIDGET_CHAT_IDLE_CLOSE_MS;
  if (!over) {
    const lookAt = chatSurveySettleAt(lastActiveAt);
    await queueSurveyFillInTransaction(tx, { businessId: input.businessId, responseId: response.id, availableAt: lookAt });
    return { outcome: "waiting", lookAt };
  }
  if (response.status !== "started") {
    if (await adoptChatSurveyContactInTransaction(tx, { businessId: input.businessId, responseId: response.id, now })) await markSurveyRepeatInTransaction(tx, { businessId: input.businessId, responseId: response.id });
    return { outcome: "settled", status: response.status, changed: false };
  }
  const [version] = await tx.select({ definition: surveyVersions.definition }).from(surveyVersions).where(and(eq(surveyVersions.businessId, input.businessId), eq(surveyVersions.id, response.surveyVersionId))).limit(1);
  const finished = await finishChatSurveyResponseInTransaction(tx, {
    businessId: input.businessId,
    responseId: response.id,
    definition: readSurveyDefinition(version?.definition),
    context: { today: surveyDayAt(response.startedAt, chat?.timezone) },
    now,
    endedAt: lastActiveAt,
  });
  return finished ? { outcome: "settled", status: finished.status, changed: finished.status !== response.status } : undefined;
}

/** Looks at a chat's response as the worker. See settleChatSurveyResponseInTransaction. */
export async function settleChatSurveyResponse(context: DomainContext, input: { businessId: string; responseId: string; now?: Date | undefined }): Promise<ChatSurveySettled | undefined> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await settleChatSurveyResponseInTransaction(tx, input));
}
