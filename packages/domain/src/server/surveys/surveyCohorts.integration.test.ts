import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  billingAccounts,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  outboxMessages,
  rlsContextStatement,
  surveyAnswers,
  surveyCohorts,
  surveyResponseCohorts,
  surveyResponses,
  surveyVersions,
  users,
  widgetVisitors,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { MAX_COHORTS_PER_SURVEY, SURVEY_DEFINITION_FORMAT, type SurveyAnswerStatus, type SurveyAnswerValue, type SurveyCohortRule, type SurveyDefinition } from "@lobbystack/shared";

import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { finishChatSurveyResponse, openChatSurveyResponse, saveChatSurveyAnswers, type SurveyResponseStatus } from "./surveyAnswers";
import {
  createSurveyCohortInTransaction,
  deleteSurveyCohortInTransaction,
  listSurveyCohortsInTransaction,
  readSurveyCohortSortJob,
  sortSurveyCohortsPageInTransaction,
  updateSurveyCohortInTransaction,
  type SurveyCohortSortPage,
} from "./surveyCohorts";
import { saveCallSurveyFill } from "./surveyFill";
import { startSurveyResponse } from "./surveyResponses";
import { createSurveyInTransaction, publishSurveyInTransaction, updateSurveyInTransaction } from "./surveys";

/** Each contact gets the next number: two random ones in one business could match, which `contacts_business_phone_unique` refuses. */
let phonesMade = 0;
const nextPhone = () => `+1604555${String(++phonesMade).padStart(4, "0")}`;

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey cohort integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

async function as(tx: DatabaseTransaction, role: "lobbystack_app" | "lobbystack_worker" | null) {
  await tx.execute(sql`reset role`);
  if (role) await tx.execute(sql.raw(`set local role ${role}`));
}

/**
 * A Pro business with its owner and a receptionist for its visit survey. It
 * is in Regina, which is six hours behind UTC all year and has been for
 * decades, so these tests read the same whatever time zone data the database
 * was built with.
 */
async function seedBusiness(tx: DatabaseTransaction, name: string) {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name, timezone: "America/Regina", businessType: "restaurant", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const business = { context, userId, businessId };
  const visits = await owner(tx, business, (actor) => createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: `visits-${userId.slice(0, 8)}` } }));
  return { ...business, visitsId: visits.id };
}

type Business = { context: { db: Database }; userId: string; businessId: string };

/** Runs a dashboard step as the business's owner, under its row level security, then hands the connection back to the migrator. */
async function owner<T>(tx: DatabaseTransaction, business: Business, run: (actor: { businessId: string; actorUserId: string }) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: business.userId, businessId: business.businessId, actorType: "operator" }));
  try {
    return await run({ businessId: business.businessId, actorUserId: business.userId });
  } finally {
    await as(tx, null);
  }
}

/** A dashboard step the owner is refused: the error it ends in, with the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, business: Business, run: (inner: DatabaseTransaction, actor: { businessId: string; actorUserId: string }) => Promise<unknown>): Promise<unknown> {
  return await owner(tx, business, (actor) => tx.transaction(async (inner) => { await run(inner, actor); }).then(() => null, (error: unknown) => error));
}

/** Runs a step as the worker under the business's row level security: what settles a response and sorts earlier ones runs as. */
async function worker<T>(tx: DatabaseTransaction, business: Business, run: () => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_worker");
  await tx.execute(rlsContextStatement({ businessId: business.businessId, actorType: "worker" }));
  try {
    return await run();
  } finally {
    await as(tx, null);
  }
}

const base = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the café's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 2,
} satisfies Omit<SurveyDefinition, "questions">;

/** The survey as first published: a score, a question only a low score brings, how many came, and when they will be back. */
function firstVersion(): SurveyDefinition {
  return {
    ...base,
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true },
      { key: "waited", label: "Waited long", ask: "Did you have to wait long?", type: "yes_no", required: false, onlyIf: { question: "recommend", operator: "at_most", value: 6 } },
      { key: "party", label: "Party", ask: "How many people were in your group?", type: "number", required: false, min: 1, max: 30 },
      { key: "next_visit", label: "Next visit", ask: "When do you think you'll visit again?", type: "date", required: false },
    ],
  };
}

/** The survey as published again: "party" is now a 1 to 5 rating of the table, and a question is new. */
function secondVersion(): SurveyDefinition {
  const first = firstVersion();
  return {
    ...base,
    questions: [
      ...first.questions.map((question) => (question.key === "party" ? { key: "party", label: "Table", ask: "How would you rate your table, from 1 to 5?", type: "rating" as const, required: false } : question)),
      { key: "first_visit", label: "First visit", ask: "Was this your first visit?", type: "yes_no", required: false },
    ],
  };
}

/** A survey published once, as version 1. */
async function published(tx: DatabaseTransaction, business: Business, name = "Visit feedback") {
  const survey = await owner(tx, business, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name, draft: firstVersion() } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
  });
  return { surveyId: survey.id, v1: survey.currentVersion!.id, draftRevision: survey.draftRevision };
}

/** Publishes the survey again with these questions, and returns the new version's id. */
async function publishAgain(tx: DatabaseTransaction, business: Business, surveyId: string, definition: SurveyDefinition): Promise<string> {
  const survey = await owner(tx, business, async (actor) => {
    const [current] = await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.surveyId, surveyId)).limit(1);
    expect(current).toBeDefined();
    const before = await updateSurveyInTransaction(tx, { ...actor, surveyId, patch: { name: `Visit feedback ${randomUUID().slice(0, 6)}` } });
    const edited = await updateSurveyInTransaction(tx, { ...actor, surveyId, patch: { draft: { definition, revision: before.draftRevision } } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId, draftRevision: edited.draftRevision });
  });
  return survey.currentVersion!.id;
}

