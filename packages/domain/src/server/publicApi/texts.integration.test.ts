import { randomInt, randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { aiTraces, businesses, businessMemberships, contacts, conversations, createDatabaseClient, messages, phoneNumbers, users, webhookEndpoints, webhookEvents, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { apiTextSchema, apiWebhookEventSchemas, EXPIRED_TEXT_BODY, type WebhookEventType } from "@lobbystack/shared";

import { markSmsFailed, markSmsSent, receiveInboundSms, updateSmsDeliveryStatus } from "../sms";
import { PublicApiError } from "./errors";
import { getAiTraceForApi, listAiTracesForApi, type ApiKeyCaller } from "./operations";
import { getTextForApi } from "./texts";
import { encryptWebhookSecret, generateWebhookSecret } from "./webhookTransport";

// Texts in the v1 API and its webhooks (docs/features/api-cli-integrations.md#read-texts):
// text.received for each text a customer sends, text.sent once each text to
// them goes out, and GET /texts/{text_id}. Against PostgreSQL with the
// worker's role, as Twilio's webhooks, the sending job and the API run.

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Text API integration tests require a dedicated local test database.");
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

/** A business with a number customers text, an owner, and webhook endpoints for the events named. */
async function seed(tx: DatabaseTransaction, subscribed: readonly WebhookEventType[]) {
  await asOwner(tx);
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Dental", timezone: "America/Toronto", businessType: "test", telemetryEnabled: false });
  const owner = randomUUID();
  const email = `owner.${owner}@example.test`;
  await tx.insert(users).values({ id: owner, email, normalizedEmail: email });
  await tx.insert(businessMemberships).values({ businessId, userId: owner, role: "business_owner" });
  const number = torontoNumber();
  await tx.insert(phoneNumbers).values({ businessId, e164: number });
  if (subscribed.length > 0) await tx.insert(webhookEndpoints).values({ businessId, url: `https://hooks.example.com/${randomUUID()}`, events: [...subscribed], status: "enabled", encryptedSecret: encryptWebhookSecret(generateWebhookSecret()) });
  const db = tx as unknown as Database;
  const caller: ApiKeyCaller = { businessId, apiKeyId: randomUUID() };
  return {
    businessId, owner, number, caller,
    /** A customer's text, as Twilio's webhook hands it on. */
    async text(from: string, body: string, providerMessageId = providerId(), media: Array<{ sid: string; contentType: string }> = []) {
      await asWorker(tx);
      return await receiveInboundSms({ db }, { businessId, providerMessageId, from, to: number, body, media, payload: {} });
    },
    /** A text to the customer waiting to go out: the receptionist's reply, the team's, or a fixed reply. */
    async queued(conversationId: string, sentBy: "receptionist" | "team" | "automatic", body: string) {
      await asOwner(tx);
      const [row] = await tx.insert(messages).values({ businessId, conversationId, direction: "outbound", channel: "sms", body, status: "sending", aiGenerated: sentBy === "receptionist", ...(sentBy === "team" ? { sentByUserId: owner } : {}), ...(sentBy === "automatic" ? { providerStatus: "compliance_reply" } : {}) }).returning({ id: messages.id });
      return row!.id;
    },
    /** The sending job's record that Twilio took a text. */
    async sent(messageId: string, providerMessageId: string) {
      await asWorker(tx);
      await markSmsSent({ db }, { businessId, messageId, providerMessageId });
    },
    /** Twilio's status callback for a text, as the status webhook hands it on. */
    async report(messageId: string, providerMessageId: string, providerStatus: string) {
      await asWorker(tx);
      return await updateSmsDeliveryStatus({ db }, { businessId, messageId, providerMessageId, providerStatus });
    },
    async conversationOf(phone: string) {
      await asOwner(tx);
      return (await tx.select({ id: conversations.id, contactId: conversations.contactId, receptionistId: conversations.receptionistId }).from(conversations).innerJoin(contacts, eq(contacts.id, conversations.contactId)).where(and(eq(conversations.businessId, businessId), eq(contacts.phone, phone))).limit(1))[0]!;
    },
    async events() {
      await asOwner(tx);
      return await tx.select({ type: webhookEvents.type, payload: webhookEvents.payload }).from(webhookEvents).where(eq(webhookEvents.businessId, businessId));
    },
    async get(textId: string) {
      await asWorker(tx);
      return await getTextForApi({ db }, caller, textId);
    },
    /** The v1 error asking for a text ends in, with the rest of the transaction intact. */
    async refused(textId: string) {
      await asWorker(tx);
      const error = await tx.transaction(async (inner) => { await getTextForApi({ db: inner as unknown as Database }, caller, textId); }).then(() => null, (thrown: unknown) => thrown);
      if (!(error instanceof PublicApiError)) throw new Error(`Expected a v1 error, got ${String(error)}`);
      return { status: error.status, code: error.code };
    },
  };
}

describe.skipIf(!client)("texts in the v1 API and its webhooks", () => {
  it("sends text.received with the customer's text to the endpoints that subscribe, once for each text Twilio hands on", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx, ["text.received"]);
      const quiet = await seed(tx, ["call.completed"]);
      const customer = torontoNumber();
      const providerMessageId = providerId();
      const received = await maple.text(customer, "Are you open Saturday?", providerMessageId);
      // Twilio retries a webhook it didn't hear back from: the same text again.
      expect(await maple.text(customer, "Are you open Saturday?", providerMessageId)).toEqual({ duplicate: true });
      await quiet.text(customer, "Hello?");

      const conversation = await maple.conversationOf(customer);
      const events = await maple.events();
      expect(events.map((event) => event.type)).toEqual(["text.received"]);
      const event = apiWebhookEventSchemas["text.received"].parse(events[0]!.payload);
      expect(event).toMatchObject({ type: "text.received", business_id: maple.businessId });
      expect(event.data).toEqual({
        id: received.messageId,
        conversation_id: conversation.id,
        contact_id: conversation.contactId,
        contact_phone: customer,
        receptionist_id: conversation.receptionistId,
        direction: "inbound",
        sent_by: "customer",
        body: "Are you open Saturday?",
        media: [],
        status: "received",
        created_at: expect.any(String),
      });
      // The other business has an endpoint, but not for texts.
      expect(await quiet.events()).toEqual([]);
    });
  });

  it("names the type of each picture or file a customer's text came with, until the text's content expires", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx, ["text.received"]);
      const media = (seed: string) => `ME${seed.repeat(16)}`;
      const received = await maple.text(torontoNumber(), "", providerId(), [{ sid: media("c3"), contentType: "image/jpeg" }, { sid: media("d4"), contentType: "video/mp4" }]);
      const files = [{ content_type: "image/jpeg" }, { content_type: "video/mp4" }];
      expect((await maple.get(received.messageId!)).media).toEqual(files);
      const [event] = await maple.events();
      expect(apiWebhookEventSchemas["text.received"].parse(event!.payload).data).toMatchObject({ body: "", media: files });
      // The API says which files came, not where they are: their SIDs stay out of it.
      expect(JSON.stringify(event!.payload)).not.toContain(media("c3"));
      await asOwner(tx);
      await tx.update(messages).set({ contentExpiresAt: new Date(Date.now() - 1_000) }).where(eq(messages.id, received.messageId!));
      expect(await maple.get(received.messageId!)).toMatchObject({ body: EXPIRED_TEXT_BODY, media: [] });
    });
  });

  it("sends text.sent once each text goes out, naming who wrote it, and never for one that didn't", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx, ["text.sent"]);
      const customer = torontoNumber();
      await maple.text(customer, "Can I book a cleaning?");
      const { id: conversationId } = await maple.conversationOf(customer);
      const reply = await maple.queued(conversationId, "receptionist", "Maple Dental's AI assistant: Sure, which day suits you?");
      const team = await maple.queued(conversationId, "team", "Hi, it's Sam from the front desk.");
      const fixed = await maple.queued(conversationId, "automatic", "Maple Dental: reply STOP to stop texts.");
      const never = await maple.queued(conversationId, "team", "This one never leaves.");
      const replyId = providerId();
      await maple.sent(reply, replyId);
      await maple.sent(team, providerId());
      await maple.sent(fixed, providerId());
      await asWorker(tx);
      await markSmsFailed({ db: tx as unknown as Database }, { businessId: maple.businessId, messageId: never, failure: { held: "opted_out" } });
      // Twilio's later callbacks for a text that went out change its status, not what was sent.
      expect(await maple.report(reply, replyId, "sent")).toBe(false);
      expect(await maple.report(reply, replyId, "delivered")).toBe(true);

      const events = await maple.events();
      const sent = events.map((event) => apiWebhookEventSchemas["text.sent"].parse(event.payload));
      expect(sent.map((event) => event.type)).toEqual(["text.sent", "text.sent", "text.sent"]);
      expect(sent.map((event) => [event.data.id, event.data.sent_by, event.data.direction, event.data.status])).toEqual(expect.arrayContaining([
        [reply, "receptionist", "outbound", "sent"],
        [team, "team", "outbound", "sent"],
        [fixed, "automatic", "outbound", "sent"],
      ]));
      expect(sent.find((event) => event.data.id === reply)?.data.body).toBe("Maple Dental's AI assistant: Sure, which day suits you?");
    });
  });

  it("sends text.sent once when Twilio's status callback comes before the sending job records the text", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx, ["text.sent"]);
      const customer = torontoNumber();
      await maple.text(customer, "Do you take walk-ins?");
      const { id: conversationId } = await maple.conversationOf(customer);
      const reply = await maple.queued(conversationId, "receptionist", "Maple Dental's AI assistant: We do, until 4.");
      const providerMessageId = providerId();
      expect(await maple.report(reply, providerMessageId, "delivered")).toBe(true);
      await maple.sent(reply, providerMessageId);
      // A text Twilio says failed never went out.
      const failed = await maple.queued(conversationId, "team", "Are you there?");
      expect(await maple.report(failed, providerId(), "failed")).toBe(true);

      const events = await maple.events();
      expect(events).toHaveLength(1);
      expect(apiWebhookEventSchemas["text.sent"].parse(events[0]!.payload).data).toMatchObject({ id: reply, sent_by: "receptionist", status: "delivered" });
    });
  });

  it("reads one text, either way, and refuses a website chat's message, another business's text and an unknown id", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx, []);
      const other = await seed(tx, []);
      const customer = torontoNumber();
      const received = await maple.text(customer, "What are your hours?");
      const conversation = await maple.conversationOf(customer);
      const team = await maple.queued(conversation.id, "team", "9 to 5, Monday to Friday.");
      const elsewhere = await other.text(torontoNumber(), "Hi");

      const read = await maple.get(received.messageId!);
      expect(apiTextSchema.parse(read)).toEqual(read);
      expect(read).toMatchObject({ id: received.messageId, conversation_id: conversation.id, contact_phone: customer, direction: "inbound", sent_by: "customer", body: "What are your hours?", status: "received" });
      expect(await maple.get(team.toUpperCase())).toMatchObject({ id: team, direction: "outbound", sent_by: "team", status: "sending" });

      await asOwner(tx);
      const [chat] = await tx.insert(conversations).values({ businessId: maple.businessId, channel: "web_chat" }).returning({ id: conversations.id });
      const [chatMessage] = await tx.insert(messages).values({ businessId: maple.businessId, conversationId: chat!.id, direction: "inbound", channel: "web_chat", body: "Hello from the website", status: "received" }).returning({ id: messages.id });
      expect(await maple.refused(chatMessage!.id)).toEqual({ status: 404, code: "not_found" });
      expect(await maple.refused(elsewhere.messageId!)).toEqual({ status: 404, code: "not_found" });
      expect(await maple.refused(randomUUID())).toEqual({ status: 404, code: "not_found" });

      // Once the plan no longer keeps its words, the text says so.
      await asOwner(tx);
      await tx.update(messages).set({ contentExpiresAt: new Date(Date.now() - 60_000) }).where(eq(messages.id, received.messageId!));
      expect((await maple.get(received.messageId!)).body).toBe(EXPIRED_TEXT_BODY);

      // A deleted contact leaves the text, without a contact or a number.
      await asOwner(tx);
      await tx.delete(contacts).where(eq(contacts.id, conversation.contactId!));
      expect(await maple.get(team)).toMatchObject({ contact_id: null, contact_phone: null, receptionist_id: conversation.receptionistId });
    });
  });

  it("keeps the AI traces of text replies, which hold the texts, from a key without texts:read", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seed(tx, []);
      const customer = torontoNumber();
      await maple.text(customer, "Can I book a cleaning?");
      const conversation = await maple.conversationOf(customer);
      await asOwner(tx);
      const [chat] = await tx.insert(conversations).values({ businessId: maple.businessId, channel: "web_chat" }).returning({ id: conversations.id });
      const expiresAt = new Date(Date.now() + 86_400_000);
      const [textTrace] = await tx.insert(aiTraces).values({ businessId: maple.businessId, kind: "chat_reply", channel: "sms", conversationId: conversation.id, input: "Customer: Can I book a cleaning?", output: "Yes, which day suits you?", expiresAt }).returning({ id: aiTraces.id });
      const [chatTrace] = await tx.insert(aiTraces).values({ businessId: maple.businessId, kind: "chat_reply", channel: "web_chat", conversationId: chat!.id, input: "Visitor: hi", output: "Hello!", expiresAt }).returning({ id: aiTraces.id });

      await asWorker(tx);
      const db = tx as unknown as Database;
      const ids = async (includeTexts: boolean) => (await listAiTracesForApi({ db }, maple.caller, { includeTexts })).data.map((trace) => trace.id);
      expect(await ids(false)).toEqual([chatTrace!.id]);
      expect((await ids(true)).sort()).toEqual([chatTrace!.id, textTrace!.id].sort());
      expect(await listAiTracesForApi({ db }, maple.caller, { conversationId: conversation.id, includeTexts: false })).toMatchObject({ data: [] });
      expect(await getAiTraceForApi({ db }, maple.caller, textTrace!.id, { includeTexts: true })).toMatchObject({ id: textTrace!.id, channel: "sms", input: "Customer: Can I book a cleaning?" });
      expect(await getAiTraceForApi({ db }, maple.caller, chatTrace!.id, { includeTexts: false })).toMatchObject({ id: chatTrace!.id });
      const refused = await tx.transaction(async (inner) => { await getAiTraceForApi({ db: inner as unknown as Database }, maple.caller, textTrace!.id, { includeTexts: false }); }).then(() => null, (thrown: unknown) => thrown);
      expect(refused).toBeInstanceOf(PublicApiError);
      expect(refused).toMatchObject({ status: 404, code: "not_found" });
    });
  });
});
