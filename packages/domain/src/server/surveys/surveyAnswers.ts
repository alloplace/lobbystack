import { and, eq, sql } from "drizzle-orm";

import { conversations, messages, surveyAnswers, surveyResponses, surveyVersions, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import {
  isUuid,
  nextSurveyQuestion,
  readSurveyDefinition,
  surveyAnswerValue,
  surveyKeptText,
  surveyQuestionApplies,
  SURVEY_MAX_QUESTIONS,
  SURVEY_QUOTE_MAX_LENGTH,
  type SurveyAnswerSource,
  type SurveyAnswerState,
  type SurveyAnswerStatus,
  type SurveyAnswerValue,
  type SurveyChatRefusal,
  type SurveyConditionContext,
  type SurveyDefinition,
} from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { WIDGET_CHAT_IDLE_CLOSE_MS } from "../conversations";
import { alertSurveyBurstInTransaction } from "./surveyBursts";
import { sortSurveyResponseInTransaction } from "./surveyCohorts";
import { markSurveyRepeatInTransaction } from "./surveyRepeats";
import { queueSurveyFillInTransaction, surveyResponseEndedAt, surveyResponseEntryLinkId } from "./surveyResponses";
import { emitSurveyResponseEventsInTransaction } from "./surveyWebhooks";

// A response's answers (migration 0163, docs/features/surveys.md), and the
// response of a website chat, whose tools save each answer as the visitor
// gives it. The state of a chat's survey is these rows, never the chat's
// history: the receptionist reads only the last messages of a long chat, and
// a visitor may come back to it hours later.
//
// Only checked answers are saved. A value is put through surveyAnswerValue
// against its question in the version the response was started with, so what
// a model proposes and doesn't fit is refused, not rounded or guessed. The
// next question, the closing and whether a response is complete all follow
// from the saved answers (shared's surveys/flow.ts).

/** How far a response is: started while it runs, then completed, partial (stopped before the end) or declined (no question answered). */
export type SurveyResponseStatus = "started" | "partial" | "completed" | "declined";

/**
 * How long after a chat is over its response is looked at. A website chat is
 * over once it has gone WIDGET_CHAT_IDLE_CLOSE_MS without a message: the
 * visitor's next message starts a new chat, and with it a new response. The
 * margin lets one look settle a chat that lasted up to an hour.
 */
export const SURVEY_CHAT_SETTLE_MARGIN_MS = 60 * 60_000;

/** When the response of a chat last active at `lastActiveAt` is looked at, to settle it if the visitor left (settleChatSurveyResponse in surveyFill.ts). */
export function chatSurveySettleAt(lastActiveAt: Date): Date {
  return new Date(lastActiveAt.getTime() + WIDGET_CHAT_IDLE_CLOSE_MS + SURVEY_CHAT_SETTLE_MARGIN_MS);
}

/** A response's answers by question key, as conditions read them. */
export type SurveyAnswers = Record<string, SurveyAnswerState>;

/** A checked answer to save: the value fits its question, and only an answered one has a value. */
export type SurveyAnswerEntry = {
  key: string;
  status: SurveyAnswerStatus;
  value?: SurveyAnswerValue | undefined;
  /** The respondent's own words, when they are worth keeping beside the value. */
  quote?: string | null | undefined;
  source: SurveyAnswerSource;
};

/** The answers saved for a response. */
export async function loadSurveyAnswersInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string }): Promise<SurveyAnswers> {
  const rows = await tx.select({ key: surveyAnswers.questionKey, status: surveyAnswers.status, value: surveyAnswers.value }).from(surveyAnswers)
    .where(and(eq(surveyAnswers.businessId, input.businessId), eq(surveyAnswers.responseId, input.responseId)));
  return Object.fromEntries(rows.map((row) => [row.key, row.status === "answered" && row.value !== null ? { status: row.status, value: row.value } : { status: row.status }]));
}

/** A quote as it is kept: on one line, 500 characters at most, or nothing. */
function keptQuote(quote: string | null | undefined): string | null {
  return (typeof quote === "string" ? surveyKeptText(quote.replace(/\s+/g, " "), SURVEY_QUOTE_MAX_LENGTH) : "") || null;
}

/**
 * Saves checked answers for a response: one row for a question, so a new
 * answer replaces the one before it. The caller has checked each value against
 * its question; this only writes. What reads a call's answers from its
 * transcript writes through here too.
 */
