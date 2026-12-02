import type { DatabaseTransaction } from "@lobbystack/db";

import { emitWebhookEventInTransaction } from "../publicApi/webhooks";
import type { SurveyCohortJoin } from "./surveyCohorts";

// The webhook events about a response (docs/features/surveys.md), which a
// business's own systems receive: survey_response.completed when a response
// ends, and survey_response.cohort_assigned when it joins a cohort.
//
// Only the writes that settle a response send them (surveyFill.ts and
// surveyAnswers.ts), once they have sorted it into its cohorts. So an event
// carries the response as it then stands: its answers, whether it repeats
// another, and the cohorts it is in. The job that sorts a survey's earlier
// responses after a rule changes sends nothing, as it alerts nobody
// (surveyCohortAlerts.ts): those responses are not news.
//
// A call's response ends once. A website chat's can end more than once, as a
// visitor who stopped can go on, and it leaves its cohorts while it is under
// way again. Each end and each join is an event of its own. Nothing here
// remembers what was sent before, so a receiver that keeps one record for a
// response keeps it by the response's id.
//
// An event is recorded only when an endpoint subscribes to it, and a failure
// to record one never undoes the write (emitWebhookEventInTransaction).

/**
 * Records the events of a write that settled a response, or changed the
 * answers of one that is over. `ended` says the write gave the response a
 * status that is over (completed, partial or declined) which it didn't have.
 * `joins` are the places in cohorts the write's sorting added
 * (sortSurveyResponseInTransaction). Call it in the write's transaction, after
 * the sorting.
 */
export async function emitSurveyResponseEventsInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string; ended: boolean; joins: readonly SurveyCohortJoin[] }): Promise<void> {
  if (input.ended) await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "survey_response.completed", resourceId: input.responseId });
  const joined = new Set(input.joins.filter((join) => join.responseId === input.responseId).map((join) => join.cohortId));
  for (const cohortId of joined) await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "survey_response.cohort_assigned", resourceId: input.responseId, cohortId });
}
