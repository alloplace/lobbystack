import { randomUUID } from "node:crypto";

import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  billingAccounts,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  rlsContextStatement,
  surveyAnswers,
  surveyResponseCohorts,
  surveyResponses,
  users,
  withBusinessTransaction,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { SURVEY_DEFINITION_FORMAT, SURVEY_RESPONSE_RETENTION_MONTHS, type SurveyDefinition } from "@lobbystack/shared";

import { runPrivacyRetentionSweep } from "../privacy";
import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { createSurveyCohortInTransaction } from "./surveyCohorts";
import { saveCallSurveyFill } from "./surveyFill";
import { startSurveyResponse } from "./surveyResponses";
import { deleteExpiredSurveyResponsesInTransaction, SURVEY_RETENTION_BATCH } from "./surveyRetention";
import { createSurveyInTransaction, publishSurveyInTransaction } from "./surveys";

/** Each contact gets the next number: two random ones in one business could match, which `contacts_business_phone_unique` refuses. */
let phonesMade = 0;
const nextPhone = () => `+1604555${String(++phonesMade).padStart(4, "0")}`;

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey retention integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });
afterEach(() => { vi.unstubAllEnvs(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

type Business = { context: { db: Database }; userId: string; businessId: string; visitsId: string };

/** Runs a dashboard step as the business's owner, under its row level security, then hands the connection back to the migrator. */
async function owner<T>(tx: DatabaseTransaction, business: Pick<Business, "userId" | "businessId">, run: (actor: { businessId: string; actorUserId: string }) => Promise<T>): Promise<T> {
  await tx.execute(sql`set local role lobbystack_app`);
  await tx.execute(rlsContextStatement({ userId: business.userId, businessId: business.businessId, actorType: "operator" }));
  try {
    return await run({ businessId: business.businessId, actorUserId: business.userId });
  } finally {
    await tx.execute(sql`reset role`);
  }
}

/** Runs a step under the worker's own login, which is what starts, settles and deletes a response in production. */
async function asWorker<T>(tx: DatabaseTransaction, run: () => Promise<T>): Promise<T> {
  await tx.execute(sql`set local session authorization lobbystack_worker`);
  try {
    return await run();
  } finally {
    await tx.execute(sql`reset session authorization`);
  }
}

/** A Pro business with its owner and a receptionist for its visit survey. */
async function seedBusiness(tx: DatabaseTransaction, name = "Kitsilano Coffee"): Promise<Business> {
  const userId = randomUUID();
  const email = `${userId}@example.invalid`;
  await tx.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Riley Owner" });
  await tx.execute(sql`set local role lobbystack_app`);
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name, timezone: "America/Regina", businessType: "restaurant", deploymentMode: "cloud" });
  await tx.execute(sql`reset role`);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const visits = await owner(tx, { userId, businessId }, (actor) => createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: `visits-${userId.slice(0, 8)}` } }));
  return { context, userId, businessId, visitsId: visits.id };
}

/** A score and how many came. */
const definition: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the café's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 2,
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true },
    { key: "party", label: "Party", ask: "How many people were in your group?", type: "number", required: false, min: 1, max: 30 },
  ],
};

type Survey = { surveyId: string; versionId: string };

/** A published survey that counts a person once in 30 days, with a cohort for the low scores. */
async function published(tx: DatabaseTransaction, business: Business, name = "Visit feedback"): Promise<Survey> {
  const survey = await owner(tx, business, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name, draft: definition } });
    const live = await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
    await createSurveyCohortInTransaction(tx, { ...actor, surveyId: live.id, cohort: { name: "Detractors", description: "", rule: { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] }, alert: "none" } });
    return live;
  });
  expect(survey.repeatDays).toBe(30);
  return { surveyId: survey.id, versionId: survey.currentVersion!.id };
}

/** A caller the business knows by their number. */
async function caller(tx: DatabaseTransaction, business: Business): Promise<string> {
  const [contact] = await tx.insert(contacts).values({ businessId: business.businessId, phone: nextPhone() }).returning({ id: contacts.id });
  return contact!.id;
}

type Outcome = "completed" | "partial" | "declined" | "skipped";

/**
 * A phone call that ran the survey, from its start to the reading of its
 * answers, as the worker writes it: a score of 3 unless the test gives one,
 * which is low enough for the cohort, and nothing from a caller who said no.
 * A caller who skipped heard both questions and answered neither, which
 * leaves a complete response without an answer.
 * Every response of a test starts at the same moment, the start of the
 * test's transaction, until `at` moves it.
 */