export async function writeSurveyAnswersInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string; entries: readonly SurveyAnswerEntry[]; now?: Date }): Promise<void> {
  if (!input.entries.length) return;
  const now = input.now ?? new Date();
  await tx.insert(surveyAnswers)
    .values(input.entries.map((entry) => ({
      businessId: input.businessId,
      responseId: input.responseId,
      questionKey: entry.key,
      status: entry.status,
      value: entry.status === "answered" ? entry.value ?? null : null,
      quote: keptQuote(entry.quote),
      source: entry.source,
      createdAt: now,
      updatedAt: now,
    })))
    .onConflictDoUpdate({
      target: [surveyAnswers.responseId, surveyAnswers.questionKey],
      set: { status: sql`excluded.status`, value: sql`excluded.value`, quote: sql`excluded.quote`, source: sql`excluded.source`, updatedAt: now },
    });
}

/** A website chat's response to the survey its receptionist runs, as each message finds it. */
export type ChatSurveyResponse = {
  responseId: string;
  status: SurveyResponseStatus;
  /** The version the chat was started with, which may no longer be the survey's current one. */
  surveyVersionId: string;
  /** When the response started. Its day at the business is the day a condition that counts days counts from, for as long as the chat goes on. */
  startedAt: Date;
  /** That version's questions, which the chat's answers are checked against. */
  definition: SurveyDefinition;
  answers: SurveyAnswers;
};

export type ChatSurveyOpen = {
  businessId: string;
  /** The visitor's website chat. */
  conversationId: string;
  /** The survey the chat's receptionist runs now: its view of the snapshot. */
  survey: { id: string; versionId: string; definition: SurveyDefinition };
  /** The receptionist that answers the chat. */
  receptionistId?: string | null | undefined;
  /** The QR link whose sign brought the visitor, when the page said so. Kept only when it is one of the business's. */
  entryLinkId?: string | null | undefined;
};

/**
 * The response of a website chat whose receptionist runs a survey, and its
 * answers so far. It starts with the chat: with the visitor's first message,
 * or a later one while nobody has replied in the chat yet. A chat is one
 * response to a survey, so every later message finds the same one, with the
 * version it started with: a survey published again in the middle of a chat
 * doesn't change the questions that chat is asked. A response names the
 * chat's contact and visitor, takes a contact the chat learns later with its
 * next answer or when it is settled (adoptChatSurveyContactInTransaction),
 * and starts as a repeat when an earlier one of theirs still counts
 * (surveyRepeats.ts). One that a QR sign brought tells the team when it is
 * the newest of many from that sign (surveyBursts.ts).
 *
 * Null when the chat isn't one of the business's website chats, and for a
 * chat that the receptionist or the team had already replied in before it had
 * a response: its visitor was never shown the survey, so it stays the chat it
 * was, and their next chat is the survey.
 */
