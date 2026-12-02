import { sql } from "drizzle-orm";

import type { DatabaseTransaction } from "@lobbystack/db";
import { SURVEY_RESPONSE_RETENTION_MONTHS } from "@lobbystack/shared";

import { isContentRetentionEnabled } from "../contentRetentionPolicy";

// How long a survey's responses are kept (docs/features/surveys.md). A
// response holds what a person answered, with their own words beside each
// answer, and outlives the transcript it was read from. It is kept
// SURVEY_RESPONSE_RETENTION_MONTHS (13) from its start, so a month can be
// read beside the same month a year before. The worker's privacy sweep
// (privacy.ts) then deletes it, once an hour for each business. Its answers
// and its places in cohorts go with it (survey_answers_response_fk,
// survey_response_cohorts_response_fk).
//
// A response that others repeat (surveyRepeats.ts) counts in their place.
// Left to the database, deleting it would take the mark off every one of
// them (survey_responses_repeat_of_fk), and a person the survey counts once
// would count as often as they answered since. So one of them takes its
// place: the first that has an answer, or the first of them all when none
// has, and the others repeat that one from then on. A person who counted
// once before the deletion counts once after it.
//
// The sweep holds the rows it deletes and the rows it marks again before it
// changes any, and takes them in the order they started. The job that sorts
// a survey's responses into its cohorts holds its page in the same order
// (sortSurveyCohortsPageInTransaction), so one of the two waits for the
// other, and neither is stopped for holding what the other needs.

/**
 * How many months this deployment keeps a survey's responses, or null where
 * it deletes none because content retention is off
 * (CONTENT_RETENTION_ENABLED=false). What a survey tells a visitor about
 * their answers comes from here, so it says only what the sweep does.
 */
export function surveyResponsesKeptMonths(): number | null {
  return isContentRetentionEnabled() ? SURVEY_RESPONSE_RETENTION_MONTHS : null;
}

/**
 * The most responses one sweep deletes, oldest first. The sweep runs every
 * hour, so a business would have to be answered more than this many times an
 * hour, for hours, before any response stayed past its time.
 */
export const SURVEY_RETENTION_BATCH = 2_000;

/**
 * Deletes a business's responses that started more than the months kept
 * before `now`, oldest first and at most `limit` of them, with their answers
 * and their places in cohorts. Where responses that stay repeat a deleted
 * one, one of them counts in its place and the others repeat that one.
 * Returns how many responses were deleted.
 *
 * For the privacy sweep: call it as the worker, inside the business's
 * transaction.
 */
export async function deleteExpiredSurveyResponsesInTransaction(tx: DatabaseTransaction, input: { businessId: string; now: Date; limit?: number }): Promise<number> {
  const limit = Math.max(1, Math.min(Math.trunc(input.limit ?? SURVEY_RETENTION_BATCH), SURVEY_RETENTION_BATCH));
  // The months are counted on the UTC calendar, whatever the connection's time zone. Each survey's responses are
  // indexed by their start (survey_responses_survey_started_idx), so an hour with nothing to delete reads next to nothing.
  const { rows: expired } = await tx.execute<{ id: string }>(sql`
    select r.id
    from public.surveys s
    join public.survey_responses r on r.business_id = s.business_id and r.survey_id = s.id
    where s.business_id = ${input.businessId}::uuid
      and r.started_at < ((${input.now.toISOString()}::timestamptz at time zone 'UTC') - make_interval(months => ${SURVEY_RESPONSE_RETENTION_MONTHS})) at time zone 'UTC'
    order by r.started_at, r.id
    limit ${limit}
    for update of r
  `);
  if (!expired.length) return 0;
  const ids = expired.map((row) => row.id);

  // The responses that stay and repeat one of those, each deleted response's together and the one that takes its place first.
  const { rows: repeats } = await tx.execute<{ id: string; repeatOf: string }>(sql`
    select r.id, r.repeat_of as "repeatOf"
    from (
      select held.id, held.repeat_of, held.started_at,
        held.status in ('completed', 'partial') and exists (
          select 1 from public.survey_answers given
          where given.business_id = held.business_id and given.response_id = held.id and given.status = 'answered'
        ) as answered
      from public.survey_responses held
      where held.business_id = ${input.businessId}::uuid
        and held.repeat_of = any(${sql.param(ids)}::uuid[])
        and held.id <> all(${sql.param(ids)}::uuid[])
      order by held.started_at, held.id
      for no key update of held
    ) r
    order by r.repeat_of, r.answered desc, r.started_at, r.id
  `);

  const { rows: deleted } = await tx.execute<{ id: string }>(sql`
    delete from public.survey_responses
    where business_id = ${input.businessId}::uuid and id = any(${sql.param(ids)}::uuid[])
    returning id
  `);

  // The deletion took the mark off every one of them (survey_responses_repeat_of_fk). The first of each group keeps
  // none, so it counts, and the others get the mark again, naming that one.
  const counting = new Map<string, string>();
  const again: Array<{ id: string; repeatOf: string }> = [];
  for (const repeat of repeats) {
    const first = counting.get(repeat.repeatOf);
    if (first) again.push({ id: repeat.id, repeatOf: first });
    else counting.set(repeat.repeatOf, repeat.id);
  }
  if (again.length) {
    await tx.execute(sql`
      update public.survey_responses r
      set repeat_of = next.repeat_of
      from unnest(${sql.param(again.map((repeat) => repeat.id))}::uuid[], ${sql.param(again.map((repeat) => repeat.repeatOf))}::uuid[]) as next(id, repeat_of)
      where r.business_id = ${input.businessId}::uuid and r.id = next.id
    `);
  }
  return deleted.length;
}