async function called(tx: DatabaseTransaction, business: Business, survey: Survey, from: { contactId?: string } = {}, outcome: Outcome = "completed", score = 3): Promise<string> {
  const contactId = from.contactId ?? await caller(tx, business);
  const [conversation] = await tx.insert(conversations).values({ businessId: business.businessId, contactId, channel: "voice", receptionistId: business.visitsId }).returning({ id: conversations.id });
  const [call] = await tx.insert(calls).values({ businessId: business.businessId, conversationId: conversation!.id, contactId, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date(), receptionistId: business.visitsId }).returning({ id: calls.id });
  const responseId = await asWorker(tx, () => startSurveyResponse(business.context, { businessId: business.businessId, surveyId: survey.surveyId, surveyVersionId: survey.versionId, receptionistId: business.visitsId, callId: call!.id, channel: "voice" }));
  expect(responseId).not.toBeNull();
  const entries = outcome === "declined"
    ? []
    : outcome === "skipped"
      ? [{ key: "recommend", status: "declined" as const, quote: "I'd rather not say", source: "voice" as const }, { key: "party", status: "declined" as const, quote: "Skip that one", source: "voice" as const }]
      : [{ key: "recommend", status: "answered" as const, value: score, quote: "a three, I'm afraid", source: "voice" as const }];
  expect(await asWorker(tx, () => saveCallSurveyFill(business.context, { businessId: business.businessId, responseId: responseId!, entries, status: outcome === "skipped" ? "completed" : outcome }))).toBe(true);
  return responseId!;
}

// The sweep's clock in these tests is the last day of a month, noon UTC. Thirteen months before it is a day
// February doesn't have, which the calendar gives as February's last: responses that started before that go.
const now = new Date("2027-03-31T12:00:00.000Z");
const line = Date.UTC(2026, 1, 28, 12);
const hour = 3_600_000;
const day = 24 * hour;

/** Moves a response to a moment before or after the line, as if its call had been then. */
async function at(tx: DatabaseTransaction, responseId: string, fromLine: number): Promise<void> {
  const moment = new Date(line + fromLine).toISOString();
  await tx.execute(sql`update public.survey_responses set started_at = ${moment}::timestamptz, ended_at = ${moment}::timestamptz + interval '3 minutes' where id = ${responseId}::uuid`);
}

/** The sweep's deletion for one business, under the worker's login and the business's row level security. */
const sweep = (tx: DatabaseTransaction, business: Business, input: { limit?: number } = {}) => asWorker(tx, () => withBusinessTransaction(business.context.db, { businessId: business.businessId, actorType: "worker" }, (inner) => deleteExpiredSurveyResponsesInTransaction(inner, { businessId: business.businessId, now, ...input })));

