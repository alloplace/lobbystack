import { randomInt, randomUUID } from "node:crypto";

import { asc, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { businessMemberships, businesses, contacts, conversations, createDatabaseClient, messages, operatorNotificationDeliveries, phoneNumbers, textReplySettings, users, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { updateSmsDeliveryStatus } from "../sms";

// A reply of the receptionist's that a carrier filtered (Twilio's 30007, in
// the status callback): the customer never got it, so the team gets the
// conversation and an alert that says why, and the operator a warning line.
// Against PostgreSQL with the worker's role, as the status webhook runs.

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
      // Alerts read the billing account: wait out a billing storage test's DDL instead of deadlocking with it.
      await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('lobbystack.billing_catalog'))`);
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

async function asWorker(tx: DatabaseTransaction) { await tx.execute(sql`reset role`); await tx.execute(sql`reset session authorization`); await tx.execute(sql`set local session authorization lobbystack_worker`); }
async function asOwner(tx: DatabaseTransaction) { await tx.execute(sql`reset role`); await tx.execute(sql`reset session authorization`); }

/** A Canadian local number in Toronto's 437 area code. */
const torontoNumber = () => `+1437${randomInt(2, 10)}${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;
const providerId = () => `SM${randomUUID().replace(/-/g, "")}`;

/** A business that answers texts, with an owner who gets alerts, and a customer's text conversation the receptionist has. */
async function seed(tx: DatabaseTransaction) {
  await asOwner(tx);
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Dental", timezone: "America/Toronto", businessType: "test", telemetryEnabled: false });
  const owner = randomUUID();
  const email = `owner.${owner}@example.test`;
  await tx.insert(users).values({ id: owner, email, normalizedEmail: email });
  await tx.insert(businessMemberships).values({ businessId, userId: owner, role: "business_owner" });
  await tx.insert(phoneNumbers).values({ businessId, e164: torontoNumber() });
  await tx.insert(textReplySettings).values({ businessId, mode: "always" });
  const [contact] = await tx.insert(contacts).values({ businessId, phone: torontoNumber() }).returning({ id: contacts.id });
  const conversationId = randomUUID();
  await tx.insert(conversations).values({ id: conversationId, businessId, contactId: contact!.id, channel: "sms" });
  await tx.insert(messages).values({ businessId, conversationId, direction: "inbound", channel: "sms", body: "Are you open Saturday?", status: "received" });
  const db = tx as unknown as Database;
  /** A text that went out to Twilio: the receptionist's reply, or the team's. */
  const sent = async (values: { aiGenerated: boolean }) => {
    await asOwner(tx);
    const providerMessageId = providerId();
    const [row] = await tx.insert(messages).values({ businessId, conversationId, direction: "outbound", channel: "sms", body: values.aiGenerated ? "Maple Dental's AI assistant: Yes, 9 to 1. Book at maple.example/book" : "Hi, it's Sam from the front desk.", status: "sent", providerMessageId, aiGenerated: values.aiGenerated, ...(values.aiGenerated ? {} : { sentByUserId: owner }) }).returning({ id: messages.id });
    return { id: row!.id, providerMessageId };
  };
  /** Twilio's status callback for a text, as the status webhook hands it on. */
  const report = async (text: { providerMessageId: string }, providerStatus: string, providerErrorCode?: string) => {
    await asWorker(tx);
    return await updateSmsDeliveryStatus({ db }, { businessId, providerMessageId: text.providerMessageId, providerStatus, ...(providerErrorCode ? { providerErrorCode } : {}) });
  };
  return {
    businessId, owner, conversationId, sent, report,
    async message(id: string) {
      await asOwner(tx);
      return (await tx.select({ status: messages.status, providerStatus: messages.providerStatus }).from(messages).where(eq(messages.id, id)))[0];
    },
    async alerts() {
      await asOwner(tx);
      return await tx.select({ eventKind: operatorNotificationDeliveries.eventKind, eventKey: operatorNotificationDeliveries.eventKey, subject: operatorNotificationDeliveries.subject, body: operatorNotificationDeliveries.body }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, businessId)).orderBy(asc(operatorNotificationDeliveries.eventKey));
    },
    async conversation() {
      await asOwner(tx);
      return (await tx.select({ state: conversations.automationState, pausedBy: conversations.automationPausedByUserId, teamRequestedAt: conversations.teamRequestedAt }).from(conversations).where(eq(conversations.id, conversationId)))[0];
    },
    async takeOver(by: string) {
      await asOwner(tx);
      await tx.update(conversations).set({ automationState: "human_handoff", automationPausedAt: new Date(), automationPausedByUserId: by }).where(eq(conversations.id, conversationId));
    },
  };
}

/** The warning lines logged while a run lasts, as JSON. */
async function warnings(run: () => Promise<unknown>): Promise<Array<Record<string, unknown>>> {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  try {
    await run();
    return warn.mock.calls.flatMap(([line]) => { try { return [JSON.parse(String(line)) as Record<string, unknown>]; } catch { return []; } });
  } finally {
    warn.mockRestore();
  }
}

describe.skipIf(!client)("a reply a carrier filtered", () => {
  it("hands the conversation to the team, tells it why beside the failed-text alert, and warns the operator", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const reply = await shop.sent({ aiGenerated: true });
      const logged = await warnings(async () => expect(await shop.report(reply, "undelivered", "30007")).toBe(true));
      expect(await shop.message(reply.id)).toEqual({ status: "undelivered", providerStatus: "undelivered:30007" });
      expect(await shop.conversation()).toEqual({ state: "human_handoff", pausedBy: null, teamRequestedAt: null });
      expect(await shop.alerts()).toEqual([
        { eventKind: "aiReplyFailed", eventKey: `aiReplyFailed:filtered:${reply.id}`, subject: "A carrier blocked a reply", body: expect.stringContaining("filtered one of the receptionist's replies") },
        { eventKind: "smsFailed", eventKey: `smsFailed:${reply.id}`, subject: "SMS delivery failed", body: "A message could not be delivered. Open the inbox to review it." },
      ]);
      expect(logged.filter((line) => line.message === "text_reply.filtered")).toEqual([{ level: "warn", message: "text_reply.filtered", businessId: shop.businessId, conversationId: shop.conversationId, replyMessageId: reply.id }]);
      // Twilio's callback again changes nothing and alerts nobody twice.
      expect(await shop.report(reply, "undelivered", "30007")).toBe(false);
      expect(await shop.alerts()).toHaveLength(2);
    });
  });

  it("leaves a conversation a team member took over in their hands", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const reply = await shop.sent({ aiGenerated: true });
      await shop.takeOver(shop.owner);
      await shop.report(reply, "failed", "30007");
      expect(await shop.conversation()).toEqual({ state: "human_handoff", pausedBy: shop.owner, teamRequestedAt: null });
      expect((await shop.alerts()).map((alert) => alert.eventKey)).toEqual([`aiReplyFailed:filtered:${reply.id}`, `smsFailed:${reply.id}`]);
    });
  });

  it("keeps the code of any text Twilio couldn't deliver, and treats the team's texts and other errors as before", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const team = await shop.sent({ aiGenerated: false });
      const unreachable = await shop.sent({ aiGenerated: true });
      const delivered = await shop.sent({ aiGenerated: true });
      const logged = await warnings(async () => {
        await shop.report(team, "undelivered", "30007");
        await shop.report(unreachable, "undelivered", "30003");
        await shop.report(delivered, "delivered");
      });
      expect(await shop.message(team.id)).toEqual({ status: "undelivered", providerStatus: "undelivered:30007" });
      expect(await shop.message(unreachable.id)).toEqual({ status: "undelivered", providerStatus: "undelivered:30003" });
      expect(await shop.message(delivered.id)).toEqual({ status: "delivered", providerStatus: "delivered" });
      expect(await shop.conversation()).toEqual({ state: "ai_active", pausedBy: null, teamRequestedAt: null });
      expect((await shop.alerts()).map((alert) => alert.eventKey)).toEqual([`smsFailed:${team.id}`, `smsFailed:${unreachable.id}`].sort());
      expect(logged.filter((line) => line.message === "text_reply.filtered")).toEqual([]);
    });
  });
});