type Answer = [key: string, status: SurveyAnswerStatus, value?: SurveyAnswerValue | undefined];

/** Writes a response and its answers as they would stand once the conversation is settled, without sorting it: an earlier response. */
async function respond(tx: DatabaseTransaction, input: { businessId: string; surveyId: string; versionId: string; at: string; status?: SurveyResponseStatus; answers?: Answer[] }): Promise<string> {
  const startedAt = new Date(input.at);
  const status = input.status ?? "completed";
  const [response] = await tx.insert(surveyResponses).values({ businessId: input.businessId, surveyId: input.surveyId, surveyVersionId: input.versionId, channel: "voice", status, startedAt, endedAt: status === "started" ? null : new Date(startedAt.getTime() + 120_000) }).returning({ id: surveyResponses.id });
  const answers = input.answers ?? [];
  if (answers.length) {
    await tx.insert(surveyAnswers).values(answers.map(([questionKey, answerStatus, value]) => ({ businessId: input.businessId, responseId: response!.id, questionKey, status: answerStatus, value: answerStatus === "answered" ? value ?? null : null, source: "voice" as const })));
  }
  return response!.id;
}

const detractors: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };
const promoters: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_least", value: 9 }] };

async function addCohort(tx: DatabaseTransaction, business: Business, surveyId: string, name: string, rule: SurveyCohortRule) {
  return await owner(tx, business, (actor) => createSurveyCohortInTransaction(tx, { ...actor, surveyId, cohort: { name, description: "", rule, alert: "none" } }));
}

const byName = <T extends { name: string }>(cohorts: readonly T[] | undefined): T[] => [...(cohorts ?? [])].sort((a, b) => a.name.localeCompare(b.name));

/** The key the job for a cohort's revision is queued under, which its later pages add the last response they sorted to. */
const chainOf = (cohort: { id: string }, revision = 1) => `survey-cohort:${cohort.id}:sort:${revision}`;

/**
 * The sorting jobs queued for a survey: what each one's payload says, by the
 * key it was queued under. One transaction stamps them all with the same
 * time, so only the keys tell them apart.
 */
async function sortJobs(tx: DatabaseTransaction, business: Business, surveyId: string): Promise<Map<string, Record<string, unknown>>> {
  const rows = await tx.select({ key: outboxMessages.dedupeKey, payload: outboxMessages.payload }).from(outboxMessages)
    .where(and(eq(outboxMessages.businessId, business.businessId), eq(outboxMessages.topic, "survey.sortCohorts"), eq(outboxMessages.aggregateType, "survey"), eq(outboxMessages.aggregateId, surveyId)));
  return new Map(rows.map((row) => [row.key, row.payload as Record<string, unknown>]));
}

/** Runs a sorting job's page as the worker, two responses to a page. */
async function sortPage(tx: DatabaseTransaction, business: Business, payload: Record<string, unknown>): Promise<SurveyCohortSortPage> {
  const job = readSurveyCohortSortJob(payload);
  expect(job).toBeDefined();
  return await worker(tx, business, () => sortSurveyCohortsPageInTransaction(tx, { businessId: business.businessId, ...job!, pageSize: 2 }));
}

/** Runs the job queued under a key to its end, page after page, and returns what each page did. */
async function sortAll(tx: DatabaseTransaction, business: Business, surveyId: string, key: string): Promise<SurveyCohortSortPage[]> {
  const pages: SurveyCohortSortPage[] = [];
  let next: string | undefined = key;
  while (next) {
    const before = await sortJobs(tx, business, surveyId);
    const payload = before.get(next);
    expect(payload, `no sorting job is queued under ${next}`).toBeDefined();
    const page = await sortPage(tx, business, payload!);
    pages.push(page);
    const queued = [...(await sortJobs(tx, business, surveyId)).keys()].filter((entry) => !before.has(entry));
    // A full page queues exactly one more, and the last page none.
    expect(queued).toHaveLength(page.done ? 0 : 1);
    next = queued[0];
    expect(pages.length).toBeLessThan(20);
  }
  return pages;
}

/** A spoken answer as a reading of a call hands it over. */
const said = (key: string, value: SurveyAnswerValue, source: "voice" | "keypad" = "voice") => ({ key, status: "answered" as const, value, quote: "", source });

/** Which responses are in which cohort, by cohort, with the reason and the revision that put each there. */
async function places(tx: DatabaseTransaction, business: Business, cohortId: string) {
  const rows = await tx.select({ responseId: surveyResponseCohorts.responseId, reason: surveyResponseCohorts.reason, revision: surveyResponseCohorts.revision }).from(surveyResponseCohorts)
    .where(and(eq(surveyResponseCohorts.businessId, business.businessId), eq(surveyResponseCohorts.cohortId, cohortId)));
  return new Map(rows.map((row) => [row.responseId, { reason: row.reason, revision: row.revision }]));
}

