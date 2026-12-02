import { sql } from "drizzle-orm";

import type { DatabaseTransaction } from "@lobbystack/db";
import { isUuid } from "@lobbystack/shared";

// Which of a survey's responses repeat another (migration 0165,
// docs/features/surveys.md). A survey sets the days before the same person
// counts again (surveys.repeat_days; 0 counts every response). Within those
// days a person counts once, by the first response in which they answered
// something. Anything else they give in those days is a repeat of that one:
// it is kept, read and sorted into cohorts like any response, and the results
// leave it out unless they are asked for it (surveyResults.ts).
//
// A person is a phone number or a browser. A phone call's contact is its
// caller's number, and a chat's is who its visitor said they are. A browser
// is the visitor the website chat knows it as, which a chat has and a browser
// call has when its page has a chat session. A call with no number, from a
// browser the website chat doesn't know, is nobody's repeat. So is a response
// of someone who only said no before: a person who never answered has not
// counted yet.
//
// The mark is made when a response starts and looked for again when it is
// over, since the person's other conversation may have ended in between. It
// is then kept: a survey whose days change marks the responses that come
// after, and the earlier ones stay as they were. Only removing the response
// a repeat names takes its mark away (survey_responses_repeat_of_fk), and
// the repeat then counts.

/**
 * Marks a response as a repeat when the same person has another response to
 * its survey that counts: not a test, not itself a repeat, over (completed
 * or partial) with an answer to some question, and started within the
 * survey's days of this one. A response in which every question was skipped
 * or left unclear has no answer, like one whose person said no at once.
 * The mark names the latest of those. A test is never marked, nor is a
 * response of a survey that counts every response, and a response that is
 * marked already keeps its mark.
 *
 * The other response almost always started first. It started later when
 * this one was left open and its person answered elsewhere meanwhile, as a
 * visitor does who stops typing and calls: the one that was over first
 * counts, and this one repeats it.
 *
 * Call it in the write that starts the response or ends it, after that
 * write has given the response its person. Returns the id of the response
 * this one now repeats, or null when the call marked nothing.
 */
export async function markSurveyRepeatInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string }): Promise<string | null> {
  if (!isUuid(input.responseId)) return null;
  const { rows } = await tx.execute<{ repeatOf: string }>(sql`
    update public.survey_responses r
    set repeat_of = found.counted_id
    from (
      select mine.id, counted.id as counted_id
      from public.survey_responses mine
      join public.surveys s on s.business_id = mine.business_id and s.id = mine.survey_id
      cross join lateral (
        select other.id
        from public.survey_responses other
        where other.business_id = mine.business_id
          and other.survey_id = mine.survey_id
          and other.id <> mine.id
          and (other.contact_id = mine.contact_id or other.widget_visitor_id = mine.widget_visitor_id)
          and not other.is_test
          and other.repeat_of is null
          and other.status in ('completed', 'partial')
          and exists (
            select 1 from public.survey_answers given
            where given.business_id = other.business_id and given.response_id = other.id and given.status = 'answered'
          )
          and other.started_at > mine.started_at - make_interval(hours => 24 * s.repeat_days)
          and other.started_at < mine.started_at + make_interval(hours => 24 * s.repeat_days)
        order by other.started_at desc, other.id desc
        limit 1
      ) counted
      where mine.business_id = ${input.businessId}::uuid
        and mine.id = ${input.responseId}::uuid
        and not mine.is_test
        and mine.repeat_of is null
        and s.repeat_days > 0
    ) found
    where r.business_id = ${input.businessId}::uuid and r.id = found.id
    returning r.repeat_of as "repeatOf"
  `);
  return rows[0]?.repeatOf ?? null;
}
