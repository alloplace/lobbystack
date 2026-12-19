import { randomUUID } from "node:crypto";

import { asc, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { businessMemberships, businesses, contacts, conversations, createDatabaseClient, inboxItems, messages, operatorNotificationDeliveries, users, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { takeMessageForStaff } from "../receptionistActions";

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
      // The alert reads the billing account for its sender: wait out a
      // billing storage test's DDL instead of deadlocking with it.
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

/** A business whose owner gets message alerts by email, a text conversation and a call's conversation with the same customer. */
async function seed(tx: DatabaseTransaction) {
  await asOwner(tx);
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Dental", timezone: "America/Toronto", businessType: "test", telemetryEnabled: false });
  const owner = randomUUID();
  const email = `owner.${owner}@example.test`;
  await tx.insert(users).values({ id: owner, email, normalizedEmail: email });
  await tx.insert(businessMemberships).values({ businessId, userId: owner, role: "business_owner" });
  const contactId = randomUUID();
  const textThread = randomUUID();
  const callThread = randomUUID();
  await tx.insert(contacts).values({ id: contactId, businessId, name: "Ana", phone: "+14165550134" });
  await tx.insert(conversations).values([{ id: textThread, businessId, contactId, channel: "sms" }, { id: callThread, businessId, contactId, channel: "voice" }]);
  await tx.insert(messages).values({ businessId, conversationId: textThread, direction: "inbound", channel: "sms", body: "Can someone call me about my crown?", status: "received" });
  const db = tx as unknown as Database;
  const thread = async (conversationId: string) => {
    await asOwner(tx);
    return await tx.select({ channel: messages.channel, body: messages.body }).from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt));
  };
  const alerts = async () => {
    await asOwner(tx);
    return await tx.select({ channel: operatorNotificationDeliveries.channel, destination: operatorNotificationDeliveries.destination, eventKey: operatorNotificationDeliveries.eventKey, subject: operatorNotificationDeliveries.subject, body: operatorNotificationDeliveries.body }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, businessId));
  };
  const item = async (inboxItemId: string) => {
    await asOwner(tx);
    return (await tx.select({ kind: inboxItems.kind, title: inboxItems.title, body: inboxItems.body, metadata: inboxItems.metadata }).from(inboxItems).where(eq(inboxItems.id, inboxItemId)))[0];
  };
  return { db, businessId, email, textThread, callThread, thread, alerts, item };
}

describe.skipIf(!client)("a message a texting customer leaves for the team", () => {
  it("files a text message and alerts the team, without a note in the customer's text thread", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, email, textThread, thread, alerts, item } = await seed(tx);
      await asWorker(tx);
      const taken = await takeMessageForStaff({ db }, { businessId, channel: "sms", message: "Please call me about my crown.", callerName: "Ana", callbackPhone: "+14165550134", conversationId: textThread });
      expect(taken.ok).toBe(true);
      // A note in the text thread would read, to the team and to the next reply, as if the customer wrote it.
      expect(await thread(textThread)).toEqual([{ channel: "sms", body: "Can someone call me about my crown?" }]);
      expect(await item(taken.inboxItemId)).toMatchObject({ kind: "voice_message", title: "Text message from Ana", body: "Callback: +14165550134\n\nPlease call me about my crown.", metadata: { channel: "sms", callerName: "Ana" } });
      expect(await alerts()).toEqual([{ channel: "email", destination: email, eventKey: `voiceMessage:${taken.inboxItemId}`, subject: "New message from a text conversation", body: "Someone texting the business left a message for the team. Open the inbox to review it." }]);
    });
  });

  it("still notes a call's message in the call's conversation, with the voice message alert", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, callThread, thread, alerts, item } = await seed(tx);
      await asWorker(tx);
      const taken = await takeMessageForStaff({ db }, { businessId, channel: "voice", message: "Please call me back.", callerName: "Ana", conversationId: callThread });
      expect(await thread(callThread)).toEqual([{ channel: "dashboard", body: "Please call me back." }]);
      expect((await item(taken.inboxItemId))?.title).toBe("Voice message from Ana");
      expect((await alerts()).map((alert) => alert.subject)).toEqual(["New voice message"]);
    });
  });
});
