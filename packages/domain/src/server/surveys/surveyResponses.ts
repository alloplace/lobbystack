import { and, eq, sql } from "drizzle-orm";

import { calls, enqueueOutbox, entryLinks, surveyResponses, widgetVisitors, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { alertSurveyBurstInTransaction } from "./surveyBursts";
import { markSurveyRepeatInTransaction } from "./surveyRepeats";

// The day of a moment at the business has a module of its own, which the alert for a burst reads without reading this one.
export { surveyDayAt } from "./surveyDay";

// A conversation's response to the survey it ran (migration 0162,
// docs/features/surveys.md). The row starts with the conversation and names
// the version it was given: the survey can be published again while a call is
// under way, and the answers, read from the call once it is over
// (surveyFill.ts), must be read against the questions the caller heard.
//
// A response is settled by a job, survey.fill, once its conversation is over:
// a call's answers are read from its transcript, and a chat its visitor left
// gets its last status. This module queues that job for a call. The write
// that ends a call queues it (completeCall in ../voice.ts), and so does a
// response that starts after its call has ended, so a call that ends as it
// starts is settled too.

export type SurveyResponseStart = {
  businessId: string;
  /** The survey and its version the call was opened with: its receptionist's view of the snapshot, the one the voice model's instructions were built from. */
  surveyId: string;
  surveyVersionId: string;
  /** The receptionist that runs the survey on this call. */
  receptionistId?: string | null | undefined;
  /** A phone call, or a call from a browser. */
  channel: "voice" | "web_voice";
  callId: string;
  /** A call from the dashboard's test button: the team trying its own survey. */
  test?: boolean | undefined;
  /** The QR link whose sign brought the caller to the page they call from, when the page said so. Kept only when it is one of the business's. */
  entryLinkId?: string | null | undefined;
  /** The browser a call comes from, as the website chat knows it, when the call's page has a chat session. Kept only when it is one of the business's visitors. */
  visitorId?: string | null | undefined;
};

/**
 * The QR link a response names as the sign that brought its respondent: the
 * one given when it is one of the business's own, else none. A sign that
 * isn't, as from a token signed before a link changed hands, never keeps a
 * conversation from its survey.
 */
export async function surveyResponseEntryLinkId(tx: DatabaseTransaction, input: { businessId: string; entryLinkId?: string | null | undefined }): Promise<string | null> {
  if (!input.entryLinkId || !isUuid(input.entryLinkId)) return null;
  const [link] = await tx.select({ id: entryLinks.id }).from(entryLinks).where(and(eq(entryLinks.businessId, input.businessId), eq(entryLinks.id, input.entryLinkId))).limit(1);
  return link?.id ?? null;
}

/**
 * The visitor a response names as the browser it came from: the one given
 * when the website chat knows it as one of the business's, else none. With
 * the contact it says who answered, for the days a survey counts a person
 * once (surveyRepeats.ts). An id the chat doesn't know, as from a page
 * without a chat session, never keeps a conversation from its survey.
 */
export async function surveyResponseVisitorId(tx: DatabaseTransaction, input: { businessId: string; visitorId?: string | null | undefined }): Promise<string | null> {
  if (!input.visitorId || !isUuid(input.visitorId)) return null;
  const [visitor] = await tx.select({ id: widgetVisitors.id }).from(widgetVisitors).where(and(eq(widgetVisitors.businessId, input.businessId), eq(widgetVisitors.id, input.visitorId))).limit(1);
  return visitor?.id ?? null;
}

/**
 * When a response ended, as it is written: `at`, or the response's start when
 * that is later. A response never ends before it started, whatever the clocks
 * of the admin, the worker and the database say. The database compares the
 * two, since it keeps a start to the microsecond and a Date read from it has
 * lost what comes after the millisecond: a start handed back as the end would
 * fall before the start it was read from.
 */
export function surveyResponseEndedAt(at: Date) {
  return sql<Date>`greatest(${at.toISOString()}::timestamptz, ${surveyResponses.startedAt})`;
}

/**
 * Queues the job that settles a response once its conversation is over. A
 * call's is queued once, to run at once, and names the call, so the job's
 * logs and errors do too. A chat's is queued for the time it is looked at,
 * `availableAt`, and again for each later look, so every look has a key of
 * its own.
 */
export async function queueSurveyFillInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string; callId?: string | undefined; availableAt?: Date | undefined }): Promise<void> {
  await enqueueOutbox(tx, {
    topic: "survey.fill",
    businessId: input.businessId,
    aggregateType: "survey_response",
    aggregateId: input.responseId,
    dedupeKey: `survey-response:${input.responseId}:fill${input.availableAt ? `:${input.availableAt.getTime()}` : ""}`,
    payload: { responseId: input.responseId, ...(input.callId ? { callId: input.callId } : {}) },
    ...(input.availableAt ? { availableAt: input.availableAt } : {}),
  });
}