async function audits(tx: DatabaseTransaction, business: Business, eventType: string) {
  return await tx.select({ actorUserId: auditLogs.actorUserId, entityType: auditLogs.entityType, entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs)
    .where(and(eq(auditLogs.businessId, business.businessId), eq(auditLogs.eventType, eventType)));
}

describe.skipIf(!testUrl)("a survey's cohorts, against PostgreSQL under RLS", () => {
  it("adds a cohort to a published survey, keeps the type of each question its rule names, records who did and queues the sorting", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const { surveyId } = await published(tx, cafe);
      const created = await owner(tx, cafe, (actor) => createSurveyCohortInTransaction(tx, { ...actor, surveyId, cohort: { name: "Detractors", description: "Scores of 0 to 6", rule: detractors, alert: "team" } }));
      expect(created).toMatchObject({ name: "Detractors", description: "Scores of 0 to 6", rule: detractors, alert: "team", fits: true, sorting: true });
      const [row] = await tx.select({ kind: surveyCohorts.kind, rule: surveyCohorts.rule, revision: surveyCohorts.revision, appliedRevision: surveyCohorts.appliedRevision }).from(surveyCohorts).where(eq(surveyCohorts.id, created.id));
      expect(row).toEqual({ kind: "rule", rule: { ...detractors, types: { recommend: "nps" } }, revision: 1, appliedRevision: 0 });
      expect(await audits(tx, cafe, "survey.cohort_created")).toEqual([{ actorUserId: cafe.userId, entityType: "survey_cohort", entityId: created.id, payload: { surveyId, name: "Detractors", alert: "team" } }]);
      expect(await sortJobs(tx, cafe, surveyId)).toEqual(new Map([[chainOf(created), { surveyId, chain: chainOf(created) }]]));

      const second = await addCohort(tx, cafe, surveyId, "Promoters", promoters);
      const list = await owner(tx, cafe, (actor) => listSurveyCohortsInTransaction(tx, { businessId: actor.businessId, surveyId }));
      // Listed in the order they were added, which one transaction can't tell apart: here they are told by name.
      expect(byName(list?.cohorts)).toEqual([created, second]);
      expect(list?.questions.map((question) => [question.key, question.type])).toEqual([["recommend", "nps"], ["waited", "yes_no"], ["party", "number"], ["next_visit", "date"]]);
    });
  });

  it("refuses a cohort its survey can't have", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const bakery = await seedBusiness(tx, "Granville Bakery");
      const { surveyId } = await published(tx, cafe);
      const draft = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Not yet", draft: firstVersion() } }));
      const cohort = { name: "Detractors", description: "", rule: detractors, alert: "none" as const };

      // A survey that was never published has no question a rule could name.
      expect(await refused(tx, cafe, (inner, actor) => createSurveyCohortInTransaction(inner, { ...actor, surveyId: draft.id, cohort }))).toMatchObject({ status: 409, code: "survey_not_published" });
      for (const rule of [
        { match: "all" as const, conditions: [] },
        { match: "all" as const, conditions: [{ question: "price", operator: "answered" as const }] },
        { match: "any" as const, conditions: [{ question: "recommend", operator: "at_most" as const, value: 11 }] },
        { match: "all" as const, conditions: [{ question: "waited", operator: "at_least" as const, value: 1 }] },
      ]) {
        expect(await refused(tx, cafe, (inner, actor) => createSurveyCohortInTransaction(inner, { ...actor, surveyId, cohort: { ...cohort, rule } }))).toMatchObject({ status: 422, code: "cohort_rule_invalid" });
      }
      // Another business's survey, and one that isn't there at all.
      expect(await refused(tx, bakery, (inner, actor) => createSurveyCohortInTransaction(inner, { ...actor, surveyId, cohort }))).toMatchObject({ status: 404, code: "survey_not_found" });
      for (const missing of [randomUUID(), "nonsense"]) {
        expect(await refused(tx, cafe, (inner, actor) => createSurveyCohortInTransaction(inner, { ...actor, surveyId: missing, cohort }))).toMatchObject({ status: 404, code: "survey_not_found" });
      }
      expect(await tx.select({ id: surveyCohorts.id }).from(surveyCohorts).where(eq(surveyCohorts.businessId, cafe.businessId))).toEqual([]);

      await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      expect(await refused(tx, cafe, (inner, actor) => createSurveyCohortInTransaction(inner, { ...actor, surveyId, cohort: { ...cohort, name: "DETRACTORS" } }))).toMatchObject({ status: 409, code: "cohort_name_taken" });
      // The same name is free on another survey.
      const other = await published(tx, cafe, "Events feedback");
      await addCohort(tx, cafe, other.surveyId, "Detractors", detractors);

      for (let index = 2; index <= MAX_COHORTS_PER_SURVEY; index += 1) await addCohort(tx, cafe, surveyId, `Cohort ${index}`, promoters);
      expect(await refused(tx, cafe, (inner, actor) => createSurveyCohortInTransaction(inner, { ...actor, surveyId, cohort: { ...cohort, name: "One too many" } }))).toMatchObject({ status: 409, code: "cohort_limit" });
    });
  });

  it("changes a cohort: a new rule is its next revision and is sorted again, and nothing else is", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const { surveyId } = await published(tx, cafe);
      const cohort = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      await addCohort(tx, cafe, surveyId, "Promoters", promoters);
      const change = (patch: Parameters<typeof updateSurveyCohortInTransaction>[1]["patch"], cohortId = cohort.id) => owner(tx, cafe, (actor) => updateSurveyCohortInTransaction(tx, { ...actor, surveyId, cohortId, patch }));
      const revisions = async () => (await tx.select({ revision: surveyCohorts.revision, appliedRevision: surveyCohorts.appliedRevision }).from(surveyCohorts).where(eq(surveyCohorts.id, cohort.id)))[0];

      const renamed = await change({ name: "Unhappy visitors", description: "Scores of 0 to 6", alert: "team" });
      expect(renamed).toMatchObject({ id: cohort.id, name: "Unhappy visitors", description: "Scores of 0 to 6", alert: "team", rule: detractors });
      expect(await revisions()).toEqual({ revision: 1, appliedRevision: 0 });
      expect(await audits(tx, cafe, "survey.cohort_updated")).toEqual([{
        actorUserId: cafe.userId, entityType: "survey_cohort", entityId: cohort.id,
        payload: { surveyId, name: { from: "Detractors", to: "Unhappy visitors" }, description: { from: "", to: "Scores of 0 to 6" }, alert: { from: "none", to: "team" } },
      }]);
      expect((await sortJobs(tx, cafe, surveyId)).size).toBe(2);

      // The rule it already has, and the name it already has in other capitals kept as its own.
      expect(await change({ rule: detractors, name: "Unhappy visitors" })).toEqual(renamed);
      expect((await change({ name: "UNHAPPY visitors" })).name).toBe("UNHAPPY visitors");
      expect(await audits(tx, cafe, "survey.cohort_updated")).toHaveLength(2);
      expect((await sortJobs(tx, cafe, surveyId)).size).toBe(2);

      const stricter: SurveyCohortRule = { match: "any", conditions: [{ question: "recommend", operator: "at_most", value: 4 }, { question: "waited", operator: "equals", value: true }] };
      const changed = await change({ rule: stricter });
      expect(changed).toMatchObject({ rule: stricter, sorting: true, fits: true });
      expect(await revisions()).toEqual({ revision: 2, appliedRevision: 0 });
      expect((await sortJobs(tx, cafe, surveyId)).get(chainOf(cohort, 2))).toEqual({ surveyId, chain: chainOf(cohort, 2) });
      expect((await sortJobs(tx, cafe, surveyId)).size).toBe(3);
      expect((await audits(tx, cafe, "survey.cohort_updated")).map((row) => row.payload)).toContainEqual({ surveyId, revision: 2 });
      const [row] = await tx.select({ rule: surveyCohorts.rule }).from(surveyCohorts).where(eq(surveyCohorts.id, cohort.id));
      expect(row?.rule).toEqual({ ...stricter, types: { recommend: "nps", waited: "yes_no" } });

      expect(await refused(tx, cafe, (inner, actor) => updateSurveyCohortInTransaction(inner, { ...actor, surveyId, cohortId: cohort.id, patch: { name: "promoters" } }))).toMatchObject({ status: 409, code: "cohort_name_taken" });
      expect(await refused(tx, cafe, (inner, actor) => updateSurveyCohortInTransaction(inner, { ...actor, surveyId, cohortId: cohort.id, patch: { rule: { match: "all", conditions: [{ question: "price", operator: "answered" }] } } }))).toMatchObject({ status: 422, code: "cohort_rule_invalid" });
      for (const missing of [randomUUID(), "nonsense"]) {
        expect(await refused(tx, cafe, (inner, actor) => updateSurveyCohortInTransaction(inner, { ...actor, surveyId, cohortId: missing, patch: { name: "Gone" } }))).toMatchObject({ status: 404, code: "cohort_not_found" });
      }
      // A cohort is its own survey's: another survey's address doesn't reach it.
      const other = await published(tx, cafe, "Events feedback");
      expect(await refused(tx, cafe, (inner, actor) => updateSurveyCohortInTransaction(inner, { ...actor, surveyId: other.surveyId, cohortId: cohort.id, patch: { name: "Gone" } }))).toMatchObject({ status: 404, code: "cohort_not_found" });
      expect(await revisions()).toEqual({ revision: 2, appliedRevision: 0 });
    });
  });

  it("removes a cohort and the places in it, and leaves the responses", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const { surveyId, v1 } = await published(tx, cafe);
      const responseId = await respond(tx, { businessId: cafe.businessId, surveyId, versionId: v1, at: "2026-11-03T18:00:00Z", answers: [["recommend", "answered", 3]] });
      const cohort = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      const kept = await addCohort(tx, cafe, surveyId, "Low scores", detractors);
      await sortAll(tx, cafe, surveyId, chainOf(cohort));
      expect([...(await places(tx, cafe, cohort.id)).keys()]).toEqual([responseId]);

      await owner(tx, cafe, (actor) => deleteSurveyCohortInTransaction(tx, { ...actor, surveyId, cohortId: cohort.id }));
      expect(await tx.select({ id: surveyCohorts.id }).from(surveyCohorts).where(eq(surveyCohorts.surveyId, surveyId))).toEqual([{ id: kept.id }]);
      expect((await places(tx, cafe, cohort.id)).size).toBe(0);
      expect([...(await places(tx, cafe, kept.id)).keys()]).toEqual([responseId]);
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.surveyId, surveyId))).toEqual([{ id: responseId }]);
      expect(await audits(tx, cafe, "survey.cohort_deleted")).toEqual([{ actorUserId: cafe.userId, entityType: "survey_cohort", entityId: cohort.id, payload: { surveyId, name: "Detractors" } }]);
      expect(await refused(tx, cafe, (inner, actor) => deleteSurveyCohortInTransaction(inner, { ...actor, surveyId, cohortId: cohort.id }))).toMatchObject({ status: 404, code: "cohort_not_found" });
      expect(await refused(tx, cafe, (inner, actor) => deleteSurveyCohortInTransaction(inner, { ...actor, surveyId: randomUUID(), cohortId: kept.id }))).toMatchObject({ status: 404, code: "survey_not_found" });
    });
  });

  it("keeps one business's cohorts and the places in them from another", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const bakery = await seedBusiness(tx, "Granville Bakery");
      const { surveyId, v1 } = await published(tx, cafe);
      await respond(tx, { businessId: cafe.businessId, surveyId, versionId: v1, at: "2026-11-03T18:00:00Z", answers: [["recommend", "answered", 3]] });
      const cohort = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      await sortAll(tx, cafe, surveyId, chainOf(cohort));
      expect((await places(tx, cafe, cohort.id)).size).toBe(1);

      await owner(tx, bakery, async (actor) => {
        expect(await listSurveyCohortsInTransaction(tx, { businessId: actor.businessId, surveyId })).toBeNull();
        expect(await tx.select({ id: surveyCohorts.id }).from(surveyCohorts)).toEqual([]);
        expect(await tx.select({ responseId: surveyResponseCohorts.responseId }).from(surveyResponseCohorts)).toEqual([]);
        // Even naming the café as the business reads nothing: the session is the bakery's.
        expect(await listSurveyCohortsInTransaction(tx, { businessId: cafe.businessId, surveyId })).toBeNull();
      });
      expect(await refused(tx, bakery, (inner, actor) => updateSurveyCohortInTransaction(inner, { ...actor, surveyId, cohortId: cohort.id, patch: { name: "Taken" } }))).toMatchObject({ status: 404, code: "survey_not_found" });
      expect(await refused(tx, bakery, (inner, actor) => deleteSurveyCohortInTransaction(inner, { ...actor, surveyId, cohortId: cohort.id }))).toMatchObject({ status: 404, code: "survey_not_found" });
      // The bakery's worker sorts nothing of the café's either.
      expect(await worker(tx, bakery, () => sortSurveyCohortsPageInTransaction(tx, { businessId: bakery.businessId, surveyId, chain: "survey-cohort:test:sort:1" }))).toEqual({ cohorts: 0, responses: 0, joined: 0, done: true });
      expect((await places(tx, cafe, cohort.id)).size).toBe(1);
    });
  });
});

