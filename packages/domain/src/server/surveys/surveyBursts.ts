import { sql } from "drizzle-orm";

import type { DatabaseTransaction } from "@lobbystack/db";
import { isUuid, SURVEY_BURST_ALERT_KIND, surveyBurstAlertKey } from "@lobbystack/shared";
import { getMeter, recordException } from "@lobbystack/telemetry/node";

import { queueOperatorAlertInTransaction, type OperatorAlertEventKey } from "../notifications";
import { surveyDayAt } from "./surveyDay";

// The team's alert for many responses that one QR sign brought in a short
// time (docs/features/surveys.md). A person counts once within a survey's
// days, by their phone number or their browser (surveyRepeats.ts). Someone
// who answers again and again from a sign's page, in a browser that keeps
// nothing between visits, is a new person each time, and so is everyone the
// page's address was passed on to. Nothing tells them from the people who
// stood before the sign, so their responses count like any others, and the
// team is told instead when one sign brings more of them than a sign usually
// does.
//
// A burst is SURVEY_BURST.responses responses to one survey that name the
// same sign, are neither tests nor repeats, and started in the
// SURVEY_BURST.minutes up to the newest one. It is looked for in the write
// that starts a response, which is when the newest one is known and while
// the others are still coming in. Those writes run as the worker, which is
// what an alert needs: the database names its recipients to that login alone.
// A response that names no sign is not looked at, so phone calls and the
// conversations of a business's own website are never a burst.
//
// A sign is told of once a day for a survey. The alert's key names the two
// and the day at the business (surveyBurstAlertKey in the shared package),
// and an alert whose key was used before is dropped, so the responses that
// follow in the same burst send nothing more. An email's button to the
// sign's responses is built from the key alone.
//
// Each person on the team takes the alert or not, by email or by text, as
// they do any other alert (Settings > Notifications, the kind below). It
// names the survey and the sign and says how many responses came in how
// long. It carries no answer: an alert leaves the dashboard as an email or a
// text, and what someone told a survey stays on its results page.

/** How many responses from one sign, started within how many minutes, are a burst. The alert's row under Settings > Notifications, its description in the API's alert settings, the help pages and docs/features/surveys.md write the two numbers out. */
export const SURVEY_BURST = { responses: 10, minutes: 60 } as const;

/** The alert's kind is one of those a person's notification settings list. */
const KIND = SURVEY_BURST_ALERT_KIND satisfies OperatorAlertEventKey;

const failures = getMeter("lobbystack-surveys").createCounter("lobbystack.surveys.burst_alert_failures", { unit: "{alert}" });

/** What an alert says of a burst. */
export type SurveyBurstAlertFacts = {
  survey: string;
  /** The sign's label; empty when it has none. */
  sign: string;
  /** The sign's code, which names a sign that has no label. */
  code: string;
  /** How many responses make a burst, and within how many minutes. */
  responses: number;
  minutes: number;
};

/**
 * An alert's subject and message, in English as every alert is. An email
 * shows both, and a text is the message alone, so the message names the
 * survey and the sign itself. It says what the team can't see from the
 * count: that such a burst may be one person, and that it is nothing to act
 * on when the team expected it.
 */
export function surveyBurstAlertText(facts: SurveyBurstAlertFacts): { subject: string; body: string } {
  const sign = facts.sign ? `The QR sign "${facts.sign}"` : `The QR sign with the code ${facts.code}`;
  const within = facts.minutes === 60 ? "an hour" : `${facts.minutes} minutes`;
  return {
    subject: facts.sign ? `Many survey responses from the QR sign "${facts.sign}"` : "Many survey responses from one QR sign",
    body: [
      `${sign} brought ${facts.responses} responses to the survey "${facts.survey}" within ${within}, which is many for one sign.`,
      "If you expected that, as at an event, there is nothing to do. If not, someone may be answering again and again: read these responses before you trust the survey's numbers.",
      "To read them, open the survey's results in Surveys and choose the sign. This alert comes once a day for a sign.",
    ].join("\n\n"),
  };
}

type Burst = { surveyId: string; survey: string; signId: string; sign: string; code: string; startedAt: string; timezone: string | null };

/**
 * Queues the team's alert when a response that has just started is the
 * newest of a burst from its sign, and says whether it queued one. A test
 * and a repeat are neither counted nor looked at, and a response without a
 * sign is no part of a burst. Call it in the write that starts the response,
 * after that write has looked for the response it repeats, and only for a
 * response that names a sign: the others would cost a look for nothing.
 *
 * It never fails the write. It runs in a savepoint, so a failure undoes
 * only what the alert had done, is counted and recorded, and leaves the
 * response to start as it would have without an alert.
 */
export async function alertSurveyBurstInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string }): Promise<boolean> {
  if (!isUuid(input.responseId)) return false;
  try {
    return await tx.transaction(async (savepoint) => {
      // The sign's responses are read newest first from one index (survey_responses_entry_link_idx), and no more of them than make a burst.
      // The order is what has the database read that index: without it, it looks through every response for ten that fit.
      const { rows } = await savepoint.execute<Burst>(sql`
        select s.id as "surveyId", s.name as survey, l.id as "signId", l.label as sign, l.code,
          to_char(mine.started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "startedAt", b.timezone
        from public.survey_responses mine
        join public.surveys s on s.business_id = mine.business_id and s.id = mine.survey_id
        join public.entry_links l on l.business_id = mine.business_id and l.id = mine.entry_link_id
        join public.businesses b on b.id = mine.business_id
        where mine.business_id = ${input.businessId}::uuid
          and mine.id = ${input.responseId}::uuid
          and not mine.is_test
          and mine.repeat_of is null
          and (
            select count(*)
            from (
              select 1
              from public.survey_responses other
              where other.business_id = mine.business_id
                and other.entry_link_id = mine.entry_link_id
                and other.survey_id = mine.survey_id
                and not other.is_test
                and other.repeat_of is null
                and other.started_at > mine.started_at - make_interval(mins => ${SURVEY_BURST.minutes})
              order by other.started_at desc
              limit ${SURVEY_BURST.responses}
            ) recent
          ) >= ${SURVEY_BURST.responses}
      `);
      const burst = rows[0];
      if (!burst) return false;
      const queued = await queueOperatorAlertInTransaction(savepoint, {
        businessId: input.businessId,
        eventKind: KIND,
        eventKey: surveyBurstAlertKey({ surveyId: burst.surveyId, signId: burst.signId, day: surveyDayAt(new Date(burst.startedAt), burst.timezone) }),
        ...surveyBurstAlertText({ survey: burst.survey, sign: burst.sign, code: burst.code, ...SURVEY_BURST }),
      });
      return queued.length > 0;
    });
  } catch (error) {
    failures.add(1);
    recordException(error, { service: "surveys", operation: "burst_alert" });
    return false;
  }
}