/** Which of these responses are still there, in the order asked. */
async function left(tx: DatabaseTransaction, ids: string[]): Promise<string[]> {
  const rows = await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(inArray(surveyResponses.id, ids));
  return ids.filter((id) => rows.some((row) => row.id === id));
}
/** The response a response repeats, or null for one that counts. */
const repeats = async (tx: DatabaseTransaction, responseId: string) => (await tx.select({ repeatOf: surveyResponses.repeatOf }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0]?.repeatOf ?? null;
const answersOf = async (tx: DatabaseTransaction, ids: string[]) => (await tx.select({ responseId: surveyAnswers.responseId }).from(surveyAnswers).where(inArray(surveyAnswers.responseId, ids))).map((row) => row.responseId);
const cohortsOf = async (tx: DatabaseTransaction, ids: string[]) => (await tx.select({ responseId: surveyResponseCohorts.responseId }).from(surveyResponseCohorts).where(inArray(surveyResponseCohorts.responseId, ids))).map((row) => row.responseId);

describe.skipIf(!testUrl)("how long a survey's responses are kept, against PostgreSQL under the worker's login", () => {
  it("is thirteen months, and no more than a batch goes at once", () => {
    expect(SURVEY_RESPONSE_RETENTION_MONTHS).toBe(13);
    expect(SURVEY_RETENTION_BATCH).toBe(2_000);
  });

  it("deletes a response that started more than thirteen months ago, with its answers and its place in a cohort, and nothing newer", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const long = await called(tx, cafe, survey);
      const justPast = await called(tx, cafe, survey);
      const onTheLine = await called(tx, cafe, survey);
      const justInside = await called(tx, cafe, survey);
      const today = await called(tx, cafe, survey);
      await at(tx, long, -200 * day);
      await at(tx, justPast, -1000);
      await at(tx, onTheLine, 0);
      await at(tx, justInside, hour);
      const all = [long, justPast, onTheLine, justInside, today];
      // Each has an answer with the caller's words, and its low score put it in the cohort.
      expect((await answersOf(tx, all)).sort()).toEqual([...all].sort());
      expect((await cohortsOf(tx, all)).sort()).toEqual([...all].sort());

      expect(await sweep(tx, cafe)).toBe(2);

      const stay = [onTheLine, justInside, today];
      expect(await left(tx, all)).toEqual(stay);
      expect((await answersOf(tx, all)).sort()).toEqual([...stay].sort());
      expect((await cohortsOf(tx, all)).sort()).toEqual([...stay].sort());
      // Their contacts, calls and conversations have their own time, and stay.
      expect((await tx.select({ id: calls.id }).from(calls).where(eq(calls.businessId, cafe.businessId))).length).toBe(5);
      expect((await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.businessId, cafe.businessId))).length).toBe(5);
      // A second sweep in the same hour has nothing to delete, and changes nothing.
      expect(await sweep(tx, cafe)).toBe(0);
      expect(await left(tx, all)).toEqual(stay);
    });
  });

  it("goes by the response's start whatever came of it, in every survey of the business, and leaves another business alone", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const bakery = await seedBusiness(tx, "Main Street Bakery");
      const visits = await published(tx, cafe);
      const bakeryVisits = await published(tx, bakery);
      // A second survey of the café's, archived since: its responses were kept with it, and go by the same clock.
      const old = await owner(tx, cafe, async (actor) => {
        const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Last year's", draft: definition } });
        return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
      });
      const lastYears = { surveyId: old.id, versionId: old.currentVersion!.id };

      const declined = await called(tx, cafe, visits, {}, "declined");
      const partial = await called(tx, cafe, visits, {}, "partial");
      const archived = await called(tx, cafe, lastYears);
      const theirs = await called(tx, bakery, bakeryVisits);
      for (const id of [declined, partial, archived, theirs]) await at(tx, id, -40 * day);
      await tx.execute(sql`update public.surveys set status = 'archived', archived_at = now() where id = ${lastYears.surveyId}::uuid`);

      expect(await sweep(tx, cafe)).toBe(3);
      expect(await left(tx, [declined, partial, archived, theirs])).toEqual([theirs]);
      expect(await sweep(tx, bakery)).toBe(1);
      expect(await left(tx, [theirs])).toEqual([]);
    });
  });

  it("deletes the oldest first, a batch at a time", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const ids: string[] = [];
      for (const days of [50, 40, 30, 20]) {
        const id = await called(tx, cafe, survey);
        await at(tx, id, -days * day);
        ids.push(id);
      }
      expect(await sweep(tx, cafe, { limit: 3 })).toBe(3);
      expect(await left(tx, ids)).toEqual([ids[3]]);
      expect(await sweep(tx, cafe, { limit: 3 })).toBe(1);
      expect(await left(tx, ids)).toEqual([]);
    });
  });

  it("lets the first repeat with an answer count in a deleted response's place, and the others repeat that one", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);
      const first = await called(tx, cafe, survey, { contactId: regular });
      // Three more calls from the same number within the survey's 30 days: a no, then two with answers.
      const saidNo = await called(tx, cafe, survey, { contactId: regular }, "declined");
      const second = await called(tx, cafe, survey, { contactId: regular });
      const third = await called(tx, cafe, survey, { contactId: regular });
      for (const id of [saidNo, second, third]) expect(await repeats(tx, id)).toBe(first);
      await at(tx, first, -5 * day);
      await at(tx, saidNo, 2 * day);
      await at(tx, second, 5 * day);
      await at(tx, third, 9 * day);

      expect(await sweep(tx, cafe)).toBe(1);

      // The caller still counts once: by their next call that has an answer, which the other two now repeat.
      expect(await left(tx, [first, saidNo, second, third])).toEqual([saidNo, second, third]);
      expect(await repeats(tx, second)).toBeNull();
      expect(await repeats(tx, saidNo)).toBe(second);
      expect(await repeats(tx, third)).toBe(second);
      // Everyone else's responses are as they were.
      const someoneElse = await called(tx, cafe, survey);
      expect(await sweep(tx, cafe)).toBe(0);
      expect(await repeats(tx, someoneElse)).toBeNull();
      expect(await repeats(tx, third)).toBe(second);
    });
  });

  it("passes over a repeat in which every question was skipped for one with an answer", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);
      const first = await called(tx, cafe, survey, { contactId: regular });
      // Two more calls within the survey's 30 days: one heard both questions and answered neither, the next gave a score.
      const skipped = await called(tx, cafe, survey, { contactId: regular }, "skipped");
      const second = await called(tx, cafe, survey, { contactId: regular });
      expect((await tx.select({ status: surveyResponses.status }).from(surveyResponses).where(eq(surveyResponses.id, skipped)))[0]?.status).toBe("completed");
      for (const id of [skipped, second]) expect(await repeats(tx, id)).toBe(first);
      await at(tx, first, -5 * day);
      await at(tx, skipped, 2 * day);
      await at(tx, second, 5 * day);

      expect(await sweep(tx, cafe)).toBe(1);

      // The call with an answer stands for the caller, though the other came first and is complete.
      expect(await repeats(tx, second)).toBeNull();
      expect(await repeats(tx, skipped)).toBe(second);
    });
  });

  it("lets the first repeat count when none has an answer, and a lone repeat count", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);
      const other = await caller(tx, cafe);
      const first = await called(tx, cafe, survey, { contactId: regular });
      const no = await called(tx, cafe, survey, { contactId: regular }, "declined");
      const noAgain = await called(tx, cafe, survey, { contactId: regular }, "declined");
      const others = await called(tx, cafe, survey, { contactId: other });
      const othersAgain = await called(tx, cafe, survey, { contactId: other });
      for (const id of [no, noAgain]) expect(await repeats(tx, id)).toBe(first);
      expect(await repeats(tx, othersAgain)).toBe(others);
      await at(tx, first, -3 * day);
      await at(tx, others, -2 * day);
      await at(tx, noAgain, 4 * day);
      await at(tx, no, 6 * day);
      await at(tx, othersAgain, 8 * day);

      expect(await sweep(tx, cafe)).toBe(2);

      // Of the two that said no, the one that started first stands for the caller.
      expect(await repeats(tx, noAgain)).toBeNull();
      expect(await repeats(tx, no)).toBe(noAgain);
      expect(await repeats(tx, othersAgain)).toBeNull();
    });
  });

  it("deletes a repeat that is past its time with the response it repeats, and hands on the place again when the next one goes", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const regular = await caller(tx, cafe);
      const first = await called(tx, cafe, survey, { contactId: regular });
      const second = await called(tx, cafe, survey, { contactId: regular });
      const third = await called(tx, cafe, survey, { contactId: regular });
      const fourth = await called(tx, cafe, survey, { contactId: regular });
      await at(tx, first, -9 * day);
      await at(tx, second, -6 * day);
      await at(tx, third, 3 * day);
      await at(tx, fourth, 7 * day);

      // A batch of one takes only the response that counts: its oldest repeat stands in, though it is past its time too.
      expect(await sweep(tx, cafe, { limit: 1 })).toBe(1);
      expect(await repeats(tx, second)).toBeNull();
      expect(await repeats(tx, third)).toBe(second);
      expect(await repeats(tx, fourth)).toBe(second);
      // The next sweep takes that one, and the place goes to the first that stays.
      expect(await sweep(tx, cafe)).toBe(1);
      expect(await left(tx, [first, second, third, fourth])).toEqual([third, fourth]);
      expect(await repeats(tx, third)).toBeNull();
      expect(await repeats(tx, fourth)).toBe(third);
    });
  });

  it("runs in the worker's privacy sweep, and not at all where content retention is off", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx);
      const survey = await published(tx, cafe);
      const old = await called(tx, cafe, survey);
      const recent = await called(tx, cafe, survey);
      await at(tx, old, -day);

      vi.stubEnv("CONTENT_RETENTION_ENABLED", "false");
      expect(await asWorker(tx, () => runPrivacyRetentionSweep(cafe.context, { businessId: cafe.businessId, now }))).toMatchObject({ deletedSurveyResponses: 0 });
      expect(await left(tx, [old, recent])).toEqual([old, recent]);

      vi.stubEnv("CONTENT_RETENTION_ENABLED", "true");
      expect(await asWorker(tx, () => runPrivacyRetentionSweep(cafe.context, { businessId: cafe.businessId, now }))).toMatchObject({ deletedSurveyResponses: 1 });
      expect(await left(tx, [old, recent])).toEqual([recent]);
    });
  });
});
