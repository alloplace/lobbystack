import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { billingAccounts, billingPackDraws, billingPackPlans, billingPacks, billingTopUpDraws, billingUsageEvents, billingUsageMonths, businesses, createDatabaseClient, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { getBillingUsageStatus, reserveAlertSmsUsage } from "../billing";
import { grantTopUpInTransaction } from "../billingTopUps";
import { loadBusinessPlanLimits, periodKeyFor } from "../usage";
import { correctTextReplyUsage, reserveTextReplyUsage } from "./usage";

// The receptionist's replies to texts on their own allowance, against
// PostgreSQL (migration 0187): a plan's segments a month, a pack's for its
// whole length, nothing past them, nothing from a top-up and nothing for the
// billing provider. The other kinds' reservations are covered by the billing,
// pack and top-up tests, which this allowance must leave as they were.

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Text reply usage integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

const DAY = 86_400_000;

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  try {
    await client!.db.transaction(async (tx) => {
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

// Runs a step as the worker runtime role, as the reply job does.
async function asWorker<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  await tx.execute(sql`set local role lobbystack_worker`);
  const result = await run({ db: tx as unknown as Database });
  await tx.execute(sql`reset role`);
  return result;
}

async function inBusiness<T>(tx: DatabaseTransaction, businessId: string, run: (scoped: DatabaseTransaction) => Promise<T>): Promise<T> {
  return await asWorker(tx, (context) => withBusinessTransaction(context.db, { businessId, actorType: "worker" }, run));
}

async function business(tx: DatabaseTransaction, plan: "free_cloud" | "starter" = "free_cloud") {
  const businessId = randomUUID();
  const paid = plan === "starter";
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Text reply usage test", timezone: "UTC", businessType: "test", telemetryEnabled: false });
  await tx.insert(billingAccounts).values({ businessId, billingKey: `test:${businessId}`, plan, subscriptionState: paid ? "active" : null, billingInterval: paid ? "monthly" : null, subscriptionId: paid ? `sub_${businessId}` : null });
  return businessId;
}

/** A pack bought yesterday for 90 days, whose catalog row gives `replies` reply segments. */
async function pack(tx: DatabaseTransaction, businessId: string, replies: number) {
  const code = `pack_ai_${randomUUID().slice(0, 8)}`;
  await tx.insert(billingPackPlans).values({ code, status: "active", names: { en: "Test pack", fr: "Test pack", es: "Test pack", sr: "Test pack" }, voiceSec: 15_000, days: 90, smsSeg: 50, callsOut: 20, chatUnits: 50, kbBytes: 20 * 1_048_576, numbers: 1, receptionists: 1, aiSmsSeg: replies, termsHash: "0".repeat(64) });
  const paidAt = new Date(Date.now() - DAY);
  const [row] = await tx.insert(billingPacks).values({ businessId, pack: code, days: 90, provider: "stripe", providerRef: `pi_${randomUUID()}`, amountCents: 10_000, currency: "cad", secondsTotal: 15_000, smsSeg: 50, callsOut: 20, chatUnits: 50, kbBytes: 20 * 1_048_576, numbers: 1, receptionists: 1, paidAt, endsAt: new Date(paidAt.getTime() + 90 * DAY) }).returning({ id: billingPacks.id });
  return { id: row!.id, code };
}

const replyKey = () => `text_reply:${randomUUID()}`;

async function usageRow(tx: DatabaseTransaction, id: string) {
  const [row] = await tx.select({ usageKind: billingUsageEvents.usageKind, quantity: billingUsageEvents.quantity, billableQuantity: billingUsageEvents.billableQuantity, topUpQuantity: billingUsageEvents.topUpQuantity, syncStatus: billingUsageEvents.syncStatus }).from(billingUsageEvents).where(eq(billingUsageEvents.id, id));
  return row!;
}

describe.skipIf(!testUrl)("the receptionist's replies to texts on their own allowance", () => {
  it("gives a Starter business its plan's reply segments a month apart from its alert texts, and stops replies there with nothing billed", async () => {
    await rollbackTest(async (tx) => {
      const businessId = await business(tx, "starter");
      const { limits } = await inBusiness(tx, businessId, (scoped) => loadBusinessPlanLimits(scoped, businessId));
      const included = limits.aiSmsSegmentsIncluded!;
      expect(included).toBeGreaterThan(0);
      const first = await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey: replyKey(), estimatedSegments: included }));
      expect(first).toMatchObject({ allowed: true, errorCode: null, syncNeeded: false, plan: "starter", quantity: included });
      // Starter bills overage, but not past this allowance: the next reply is refused, and the team answers.
      const over = await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey: replyKey(), estimatedSegments: 1 }));
      expect(over).toMatchObject({ allowed: false, errorCode: "ai_sms_limit_reached" });
      expect((await asWorker(tx, (context) => reserveAlertSmsUsage(context, { businessId, sourceKey: `alert_sms:${randomUUID()}`, estimatedSegments: 1 }))).allowed).toBe(true);
      const status = await asWorker(tx, (context) => getBillingUsageStatus(context, { businessId }));
      expect(status).toMatchObject({ aiSmsSegmentsUsed: included, aiSmsSegmentsIncluded: included, aiSmsBlocked: true, alertSmsSegmentsUsed: 1, alertSmsBlocked: false, overageSpendCents: 0 });
      // The row never goes to the billing provider.
      expect(await usageRow(tx, first.usageEventId!)).toMatchObject({ usageKind: "ai_sms_segments", quantity: included, billableQuantity: 0, topUpQuantity: 0, syncStatus: "skipped" });
      const [month] = await tx.select({ used: billingUsageMonths.aiSmsSegmentsUsed, blocked: billingUsageMonths.aiSmsBlocked }).from(billingUsageMonths).where(and(eq(billingUsageMonths.businessId, businessId), eq(billingUsageMonths.periodKey, periodKeyFor())));
      expect(month).toEqual({ used: included, blocked: true });
    });
  });

  it("gives a reply's segments back when it was never sent, keeps a repeat to one reservation, and settles at the carrier's count", async () => {
    await rollbackTest(async (tx) => {
      const businessId = await business(tx, "starter");
      const { limits } = await inBusiness(tx, businessId, (scoped) => loadBusinessPlanLimits(scoped, businessId));
      const included = limits.aiSmsSegmentsIncluded!;
      const unsent = replyKey();
      const reserved = await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey: unsent, estimatedSegments: included }));
      const repeat = await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey: unsent, estimatedSegments: included }));
      expect(repeat.usageEventId).toBe(reserved.usageEventId);
      expect((await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey: replyKey(), estimatedSegments: 1 }))).allowed).toBe(false);
      await asWorker(tx, (context) => correctTextReplyUsage(context, { businessId, sourceKey: unsent, segments: 0 }));
      const sent = replyKey();
      expect((await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey: sent, estimatedSegments: 1 }))).allowed).toBe(true);
      // The carrier counted two: the reply keeps both, which the next reservations count.
      const settled = await asWorker(tx, (context) => correctTextReplyUsage(context, { businessId, sourceKey: sent, segments: 2 }));
      expect(await usageRow(tx, settled)).toMatchObject({ quantity: 2, syncStatus: "skipped" });
      expect(await asWorker(tx, (context) => getBillingUsageStatus(context, { businessId }))).toMatchObject({ aiSmsSegmentsUsed: 2, aiSmsBlocked: false });
    });
  });

  it("gives Free no replies, and a top-up pays for none", async () => {
    await rollbackTest(async (tx) => {
      const businessId = await business(tx);
      await inBusiness(tx, businessId, (scoped) => grantTopUpInTransaction(scoped, { businessId, grantor: { keyId: randomUUID(), partner: "lobbystack" }, grant: { voiceSec: 600, smsSeg: 100, callsOut: 10, chatUnits: 10, startsAt: new Date(), endsAt: null, note: "Spring promotion" } }));
      const sourceKey = replyKey();
      const refused = await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey, estimatedSegments: 1 }));
      expect(refused).toMatchObject({ allowed: false, errorCode: "ai_sms_limit_reached", plan: "free_cloud" });
      expect(await tx.select().from(billingTopUpDraws).where(eq(billingTopUpDraws.sourceKey, sourceKey))).toEqual([]);
      expect(await asWorker(tx, (context) => getBillingUsageStatus(context, { businessId }))).toMatchObject({ aiSmsSegmentsIncluded: 0, aiSmsSegmentsUsed: 0, aiSmsBlocked: true, topUp: { alertSmsSegments: { total: 100, used: 0, left: 100 } } });
    });
  });

  it("gives a business on a pack the replies its pack's catalog row gives, for the pack's whole length, drawn as its other allowances are", async () => {
    await rollbackTest(async (tx) => {
      const businessId = await business(tx);
      const bought = await pack(tx, businessId, 150);
      expect(await asWorker(tx, (context) => getBillingUsageStatus(context, { businessId }))).toMatchObject({ plan: "prepaid", aiSmsSegmentsIncluded: null, aiSmsBlocked: false, pack: { aiSmsSegments: { total: 150, used: 0, left: 150 } } });
      const sourceKey = replyKey();
      expect(await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey, estimatedSegments: 100 }))).toMatchObject({ allowed: true, plan: "prepaid", syncNeeded: false });
      const [drawn] = await tx.select({ used: billingPacks.aiSmsUsed }).from(billingPacks).where(eq(billingPacks.id, bought.id));
      expect(drawn?.used).toBe(100);
      expect(await tx.select({ kind: billingPackDraws.usageKind, amount: billingPackDraws.seconds }).from(billingPackDraws).where(eq(billingPackDraws.sourceKey, sourceKey))).toEqual([{ kind: "ai_sms_segments", amount: 100 }]);
      expect(await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey: replyKey(), estimatedSegments: 60 }))).toMatchObject({ allowed: false, errorCode: "ai_sms_limit_reached" });
      // A reply never sent gives its segments back to the pack.
      await asWorker(tx, (context) => correctTextReplyUsage(context, { businessId, sourceKey, segments: 0 }));
      const [givenBack] = await tx.select({ used: billingPacks.aiSmsUsed }).from(billingPacks).where(eq(billingPacks.id, bought.id));
      expect(givenBack?.used).toBe(0);
      // The pack reads its catalog row as it is now, so one the catalog raises gives the bought pack more.
      await tx.update(billingPackPlans).set({ aiSmsSeg: 300 }).where(eq(billingPackPlans.code, bought.code));
      expect(await asWorker(tx, (context) => getBillingUsageStatus(context, { businessId }))).toMatchObject({ pack: { aiSmsSegments: { total: 300, used: 0, left: 300 } } });
    });
  });

  it("gives no replies from a pack whose catalog row gives none", async () => {
    await rollbackTest(async (tx) => {
      const businessId = await business(tx);
      await pack(tx, businessId, 0);
      expect(await asWorker(tx, (context) => reserveTextReplyUsage(context, { businessId, sourceKey: replyKey(), estimatedSegments: 1 }))).toMatchObject({ allowed: false, errorCode: "ai_sms_limit_reached", plan: "prepaid" });
      expect(await asWorker(tx, (context) => getBillingUsageStatus(context, { businessId }))).toMatchObject({ aiSmsBlocked: true, pack: { aiSmsSegments: { total: 0, used: 0, left: 0 } } });
    });
  });
});