export async function openChatSurveyResponseInTransaction(tx: DatabaseTransaction, input: ChatSurveyOpen): Promise<ChatSurveyResponse | null> {
  const [chat] = await tx.select({ contactId: conversations.contactId, visitorId: conversations.widgetVisitorId }).from(conversations)
    .where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId), eq(conversations.channel, "web_chat"))).limit(1);
  if (!chat) return null;
  const mine = and(eq(surveyResponses.businessId, input.businessId), eq(surveyResponses.conversationId, input.conversationId), eq(surveyResponses.surveyId, input.survey.id), eq(surveyResponses.channel, "web_chat"));
  const fields = { id: surveyResponses.id, status: surveyResponses.status, surveyVersionId: surveyResponses.surveyVersionId, startedAt: surveyResponses.startedAt };
  let [response] = await tx.select(fields).from(surveyResponses).where(mine).limit(1);
  if (!response) {
    const [replied] = await tx.select({ id: messages.id }).from(messages)
      .where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, input.conversationId), eq(messages.direction, "outbound"))).limit(1);
    if (replied) return null;
    const entryLinkId = await surveyResponseEntryLinkId(tx, input);
    const [started] = await tx.insert(surveyResponses)
      .values({ businessId: input.businessId, surveyId: input.survey.id, surveyVersionId: input.survey.versionId, receptionistId: input.receptionistId ?? null, channel: "web_chat", conversationId: input.conversationId, contactId: chat.contactId, widgetVisitorId: chat.visitorId, entryLinkId })
      .onConflictDoNothing({ target: [surveyResponses.conversationId, surveyResponses.surveyId], where: sql`${surveyResponses.channel} = 'web_chat' and ${surveyResponses.conversationId} is not null` })
      .returning(fields);
    if (started) {
      await markSurveyRepeatInTransaction(tx, { businessId: input.businessId, responseId: started.id });
      if (entryLinkId) await alertSurveyBurstInTransaction(tx, { businessId: input.businessId, responseId: started.id });
      // Nothing says when a visitor has left, so the response is looked at once the chat is over.
      await queueSurveyFillInTransaction(tx, { businessId: input.businessId, responseId: started.id, availableAt: chatSurveySettleAt(started.startedAt) });
      return { responseId: started.id, status: started.status, surveyVersionId: started.surveyVersionId, startedAt: started.startedAt, definition: input.survey.definition, answers: {} };
    }
    // Two of the visitor's messages at once: the other one started it.
    [response] = await tx.select(fields).from(surveyResponses).where(mine).limit(1);
    if (!response) return null;
  }
  const definition = response.surveyVersionId === input.survey.versionId
    ? input.survey.definition
    : readSurveyDefinition((await tx.select({ definition: surveyVersions.definition }).from(surveyVersions).where(and(eq(surveyVersions.businessId, input.businessId), eq(surveyVersions.id, response.surveyVersionId))).limit(1))[0]?.definition);
  return { responseId: response.id, status: response.status, surveyVersionId: response.surveyVersionId, startedAt: response.startedAt, definition, answers: await loadSurveyAnswersInTransaction(tx, { businessId: input.businessId, responseId: response.id }) };
}

/** Opens a chat's survey response as the worker, which is what a website chat runs as. See openChatSurveyResponseInTransaction. */
export async function openChatSurveyResponse(context: DomainContext, input: ChatSurveyOpen): Promise<ChatSurveyResponse | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await openChatSurveyResponseInTransaction(tx, input));
}

/** What a chat's receptionist proposes as an answer: a value to check, or that the visitor skipped the question or said something that doesn't fit. */
export type ChatSurveyAnswer = { key: string; status: "answered" | "declined" | "unclear"; value?: unknown; quote?: string | null | undefined };

/** Why an answer wasn't saved: no such question, a question that doesn't apply to these answers, or a value that isn't one its question takes. */
export type ChatSurveyRefusal = SurveyChatRefusal;

export type ChatSurveySaved = {
  /** The questions whose answers were saved, in the survey's order. */
  saved: string[];
  refused: ChatSurveyRefusal[];
  /** The response's answers after the save. */
  answers: SurveyAnswers;
  status: SurveyResponseStatus;
};

type ChatSurveyChange = { businessId: string; responseId: string; definition: SurveyDefinition; context?: SurveyConditionContext | undefined; now?: Date | undefined };

/** The chat's response, locked so two messages saved at once don't each work from the other's old answers. Undefined when it isn't a website chat's response of this business. */
async function lockChatResponse(tx: DatabaseTransaction, input: { businessId: string; responseId: string }) {
  if (!isUuid(input.responseId)) return undefined;
  return (await tx.select({ id: surveyResponses.id, status: surveyResponses.status }).from(surveyResponses)
    .where(and(eq(surveyResponses.id, input.responseId), eq(surveyResponses.businessId, input.businessId), eq(surveyResponses.channel, "web_chat"))).limit(1).for("update"))[0];
}

/**
 * Gives a chat's response the person its chat has come to know since the
 * response started. A visitor can say who they are in the middle of a chat,
 * and the chat is then that contact's (registerWidgetVisitor in
 * ../conversations.ts), while the response was started without one. A
 * response that names a person keeps them. True when the response took one.
 * Call it holding the response's row, and before the look for a response of
 * the same person (surveyRepeats.ts).
 */
