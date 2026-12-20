import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, businessMemberships, businesses, contacts, conversations, createDatabaseClient, messages, textReplyRuns, textReplySettings, users, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { loadTextReplyModeInTransaction, saveTextReplyModeInTransaction } from "./settings";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Text reply integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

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

async function asWorker(tx: DatabaseTransaction) { await tx.execute(sql`reset role`); await tx.execute(sql`reset session authorization`); await tx.execute(sql`set local session authorization lobbystack_worker`); }
async function asApp(tx: DatabaseTransaction) { await tx.execute(sql`reset session authorization`); await tx.execute(sql`set local role lobbystack_app`); }
async function asOwner(tx: DatabaseTransaction) { await tx.execute(sql`reset role`); await tx.execute(sql`reset session authorization`); }

/** A business with an owner and a text conversation holding one text. */
async function seed(tx: DatabaseTransaction) {
  await asOwner(tx);
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Dental", timezone: "America/Toronto", businessType: "test", telemetryEnabled: false });
  const owner = randomUUID();
  const email = `owner.${owner}@example.test`;
  await tx.insert(users).values({ id: owner, email, normalizedEmail: email });
  await tx.insert(businessMemberships).values({ businessId, userId: owner, role: "business_owner" });
  const contactId = randomUUID();
  const conversationId = randomUUID();
  const textId = randomUUID();
  await tx.insert(contacts).values({ id: contactId, businessId, phone: "+14165550134" });
  await tx.insert(conversations).values({ id: conversationId, businessId, contactId, channel: "sms" });
  await tx.insert(messages).values({ id: textId, businessId, conversationId, direction: "inbound", channel: "sms", body: "Are you open Saturday?", status: "received" });
  const db = tx as unknown as Database;
  const asOperator = async <T>(userId: string, run: (appTx: DatabaseTransaction) => Promise<T>, inBusiness = businessId) => { await asApp(tx); return await withBusinessTransaction(db, { businessId: inBusiness, userId, actorType: "operator" }, run); };
  const asWorkerTx = async <T>(run: (workerTx: DatabaseTransaction) => Promise<T>) => { await asWorker(tx); return await withBusinessTransaction(db, { businessId, actorType: "worker" }, run); };
  return { db, businessId, owner, conversationId, textId, asOperator, asWorkerTx };
}

/** Runs a statement in a savepoint and returns its error, so the test's transaction carries on. */
async function failure(tx: DatabaseTransaction, run: (inner: DatabaseTransaction) => Promise<unknown>): Promise<string> {
  try {
    await tx.transaction(async (inner) => { await run(inner); });
  } catch (error) {
    return String((error as { cause?: unknown }).cause ?? error);
  }
  return "no error";
}

describe.skipIf(!testUrl)("the Answer texts setting and the reply runs, under RLS", () => {
  it("starts off, saves always and off again for the business's owner, and records each change once", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      expect(await shop.asOperator(shop.owner, async (appTx) => await loadTextReplyModeInTransaction(appTx, { businessId: shop.businessId }))).toBe("off");
      expect(await shop.asOperator(shop.owner, async (appTx) => await saveTextReplyModeInTransaction(appTx, { businessId: shop.businessId, mode: "always", audit: { actorUserId: shop.owner } }))).toEqual({ mode: "always", keptWithTeam: 0 });
      // Saving what is already saved changes nothing and records nothing.
      expect(await shop.asOperator(shop.owner, async (appTx) => await saveTextReplyModeInTransaction(appTx, { businessId: shop.businessId, mode: "always", audit: { actorUserId: shop.owner } }))).toEqual({ mode: "always", keptWithTeam: 0 });
      expect(await shop.asWorkerTx(async (workerTx) => await loadTextReplyModeInTransaction(workerTx, { businessId: shop.businessId }))).toBe("always");
      await shop.asOperator(shop.owner, async (appTx) => await saveTextReplyModeInTransaction(appTx, { businessId: shop.businessId, mode: "off", audit: { actorUserId: shop.owner } }));

      await asOwner(tx);
      expect(await tx.select({ mode: textReplySettings.mode, updatedByUserId: textReplySettings.updatedByUserId }).from(textReplySettings).where(eq(textReplySettings.businessId, shop.businessId))).toEqual([{ mode: "off", updatedByUserId: shop.owner }]);
      // Both rows share the test transaction's time, so their order is the database's to pick.
      const audit = await tx.select({ actorUserId: auditLogs.actorUserId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, shop.businessId), eq(auditLogs.eventType, "text_reply_settings.updated")));
      expect(audit).toHaveLength(2);
      expect(audit).toEqual(expect.arrayContaining([{ actorUserId: shop.owner, payload: { mode: "always", previous: "off" } }, { actorUserId: shop.owner, payload: { mode: "off", previous: "always" } }]));
    });
  });

  it("keeps each business's setting and runs to itself", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const other = await seed(tx);
      await shop.asOperator(shop.owner, async (appTx) => await saveTextReplyModeInTransaction(appTx, { businessId: shop.businessId, mode: "always", audit: { actorUserId: shop.owner } }));
      await shop.asWorkerTx(async (workerTx) => await workerTx.insert(textReplyRuns).values({ businessId: shop.businessId, conversationId: shop.conversationId, inboundMessageId: shop.textId, outcome: "quiet", reason: "switched_off" }));
      // Another business's owner, in their own business, sees neither.
      expect(await other.asOperator(other.owner, async (appTx) => await appTx.select().from(textReplySettings))).toEqual([]);
      expect(await other.asOperator(other.owner, async (appTx) => await appTx.select().from(textReplyRuns))).toEqual([]);
      // Nor can they read the first business's by naming it.
      expect(await other.asOperator(other.owner, async (appTx) => await loadTextReplyModeInTransaction(appTx, { businessId: shop.businessId }), shop.businessId)).toBe("off");
    });
  });

  it("lets only the worker record runs, once for each text", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const run = { businessId: shop.businessId, conversationId: shop.conversationId, inboundMessageId: shop.textId, outcome: "answered", segments: 2 } as const;
      await asApp(tx);
      await tx.execute(sql`select set_config('app.business_id', ${shop.businessId}, true), set_config('app.actor_type', 'operator', true), set_config('app.user_id', ${shop.owner}, true)`);
      expect(await failure(tx, async (inner) => await inner.insert(textReplyRuns).values(run))).toMatch(/permission denied/);
      await shop.asWorkerTx(async (workerTx) => await workerTx.insert(textReplyRuns).values(run));
      // A job that runs again can't answer the same text twice.
      expect(await failure(tx, async (inner) => await withBusinessTransaction(inner as unknown as Database, { businessId: shop.businessId, actorType: "worker" }, async (workerTx) => await workerTx.insert(textReplyRuns).values({ ...run, outcome: "quiet", segments: null })))).toMatch(/text_reply_runs_inbound_message_unique/);
      // An answer records its segments; a mode the setting doesn't know is refused.
      await asOwner(tx);
      const [second] = await tx.insert(messages).values({ businessId: shop.businessId, conversationId: shop.conversationId, direction: "inbound", channel: "sms", body: "And Sunday?", status: "received" }).returning({ id: messages.id });
      expect(await failure(tx, async (inner) => await inner.insert(textReplyRuns).values({ ...run, inboundMessageId: second!.id, segments: null }))).toMatch(/text_reply_runs_answered_segments/);
      expect(await failure(tx, async (inner) => await inner.insert(textReplySettings).values({ businessId: shop.businessId, mode: "outside_hours" }))).toMatch(/text_reply_settings_mode_check/);
    });
  });
});
