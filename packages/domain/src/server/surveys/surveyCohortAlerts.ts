import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { surveyCohorts, surveyResponses, surveys, type DatabaseTransaction } from "@lobbystack/db";
import { SURVEY_COHORT_ALERT_KIND, surveyCohortAlertKey, type SurveyResponseChannel } from "@lobbystack/shared";
import { getMeter, recordException } from "@lobbystack/telemetry/node";

import { queueOperatorAlertInTransaction, type OperatorAlertEventKey } from "../notifications";
import type { SurveyCohortJoin } from "./surveyCohorts";

// The team's alert for a response that joins a cohort (docs/features/surveys.md).
// A cohort asks for it (survey_cohorts.alert = 'team'), and each person on the
// team takes it or not, by email or by text, as they do any other alert
// (Settings > Notifications, the kind below).
//
// Only the write that settles a response sends it
// (sortSurveyResponseInTransaction), so the alert is about a conversation
// that has just ended. The job that sorts a survey's earlier responses after
// a rule changes tells nobody, and neither does turning a cohort's alert on:
// the responses already in the cohort are not news.
//
// A response is told of once for a cohort. The alert's key names the two
// (surveyCohortAlertKey in the shared package), and an alert whose key was
// used before is dropped, so a chat's response that leaves a cohort when its
// visitor goes on, and joins it again when they stop, sends nothing more. The
// key names their survey as well: an email's button to the response is built
// from the key alone.
//
// The alert names the survey and the cohort and says where the response came
// from. It carries no answer and none of the respondent's words: an alert
// leaves the dashboard as an email or a text, and what someone told a survey
// stays on its results page.

/** The alert's kind is one of those a person's notification settings list. */
const KIND = SURVEY_COHORT_ALERT_KIND satisfies OperatorAlertEventKey;

const failures = getMeter("lobbystack-surveys").createCounter("lobbystack.surveys.cohort_alert_failures", { unit: "{alert}" });

/** What an alert says of a response and the cohort it joined. */
export type SurveyCohortAlertFacts = {
  survey: string;
  cohort: string;
  /** The cohort's line on what it is for; empty when it has none. */
  description: string;
  channel: SurveyResponseChannel;
  /** Whether the response is of a test call, which the team made itself. */
  test: boolean;
  /** Whether the response repeats another of the same person (surveyRepeats.ts), which a test never does. */
  repeat?: boolean | undefined;
};

/** Where a response came from, in the dashboard's names for the channels. */
const CAME_FROM: Record<SurveyResponseChannel, string> = { voice: "a phone call", web_voice: "a web call", web_chat: "a website chat" };

/**
 * An alert's subject and message, in English as every alert is. An email
 * shows both, and a text is the message alone, so the message names the
 * survey and the cohort itself. A test call's response says that it is one,
 * and where to find it: the results leave test conversations out until they
 * are asked for. So does a repeat, which the results leave out the same way.
 */
export function surveyCohortAlertText(facts: SurveyCohortAlertFacts): { subject: string; body: string } {
  const about = facts.description ? `About the cohort: ${facts.description}` : "";
  const paragraphs = facts.test
    ? [
      `A test response to the survey "${facts.survey}" joined the cohort "${facts.cohort}". It came from a test call that someone on your team started from the dashboard.`,
      about,
      "To read it, open the survey's results in Surveys and turn on the switch that counts test conversations.",
    ]
    : facts.repeat
      ? [
        `A repeat response to the survey "${facts.survey}" joined the cohort "${facts.cohort}". It came from ${CAME_FROM[facts.channel]}, from a person who had already answered this survey.`,
        about,
        "To read it, open the survey's results in Surveys and turn on the switch that counts repeat responses.",
      ]
      : [
        `A response to the survey "${facts.survey}" joined the cohort "${facts.cohort}". It came from ${CAME_FROM[facts.channel]}.`,
        about,
        "To read it, open the survey's results in Surveys and choose the cohort.",
      ];
  return { subject: `${facts.test ? "Test" : facts.repeat ? "Repeat" : "New"} survey response in ${facts.cohort}`, body: paragraphs.filter(Boolean).join("\n\n") };
}

/**
 * Queues the team's alert for each cohort a response has just joined that
 * asks for one, in the order the cohorts were added. `joins` are the places
 * the settling write added for the response. Call it in that write's
 * transaction, which runs as the worker, as every alert is queued: the
 * alert then goes out only if the response is saved.
 *
 * It never fails the write. It runs in a savepoint, so a failure undoes
 * only what the alerts had done, is counted and recorded, and leaves the
 * response saved and in its cohorts as it would be without an alert.
 */
export async function queueSurveyCohortAlertsInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string; joins: readonly SurveyCohortJoin[] }): Promise<void> {
  const joined = [...new Set(input.joins.filter((join) => join.responseId === input.responseId).map((join) => join.cohortId))];
  if (!joined.length) return;
  try {
    await tx.transaction(async (savepoint) => await queueJoinedCohortAlerts(savepoint, { businessId: input.businessId, responseId: input.responseId, joined }));
  } catch (error) {
    failures.add(1);
    recordException(error, { service: "surveys", operation: "cohort_alert" });
  }
}

async function queueJoinedCohortAlerts(tx: DatabaseTransaction, input: { businessId: string; responseId: string; joined: string[] }): Promise<void> {
  const alerts = await tx.select({ surveyId: surveys.id, cohortId: surveyCohorts.id, cohort: surveyCohorts.name, description: surveyCohorts.description, survey: surveys.name, channel: surveyResponses.channel, test: surveyResponses.isTest, repeat: sql<boolean>`${surveyResponses.repeatOf} is not null` })
    .from(surveyCohorts)
    .innerJoin(surveys, and(eq(surveys.businessId, surveyCohorts.businessId), eq(surveys.id, surveyCohorts.surveyId)))
    .innerJoin(surveyResponses, and(eq(surveyResponses.businessId, surveyCohorts.businessId), eq(surveyResponses.surveyId, surveyCohorts.surveyId)))
    .where(and(eq(surveyCohorts.businessId, input.businessId), eq(surveyResponses.id, input.responseId), eq(surveyCohorts.alert, "team"), inArray(surveyCohorts.id, input.joined)))
    .orderBy(asc(surveyCohorts.createdAt), asc(surveyCohorts.id));
  for (const alert of alerts) {
    await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: KIND, eventKey: surveyCohortAlertKey({ surveyId: alert.surveyId, cohortId: alert.cohortId, responseId: input.responseId }), ...surveyCohortAlertText(alert) });
  }
}
