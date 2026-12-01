import { and, eq, sql } from "drizzle-orm";

import { calls, entryLinks, surveyResponses, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid } from "@lobbystack/shared";

import type { DomainContext } from "../context";

// A conversation's response to the survey it ran (migration 0161,
// docs/features/surveys.md). The row starts with the conversation and names
// the version it was given: the survey can be published again while a call is
// under way, and the answers, read from the call afterwards by a later step,
// must be read against the questions the caller heard.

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
 * Starts the response of a call that runs a survey, and returns its id. A
 * call is one response at most, so a repeated start, as from a webhook
 * delivered twice, returns the response the call already has and changes
 * nothing. The call's conversation and contact come from its own record.
 * Null when the call isn't one of the business's.
 */
export async function startSurveyResponseInTransaction(tx: DatabaseTransaction, input: SurveyResponseStart): Promise<string | null> {
  const [call] = await tx.select({ conversationId: calls.conversationId, contactId: calls.contactId }).from(calls).where(and(eq(calls.id, input.callId), eq(calls.businessId, input.businessId))).limit(1);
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
    })
    .onConflictDoNothing({ target: surveyResponses.callId, where: sql`${surveyResponses.callId} is not null` })
    .returning({ id: surveyResponses.id });
  if (started) return started.id;
  const [existing] = await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(and(eq(surveyResponses.businessId, input.businessId), eq(surveyResponses.callId, input.callId))).limit(1);
  return existing?.id ?? null;
}

/** Starts a call's survey response as the worker, which is what a call's start runs as. See startSurveyResponseInTransaction. */
export async function startSurveyResponse(context: DomainContext, input: SurveyResponseStart): Promise<string | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await startSurveyResponseInTransaction(tx, input));
}