/** A phone call the visit survey's receptionist answered, with its conversation, as the call's start records them. */
async function surveyCall(tx: DatabaseTransaction, business: Business & { visitsId: string }) {
  const [contact] = await tx.insert(contacts).values({ businessId: business.businessId, phone: nextPhone() }).returning({ id: contacts.id });
  const [conversation] = await tx.insert(conversations).values({ businessId: business.businessId, contactId: contact!.id, channel: "voice", receptionistId: business.visitsId }).returning({ id: conversations.id });
  const [call] = await tx.insert(calls).values({ businessId: business.businessId, conversationId: conversation!.id, contactId: contact!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date(), receptionistId: business.visitsId }).returning({ id: calls.id });
  return call!.id;
}

/** Runs a step as the worker through the domain's own transaction, which is what a call's and a chat's steps do. */
async function asWorker<T>(tx: DatabaseTransaction, run: () => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_worker");
  try {
    return await run();
  } finally {
    await as(tx, null);
  }
}

describe.skipIf(!testUrl)("sorting a response into its survey's cohorts, against PostgreSQL under RLS", () => {
  it("puts a call's response in the cohorts its answers meet once they are read", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const { surveyId, v1 } = await published(tx, cafe);
      const low = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      const high = await addCohort(tx, cafe, surveyId, "Promoters", promoters);
      const waited = await addCohort(tx, cafe, surveyId, "Unhappy or kept waiting", { match: "any", conditions: [{ question: "recommend", operator: "at_most", value: 6 }, { question: "waited", operator: "equals", value: true }] });
      const called = async (entries: Parameters<typeof saveCallSurveyFill>[1]["entries"], status: "completed" | "partial" | "declined") => {
        const callId = await surveyCall(tx, cafe);
        const responseId = await asWorker(tx, () => startSurveyResponse(cafe.context, { businessId: cafe.businessId, surveyId, surveyVersionId: v1, receptionistId: cafe.visitsId, channel: "voice", callId }));
        // While the call runs, the response is in no cohort.
        expect(await tx.select({ cohortId: surveyResponseCohorts.cohortId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.responseId, responseId!))).toEqual([]);
        expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId: responseId!, entries, status }))).toBe(true);
        return responseId!;
      };
      const unhappy = await called([said("recommend", 3), said("waited", true)], "partial");
      const happy = await called([said("recommend", 10, "keypad"), said("party", 2)], "completed");
      const silent = await called([], "declined");
      const middling = await called([said("recommend", 7)], "partial");

      expect(await places(tx, cafe, low.id)).toEqual(new Map([[unhappy, { reason: "recommend ≤ 6", revision: 1 }]]));
      expect(await places(tx, cafe, high.id)).toEqual(new Map([[happy, { reason: "recommend ≥ 9", revision: 1 }]]));
      // An any-rule names the conditions that held.
      expect(await places(tx, cafe, waited.id)).toEqual(new Map([[unhappy, { reason: "recommend ≤ 6 or waited = true", revision: 1 }]]));
      for (const responseId of [silent, middling]) {
        expect(await tx.select({ cohortId: surveyResponseCohorts.cohortId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.responseId, responseId))).toEqual([]);
      }
      // A response is read once, so a job delivered twice sorts nothing again.
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId: unhappy, entries: [said("recommend", 10)], status: "completed" }))).toBe(false);
      expect((await places(tx, cafe, high.id)).has(unhappy)).toBe(false);
    });
  });

  it("follows a chat's response: in once it is over, out when an answer changes, and in none while it goes on", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const { surveyId, v1 } = await published(tx, cafe);
      const low = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      const high = await addCohort(tx, cafe, surveyId, "Promoters", promoters);
      const definition = firstVersion();
      const visitorId = randomUUID();
      await tx.insert(widgetVisitors).values({ id: visitorId, businessId: cafe.businessId });
      const [chat] = await tx.insert(conversations).values({ businessId: cafe.businessId, widgetVisitorId: visitorId, channel: "web_chat", status: "open", automationState: "ai_active", receptionistId: cafe.visitsId }).returning({ id: conversations.id });
      const opened = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat!.id, survey: { id: surveyId, versionId: v1, definition }, receptionistId: cafe.visitsId }));
      const responseId = opened!.responseId;
      const of = { businessId: cafe.businessId, responseId, definition, context: { today: "2026-12-01" } };
      const save = (answers: Parameters<typeof saveChatSurveyAnswers>[1]["answers"]) => asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...of, answers }));
      const cohortsOf = async () => (await tx.select({ cohortId: surveyResponseCohorts.cohortId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.responseId, responseId))).map((row) => row.cohortId);

      // A low score, with questions still to come: the visitor can still change it.
      expect((await save([{ key: "recommend", status: "answered", value: 4 }]))?.status).toBe("started");
      expect(await cohortsOf()).toEqual([]);
      // They stop there, so the response is over as it stands.
      expect((await asWorker(tx, () => finishChatSurveyResponse(cafe.context, of)))?.status).toBe("partial");
      expect(await cohortsOf()).toEqual([low.id]);
      // They go on after all: under way again, the response is in no cohort.
      expect((await save([{ key: "waited", status: "answered", value: false }]))?.status).toBe("started");
      expect(await cohortsOf()).toEqual([]);
      expect((await save([{ key: "party", status: "answered", value: 2 }, { key: "next_visit", status: "declined" }]))?.status).toBe("completed");
      expect(await cohortsOf()).toEqual([low.id]);
      // A finished survey's answer is corrected: the question a low score brought no longer applies, and nothing is left to ask.
      expect((await save([{ key: "recommend", status: "answered", value: 9 }]))?.status).toBe("completed");
      expect(await cohortsOf()).toEqual([high.id]);
      expect(await places(tx, cafe, high.id)).toEqual(new Map([[responseId, { reason: "recommend ≥ 9", revision: 1 }]]));
      // Corrected back, the question a low score brings is to ask again, so the response is under way.
      expect((await save([{ key: "recommend", status: "answered", value: 2 }]))?.status).toBe("started");
      expect(await cohortsOf()).toEqual([]);
      // An answer that is refused changes nothing.
      expect((await save([{ key: "waited", status: "answered", value: "sometimes" }]))?.status).toBe("started");
      expect(await cohortsOf()).toEqual([]);
      expect((await save([{ key: "waited", status: "answered", value: true }]))?.status).toBe("completed");
      expect(await cohortsOf()).toEqual([low.id]);
    });
  });

  it("reads a rule only against answers to a question of the type it was written for", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const { surveyId, v1 } = await published(tx, cafe);
      const of = { businessId: cafe.businessId, surveyId };
      const v2 = await publishAgain(tx, cafe, surveyId, secondVersion());
      // Written while "party" is a 1 to 5 rating of the table.
      const poorTable = await addCohort(tx, cafe, surveyId, "Poor table", { match: "all", conditions: [{ question: "party", operator: "at_most", value: 2 }] });
      const noTable = await addCohort(tx, cafe, surveyId, "Said nothing of the table", { match: "all", conditions: [{ question: "party", operator: "not_answered" }] });
      const [row] = await tx.select({ rule: surveyCohorts.rule }).from(surveyCohorts).where(eq(surveyCohorts.id, poorTable.id));
      expect((row?.rule as { types?: unknown }).types).toEqual({ party: "rating" });

      // Two people came, when "party" still counted them: not a rating of 2.
      const counted = await respond(tx, { ...of, versionId: v1, at: "2026-11-03T18:00:00Z", answers: [["recommend", "answered", 8], ["party", "answered", 2]] });
      const rated = await respond(tx, { ...of, versionId: v2, at: "2026-11-04T18:00:00Z", answers: [["recommend", "answered", 8], ["party", "answered", 2]] });
      const fine = await respond(tx, { ...of, versionId: v2, at: "2026-11-05T18:00:00Z", answers: [["recommend", "answered", 8], ["party", "answered", 5]] });
      const skipped = await respond(tx, { ...of, versionId: v2, at: "2026-11-06T18:00:00Z", status: "partial", answers: [["recommend", "answered", 8], ["party", "declined"]] });
      await sortAll(tx, cafe, surveyId, chainOf(poorTable));
      expect([...(await places(tx, cafe, poorTable.id)).keys()]).toEqual([rated]);
      // Where the question was another one, not even "not answered" holds.
      expect([...(await places(tx, cafe, noTable.id)).keys()]).toEqual([skipped]);
      expect(counted).not.toBe(fine);

      // Published a third time, "party" is a 0 to 10 score: the rule no longer fits, and reads none of the new answers.
      const third = secondVersion();
      const v3 = await publishAgain(tx, cafe, surveyId, { ...third, questions: third.questions.map((question) => (question.key === "party" ? { ...question, type: "nps" as const } : question)) });
      const list = await owner(tx, cafe, (actor) => listSurveyCohortsInTransaction(tx, { businessId: actor.businessId, surveyId }));
      expect(byName(list?.cohorts).map((cohort) => [cohort.name, cohort.fits])).toEqual([["Poor table", false], ["Said nothing of the table", false]]);
      expect(list?.questions.find((question) => question.key === "party")?.type).toBe("nps");
      const callId = await surveyCall(tx, cafe);
      const responseId = await asWorker(tx, () => startSurveyResponse(cafe.context, { ...of, surveyVersionId: v3, receptionistId: cafe.visitsId, channel: "voice", callId }));
      await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId: responseId!, entries: [said("recommend", 8), said("party", 1)], status: "completed" }));
      expect((await places(tx, cafe, poorTable.id)).has(responseId!)).toBe(false);
      expect((await places(tx, cafe, noTable.id)).has(responseId!)).toBe(false);

      // Saved again as it is, the rule is kept for the questions as they are now, and sorted again.
      const saved = await owner(tx, cafe, (actor) => updateSurveyCohortInTransaction(tx, { ...actor, surveyId, cohortId: poorTable.id, patch: { rule: poorTable.rule } }));
      expect(saved).toMatchObject({ fits: true, sorting: true });
      await sortAll(tx, cafe, surveyId, chainOf(poorTable, 2));
      expect(await places(tx, cafe, poorTable.id)).toEqual(new Map([[responseId!, { reason: "party ≤ 2", revision: 2 }]]));
    });
  });

  it("counts days from the day the response started at the business", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const { surveyId, v1 } = await published(tx, cafe);
      const of = { businessId: cafe.businessId, surveyId, versionId: v1 };
      const soon = await addCohort(tx, cafe, surveyId, "Back within a month", { match: "all", conditions: [{ question: "next_visit", operator: "within_days", value: 30 }] });
      // Half past eleven on the evening of the 2nd in Regina, though the 3rd in UTC: thirty days on is December 2nd.
      const evening = await respond(tx, { ...of, at: "2026-11-03T05:30:00Z", answers: [["recommend", "answered", 8], ["next_visit", "answered", "2026-12-02"]] });
      const tooLate = await respond(tx, { ...of, at: "2026-11-03T05:40:00Z", answers: [["recommend", "answered", 8], ["next_visit", "answered", "2026-12-03"]] });
      // Ten past midnight on the 3rd in Regina: thirty days on is December 3rd.
      const morning = await respond(tx, { ...of, at: "2026-11-03T06:10:00Z", answers: [["recommend", "answered", 8], ["next_visit", "answered", "2026-12-03"]] });
      const past = await respond(tx, { ...of, at: "2026-11-03T06:20:00Z", answers: [["recommend", "answered", 8], ["next_visit", "answered", "2026-11-02"]] });
      await sortAll(tx, cafe, surveyId, chainOf(soon));
      expect(await places(tx, cafe, soon.id)).toEqual(new Map([evening, morning].map((responseId) => [responseId, { reason: "next_visit within days: 30", revision: 1 }])));
      expect([tooLate, past]).toHaveLength(2);
    });
  });
});

