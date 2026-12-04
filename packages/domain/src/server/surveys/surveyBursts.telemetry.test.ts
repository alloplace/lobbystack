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

import { billingAccounts, conversations, createDatabaseClient, entryLinks, operatorNotificationDeliveries, rlsContextStatement, surveyResponses, users, widgetVisitors, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { SURVEY_DEFINITION_FORMAT, type SurveyDefinition } from "@lobbystack/shared";

import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { openChatSurveyResponse } from "./surveyAnswers";
import { createSurveyInTransaction, publishSurveyInTransaction } from "./surveys";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey burst alert telemetry tests require a dedicated local test database.");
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

/** A business with a published survey, a QR sign for it, and a way to start a chat from the sign's page as the route that answers a chat does, under the worker's own login. */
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
  await tx.execute(sql`reset role`);
  const [sign] = await tx.insert(entryLinks).values({ businessId, receptionistId: receptionist.id, code: `t${randomUUID().replace(/-/g, "").slice(0, 9)}`, label: "Front window" }).returning({ id: entryLinks.id });

  const chat = async (): Promise<string | undefined> => {
    const visitorId = randomUUID();
    await tx.insert(widgetVisitors).values({ id: visitorId, businessId });
    const [conversation] = await tx.insert(conversations).values({ businessId, widgetVisitorId: visitorId, channel: "web_chat", status: "open", automationState: "ai_active", receptionistId: receptionist.id }).returning({ id: conversations.id });
    await tx.execute(sql`set local session authorization lobbystack_worker`);
    try {
      return (await openChatSurveyResponse(context, { businessId, conversationId: conversation!.id, survey: { id: survey.id, versionId: survey.currentVersion!.id, definition }, receptionistId: receptionist.id, entryLinkId: sign!.id }))?.responseId;
    } finally {
      await tx.execute(sql`reset session authorization`);
    }
  };
  const started = async () => (await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.businessId, businessId))).map((row) => row.id);
  const alerts = async () => await tx.select({ eventKind: operatorNotificationDeliveries.eventKind }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, businessId));
  return { chat, started, alerts };
}

const failures = () => seen.adds.filter((entry) => entry.meter === "lobbystack-surveys" && entry.name === "lobbystack.surveys.burst_alert_failures");

describe.skipIf(!testUrl)("an alert for a burst that fails, on the path that starts a response", () => {
  beforeEach(() => {
    seen.adds.length = 0;
    seen.exceptions.length = 0;
    seen.failing = false;
  });

  it("counts and records the failure, and starts the response all the same", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seed(tx);
      // Nine responses from the sign: nothing to tell of, so nothing to fail.
      seen.failing = true;
      for (let index = 0; index < 9; index += 1) expect(await cafe.chat()).toBeTruthy();
      expect(failures()).toEqual([]);
      expect(seen.exceptions).toEqual([]);

      // The tenth makes a burst, and its alert fails in the database.
      const tenth = await cafe.chat();
      expect(tenth).toBeTruthy();
      expect(failures()).toEqual([{ meter: "lobbystack-surveys", name: "lobbystack.surveys.burst_alert_failures", value: 1 }]);
      expect(seen.exceptions).toEqual([{ message: expect.stringContaining("select 1 / 0"), attributes: { service: "surveys", operation: "burst_alert" } }]);
      // The response is there with the nine before it, and the write that started it went on working after the failure.
      expect(await cafe.started()).toHaveLength(10);
      expect(await cafe.started()).toContain(tenth);
      expect(await cafe.alerts()).toEqual([]);

      // The next response from the sign finds the burst again, and tells of it once the alert can be queued.
      seen.failing = false;
      expect(await cafe.chat()).toBeTruthy();
      expect(failures()).toHaveLength(1);
      expect(await cafe.alerts()).toEqual([{ eventKind: "surveyBurst" }]);
      expect(await cafe.started()).toHaveLength(11);
    });
  });
});
