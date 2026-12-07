import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({
  adds: [] as Array<{ meter: string; name: string; value: number }>,
  exceptions: [] as Array<{ message: string; attributes: Record<string, unknown> | undefined }>,
  /** Whether queueing an alert fails, as it would with the database or the team's settings in a state nobody foresaw. */
  failing: false,
}));

// Record every counter the production code creates and every exception it records; other instruments are no-ops.
vi.mock("@lobbystack/telemetry/node", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lobbystack/telemetry/node")>()),
  getMeter: (meter = "lobbystack") => ({
    createCounter: (name: string) => ({ add: (value: number) => seen.adds.push({ meter, name, value }) }),
    createHistogram: () => ({ record: () => undefined }),
    createUpDownCounter: () => ({ add: () => undefined }),
    createObservableGauge: () => ({ addCallback: () => undefined }),
  }),
  recordException: (error: unknown, attributes?: Record<string, unknown>) => { seen.exceptions.push({ message: error instanceof Error ? error.message : String(error), attributes }); },
}));

// Queueing an alert is the real thing, until a test makes it fail in the database itself: a statement that fails there spoils everything since the last savepoint.
vi.mock("../notifications", async (importOriginal) => {
  const real = await importOriginal<typeof import("../notifications")>();
  const { sql: statement } = await import("drizzle-orm");
  return {
    ...real,
    queueOperatorAlertInTransaction: async (...args: Parameters<typeof real.queueOperatorAlertInTransaction>) => {
      if (seen.failing) await args[0].execute(statement`select 1 / 0`);
      return await real.queueOperatorAlertInTransaction(...args);
    },
  };
});

import { billingAccounts, calls, contacts, conversations, createDatabaseClient, operatorNotificationDeliveries, rlsContextStatement, surveyAnswers, surveyResponseCohorts, surveyResponses, users, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { SURVEY_DEFINITION_FORMAT, type SurveyDefinition } from "@lobbystack/shared";

import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { createSurveyCohortInTransaction } from "./surveyCohorts";
import { saveCallSurveyFill } from "./surveyFill";
import { startSurveyResponse } from "./surveyResponses";
import { createSurveyInTransaction, publishSurveyInTransaction } from "./surveys";

/** Each contact gets the next number: two random ones in one business could match, which `contacts_business_phone_unique` refuses. */
let phonesMade = 0;
const nextPhone = () => `+1604555${String(++phonesMade).padStart(4, "0")}`;

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey cohort alert telemetry tests require a dedicated local test database.");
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

const definition: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  audience: "the café's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 2,
  questions: [{ key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true }],
};

/** A business with a published survey and a cohort for its low scores that tells the team, and a way to run a call through the survey as the worker does, from its start to the reading of its answers. */
async function seed(tx: DatabaseTransaction) {
  const userId = randomUUID();
  const email = `${userId}@example.invalid`;
  await tx.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Riley Owner" });
  await tx.execute(sql`set local role lobbystack_app`);
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name: "Kitsilano Coffee", timezone: "America/Regina", businessType: "restaurant", deploymentMode: "cloud" });
  await tx.execute(sql`reset role`);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  // The owner's own steps in the dashboard, under the business's row level security.
  await tx.execute(sql`set local role lobbystack_app`);
  await tx.execute(rlsContextStatement({ userId, businessId, actorType: "operator" }));
  const actor = { businessId, actorUserId: userId };
  const receptionist = await createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: `visits-${userId.slice(0, 8)}` } });
  const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback", draft: definition } });
  const survey = await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
  const cohort = await createSurveyCohortInTransaction(tx, { ...actor, surveyId: survey.id, cohort: { name: "Detractors", description: "", rule: { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] }, alert: "team" } });
  await tx.execute(sql`reset role`);

  /** A phone call that ran the survey and gave this score: whether its reading was saved, and the response's id. */
  const called = async (score: number): Promise<{ saved: boolean; responseId: string }> => {
    const [contact] = await tx.insert(contacts).values({ businessId, phone: nextPhone() }).returning({ id: contacts.id });
    const [conversation] = await tx.insert(conversations).values({ businessId, contactId: contact!.id, channel: "voice", receptionistId: receptionist.id }).returning({ id: conversations.id });
    const [call] = await tx.insert(calls).values({ businessId, conversationId: conversation!.id, contactId: contact!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date(), receptionistId: receptionist.id }).returning({ id: calls.id });
    await tx.execute(sql`set local session authorization lobbystack_worker`);
    try {
      const responseId = (await startSurveyResponse(context, { businessId, surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: receptionist.id, callId: call!.id, channel: "voice" }))!;
      const saved = await saveCallSurveyFill(context, { businessId, responseId, entries: [{ key: "recommend", status: "answered", value: score, quote: "", source: "voice" }], status: "completed" });
      return { saved, responseId };
    } finally {
      await tx.execute(sql`reset session authorization`);
    }
  };
  const response = async (responseId: string) => ({
    status: (await tx.select({ status: surveyResponses.status }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0]?.status,
    answers: (await tx.select({ value: surveyAnswers.value }).from(surveyAnswers).where(eq(surveyAnswers.responseId, responseId))).map((row) => row.value),
    cohorts: (await tx.select({ cohortId: surveyResponseCohorts.cohortId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.responseId, responseId))).map((row) => row.cohortId),
  });
  const alerts = async () => await tx.select({ eventKind: operatorNotificationDeliveries.eventKind }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, businessId));
  return { cohortId: cohort.id, called, response, alerts };
}

const failures = () => seen.adds.filter((entry) => entry.meter === "lobbystack-surveys" && entry.name === "lobbystack.surveys.cohort_alert_failures");

describe.skipIf(!testUrl)("an alert for a cohort that fails, on the path that settles a response", () => {
  beforeEach(() => {
    seen.adds.length = 0;
    seen.exceptions.length = 0;
    seen.failing = false;
  });

  it("counts and records the failure, and saves the response and its place in the cohort all the same", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seed(tx);
      // A high score joins no cohort: nothing to tell of, so nothing to fail.
      seen.failing = true;
      expect((await cafe.called(9)).saved).toBe(true);
      expect(failures()).toEqual([]);
      expect(seen.exceptions).toEqual([]);

      // A low score joins the cohort, and its alert fails in the database.
      const low = await cafe.called(3);
      expect(low.saved).toBe(true);
      expect(failures()).toEqual([{ meter: "lobbystack-surveys", name: "lobbystack.surveys.cohort_alert_failures", value: 1 }]);
      expect(seen.exceptions).toEqual([{ message: expect.stringContaining("select 1 / 0"), attributes: { service: "surveys", operation: "cohort_alert" } }]);
      // The reading is saved, with its answer and its place in the cohort, and the write that saved it went on working after the failure.
      expect(await cafe.response(low.responseId)).toEqual({ status: "completed", answers: [3], cohorts: [cafe.cohortId] });
      expect(await cafe.alerts()).toEqual([]);

      // The next low score tells the team once the alert can be queued.
      seen.failing = false;
      const next = await cafe.called(2);
      expect(next.saved).toBe(true);
      expect(failures()).toHaveLength(1);
      expect(await cafe.response(next.responseId)).toEqual({ status: "completed", answers: [2], cohorts: [cafe.cohortId] });
      expect(await cafe.alerts()).toEqual([{ eventKind: "surveyCohort" }]);
    });
  });
});
