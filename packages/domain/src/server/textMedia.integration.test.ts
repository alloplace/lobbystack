import { randomInt, randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { businesses, conversations, createDatabaseClient, messages, outboxMessages, phoneNumbers, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { listConversationsInTransaction, readConversationThreadInTransaction } from "./conversations";
import { runPrivacyRetentionSweep } from "./privacy";
import { receiveInboundSms } from "./sms";
import { loadTextMediaInTransaction } from "./textMedia";

// The pictures and files texts come with (docs/features/sms.md#see-the-pictures-people-text):
// each kept by its SIDs at Twilio, found again for the business's own team,
// counted in the Messages list, and deleted at Twilio once the text's
// content expires. Against PostgreSQL with the worker's role, as Twilio's
// webhook and the retention sweep run.

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Text media integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });
afterEach(() => { vi.unstubAllEnvs(); });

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

const hex = () => randomUUID().replace(/-/g, "");
const messageSid = () => `MM${hex()}`;
const mediaSid = () => `ME${hex()}`;
/** A Canadian local number in Toronto's 437 area code. */
const torontoNumber = () => `+1437${randomInt(2, 10)}${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;

async function seed(tx: DatabaseTransaction) {
  await asOwner(tx);
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Dental", timezone: "America/Toronto", businessType: "test" });
  const number = torontoNumber();
  await tx.insert(phoneNumbers).values({ businessId, e164: number });
  const db = tx as unknown as Database;
  return {
    businessId, db,
    /** A customer's text as Twilio's webhook hands it on, with the media it kept. */
    async text(body: string, media: Array<{ sid: string; contentType: string }> = [], sid = messageSid()) {
      await asWorker(tx);
      const received = await receiveInboundSms({ db }, { businessId, providerMessageId: sid, from: "+14165550100", to: number, body, media, payload: { NumMedia: media.length } });
      return { id: received.messageId!, sid };
    },
  };
}

describe.skipIf(!testUrl)("text media", () => {
  it("keeps the pictures and files a text came with by their SIDs, and nothing for a text without", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx);
      const photo = { sid: mediaSid(), contentType: "image/jpeg" };
      const clip = { sid: mediaSid(), contentType: "video/mp4" };
      const withMedia = await maple.text("", [photo, clip]);
      const plain = await maple.text("Are you open Sunday?");
      await asOwner(tx);
      const rows = await tx.select({ id: messages.id, media: messages.media }).from(messages).where(eq(messages.businessId, maple.businessId));
      expect(Object.fromEntries(rows.map((row) => [row.id, row.media]))).toEqual({ [withMedia.id]: [photo, clip], [plain.id]: null });
    });
  });

  it("finds one of a customer's text's files for the business's team by its place, while the text's content lasts", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx);
      const other = await seed(tx);
      const photo = { sid: mediaSid(), contentType: "image/png" };
      const clip = { sid: mediaSid(), contentType: "video/mp4" };
      const text = await maple.text("Is this the right door?", [photo, clip]);
      await asWorker(tx);
      expect(await loadTextMediaInTransaction(tx, { businessId: maple.businessId, messageId: text.id, index: 0 })).toEqual({ messageSid: text.sid, mediaSid: photo.sid, contentType: "image/png" });
      expect(await loadTextMediaInTransaction(tx, { businessId: maple.businessId, messageId: text.id, index: 1 })).toEqual({ messageSid: text.sid, mediaSid: clip.sid, contentType: "video/mp4" });
      expect(await loadTextMediaInTransaction(tx, { businessId: maple.businessId, messageId: text.id, index: 2 })).toBeNull();
      // Another business never finds it, even by its id.
      expect(await loadTextMediaInTransaction(tx, { businessId: other.businessId, messageId: text.id, index: 0 })).toBeNull();
      await asOwner(tx);
      await tx.update(messages).set({ contentExpiresAt: new Date(Date.now() - 1_000) }).where(eq(messages.id, text.id));
      await asWorker(tx);
      expect(await loadTextMediaInTransaction(tx, { businessId: maple.businessId, messageId: text.id, index: 0 })).toBeNull();
    });
  });

  it("gives the thread each message's files and the Messages list the type of the latest text's first", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx);
      const photo = { sid: mediaSid(), contentType: "image/jpeg" };
      const hello = await maple.text("Hi");
      const text = await maple.text("", [photo]);
      // Both were saved in this one transaction, at one time: the first goes a minute earlier.
      await asOwner(tx);
      await tx.update(messages).set({ createdAt: sql`${messages.createdAt} - interval '1 minute'` }).where(eq(messages.id, hello.id));
      await asWorker(tx);
      const [conversation] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.businessId, maple.businessId));
      const thread = await readConversationThreadInTransaction(tx, { businessId: maple.businessId, conversationId: conversation!.id });
      expect(thread.map((message) => [message.body, message.media])).toEqual([["Hi", null], ["", [photo]]]);
      const list = await listConversationsInTransaction(tx, { businessId: maple.businessId, limit: 10, offset: 0, archived: false });
      expect(list.messages).toEqual([expect.objectContaining({ id: text.id, body: "", mediaType: "image/jpeg" })]);
      // A text without files names none: this one comes a minute later.
      const thanks = await maple.text("Thanks!");
      await asOwner(tx);
      await tx.update(messages).set({ createdAt: sql`${messages.createdAt} + interval '1 minute'` }).where(eq(messages.id, thanks.id));
      await asWorker(tx);
      expect((await listConversationsInTransaction(tx, { businessId: maple.businessId, limit: 10, offset: 0, archived: false })).messages).toEqual([expect.objectContaining({ body: "Thanks!", mediaType: null })]);
    });
  });

  it("asks for Twilio's copy of a text's files to be deleted when its content expires, and only then", async () => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", "true");
    await rollbackTest(async (tx) => {
      const maple = await seed(tx);
      const expiring = [{ sid: mediaSid(), contentType: "image/jpeg" }, { sid: mediaSid(), contentType: "image/gif" }];
      const expired = await maple.text("Here is the leak", expiring);
      const kept = await maple.text("And the other one", [{ sid: mediaSid(), contentType: "image/png" }]);
      const now = new Date();
      await asOwner(tx);
      await tx.update(messages).set({ contentExpiresAt: new Date(now.getTime() - 60_000) }).where(eq(messages.id, expired.id));
      await tx.update(messages).set({ contentExpiresAt: new Date(now.getTime() + 86_400_000) }).where(eq(messages.id, kept.id));
      await asWorker(tx);
      expect(await runPrivacyRetentionSweep(maple, { businessId: maple.businessId, now })).toMatchObject({ scrubbedMessages: 1 });
      // The sweep runs again tomorrow and finds nothing more to ask.
      expect(await runPrivacyRetentionSweep(maple, { businessId: maple.businessId, now })).toMatchObject({ scrubbedMessages: 0 });
      await asOwner(tx);
      const jobs = await tx.select({ topic: outboxMessages.topic, aggregateId: outboxMessages.aggregateId, dedupeKey: outboxMessages.dedupeKey, payload: outboxMessages.payload }).from(outboxMessages)
        .where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "sms.deleteMedia")));
      expect(jobs).toEqual([{ topic: "sms.deleteMedia", aggregateId: expired.id, dedupeKey: `message:${expired.id}:deleteMedia`, payload: { messageSid: expired.sid, mediaSids: expiring.map((item) => item.sid) } }]);
      const rows = await tx.select({ id: messages.id, media: messages.media }).from(messages).where(eq(messages.businessId, maple.businessId));
      expect(Object.fromEntries(rows.map((row) => [row.id, row.media]))).toEqual({ [expired.id]: null, [kept.id]: [{ sid: expect.any(String), contentType: "image/png" }] });
    });
  });

  it("asks for nothing where content retention is switched off", async () => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", "false");
    await rollbackTest(async (tx) => {
      const maple = await seed(tx);
      const text = await maple.text("Photo", [{ sid: mediaSid(), contentType: "image/jpeg" }]);
      await asOwner(tx);
      await tx.update(messages).set({ contentExpiresAt: new Date(Date.now() - 60_000) }).where(eq(messages.id, text.id));
      await asWorker(tx);
      await runPrivacyRetentionSweep(maple, { businessId: maple.businessId, now: new Date() });
      await asOwner(tx);
      expect(await tx.select().from(outboxMessages).where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "sms.deleteMedia")))).toEqual([]);
    });
  });
});
