import { and, asc, eq, gt, inArray, lt, ne, or, sql } from "drizzle-orm";

import { auditLogs, businesses, enqueueOutbox, surveyAnswers, surveyCohorts, surveyResponseCohorts, surveyResponses, surveyVersions, surveys, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import {
  isUuid,
  keepSurveyCohortRule,
  readSurveyCohortKeptRule,
  readSurveyDefinition,
  sortIntoSurveyCohort,
  surveyCohortRuleFits,
  surveyListedQuestions,
  validateSurveyCohortRule,
  MAX_COHORTS_PER_SURVEY,
  type SurveyAnswerState,
  type SurveyCohortAlert,
  type SurveyCohortKeptRule,
  type SurveyCohortRule,
  type SurveyQuestion,
} from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { failure } from "../requestHelpers";
import type { SurveyResponseStatus } from "./surveyAnswers";
import { queueSurveyCohortAlertsInTransaction } from "./surveyCohortAlerts";
import type { SurveyCohortInput, SurveyCohortPatch } from "./surveyCohortInput";
import { surveyDayAt } from "./surveyResponses";

// A survey's cohorts (migration 0164, docs/features/surveys.md): groups of its
// responses that a rule defines, such as "0 to 6 on the recommend question".
//
// Membership is stored, one row for a response in a cohort, and only the
// shared package decides it (surveys/cohorts.ts): no query repeats a rule's
// comparisons. A response is sorted once it is over, by the write that
// settles it (sortSurveyResponseInTransaction), so only a new response is
// ever news: that write also queues the team's alert for each cohort it
// joins that asks for one (surveyCohortAlerts.ts). When a cohort is added or
// its rule changes, a job sorts the survey's earlier responses a page at a
// time (survey.sortCohorts, sortSurveyCohortsPageInTransaction) and tells
// nobody, and the cohort says it is still being sorted until that is done.
//
// Three writers meet here, and each waits for the one it could mislead:
//   - A change to a survey's cohorts holds the survey's cohorts
//     (lockCohorts), and so does each page of the job, so neither works from
//     the other's half-done state.
//   - The write that settles a response holds its response's row, and reads
//     the cohorts with a lock a rule's change waits for. So that write ends
//     before the rule changes, and the job that follows sorts the response
//     again, or it starts after and reads the new rule.
//   - A page of the job holds its responses' rows, so it and a response's
//     own settling take turns and never undo each other.
// Callers authorize: reading is for anyone on the team, every change for
// owners and admins.

/** A cohort as its survey's results page shows it. */
export type SurveyCohort = {
  id: string;
  name: string;
  /** A line on what the cohort is for; empty when it has none. */
  description: string;
  rule: SurveyCohortRule;
  alert: SurveyCohortAlert;
  /**
   * Whether the rule still fits the survey's questions as its results list
   * them. One that doesn't keeps sorting by the questions it was written
   * for, until its owner saves it again.
   */
  fits: boolean;
  /** Whether the survey's earlier responses are still being sorted by the rule as it is now. */
  sorting: boolean;
  createdAt: Date;
  updatedAt: Date;
};

/** A survey's cohorts, in the order they were added, and what a rule may name. */
export type SurveyCohortList = {
  cohorts: SurveyCohort[];
  /** The survey's questions as its results list them. Empty until it is first published. */
  questions: SurveyQuestion[];
};

/** How many of a survey's responses one page of the job sorts. */
export const SURVEY_COHORT_SORT_PAGE = 500;

/** The job that sorts a survey's earlier responses. */
const SORT_TOPIC = "survey.sortCohorts";
/** As long as the column that keeps it (migration 0164). */
const REASON_MAX_LENGTH = 500;
/** Rows one statement writes, well under what a statement's parameters allow. */
const WRITE_BATCH = 1_000;

const surveyNotFound = () => failure("Survey not found.", 404, "survey_not_found");
const cohortNotFound = () => failure("Cohort not found.", 404, "cohort_not_found");

/** Holds a survey's cohorts until the transaction ends, so two changes, or a change and a page of the sorting job, take turns. */
async function lockCohorts(tx: DatabaseTransaction, surveyId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`survey-cohorts:${surveyId}`}, 0))`);
}

const cohortColumns = {
  id: surveyCohorts.id,
  name: surveyCohorts.name,
  description: surveyCohorts.description,
  rule: surveyCohorts.rule,
  alert: surveyCohorts.alert,
  revision: surveyCohorts.revision,
  appliedRevision: surveyCohorts.appliedRevision,
  createdAt: surveyCohorts.createdAt,
  updatedAt: surveyCohorts.updatedAt,
};

type CohortRow = { id: string; name: string; description: string; rule: unknown; alert: SurveyCohortAlert; revision: number; appliedRevision: number; createdAt: Date; updatedAt: Date };

function cohortOf(row: CohortRow, questions: readonly SurveyQuestion[]): SurveyCohort {
  const kept = readSurveyCohortKeptRule(row.rule);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    rule: { match: kept.match, conditions: kept.conditions },
    alert: row.alert,
    fits: surveyCohortRuleFits(kept, { questions }),
    sorting: row.appliedRevision < row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * A survey's questions as its results list them, which are the ones a rule
 * may name: the current version's, then the ones only earlier versions
 * asked. Null for a survey the business doesn't have, and empty for one that
 * was never published.
 */
async function readListedQuestions(tx: DatabaseTransaction, input: { businessId: string; surveyId: string }): Promise<SurveyQuestion[] | null> {
  if (!isUuid(input.surveyId)) return null;
  const [survey] = await tx.select({ currentVersionId: surveys.currentVersionId }).from(surveys).where(and(eq(surveys.businessId, input.businessId), eq(surveys.id, input.surveyId))).limit(1);
  if (!survey) return null;
  const versions = await tx.select({ id: surveyVersions.id, version: surveyVersions.version, definition: surveyVersions.definition }).from(surveyVersions)
    .where(and(eq(surveyVersions.businessId, input.businessId), eq(surveyVersions.surveyId, input.surveyId)));
  const { listed } = surveyListedQuestions(versions.map((row) => ({ id: row.id, version: row.version, definition: readSurveyDefinition(row.definition) })), survey.currentVersionId);
  return [...listed.values()];
}

const cohortsOf = (businessId: string, surveyId: string) => and(eq(surveyCohorts.businessId, businessId), eq(surveyCohorts.surveyId, surveyId));

/** A survey's cohorts and the questions a rule may name. Null for a survey the business doesn't have. */
export async function listSurveyCohortsInTransaction(tx: DatabaseTransaction, input: { businessId: string; surveyId: string }): Promise<SurveyCohortList | null> {
  const questions = await readListedQuestions(tx, input);
  if (!questions) return null;
  const rows = await tx.select(cohortColumns).from(surveyCohorts).where(cohortsOf(input.businessId, input.surveyId)).orderBy(asc(surveyCohorts.createdAt), asc(surveyCohorts.id));
  return { cohorts: rows.map((row) => cohortOf(row, questions)), questions };
}

/** The questions a rule of this survey may name. A 404 error for a survey the business doesn't have, a 409 error for one that was never published and so has no question to name. */
async function requireQuestions(tx: DatabaseTransaction, input: { businessId: string; surveyId: string }): Promise<SurveyQuestion[]> {
  const questions = await readListedQuestions(tx, input);
  if (!questions) throw surveyNotFound();
  if (!questions.length) throw failure("Publish the survey before giving it cohorts.", 409, "survey_not_published");
  return questions;
}

/** The rule as it is kept, with the type of each question it names. A 422 error for one that doesn't fit the survey's questions. */
function keptRule(rule: SurveyCohortRule, questions: readonly SurveyQuestion[]): SurveyCohortKeptRule {
  if (validateSurveyCohortRule(rule, { questions }).length) throw failure("The rule doesn't fit the survey's questions. Fix what the editor marks first.", 422, "cohort_rule_invalid");
  return keepSurveyCohortRule(rule, new Map(questions.map((question) => [question.key, question])));
}

/** A 409 error when another cohort of the survey has this name, whatever the capitals. Call it holding lockCohorts. */
async function requireFreeName(tx: DatabaseTransaction, input: { businessId: string; surveyId: string; name: string; exceptCohortId?: string | undefined }): Promise<void> {
  const [taken] = await tx.select({ id: surveyCohorts.id }).from(surveyCohorts)
    .where(and(cohortsOf(input.businessId, input.surveyId), sql`lower(${surveyCohorts.name}) = lower(${input.name})`, input.exceptCohortId ? ne(surveyCohorts.id, input.exceptCohortId) : undefined))
    .limit(1);
  if (taken) throw failure("Another cohort of this survey has that name.", 409, "cohort_name_taken");
}

async function writeAudit(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string | null; eventType: string; cohortId: string; payload: Record<string, unknown> }): Promise<void> {
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}), eventType: input.eventType, entityType: "survey_cohort", entityId: input.cohortId, payload: input.payload });
}

/** Where the job is in a survey's responses: the start, to the microsecond as the database keeps it, and the id of the last one sorted. */
export type SurveyCohortSortCursor = { at: string; id: string };

/** What a page of the job after the first is given, so it goes on with the same cohorts from where the page before it stopped. */
export type SurveyCohortSortStep = {
  /** The revision each cohort had when the job started. One changed since is left to the job that change queued. */
  revisions: Record<string, number>;
  after: SurveyCohortSortCursor;
};

/** Queues the job that sorts a survey's earlier responses by a cohort's new rule: once for a revision of a cohort. */
async function queueSortInTransaction(tx: DatabaseTransaction, input: { businessId: string; surveyId: string; cohortId: string; revision: number }): Promise<void> {
  const chain = `survey-cohort:${input.cohortId}:sort:${input.revision}`;
  await enqueueOutbox(tx, { topic: SORT_TOPIC, businessId: input.businessId, aggregateType: "survey", aggregateId: input.surveyId, dedupeKey: chain, payload: { surveyId: input.surveyId, chain } });
}

/**
 * Adds a cohort to a published survey, and queues the sorting of the
 * responses the survey already has. A 409 error once the survey has the most
 * cohorts it may, or for a name another of its cohorts has; a 422 error for a
 * rule that doesn't fit the survey's questions.
 */
export async function createSurveyCohortInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string; cohort: SurveyCohortInput },
): Promise<SurveyCohort> {
  const { businessId, surveyId, cohort } = input;
  if (!isUuid(surveyId)) throw surveyNotFound();
  await lockCohorts(tx, surveyId);
  const questions = await requireQuestions(tx, input);
  const [counted] = await tx.select({ total: sql<number>`count(*)::int` }).from(surveyCohorts).where(cohortsOf(businessId, surveyId));
  if ((counted?.total ?? 0) >= MAX_COHORTS_PER_SURVEY) throw failure(`A survey can have up to ${MAX_COHORTS_PER_SURVEY} cohorts. Remove one to add another.`, 409, "cohort_limit");
  await requireFreeName(tx, { businessId, surveyId, name: cohort.name });
  const rule = keptRule(cohort.rule, questions);
  const [created] = await tx.insert(surveyCohorts).values({ businessId, surveyId, name: cohort.name, description: cohort.description, rule, alert: cohort.alert }).returning(cohortColumns);
  if (!created) throw new Error("Survey cohort could not be created.");
  await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "survey.cohort_created", cohortId: created.id, payload: { surveyId, name: created.name, alert: created.alert } });
  await queueSortInTransaction(tx, { businessId, surveyId, cohortId: created.id, revision: created.revision });
  return cohortOf(created, questions);
}

/**
 * Changes a cohort's name, description, rule or alert. A new rule is the
 * cohort's next revision, and the survey's earlier responses are sorted by
 * it again. Saving the rule a cohort already has changes nothing, unless a
 * question it names has changed its type since: then the rule is kept for
 * the questions as they are now. Turning the alert on tells the team of
 * responses that join from then on, never of the ones already in.
 */
export async function updateSurveyCohortInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string; cohortId: string; patch: SurveyCohortPatch },
): Promise<SurveyCohort> {
  const { businessId, surveyId, cohortId, patch } = input;
  if (!isUuid(surveyId)) throw surveyNotFound();
  if (!isUuid(cohortId)) throw cohortNotFound();
  await lockCohorts(tx, surveyId);
  const questions = await requireQuestions(tx, input);
  const own = and(cohortsOf(businessId, surveyId), eq(surveyCohorts.id, cohortId));
  const [current] = await tx.select(cohortColumns).from(surveyCohorts).where(own).limit(1);
  if (!current) throw cohortNotFound();
  const settings: { name?: string; description?: string; alert?: SurveyCohortAlert } = {
    ...(patch.name !== undefined && patch.name !== current.name ? { name: patch.name } : {}),
    ...(patch.description !== undefined && patch.description !== current.description ? { description: patch.description } : {}),
    ...(patch.alert !== undefined && patch.alert !== current.alert ? { alert: patch.alert } : {}),
  };
  if (settings.name !== undefined) await requireFreeName(tx, { businessId, surveyId, name: settings.name, exceptCohortId: current.id });
  const kept = patch.rule ? keptRule(patch.rule, questions) : undefined;
  // Both were built by the shared readers, in the same order, so a difference is a real one.
  const rule = kept && JSON.stringify(kept) !== JSON.stringify(readSurveyCohortKeptRule(current.rule)) ? kept : undefined;
  if (!Object.keys(settings).length && !rule) return cohortOf(current, questions);
  // This waits for any response that is being settled by the rule as it was (sortSurveyResponseInTransaction).
  const [updated] = await tx.update(surveyCohorts).set({ ...settings, ...(rule ? { rule, revision: current.revision + 1 } : {}), updatedAt: new Date() }).where(own).returning(cohortColumns);
  if (!updated) throw cohortNotFound();
  await writeAudit(tx, {
    businessId,
    actorUserId: input.actorUserId,
    eventType: "survey.cohort_updated",
    cohortId: current.id,
    payload: {
      surveyId,
      ...Object.fromEntries(Object.entries(settings).map(([field, value]) => [field, { from: current[field as "name" | "description" | "alert"], to: value }])),
      ...(rule ? { revision: updated.revision } : {}),
    },
  });
  if (rule) await queueSortInTransaction(tx, { businessId, surveyId, cohortId: current.id, revision: updated.revision });
  return cohortOf(updated, questions);
}

/** Removes a cohort, and with it the record of which responses were in it. The responses stay. */
export async function deleteSurveyCohortInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string; cohortId: string },
): Promise<void> {
  const { businessId, surveyId, cohortId } = input;
  if (!isUuid(surveyId)) throw surveyNotFound();
  if (!isUuid(cohortId)) throw cohortNotFound();
  await lockCohorts(tx, surveyId);
  const [removed] = await tx.delete(surveyCohorts).where(and(cohortsOf(businessId, surveyId), eq(surveyCohorts.id, cohortId))).returning({ id: surveyCohorts.id, name: surveyCohorts.name });
  if (!removed) {
    const [survey] = await tx.select({ id: surveys.id }).from(surveys).where(and(eq(surveys.businessId, businessId), eq(surveys.id, surveyId))).limit(1);
    throw survey ? cohortNotFound() : surveyNotFound();
  }
  await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "survey.cohort_deleted", cohortId: removed.id, payload: { surveyId, name: removed.name } });
}

type CohortToSort = { id: string; rule: SurveyCohortKeptRule; revision: number };
type ResponseToSort = { id: string; surveyVersionId: string; status: SurveyResponseStatus; startedAt: Date };

/** A response that a sorting put in a cohort it wasn't in. */
export type SurveyCohortJoin = { responseId: string; cohortId: string; reason: string };

const placeOf = (row: { responseId: string; cohortId: string }) => `${row.responseId}:${row.cohortId}`;

/**
 * Makes these responses' places in these cohorts what their answers say, and
 * returns the places it added. A response that is over is in a cohort when
 * its answers meet the rule, read against the questions of the version it
 * was asked (sortIntoSurveyCohort), with days counted from the day it
 * started at the business. One still under way is in none: its answers can
 * still change. Places in other cohorts are left alone.
 */
async function sortResponses(tx: DatabaseTransaction, input: { businessId: string; zone: string | null | undefined; responses: readonly ResponseToSort[]; cohorts: readonly CohortToSort[] }): Promise<SurveyCohortJoin[]> {
  const { businessId } = input;
  const responseIds = input.responses.map((response) => response.id);
  const cohortIds = input.cohorts.map((cohort) => cohort.id);
  if (!responseIds.length || !cohortIds.length) return [];
  const held = await tx.select({ responseId: surveyResponseCohorts.responseId, cohortId: surveyResponseCohorts.cohortId, reason: surveyResponseCohorts.reason, revision: surveyResponseCohorts.revision }).from(surveyResponseCohorts)
    .where(and(eq(surveyResponseCohorts.businessId, businessId), inArray(surveyResponseCohorts.responseId, responseIds), inArray(surveyResponseCohorts.cohortId, cohortIds)));
  const wanted = new Map<string, SurveyCohortJoin & { revision: number }>();
  const over = input.responses.filter((response) => response.status !== "started");
  if (over.length) {
    const versions = await tx.select({ id: surveyVersions.id, definition: surveyVersions.definition }).from(surveyVersions)
      .where(and(eq(surveyVersions.businessId, businessId), inArray(surveyVersions.id, [...new Set(over.map((response) => response.surveyVersionId))])));
    const asked = new Map(versions.map((version) => [version.id, new Map(readSurveyDefinition(version.definition).questions.map((question) => [question.key, question]))]));
    const rows = await tx.select({ responseId: surveyAnswers.responseId, key: surveyAnswers.questionKey, status: surveyAnswers.status, value: surveyAnswers.value }).from(surveyAnswers)
      .where(and(eq(surveyAnswers.businessId, businessId), inArray(surveyAnswers.responseId, over.map((response) => response.id))));
    const answers = new Map<string, Record<string, SurveyAnswerState>>();
    for (const row of rows) {
      const of = answers.get(row.responseId) ?? {};
      of[row.key] = row.status === "answered" && row.value !== null ? { status: row.status, value: row.value } : { status: row.status };
      answers.set(row.responseId, of);
    }
    for (const response of over) {
      // A response names a version of its own survey (survey_responses_version_fk), so its questions are there to read.
      const questions = asked.get(response.surveyVersionId);
      if (!questions) continue;
      const read = { answers: answers.get(response.id) ?? {}, asked: questions };
      const context = { today: surveyDayAt(response.startedAt, input.zone) };
      for (const cohort of input.cohorts) {
        const { member, reason } = sortIntoSurveyCohort(cohort.rule, read, context);
        if (member) wanted.set(`${response.id}:${cohort.id}`, { responseId: response.id, cohortId: cohort.id, reason: reason.slice(0, REASON_MAX_LENGTH), revision: cohort.revision });
      }
    }
  }
  const before = new Map(held.map((row) => [placeOf(row), row]));
  const joined = [...wanted.values()].filter((row) => !before.has(placeOf(row)));
  const changed = [...wanted.values()].filter((row) => {
    const was = before.get(placeOf(row));
    return was !== undefined && (was.reason !== row.reason || was.revision !== row.revision);
  });
  const left = held.filter((row) => !wanted.has(placeOf(row)));
  const writes = [...joined, ...changed].sort((a, b) => placeOf(a).localeCompare(placeOf(b)));
  for (let start = 0; start < writes.length; start += WRITE_BATCH) {
    await tx.insert(surveyResponseCohorts)
      .values(writes.slice(start, start + WRITE_BATCH).map((row) => ({ businessId, responseId: row.responseId, cohortId: row.cohortId, reason: row.reason, revision: row.revision })))
      // A place another writer made a moment ago is made this one's: both read the same rule.
      .onConflictDoUpdate({ target: [surveyResponseCohorts.responseId, surveyResponseCohorts.cohortId], set: { reason: sql`excluded.reason`, revision: sql`excluded.revision` } });
  }
  for (const cohortId of new Set(left.map((row) => row.cohortId))) {
    await tx.delete(surveyResponseCohorts).where(and(
      eq(surveyResponseCohorts.businessId, businessId),
      eq(surveyResponseCohorts.cohortId, cohortId),
      inArray(surveyResponseCohorts.responseId, left.filter((row) => row.cohortId === cohortId).map((row) => row.responseId)),
    ));
  }
  return joined.map(({ responseId, cohortId, reason }) => ({ responseId, cohortId, reason }));
}

/**
 * Sorts one response into its survey's cohorts, for the write that settles
 * it or changes its answers afterwards: in the cohorts its answers meet once
 * it is over, and in none while it is under way again, as a chat's response
 * is when its visitor goes on. Returns the cohorts it joined, and queues the
 * team's alert for each of them that asks for one (surveyCohortAlerts.ts).
 * Call it holding the response's row, as those writes do. A survey without
 * cohorts costs one look in an index.
 *
 * The cohorts are read with a lock that a change of a rule waits for, so
 * this response is never sorted by a rule that has been replaced without the
 * job that follows the change seeing it.
 */
export async function sortSurveyResponseInTransaction(tx: DatabaseTransaction, input: { businessId: string; responseId: string }): Promise<SurveyCohortJoin[]> {
  if (!isUuid(input.responseId)) return [];
  const cohorts = await tx.select({ id: surveyCohorts.id, rule: surveyCohorts.rule, revision: surveyCohorts.revision }).from(surveyCohorts)
    .innerJoin(surveyResponses, and(eq(surveyResponses.businessId, surveyCohorts.businessId), eq(surveyResponses.surveyId, surveyCohorts.surveyId)))
    .where(and(eq(surveyCohorts.businessId, input.businessId), eq(surveyResponses.id, input.responseId)))
    .orderBy(asc(surveyCohorts.id))
    .for("share", { of: surveyCohorts });
  if (!cohorts.length) return [];
  const [response] = await tx.select({ id: surveyResponses.id, surveyVersionId: surveyResponses.surveyVersionId, status: surveyResponses.status, startedAt: surveyResponses.startedAt, zone: businesses.timezone }).from(surveyResponses)
    .innerJoin(businesses, eq(businesses.id, surveyResponses.businessId))
    .where(and(eq(surveyResponses.businessId, input.businessId), eq(surveyResponses.id, input.responseId))).limit(1);
  if (!response) return [];
  const joins = await sortResponses(tx, { businessId: input.businessId, zone: response.zone, responses: [response], cohorts: cohorts.map((cohort) => ({ id: cohort.id, rule: readSurveyCohortKeptRule(cohort.rule), revision: cohort.revision })) });
  await queueSurveyCohortAlertsInTransaction(tx, { businessId: input.businessId, responseId: response.id, joins });
  return joins;
}

/** What a page of the sorting job did. */
export type SurveyCohortSortPage = {
  /** Cohorts the page sorted by: the ones whose rule was still to apply. */
  cohorts: number;
  /** Responses the page looked at. */
  responses: number;
  /** Places it added. */
  joined: number;
  /** Whether the survey's responses are all sorted. False when the page queued the next one. */
  done: boolean;
};

const microseconds = sql<string>`to_char(${surveyResponses.startedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const CURSOR_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** What a job's payload says of the page to sort. */
export type SurveyCohortSortJob = {
  surveyId: string;
  /** What names the job's run, which each of its pages builds its own key from. */
  chain: string;
  /** Where a page after the first goes on. */
  step?: SurveyCohortSortStep | undefined;
};

/** The page a job's payload asks for, or undefined for a payload that can't be read: one that names no survey, or a later page whose step is damaged. */
export function readSurveyCohortSortJob(payload: Record<string, unknown>): SurveyCohortSortJob | undefined {
  const { surveyId, chain, revisions, after } = payload;
  if (!isUuid(surveyId) || typeof chain !== "string" || !chain || chain.length > 120) return undefined;
  if (revisions === undefined && after === undefined) return { surveyId, chain };
  if (typeof revisions !== "object" || revisions === null || Array.isArray(revisions)) return undefined;
  if (typeof after !== "object" || after === null || Array.isArray(after)) return undefined;
  const cursor = after as Record<string, unknown>;
  if (typeof cursor.at !== "string" || !CURSOR_AT.test(cursor.at) || !isUuid(cursor.id)) return undefined;
  const entries = Object.entries(revisions as Record<string, unknown>);
  if (!entries.length || !entries.every(([cohortId, revision]) => isUuid(cohortId) && typeof revision === "number" && Number.isInteger(revision) && revision >= 1)) return undefined;
  return { surveyId, chain, step: { revisions: Object.fromEntries(entries) as Record<string, number>, after: { at: cursor.at, id: cursor.id } } };
}

/**
 * One page of the job that sorts a survey's earlier responses by the rules
 * that changed: the cohorts whose rule is still to apply, over the next
 * SURVEY_COHORT_SORT_PAGE responses in the order they started. A full page
 * queues the next; the last one marks each cohort's rule as applied, so the
 * cohort no longer says it is being sorted.
 *
 * A job's first page takes every cohort of the survey whose rule is still to
 * apply; its later pages keep to those, at the revisions they had. A cohort
 * changed since is left out: that change queued a job of its own, which
 * starts from the survey's first response. Nothing here tells anyone of a
 * response that joins: only a new response is news.
 */
export async function sortSurveyCohortsPageInTransaction(
  tx: DatabaseTransaction,
  input: SurveyCohortSortJob & { businessId: string; pageSize?: number | undefined },
): Promise<SurveyCohortSortPage> {
  const { businessId, surveyId, step } = input;
  const nothing = { cohorts: 0, responses: 0, joined: 0, done: true };
  if (!isUuid(surveyId)) return nothing;
  const pageSize = input.pageSize ?? SURVEY_COHORT_SORT_PAGE;
  await lockCohorts(tx, surveyId);
  const pending = (await tx.select({ id: surveyCohorts.id, rule: surveyCohorts.rule, revision: surveyCohorts.revision }).from(surveyCohorts)
    .where(and(cohortsOf(businessId, surveyId), lt(surveyCohorts.appliedRevision, surveyCohorts.revision))).orderBy(asc(surveyCohorts.id)))
    .filter((cohort) => !step || step.revisions[cohort.id] === cohort.revision);
  if (!pending.length) return nothing;
  // The rows are held, so a response being settled this moment is read once that is done, as it then stands.
  const page = await tx.select({ id: surveyResponses.id, surveyVersionId: surveyResponses.surveyVersionId, status: surveyResponses.status, startedAt: surveyResponses.startedAt, at: microseconds }).from(surveyResponses)
    .where(and(
      eq(surveyResponses.businessId, businessId),
      eq(surveyResponses.surveyId, surveyId),
      step ? or(gt(surveyResponses.startedAt, sql`${step.after.at}::timestamptz`), and(eq(surveyResponses.startedAt, sql`${step.after.at}::timestamptz`), gt(surveyResponses.id, step.after.id))) : undefined,
    ))
    .orderBy(asc(surveyResponses.startedAt), asc(surveyResponses.id))
    .limit(pageSize)
    .for("share");
  const [business] = await tx.select({ zone: businesses.timezone }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  const joined = await sortResponses(tx, { businessId, zone: business?.zone, responses: page, cohorts: pending.map((cohort) => ({ id: cohort.id, rule: readSurveyCohortKeptRule(cohort.rule), revision: cohort.revision })) });
  const last = page.at(-1);
  if (page.length >= pageSize && last) {
    const next: SurveyCohortSortStep = { revisions: Object.fromEntries(pending.map((cohort) => [cohort.id, cohort.revision])), after: { at: last.at, id: last.id } };
    await enqueueOutbox(tx, { topic: SORT_TOPIC, businessId, aggregateType: "survey", aggregateId: surveyId, dedupeKey: `${input.chain}:${last.id}`, payload: { surveyId, chain: input.chain, ...next } });
    return { cohorts: pending.length, responses: page.length, joined: joined.length, done: false };
  }
  for (const cohort of pending) {
    // Every response that is over was sorted by this revision, so a place an earlier one left has no response to it.
    await tx.delete(surveyResponseCohorts).where(and(eq(surveyResponseCohorts.businessId, businessId), eq(surveyResponseCohorts.cohortId, cohort.id), lt(surveyResponseCohorts.revision, cohort.revision)));
    await tx.update(surveyCohorts).set({ appliedRevision: cohort.revision }).where(and(cohortsOf(businessId, surveyId), eq(surveyCohorts.id, cohort.id), eq(surveyCohorts.revision, cohort.revision)));
  }
  return { cohorts: pending.length, responses: page.length, joined: joined.length, done: true };
}

/** Sorts a page of a survey's earlier responses as the worker. See sortSurveyCohortsPageInTransaction. */
export async function sortSurveyCohortsPage(context: DomainContext, input: SurveyCohortSortJob & { businessId: string }): Promise<SurveyCohortSortPage> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await sortSurveyCohortsPageInTransaction(tx, input));
}