describe.skipIf(!testUrl)("sorting a survey's earlier responses, against PostgreSQL under RLS", () => {
  /** A survey with five earlier responses, in the order they started: two low scores, one of them still under way, a high one, a middling one, and one that answered nothing. */
  async function scene(tx: DatabaseTransaction) {
    const cafe = await seedBusiness(tx, "Kitsilano Coffee");
    const { surveyId, v1 } = await published(tx, cafe);
    const of = { businessId: cafe.businessId, surveyId, versionId: v1 };
    const low = await respond(tx, { ...of, at: "2026-11-03T18:00:00Z", status: "partial", answers: [["recommend", "answered", 3], ["waited", "answered", true]] });
    const high = await respond(tx, { ...of, at: "2026-11-03T18:05:00Z", answers: [["recommend", "answered", 10]] });
    const underWay = await respond(tx, { ...of, at: "2026-11-03T18:10:00Z", status: "started", answers: [["recommend", "answered", 2]] });
    const middling = await respond(tx, { ...of, at: "2026-11-03T18:15:00Z", answers: [["recommend", "answered", 6]] });
    const silent = await respond(tx, { ...of, at: "2026-11-03T18:20:00Z", status: "declined" });
    return { cafe, surveyId, v1, low, high, underWay, middling, silent };
  }

  it("sorts a page at a time, queues the next page, and marks the rule applied after the last", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, surveyId, low, high, underWay, middling, silent } = await scene(tx);
      const cohort = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      const chain = chainOf(cohort);
      const first = (await sortJobs(tx, cafe, surveyId)).get(chain);
      const applied = async () => (await tx.select({ appliedRevision: surveyCohorts.appliedRevision }).from(surveyCohorts).where(eq(surveyCohorts.id, cohort.id)))[0]?.appliedRevision;

      expect(await sortPage(tx, cafe, first!)).toEqual({ cohorts: 1, responses: 2, joined: 1, done: false });
      const second = (await sortJobs(tx, cafe, surveyId)).get(`${chain}:${high}`);
      expect(second).toEqual({ surveyId, chain, revisions: { [cohort.id]: 1 }, after: { at: "2026-11-03T18:05:00.000000Z", id: high } });
      expect(await applied()).toBe(0);
      expect([...(await places(tx, cafe, cohort.id)).keys()]).toEqual([low]);

      // The same page delivered twice sorts the same responses and queues nothing more.
      expect(await sortPage(tx, cafe, first!)).toEqual({ cohorts: 1, responses: 2, joined: 0, done: false });
      expect((await sortJobs(tx, cafe, surveyId)).size).toBe(2);

      expect(await sortPage(tx, cafe, second!)).toEqual({ cohorts: 1, responses: 2, joined: 1, done: false });
      const third = (await sortJobs(tx, cafe, surveyId)).get(`${chain}:${middling}`);
      expect(third).toMatchObject({ after: { at: "2026-11-03T18:15:00.000000Z", id: middling } });
      expect(await sortPage(tx, cafe, third!)).toEqual({ cohorts: 1, responses: 1, joined: 0, done: true });
      expect((await sortJobs(tx, cafe, surveyId)).size).toBe(3);
      expect(await applied()).toBe(1);

      // A response that is over is in the cohort its answers meet. One still under way is in none, whatever it has answered.
      expect(await places(tx, cafe, cohort.id)).toEqual(new Map([low, middling].map((responseId) => [responseId, { reason: "recommend ≤ 6", revision: 1 }])));
      expect([high, underWay, silent]).toHaveLength(3);
      const list = await owner(tx, cafe, (actor) => listSurveyCohortsInTransaction(tx, { businessId: actor.businessId, surveyId }));
      expect(list?.cohorts).toMatchObject([{ id: cohort.id, sorting: false }]);

      // With every rule applied there is nothing to do, as a job delivered again finds.
      for (const payload of [first!, second!, third!]) expect(await sortPage(tx, cafe, payload)).toEqual({ cohorts: 0, responses: 0, joined: 0, done: true });
    });
  });

  it("sorts by every cohort whose rule is still to apply, in one pass", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, surveyId, low, high, middling } = await scene(tx);
      const lowCohort = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      const highCohort = await addCohort(tx, cafe, surveyId, "Promoters", promoters);
      const pages = await sortAll(tx, cafe, surveyId, chainOf(lowCohort));
      expect(pages.map((page) => [page.cohorts, page.responses, page.joined])).toEqual([[2, 2, 2], [2, 2, 1], [2, 1, 0]]);
      expect([...(await places(tx, cafe, lowCohort.id)).keys()].sort()).toEqual([low, middling].sort());
      expect([...(await places(tx, cafe, highCohort.id)).keys()]).toEqual([high]);
      // The job the second cohort queued finds its rule applied already.
      expect(await sortAll(tx, cafe, surveyId, chainOf(highCohort))).toEqual([{ cohorts: 0, responses: 0, joined: 0, done: true }]);
      const rows = await tx.select({ revision: surveyCohorts.revision, appliedRevision: surveyCohorts.appliedRevision }).from(surveyCohorts).where(eq(surveyCohorts.surveyId, surveyId));
      expect(rows).toEqual([{ revision: 1, appliedRevision: 1 }, { revision: 1, appliedRevision: 1 }]);
    });
  });

  it("leaves a cohort whose rule changed in the middle to the job that change queued", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, surveyId, low, high, middling } = await scene(tx);
      const cohort = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      const first = (await sortJobs(tx, cafe, surveyId)).get(chainOf(cohort));
      expect(await sortPage(tx, cafe, first!)).toMatchObject({ joined: 1, done: false });
      const second = (await sortJobs(tx, cafe, surveyId)).get(`${chainOf(cohort)}:${high}`);
      expect(await places(tx, cafe, cohort.id)).toEqual(new Map([[low, { reason: "recommend ≤ 6", revision: 1 }]]));

      // The rule becomes the opposite before the job is through.
      await owner(tx, cafe, (actor) => updateSurveyCohortInTransaction(tx, { ...actor, surveyId, cohortId: cohort.id, patch: { rule: promoters } }));
      expect((await sortJobs(tx, cafe, surveyId)).get(chainOf(cohort, 2))).toEqual({ surveyId, chain: chainOf(cohort, 2) });

      // The first job's next page finds the cohort is no longer the one it was sorting by, and stops without marking anything applied.
      expect(await sortPage(tx, cafe, second!)).toEqual({ cohorts: 0, responses: 0, joined: 0, done: true });
      expect(await tx.select({ revision: surveyCohorts.revision, appliedRevision: surveyCohorts.appliedRevision }).from(surveyCohorts).where(eq(surveyCohorts.id, cohort.id))).toEqual([{ revision: 2, appliedRevision: 0 }]);
      expect([...(await places(tx, cafe, cohort.id)).keys()]).toEqual([low]);

      // The change's own job starts from the first response: the place the old rule made is gone, and the new rule's are there.
      const pages = await sortAll(tx, cafe, surveyId, chainOf(cohort, 2));
      expect(pages.at(-1)).toMatchObject({ done: true });
      expect(await places(tx, cafe, cohort.id)).toEqual(new Map([[high, { reason: "recommend ≥ 9", revision: 2 }]]));
      expect(await tx.select({ revision: surveyCohorts.revision, appliedRevision: surveyCohorts.appliedRevision }).from(surveyCohorts).where(eq(surveyCohorts.id, cohort.id))).toEqual([{ revision: 2, appliedRevision: 2 }]);
      expect(middling).toBeTruthy();
    });
  });

  it("keeps a place a response's own settling made, and a rule's change sorts that response again", async () => {
    await rollbackTest(async (tx) => {
      const { cafe, surveyId, v1, low, middling } = await scene(tx);
      const cohort = await addCohort(tx, cafe, surveyId, "Detractors", detractors);
      // A call ends before the job has run: its response is sorted by the write that settles it.
      const callId = await surveyCall(tx, cafe);
      const responseId = await asWorker(tx, () => startSurveyResponse(cafe.context, { businessId: cafe.businessId, surveyId, surveyVersionId: v1, receptionistId: cafe.visitsId, channel: "voice", callId }));
      await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId: responseId!, entries: [said("recommend", 1)], status: "partial" }));
      expect([...(await places(tx, cafe, cohort.id)).keys()]).toEqual([responseId]);
      await sortAll(tx, cafe, surveyId, chainOf(cohort));
      expect([...(await places(tx, cafe, cohort.id)).keys()].sort()).toEqual([low, middling, responseId!].sort());

      const stricter: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 2 }] };
      await owner(tx, cafe, (actor) => updateSurveyCohortInTransaction(tx, { ...actor, surveyId, cohortId: cohort.id, patch: { rule: stricter } }));
      await sortAll(tx, cafe, surveyId, chainOf(cohort, 2));
      expect(await places(tx, cafe, cohort.id)).toEqual(new Map([[responseId!, { reason: "recommend ≤ 2", revision: 2 }]]));
    });
  });
});