export async function adoptChatSurveyContactInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string; now: Date }): Promise<boolean> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    update public.survey_responses r
    set contact_id = c.contact_id, updated_at = ${input.now.toISOString()}::timestamptz
    from public.conversations c
    where r.business_id = ${input.businessId}::uuid
      and r.id = ${input.responseId}::uuid
      and r.channel = 'web_chat'
      and r.contact_id is null
      and c.business_id = r.business_id
      and c.id = r.conversation_id
      and c.contact_id is not null
    returning r.id
  `);
  return rows.length > 0;
}

async function setResponseStatus(tx: DatabaseTransaction, response: { id: string }, input: { businessId: string; status: SurveyResponseStatus; now: Date; endedAt?: Date | undefined }): Promise<void> {
  const endedAt = input.status === "started" ? null : surveyResponseEndedAt(input.endedAt ?? input.now);
  await tx.update(surveyResponses).set({ status: input.status, endedAt, updatedAt: input.now }).where(and(eq(surveyResponses.id, response.id), eq(surveyResponses.businessId, input.businessId)));
}

/**
 * Saves the answers a website chat's receptionist took from the visitor, in
 * the survey's order, each checked against its question: a value that isn't
 * one the question takes is refused, as is an answer to a question that
 * doesn't apply to the answers given. A new answer replaces the one before
 * it, and an answer whose question stops applying because an earlier one
 * changed is removed, so what is saved is always what the survey would have
 * asked. The response is completed once every question that applies has come
 * up, and started again when a visitor who had stopped goes on. A response
 * that is over is sorted into its survey's cohorts by its answers as they now
 * stand, and one that is started again is in none (surveyCohorts.ts). Before
 * that it is looked at once more for a response of the same person that
 * counts in its place (surveyRepeats.ts), and after it the webhook events of
 * a response that has ended or joined a cohort are recorded
 * (surveyWebhooks.ts). A response takes the person its chat has come to know
 * by now, and one that is started again is looked at once its chat is over,
 * like one that has just started (settleChatSurveyResponse in surveyFill.ts).
 * Null when the response isn't a website chat's response of this business.
 */
export async function saveChatSurveyAnswersInTransaction(tx: DatabaseTransaction, input: ChatSurveyChange & { answers: readonly ChatSurveyAnswer[] }): Promise<ChatSurveySaved | null> {
  const response = await lockChatResponse(tx, input);
  if (!response) return null;
  const now = input.now ?? new Date();
  const adopted = await adoptChatSurveyContactInTransaction(tx, { businessId: input.businessId, responseId: response.id, now });
  const answers = await loadSurveyAnswersInTransaction(tx, input);
  const position = new Map(input.definition.questions.map((question, index) => [question.key, index]));
  const refused: ChatSurveyRefusal[] = [];
  const proposed = new Map<string, ChatSurveyAnswer>();
  for (const answer of input.answers.slice(0, SURVEY_MAX_QUESTIONS * 2)) {
    // The last word on a question wins when a message answers it twice.
    if (position.has(answer.key)) proposed.set(answer.key, answer);
    else refused.push({ key: String(answer.key).slice(0, 80), reason: "unknown_question" });
  }
  const entries: SurveyAnswerEntry[] = [];
  const removed: string[] = [];
  // In the survey's order, so an answer is checked against the answers before it, this message's among them.
  for (const question of input.definition.questions) {
    const applies = surveyQuestionApplies(question, answers, input.context);
    const answer = proposed.get(question.key);
    if (!applies) {
      if (answer) refused.push({ key: question.key, reason: "does_not_apply" });
      if (answers[question.key]) {
        removed.push(question.key);
        delete answers[question.key];
      }
      continue;
    }
    if (!answer) continue;
    if (answer.status === "answered") {
      const value = surveyAnswerValue(question, answer.value);
      if (value === undefined) {
        refused.push({ key: question.key, reason: "does_not_fit" });
        continue;
      }
      answers[question.key] = { status: "answered", value };
      entries.push({ key: question.key, status: "answered", value, quote: answer.quote, source: "chat" });
    } else {
      answers[question.key] = { status: answer.status };
      entries.push({ key: question.key, status: answer.status, quote: answer.quote, source: "chat" });
    }
  }
  await writeSurveyAnswersInTransaction(tx, { businessId: input.businessId, responseId: response.id, entries, now });
  for (const key of removed) await tx.delete(surveyAnswers).where(and(eq(surveyAnswers.businessId, input.businessId), eq(surveyAnswers.responseId, response.id), eq(surveyAnswers.questionKey, key)));
  // Nothing saved leaves the response as it was: a refused answer doesn't reopen a survey the visitor stopped.
  const status: SurveyResponseStatus = !entries.length && !removed.length ? response.status : nextSurveyQuestion(input.definition, answers, input.context) ? "started" : "completed";
  if (status !== response.status) await setResponseStatus(tx, response, { businessId: input.businessId, status, now });
  // The look that settled it may have been the last one queued, so a response that is under way again gets a look of its own.
  if (status === "started" && response.status !== "started") await queueSurveyFillInTransaction(tx, { businessId: input.businessId, responseId: response.id, availableAt: chatSurveySettleAt(now) });
  // A response under way is in no cohort. One that is over, or was until this save, is sorted by its answers as they now stand.
  const changed = entries.length > 0 || removed.length > 0 || status !== response.status;
  if (changed && (status !== "started" || response.status !== "started")) {
    await markSurveyRepeatInTransaction(tx, { businessId: input.businessId, responseId: response.id });
    const joins = await sortSurveyResponseInTransaction(tx, { businessId: input.businessId, responseId: response.id });
    // The response has ended when this save completed it. An answer changed in one that stays completed is no new end.
    await emitSurveyResponseEventsInTransaction(tx, { businessId: input.businessId, responseId: response.id, ended: status !== "started" && status !== response.status, joins });
  } else if (adopted && status !== "started") {
    // Nothing changed in a response that is over but whose it is: an earlier one of that person may count in its place.
    await markSurveyRepeatInTransaction(tx, { businessId: input.businessId, responseId: response.id });
  }
  return { saved: entries.map((entry) => entry.key), refused, answers, status };
}

/** Saves a chat's answers as the worker. See saveChatSurveyAnswersInTransaction. */
export async function saveChatSurveyAnswers(context: DomainContext, input: ChatSurveyChange & { answers: readonly ChatSurveyAnswer[] }): Promise<ChatSurveySaved | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await saveChatSurveyAnswersInTransaction(tx, input));
}

/**
 * Ends a chat's survey because the visitor doesn't want to take part or wants
 * to stop, or because they left: declined when no question came up, partial
 * when some did. A survey with no question left is completed whatever the
 * visitor says next. The answers stay, and saving another one later starts
 * the response again. `endedAt` is when the survey ended, when that was
 * before now, as for a visitor who left a day ago. A response this ends is
 * looked at once more for a response of the same person that counts in its
 * place (surveyRepeats.ts), sorted into its survey's cohorts
 * (surveyCohorts.ts), and its webhook events are recorded
 * (surveyWebhooks.ts). A response takes the person its chat has come to know
 * by now. Null when the response isn't a website chat's response of this
 * business.
 */
export async function finishChatSurveyResponseInTransaction(tx: DatabaseTransaction, input: ChatSurveyChange & { endedAt?: Date | undefined }): Promise<{ status: SurveyResponseStatus; answers: SurveyAnswers } | null> {
  const response = await lockChatResponse(tx, input);
  if (!response) return null;
  const now = input.now ?? new Date();
  const adopted = await adoptChatSurveyContactInTransaction(tx, { businessId: input.businessId, responseId: response.id, now });
  const answers = await loadSurveyAnswersInTransaction(tx, input);
  const status: SurveyResponseStatus = !nextSurveyQuestion(input.definition, answers, input.context) ? "completed" : Object.keys(answers).length ? "partial" : "declined";
  if (status !== response.status) {
    await setResponseStatus(tx, response, { businessId: input.businessId, status, now, endedAt: input.endedAt });
    await markSurveyRepeatInTransaction(tx, { businessId: input.businessId, responseId: response.id });
    const joins = await sortSurveyResponseInTransaction(tx, { businessId: input.businessId, responseId: response.id });
    await emitSurveyResponseEventsInTransaction(tx, { businessId: input.businessId, responseId: response.id, ended: true, joins });
  } else if (adopted) {
    // It was over already, and is the person's only now: an earlier response of theirs may count in its place.
    await markSurveyRepeatInTransaction(tx, { businessId: input.businessId, responseId: response.id });
  }
  return { status, answers };
}

/** Ends a chat's survey as the worker. See finishChatSurveyResponseInTransaction. */
export async function finishChatSurveyResponse(context: DomainContext, input: ChatSurveyChange): Promise<{ status: SurveyResponseStatus; answers: SurveyAnswers } | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await finishChatSurveyResponseInTransaction(tx, input));
}