/**
 * Queues the reading of a call's answers when the call ran a survey, for the
 * write that ends the call. A call without a response queues nothing, at the
 * cost of one look in an index.
 */
export async function queueCallSurveyFillInTransaction(tx: DatabaseTransaction, input: { businessId: string; callId: string }): Promise<void> {
  const [response] = await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(and(eq(surveyResponses.businessId, input.businessId), eq(surveyResponses.callId, input.callId))).limit(1);
  if (response) await queueSurveyFillInTransaction(tx, { businessId: input.businessId, responseId: response.id, callId: input.callId });
}

/**
 * Starts the response of a call that runs a survey, and returns its id. A
 * call is one response at most, so a repeated start, as from a webhook
 * delivered twice, returns the response the call already has and changes
 * nothing. The call's conversation and contact come from its own record.
 * A response of someone whose earlier one still counts starts as a repeat of
 * it (surveyRepeats.ts), and one that a QR sign brought tells the team when
 * it is the newest of many from that sign (surveyBursts.ts). Null when the
 * call isn't one of the business's.
 *
 * The call isn't waiting for its response, so it can be over before the
 * response is there, and the write that ended it then found none to queue a
 * reading for. The call's row is read with a lock that such a write waits
 * for, or that waits for it: either that write sees this response, or this
 * start sees the call ended and queues the reading itself.
 */
export async function startSurveyResponseInTransaction(tx: DatabaseTransaction, input: SurveyResponseStart): Promise<string | null> {
  const [call] = await tx.select({ conversationId: calls.conversationId, contactId: calls.contactId, endedAt: calls.endedAt }).from(calls).where(and(eq(calls.id, input.callId), eq(calls.businessId, input.businessId))).limit(1).for("share");
  if (!call) return null;
  const [started] = await tx
    .insert(surveyResponses)
    .values({
      businessId: input.businessId,
      surveyId: input.surveyId,
      surveyVersionId: input.surveyVersionId,
      receptionistId: input.receptionistId ?? null,
      channel: input.channel,
      callId: input.callId,
      conversationId: call.conversationId,
      contactId: call.contactId,
      isTest: input.test === true,
      entryLinkId: await surveyResponseEntryLinkId(tx, input),
      widgetVisitorId: await surveyResponseVisitorId(tx, input),
    })
    .onConflictDoNothing({ target: surveyResponses.callId, where: sql`${surveyResponses.callId} is not null` })
    .returning({ id: surveyResponses.id, entryLinkId: surveyResponses.entryLinkId });
  if (started) {
    await markSurveyRepeatInTransaction(tx, { businessId: input.businessId, responseId: started.id });
    if (started.entryLinkId) await alertSurveyBurstInTransaction(tx, { businessId: input.businessId, responseId: started.id });
    if (call.endedAt) await queueSurveyFillInTransaction(tx, { businessId: input.businessId, responseId: started.id, callId: input.callId });
    return started.id;
  }
  const [existing] = await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(and(eq(surveyResponses.businessId, input.businessId), eq(surveyResponses.callId, input.callId))).limit(1);
  return existing?.id ?? null;
}

/** Starts a call's survey response as the worker, which is what a call's start runs as. See startSurveyResponseInTransaction. */
export async function startSurveyResponse(context: DomainContext, input: SurveyResponseStart): Promise<string | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await startSurveyResponseInTransaction(tx, input));
}
