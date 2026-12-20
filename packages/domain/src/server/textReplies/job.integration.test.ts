import { randomInt, randomUUID } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { auditLogs, billingAccounts, billingUsageEvents, businessMemberships, businesses, contacts, conversations, createDatabaseClient, entryLinks, messages, operatorNotificationDeliveries, outboxMessages, phoneNumbers, receptionistProfiles, smsConsentEvents, textReplyRuns, textReplySettings, unitEconomicsEvents, unitEconomicsRollups, users, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { entryLinkCode } from "@lobbystack/shared";

import { appendMessage } from "../conversations";
import { recordAiGenerationEvent } from "../productEvents";
import { markSmsFailed, receiveInboundSms, recordSmsProviderPricing, updateSmsDeliveryStatus } from "../sms";
import { describeTextReplyActions, loadTextReplyWork, recordAssistantOptOut, recordQuietTextReply, saveTextReply, startTextReplyWriting } from "./job";
import { saveTextReplyModeInTransaction, textReplyNumberInTransaction, textsFromCanadianNumberInTransaction } from "./settings";
import { refreshUnitEconomicsMonth } from "../unitEconomics";
import { holdTextReplyUsage, textReplyUsageKey } from "./usage";

// The reply job's reads and writes, the webhook's step and the team's
// take-over, against PostgreSQL with the worker's and the app's roles.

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
afterEach(() => { vi.unstubAllEnvs(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  try {
    await client!.db.transaction(async (tx) => {
      // Alerts and saved messages read the billing account: wait out a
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
async function asApp(tx: DatabaseTransaction) { await tx.execute(sql`reset session authorization`); await tx.execute(sql`set local role lobbystack_app`); }
async function asOwner(tx: DatabaseTransaction) { await tx.execute(sql`reset role`); await tx.execute(sql`reset session authorization`); }

/** The work the job reads for a text, in tests where no try of the job was writing its reply: never the interrupted shape. */
async function loadWork(context: { db: Database }, input: Parameters<typeof loadTextReplyWork>[1]) {
  const loaded = await loadTextReplyWork(context, input);
  if (loaded && "interrupted" in loaded) throw new Error("The text's reply was interrupted.");
  return loaded;
}

/** A Canadian local number in Toronto's 437 area code. */
const torontoNumber = () => `+1437${randomInt(2, 10)}${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
/** Today in the seeded business's time zone, which the once-a-day alerts key on. */
const today = () => DateTime.now().setZone("America/Toronto").toISODate()!;

/**
 * A business that answers texts, with an owner who gets alerts by email, a
 * Canadian local number and a customer's text conversation holding one text
 * from five minutes ago.
 */
async function seed(tx: DatabaseTransaction, options: { number?: string; mode?: "off" | "always"; texter?: string } = {}) {
  await asOwner(tx);
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Dental", timezone: "America/Toronto", businessType: "test", telemetryEnabled: false });
  const owner = randomUUID();
  const email = `owner.${owner}@example.test`;
  await tx.insert(users).values({ id: owner, email, normalizedEmail: email });
  await tx.insert(businessMemberships).values({ businessId, userId: owner, role: "business_owner" });
  const number = options.number ?? torontoNumber();
  await tx.insert(phoneNumbers).values({ businessId, e164: number });
  if ((options.mode ?? "always") === "always") await tx.insert(textReplySettings).values({ businessId, mode: "always" });
  const contactId = randomUUID();
  const texter = options.texter ?? torontoNumber();
  const conversationId = randomUUID();
  await tx.insert(contacts).values({ id: contactId, businessId, phone: texter });
  await tx.insert(conversations).values({ id: conversationId, businessId, contactId, channel: "sms" });
  const db = tx as unknown as Database;
  const insert = async (values: { body: string; direction: "inbound" | "outbound"; at: Date; aiGenerated?: boolean; sentByUserId?: string; providerStatus?: string; conversation?: string }) => {
    await asOwner(tx);
    const [row] = await tx.insert(messages).values({ businessId, conversationId: values.conversation ?? conversationId, direction: values.direction, channel: "sms", body: values.body, status: values.direction === "inbound" ? "received" : "sent", aiGenerated: values.aiGenerated ?? false, ...(values.sentByUserId ? { sentByUserId: values.sentByUserId } : {}), ...(values.providerStatus ? { providerStatus: values.providerStatus } : {}), createdAt: values.at }).returning({ id: messages.id });
    return row!.id;
  };
  const textId = await insert({ body: "Are you open Saturday?", direction: "inbound", at: minutesAgo(5) });
  const keys = { businessId, conversationId, messageId: textId, receptionistId: null };
  return {
    db, businessId, owner, email, number, texter, contactId, conversationId, textId, keys, insert,
    async alerts() {
      await asOwner(tx);
      return await tx.select({ eventKey: operatorNotificationDeliveries.eventKey, subject: operatorNotificationDeliveries.subject, body: operatorNotificationDeliveries.body }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, businessId)).orderBy(asc(operatorNotificationDeliveries.createdAt), asc(operatorNotificationDeliveries.eventKey));
    },
    async outbox(topic: string) {
      await asOwner(tx);
      return await tx.select({ payload: outboxMessages.payload, availableAt: outboxMessages.availableAt, dedupeKey: outboxMessages.dedupeKey }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, topic)));
    },
    async marks() {
      await asOwner(tx);
      return await tx.select({ inboundMessageId: textReplyRuns.inboundMessageId, outcome: textReplyRuns.outcome, modelUsed: textReplyRuns.modelUsed }).from(textReplyRuns).where(eq(textReplyRuns.businessId, businessId)).orderBy(asc(textReplyRuns.createdAt));
    },
    async runs() {
      await asOwner(tx);
      return await tx.select({ inboundMessageId: textReplyRuns.inboundMessageId, outcome: textReplyRuns.outcome, reason: textReplyRuns.reason, segments: textReplyRuns.segments, replyMessageId: textReplyRuns.replyMessageId }).from(textReplyRuns).where(eq(textReplyRuns.businessId, businessId)).orderBy(asc(textReplyRuns.createdAt));
    },
    async conversation(id: string = conversationId) {
      await asOwner(tx);
      return (await tx.select({ state: conversations.automationState, pausedAt: conversations.automationPausedAt, pausedBy: conversations.automationPausedByUserId, teamRequestedAt: conversations.teamRequestedAt }).from(conversations).where(eq(conversations.id, id)))[0];
    },
    async thread() {
      await asOwner(tx);
      return await tx.select({ id: messages.id, direction: messages.direction, body: messages.body, aiGenerated: messages.aiGenerated, providerStatus: messages.providerStatus }).from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt));
    },
    async contact() {
      await asOwner(tx);
      return (await tx.select({ consent: contacts.smsConsentStatus, source: contacts.smsConsentSource }).from(contacts).where(eq(contacts.id, contactId)))[0];
    },
    async handOver(at: Date, values: { teamRequestedAt?: Date; by?: string } = {}) {
      await asOwner(tx);
      await tx.update(conversations).set({ automationState: "human_handoff", automationPausedAt: at, automationPausedByUserId: values.by ?? null, teamRequestedAt: values.teamRequestedAt ?? null }).where(eq(conversations.id, conversationId));
    },
  };
}

/** Today's alert for a text, as every text got before replies. */
const todaysAlert = (messageId: string) => ({ eventKey: `pausedSms:${messageId}`, subject: "New message needs a reply", body: "A customer sent a message. Open the inbox to respond." });

describe.skipIf(!client)("the webhook's step: who answers a text", () => {
  const receive = async (tx: DatabaseTransaction, shop: Awaited<ReturnType<typeof seed>>, values: { textReplies: boolean; body?: string; numMedia?: number }) => {
    await asWorker(tx);
    const received = await receiveInboundSms({ db: shop.db }, { businessId: shop.businessId, providerMessageId: `SM${randomUUID().replace(/-/g, "")}`, from: shop.texter, to: shop.number, body: values.body ?? "Do you take new patients?", payload: { NumMedia: values.numMedia ?? 0 }, textReplies: values.textReplies });
    return received.messageId!;
  };

  it("queues the reply job 8 seconds after the text instead of the team's alert", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const before = Date.now();
      const messageId = await receive(tx, shop, { textReplies: true, numMedia: 1 });
      const after = Date.now();
      const [job] = await shop.outbox("sms.answer");
      expect(job).toMatchObject({ payload: { messageId, hasMedia: true, to: shop.number }, dedupeKey: `message:${messageId}:answer` });
      expect(job!.availableAt.getTime()).toBeGreaterThanOrEqual(before + 8_000);
      expect(job!.availableAt.getTime()).toBeLessThanOrEqual(after + 8_000);
      expect(await shop.alerts()).toEqual([]);
    });
  });

  it("alerts the team as before with the deployment's switch off, with Answer texts off, and on a number that isn't Canadian", async () => {
    await rollbackTest(async (tx) => {
      const switchedOff = await seed(tx);
      const first = await receive(tx, switchedOff, { textReplies: false });
      expect(await switchedOff.alerts()).toEqual([todaysAlert(first)]);
      expect(await switchedOff.outbox("sms.answer")).toEqual([]);

      const settingOff = await seed(tx, { mode: "off" });
      const second = await receive(tx, settingOff, { textReplies: true });
      expect(await settingOff.alerts()).toEqual([todaysAlert(second)]);
      expect(await settingOff.outbox("sms.answer")).toEqual([]);

      const newYork = await seed(tx, { number: `+1212${randomInt(2, 10)}${String(randomInt(0, 1_000_000)).padStart(6, "0")}` });
      const third = await receive(tx, newYork, { textReplies: true });
      expect(await newYork.alerts()).toEqual([todaysAlert(third)]);
      expect(await newYork.outbox("sms.answer")).toEqual([]);
    });
  });

  it("leaves a conversation the team had in the last 12 hours with the team, and gives back one it left for longer", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await shop.handOver(minutesAgo(60), { by: shop.owner });
      const held = await receive(tx, shop, { textReplies: true });
      expect(await shop.alerts()).toEqual([todaysAlert(held)]);
      expect((await shop.conversation())?.state).toBe("human_handoff");

      // Thirteen hours without a word from the team: the receptionist answers again.
      await shop.handOver(minutesAgo(13 * 60), { by: shop.owner });
      await shop.insert({ body: "We'll call you back.", direction: "outbound", at: minutesAgo(13 * 60), sentByUserId: shop.owner });
      const answered = await receive(tx, shop, { textReplies: true });
      expect(await shop.conversation()).toMatchObject({ state: "ai_active", pausedAt: null, pausedBy: null });
      expect((await shop.outbox("sms.answer")).map((job) => job.payload.messageId)).toEqual([answered]);
    });
  });

  it("leaves a customer who asked for a person waiting for the team, however long ago", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await shop.handOver(minutesAgo(20 * 60), { teamRequestedAt: minutesAgo(20 * 60) });
      const messageId = await receive(tx, shop, { textReplies: true });
      expect(await shop.alerts()).toEqual([todaysAlert(messageId)]);
      expect(await shop.outbox("sms.answer")).toEqual([]);
    });
  });
});

describe.skipIf(!client)("the team and the receptionist in a text conversation", () => {
  it("takes the conversation over when the team texts, only while replies are on", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const teamText = async () => {
        await asApp(tx);
        await appendMessage({ db: shop.db }, { businessId: shop.businessId, conversationId: shop.conversationId, body: "Yes, from 9 to 1.", direction: "outbound", channel: "sms", userId: shop.owner });
      };
      // The deployment's switch is off: a team text leaves the conversation as it was.
      await teamText();
      expect((await shop.conversation())?.state).toBe("ai_active");

      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      await teamText();
      expect(await shop.conversation()).toMatchObject({ state: "human_handoff", pausedBy: shop.owner, teamRequestedAt: null });
    });
  });

  it("answers a customer waiting for a person when the team texts, with replies off too, so the conversation can come back to the receptionist", async () => {
    await rollbackTest(async (tx) => {
      // The customer asked for a person, then replies went off: the deployment's switch is off here.
      const shop = await seed(tx);
      await shop.handOver(minutesAgo(30), { teamRequestedAt: minutesAgo(30) });
      await asApp(tx);
      await appendMessage({ db: shop.db }, { businessId: shop.businessId, conversationId: shop.conversationId, body: "Hi, it's Sam from the front desk. How can I help?", direction: "outbound", channel: "sms", userId: shop.owner });
      expect(await shop.conversation()).toMatchObject({ state: "human_handoff", pausedBy: shop.owner, teamRequestedAt: null });
    });
  });

  it("keeps with the team the conversations it wrote in during the last 12 hours when Answer texts goes on", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx, { mode: "off" });
      const recent = minutesAgo(90);
      await shop.insert({ body: "We have an opening at 3.", direction: "outbound", at: recent, sentByUserId: shop.owner });
      // Another customer the team last wrote to 13 hours ago.
      await asOwner(tx);
      const [other] = await tx.insert(contacts).values({ businessId: shop.businessId, phone: torontoNumber() }).returning({ id: contacts.id });
      const [older] = await tx.insert(conversations).values({ businessId: shop.businessId, contactId: other!.id, channel: "sms" }).returning({ id: conversations.id });
      await shop.insert({ body: "Thanks!", direction: "outbound", at: minutesAgo(13 * 60), sentByUserId: shop.owner, conversation: older!.id });

      await asApp(tx);
      const saved = await withBusinessTransaction(shop.db, { businessId: shop.businessId, userId: shop.owner, actorType: "operator" }, async (appTx) => await saveTextReplyModeInTransaction(appTx, { businessId: shop.businessId, mode: "always", audit: { actorUserId: shop.owner } }));
      expect(saved).toEqual({ mode: "always", keptWithTeam: 1 });
      const kept = await shop.conversation();
      expect(kept).toMatchObject({ state: "human_handoff", pausedBy: shop.owner });
      expect(kept?.pausedAt?.getTime()).toBe(recent.getTime());
      expect((await shop.conversation(older!.id))?.state).toBe("ai_active");
      await asOwner(tx);
      const [audit] = await tx.select({ payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, shop.businessId), eq(auditLogs.eventType, "text_reply_settings.updated")));
      expect(audit?.payload).toEqual({ mode: "always", previous: "off", keptWithTeam: 1 });
    });
  });
});

describe.skipIf(!client)("what the reply job reads", () => {
  it("reads the conversation without keywords and their replies, the caps' counts and whether the reply is the first", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      // An earlier exchange: an answer, a HELP and its automatic reply, and the team's text.
      const earlier = await shop.insert({ body: "Do you do cleanings?", direction: "inbound", at: minutesAgo(50) });
      await shop.insert({ body: "Maple Dental's AI assistant: Yes, we do.", direction: "outbound", at: minutesAgo(49), aiGenerated: true });
      await shop.insert({ body: "HELP", direction: "inbound", at: minutesAgo(40) });
      await shop.insert({ body: "Maple Dental: Reply STOP to opt out.", direction: "outbound", at: minutesAgo(40), providerStatus: "compliance_reply" });
      await shop.insert({ body: "Hi, it's Sam from the front desk.", direction: "outbound", at: minutesAgo(30), sentByUserId: shop.owner });
      await asWorker(tx);
      await withBusinessTransaction(shop.db, { businessId: shop.businessId, actorType: "worker" }, async (workerTx) => {
        await workerTx.insert(textReplyRuns).values({ businessId: shop.businessId, conversationId: shop.conversationId, inboundMessageId: earlier, outcome: "answered", segments: 1 });
      });

      const work = await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false });
      expect(work).toMatchObject({ conversationId: shop.conversationId, texterPhone: shop.texter, firstReply: true });
      expect(work?.history).toEqual([
        { role: "user", content: "Do you do cleanings?" },
        { role: "assistant", content: "Maple Dental's AI assistant: Yes, we do." },
        { role: "assistant", content: "Hi, it's Sam from the front desk." },
        { role: "user", content: "Are you open Saturday?" },
      ]);
      expect(work?.decision).toMatchObject({ mode: "always", receptionistAnswers: true, newerText: false, automationState: "ai_active", texterIsOwnNumber: false, businessNumber: shop.number, reachable: true, answered: { conversationHour: 1, conversationDay: 1, businessDay: 1, deploymentDay: expect.any(Number) }, loop: { repeated: false, fast: false } });

      // A newer text that isn't a keyword: its own job answers both.
      await shop.insert({ body: "Or Sunday?", direction: "inbound", at: minutesAgo(1) });
      await asWorker(tx);
      expect((await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false }))?.decision.newerText).toBe(true);
    });
  });

  it("reads the customer's answer on file about texts about their appointments, which decides whether the reply asks", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const read = async () => {
        await asWorker(tx);
        return (await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false }))?.textConsent;
      };
      expect(await read()).toBe("not_asked");
      for (const status of ["subscribed", "declined", "opted_out"] as const) {
        await asOwner(tx);
        await tx.update(contacts).set({ smsConsentStatus: status }).where(eq(contacts.id, shop.contactId));
        expect(await read()).toBe(status);
      }
      // A customer the business blocked reads as opted out: neither gets texts.
      await asOwner(tx);
      await tx.update(contacts).set({ smsConsentStatus: "subscribed", operatorBlockedAt: new Date() }).where(eq(contacts.id, shop.contactId));
      expect(await read()).toBe("opted_out");
    });
  });

  it("reads the code that the texts since the last reply name, which tells the receptionist they're about it", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asOwner(tx);
      const [desk] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(eq(receptionistProfiles.businessId, shop.businessId));
      const code = entryLinkCode((size) => randomInt(size));
      await tx.insert(entryLinks).values({ businessId: shop.businessId, receptionistId: desk!.id, code, label: "Front door" });
      const read = async (messageId: string) => {
        await asWorker(tx);
        return (await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId, hasMedia: false }))?.textCode;
      };
      // A code the receptionist already answered is no longer the reply's to read.
      await shop.insert({ body: code, direction: "inbound", at: minutesAgo(20) });
      await shop.insert({ body: "Maple Dental's AI assistant: Hello!", direction: "outbound", at: minutesAgo(19), aiGenerated: true });
      expect(await read(shop.textId)).toBeNull();
      // One in an earlier text of those the reply answers counts; a later text's is its own reply's.
      await shop.insert({ body: `${code.toUpperCase()} too`, direction: "inbound", at: minutesAgo(4) });
      const thanks = await shop.insert({ body: "Thanks", direction: "inbound", at: minutesAgo(2) });
      expect(await read(thanks)).toEqual({ receptionistId: desk!.id, code: code.toUpperCase(), kind: "sign" });
      expect(await read(shop.textId)).toBeNull();
    });
  });

  it("counts every business's answers of the last day toward the deployment's cap, which no business can read itself", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      const before = (await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false }))!.decision.answered.deploymentDay;

      // Another business's answer counts; its answer from two days ago and its quiet run don't.
      const other = await seed(tx);
      const older = await other.insert({ body: "Hello?", direction: "inbound", at: minutesAgo(3 * 24 * 60) });
      const quiet = await other.insert({ body: "Anyone?", direction: "inbound", at: minutesAgo(3) });
      await asWorker(tx);
      await withBusinessTransaction(other.db, { businessId: other.businessId, actorType: "worker" }, async (workerTx) => {
        await workerTx.insert(textReplyRuns).values([
          { businessId: other.businessId, conversationId: other.conversationId, inboundMessageId: other.textId, outcome: "answered", segments: 1 },
          { businessId: other.businessId, conversationId: other.conversationId, inboundMessageId: older, outcome: "answered", segments: 1, createdAt: minutesAgo(2 * 24 * 60) },
          { businessId: other.businessId, conversationId: other.conversationId, inboundMessageId: quiet, outcome: "quiet", reason: "cap_business_day" },
        ]);
      });
      const work = await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false });
      expect(work?.decision.answered).toMatchObject({ conversationHour: 0, conversationDay: 0, businessDay: 0, deploymentDay: before + 1 });
      // The business's own reads never see the other business's runs.
      await withBusinessTransaction(shop.db, { businessId: shop.businessId, actorType: "worker" }, async (workerTx) => {
        expect(await workerTx.select({ id: textReplyRuns.id }).from(textReplyRuns).where(eq(textReplyRuns.businessId, other.businessId))).toEqual([]);
      });
      // Only the worker counts the deployment's answers.
      await asApp(tx);
      const refused = await tx.transaction(async (inner) => { await inner.execute(sql`select app.text_replies_answered_since(now() - interval '1 day')`); }).then(() => "no error", (error: unknown) => String((error as { cause?: unknown }).cause ?? error));
      expect(refused).toMatch(/permission denied for function text_replies_answered_since/);
    });
  });

  it("knows when the customer sent STOP or was blocked after the text, before the model runs", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const reachable = async () => {
        await asWorker(tx);
        return (await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false }))?.decision.reachable;
      };
      expect(await reachable()).toBe(true);
      await asOwner(tx);
      await tx.update(contacts).set({ smsConsentStatus: "opted_out" }).where(eq(contacts.id, shop.contactId));
      expect(await reachable()).toBe(false);
      await asOwner(tx);
      await tx.update(contacts).set({ smsConsentStatus: null, operatorBlockedAt: new Date() }).where(eq(contacts.id, shop.contactId));
      expect(await reachable()).toBe(false);
    });
  });

  it("knows a text from another business's number on the deployment, and has nothing for another business's text", async () => {
    await rollbackTest(async (tx) => {
      const neighbour = await seed(tx);
      const shop = await seed(tx, { texter: neighbour.number });
      await asWorker(tx);
      expect((await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false }))?.decision.texterIsOwnNumber).toBe(true);
      expect(await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: neighbour.textId, hasMedia: false })).toBeNull();
    });
  });
});

describe.skipIf(!client)("a reply to an older text still being written", () => {
  /** The business on Starter, whose replies' allowance lets the job hold a segment. */
  const onStarter = async (tx: DatabaseTransaction, businessId: string) => {
    await asOwner(tx);
    await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "starter", billingInterval: "monthly", subscriptionState: "active" });
  };

  it("knows while an older text's segment is held and its run isn't saved yet, for two minutes at most", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await onStarter(tx, shop.businessId);
      const newer = await shop.insert({ body: "Hello?", direction: "inbound", at: minutesAgo(1) });
      const read = async (messageId: string = newer) => {
        await asWorker(tx);
        return await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId, hasMedia: false });
      };
      expect((await read())?.inFlight).toBe(false);
      await asWorker(tx);
      expect((await holdTextReplyUsage({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId })).allowed).toBe(true);
      expect((await read())?.inFlight).toBe(true);
      // The text whose reply is being written doesn't wait for itself.
      expect((await read(shop.textId))?.inFlight).toBe(false);
      // Its run saved, the newer text goes ahead; its own held segment on a retry doesn't stop it.
      await asWorker(tx);
      await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "quiet", reason: "newer_text", alert: "none" });
      await asWorker(tx);
      await holdTextReplyUsage({ db: shop.db }, { businessId: shop.businessId, messageId: newer });
      expect((await read())?.inFlight).toBe(false);

      // A segment held three minutes ago with no run: that job is gone, and the newer text doesn't wait for it.
      const stale = await seed(tx);
      await onStarter(tx, stale.businessId);
      const later = await stale.insert({ body: "Hello?", direction: "inbound", at: minutesAgo(1) });
      await asWorker(tx);
      await holdTextReplyUsage({ db: stale.db }, { businessId: stale.businessId, messageId: stale.textId, recordedAt: minutesAgo(3) });
      await asWorker(tx);
      expect((await loadWork({ db: stale.db }, { businessId: stale.businessId, messageId: later, hasMedia: false }))?.inFlight).toBe(false);
    });
  });

  it("sends a reply whose tools acted though a newer text came in, and the newer text's reply reads it after the text it answered", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const newer = await shop.insert({ body: "Also, can my son come at 11?", direction: "inbound", at: minutesAgo(1) });
      await asWorker(tx);
      // The receptionist booked for the first text while the second came in: its confirmation still goes.
      const saved = await saveTextReply({ db: shop.db }, { ...shop.keys, body: "You're booked for Saturday at 10.", segments: 1, acted: true });
      expect(saved).toEqual({ saved: true, replyMessageId: expect.any(String) });
      const replyId = saved.saved ? saved.replyMessageId : null;
      expect((await shop.outbox("sms.send")).map((job) => job.payload.messageId)).toEqual([replyId]);

      await asWorker(tx);
      const work = await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: newer, hasMedia: false });
      expect(work?.history).toEqual([
        { role: "user", content: "Are you open Saturday?" },
        { role: "assistant", content: "You're booked for Saturday at 10." },
        { role: "user", content: "Also, can my son come at 11?" },
      ]);
      expect(work).toMatchObject({ seenReplies: [replyId], inFlight: false, firstReply: false, decision: { newerText: false } });
      // The reply it read isn't someone replying since.
      await asWorker(tx);
      expect(await saveTextReply({ db: shop.db }, { ...shop.keys, messageId: newer, body: "Yes, 11 works for him.", segments: 1, seen: work!.seenReplies })).toEqual({ saved: true, replyMessageId: expect.any(String) });
      expect(await shop.runs()).toMatchObject([{ inboundMessageId: shop.textId, outcome: "answered" }, { inboundMessageId: newer, outcome: "answered" }]);

      // Without it, the newer text's reply stays quiet, as before: someone replied since.
      const unread = await seed(tx);
      const second = await unread.insert({ body: "Also, can my son come at 11?", direction: "inbound", at: minutesAgo(1) });
      await asWorker(tx);
      await saveTextReply({ db: unread.db }, { ...unread.keys, body: "You're booked for Saturday at 10.", segments: 1, acted: true });
      await asWorker(tx);
      expect(await saveTextReply({ db: unread.db }, { ...unread.keys, messageId: second, body: "Yes.", segments: 1 })).toEqual({ saved: false, reason: "replied_since" });

      // A reply whose tools acted still never goes once the team has the conversation.
      const tookOver = await seed(tx);
      await tookOver.handOver(minutesAgo(1), { by: tookOver.owner });
      await asWorker(tx);
      expect(await saveTextReply({ db: tookOver.db }, { ...tookOver.keys, body: "You're booked.", segments: 1, acted: true })).toEqual({ saved: false, reason: "team_has_it" });
    });
  });
});

describe.skipIf(!client)("the pictures a reply looks at", () => {
  it("marks each file in the conversation and gives the pictures of the customer's texts since the last reply, with where Twilio keeps them", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const sid = (prefix: string) => `${prefix}${randomUUID().replace(/-/g, "")}`;
      const messageSid = sid("MM");
      const photo = sid("ME");
      const animation = sid("ME");
      const card = sid("ME");
      await asWorker(tx);
      const received = await receiveInboundSms({ db: shop.db }, { businessId: shop.businessId, providerMessageId: messageSid, from: shop.texter, to: shop.number, body: "", payload: { NumMedia: "3" }, media: [{ sid: photo, contentType: "image/jpeg" }, { sid: animation, contentType: "image/gif" }, { sid: card, contentType: "text/vcard" }], textReplies: true });
      const work = await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: received.messageId!, hasMedia: true });
      // The GIF is a picture in the conversation, but not one the receptionist looks at.
      expect(work?.decision.text).toMatchObject({ body: "", hasMedia: true, pictures: 1 });
      expect(work?.history).toEqual([{ role: "user", content: "Are you open Saturday?" }, { role: "user", content: "[picture] [picture] [file]" }]);
      expect(work?.pictures).toEqual([{ messageSid, mediaSid: photo, contentType: "image/jpeg" }]);
      expect(work?.unansweredFiles).toBe(3);
      // A text without files has none to look at.
      expect((await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false }))).toMatchObject({ decision: { text: { hasMedia: false, pictures: 0 } }, pictures: [], unansweredFiles: 0 });
    });
  });
});

describe.skipIf(!client)("the number replies go out from", () => {
  it("is a Canadian local number of the business's own, which AI settings checks before Answer texts goes on", async () => {
    await rollbackTest(async (tx) => {
      const canadian = await seed(tx);
      const newYork = await seed(tx, { number: "+12125550123" });
      const tollFree = await seed(tx, { number: "+18445550123" });
      const none = await seed(tx);
      await tx.delete(phoneNumbers).where(eq(phoneNumbers.businessId, none.businessId));
      await asApp(tx);
      const read = async (shop: Awaited<ReturnType<typeof seed>>) => await withBusinessTransaction(shop.db, { businessId: shop.businessId, userId: shop.owner, actorType: "operator" }, async (appTx) => await textsFromCanadianNumberInTransaction(appTx, { businessId: shop.businessId }));
      expect(await read(canadian)).toBe(true);
      expect(await read(newYork)).toBe(false);
      expect(await read(tollFree)).toBe(false);
      expect(await read(none)).toBe(false);

      // The number itself, which a QR sign can print: none where the receptionist doesn't answer texts.
      const number = async (shop: Awaited<ReturnType<typeof seed>>) => await withBusinessTransaction(shop.db, { businessId: shop.businessId, userId: shop.owner, actorType: "operator" }, async (appTx) => await textReplyNumberInTransaction(appTx, { businessId: shop.businessId }));
      expect(await number(canadian)).toBe(canadian.number);
      expect(await number(newYork)).toBeNull();
      expect(await number(tollFree)).toBeNull();
      expect(await number(none)).toBeNull();
    });
  });
});

describe.skipIf(!client)("saving the reply", () => {
  it("saves the reply once, queues it to be sent and tells the team once a day", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      const saved = await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1.", segments: 1 });
      expect(saved).toEqual({ saved: true, replyMessageId: expect.any(String) });
      const replyId = saved.saved ? saved.replyMessageId : null;
      expect((await shop.thread()).at(-1)).toEqual({ id: replyId, direction: "outbound", body: "Yes, Saturday 9 to 1.", aiGenerated: true, providerStatus: null });
      expect((await shop.outbox("sms.send")).map((job) => job.payload.messageId)).toEqual([replyId]);
      expect(await shop.runs()).toEqual([{ inboundMessageId: shop.textId, outcome: "answered", reason: null, segments: 1, replyMessageId: replyId }]);
      expect(await shop.alerts()).toEqual([{ eventKey: `pausedSms:ai:${shop.conversationId}:${today()}`, subject: "New text conversation", body: "Your receptionist is answering a customer's texts. Open the inbox to read the conversation or take it over." }]);

      // The job ran again: nothing more is saved, sent or alerted.
      await asWorker(tx);
      expect(await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1.", segments: 1 })).toEqual({ saved: false, reason: "duplicate" });
      expect(await shop.outbox("sms.send")).toHaveLength(1);
      expect(await shop.alerts()).toHaveLength(1);
    });
  });

  it("stays quiet when the team took over, a newer text came in, someone replied or the customer can't be texted", async () => {
    await rollbackTest(async (tx) => {
      const tookOver = await seed(tx);
      await tookOver.handOver(minutesAgo(1), { by: tookOver.owner });
      await asWorker(tx);
      expect(await saveTextReply({ db: tookOver.db }, { ...tookOver.keys, body: "Yes.", segments: 1 })).toEqual({ saved: false, reason: "team_has_it" });
      expect(await tookOver.alerts()).toEqual([todaysAlert(tookOver.textId)]);

      const newer = await seed(tx);
      await newer.insert({ body: "Actually, Sunday?", direction: "inbound", at: minutesAgo(1) });
      await asWorker(tx);
      expect(await saveTextReply({ db: newer.db }, { ...newer.keys, body: "Yes.", segments: 1 })).toEqual({ saved: false, reason: "newer_text" });
      expect(await newer.alerts()).toEqual([]);

      const replied = await seed(tx);
      await replied.insert({ body: "We're open 9 to 1.", direction: "outbound", at: minutesAgo(1), sentByUserId: replied.owner });
      await asWorker(tx);
      expect(await saveTextReply({ db: replied.db }, { ...replied.keys, body: "Yes.", segments: 1 })).toEqual({ saved: false, reason: "replied_since" });

      const optedOut = await seed(tx);
      await asOwner(tx);
      await tx.update(contacts).set({ smsConsentStatus: "opted_out" }).where(eq(contacts.id, optedOut.contactId));
      await asWorker(tx);
      expect(await saveTextReply({ db: optedOut.db }, { ...optedOut.keys, body: "Yes.", segments: 1 })).toEqual({ saved: false, reason: "unreachable" });
      expect(await optedOut.alerts()).toEqual([todaysAlert(optedOut.textId)]);
      // A quiet run records no segments: nothing was sent.
      expect(await optedOut.runs()).toEqual([{ inboundMessageId: optedOut.textId, outcome: "quiet", reason: "unreachable", segments: null, replyMessageId: null }]);
      for (const shop of [tookOver, newer, replied, optedOut]) expect(await shop.outbox("sms.send")).toEqual([]);
    });
  });

  it("saves the customer's answer about texts about their appointments with the reply that confirms it", async () => {
    await rollbackTest(async (tx) => {
      const events = async (businessId: string) => {
        await asOwner(tx);
        return await tx.select({ action: smsConsentEvents.action, source: smsConsentEvents.source, phone: smsConsentEvents.phone }).from(smsConsentEvents).where(eq(smsConsentEvents.businessId, businessId));
      };
      const agreed = await seed(tx);
      await asWorker(tx);
      expect((await saveTextReply({ db: agreed.db }, { ...agreed.keys, body: "Done: we'll text you about your appointments. Reply STOP at any time to stop.", segments: 1, textPreference: "agreed" })).saved).toBe(true);
      expect(await agreed.contact()).toEqual({ consent: "subscribed", source: "assistant:text_preference" });
      expect(await events(agreed.businessId)).toEqual([{ action: "reminder_consent_granted", source: "assistant:text_preference", phone: agreed.texter }]);

      // A no replaces a yes on file.
      const declined = await seed(tx);
      await asOwner(tx);
      await tx.update(contacts).set({ smsConsentStatus: "subscribed", smsConsentSource: "voice_call" }).where(eq(contacts.id, declined.contactId));
      await asWorker(tx);
      expect((await saveTextReply({ db: declined.db }, { ...declined.keys, body: "Got it: no texts about your appointments.", segments: 1, textPreference: "declined" })).saved).toBe(true);
      expect(await declined.contact()).toEqual({ consent: "declined", source: "assistant:text_preference" });
      expect(await events(declined.businessId)).toEqual([{ action: "reminder_consent_declined", source: "assistant:text_preference", phone: declined.texter }]);

      // No reply goes, so no answer is saved: a newer text came in, or the team has nothing to send.
      const newer = await seed(tx);
      await newer.insert({ body: "Wait, one more thing", direction: "inbound", at: minutesAgo(1) });
      await asWorker(tx);
      expect(await saveTextReply({ db: newer.db }, { ...newer.keys, body: "Done.", segments: 1, textPreference: "agreed" })).toEqual({ saved: false, reason: "newer_text" });
      const silent = await seed(tx);
      await asWorker(tx);
      expect(await saveTextReply({ db: silent.db }, { ...silent.keys, body: "", segments: 0, passToTeam: {}, textPreference: "agreed" })).toEqual({ saved: true, replyMessageId: null });
      for (const shop of [newer, silent]) {
        expect(await shop.contact()).toEqual({ consent: null, source: null });
        expect(await events(shop.businessId)).toEqual([]);
      }
    });
  });

  it("hands the conversation to the team when the customer asks for a person, with or without words to send", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      const saved = await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Someone from the team will text you back here soon.", segments: 1, passToTeam: { reason: "Wants to talk about a bill" } });
      expect(saved.saved).toBe(true);
      expect(await shop.conversation()).toMatchObject({ state: "human_handoff", pausedBy: null, teamRequestedAt: expect.any(Date) });
      expect(await shop.runs()).toMatchObject([{ outcome: "passed_to_team", reason: "asked_for_person", segments: 1 }]);
      const [alert] = await shop.alerts();
      expect(alert).toMatchObject({ eventKey: expect.stringMatching(new RegExp(`^pausedSms:person:${shop.conversationId}:`)), subject: "A customer is asking for a person" });
      expect(alert?.body).toContain("What they need: Wants to talk about a bill");

      const silent = await seed(tx);
      await asWorker(tx);
      expect(await saveTextReply({ db: silent.db }, { ...silent.keys, body: "", segments: 0, passToTeam: {} })).toEqual({ saved: true, replyMessageId: null });
      expect(await silent.outbox("sms.send")).toEqual([]);
      expect(await silent.runs()).toEqual([{ inboundMessageId: silent.textId, outcome: "passed_to_team", reason: "asked_for_person", segments: null, replyMessageId: null }]);
      expect((await silent.conversation())?.state).toBe("human_handoff");
    });
  });
});

describe.skipIf(!client)("a reply the receptionist's model is writing", () => {
  it("marks the run before the model runs, so a try that stopped never runs the model and its tools again", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      expect(await startTextReplyWriting({ db: shop.db }, shop.keys)).toBe(true);
      // The same text again, as when another try of the job runs: it finds the mark and doesn't write.
      expect(await startTextReplyWriting({ db: shop.db }, shop.keys)).toBe(false);
      expect(await shop.marks()).toEqual([{ inboundMessageId: shop.textId, outcome: "writing", modelUsed: true }]);

      // The worker restarted while the model wrote: the next try reads the text as interrupted.
      await asWorker(tx);
      expect(await loadTextReplyWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false })).toEqual({ interrupted: true, messageId: shop.textId, conversationId: shop.conversationId, receptionistId: expect.any(String) });
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "failed", reason: "interrupted" })).toBe(true);
      expect(await shop.runs()).toEqual([{ inboundMessageId: shop.textId, outcome: "failed", reason: "interrupted", segments: null, replyMessageId: null }]);
      expect(await shop.marks()).toEqual([{ inboundMessageId: shop.textId, outcome: "failed", modelUsed: true }]);
      // It may have booked or taken a message, which it can't read back: the team takes over.
      expect(await shop.conversation()).toMatchObject({ state: "human_handoff", pausedBy: null, teamRequestedAt: null });
      expect(await shop.alerts()).toEqual(expect.arrayContaining([todaysAlert(shop.textId), { eventKey: `aiReplyFailed:${shop.textId}`, subject: "The receptionist couldn't answer a text", body: expect.stringContaining("stopped while it was writing a reply") }]));
      expect(await shop.outbox("sms.send")).toEqual([]);

      // Decided now: a later try has nothing left to do.
      await asWorker(tx);
      expect(await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false })).toBeNull();
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "failed", reason: "interrupted" })).toBe(false);
    });
  });

  it("saves the reply in place of the mark, once", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      await startTextReplyWriting({ db: shop.db }, shop.keys);
      const saved = await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1.", segments: 1 });
      expect(saved).toEqual({ saved: true, replyMessageId: expect.any(String) });
      expect(await shop.runs()).toEqual([{ inboundMessageId: shop.textId, outcome: "answered", reason: null, segments: 1, replyMessageId: saved.saved ? saved.replyMessageId : null }]);
      expect(await shop.marks()).toEqual([{ inboundMessageId: shop.textId, outcome: "answered", modelUsed: true }]);
      await asWorker(tx);
      expect(await startTextReplyWriting({ db: shop.db }, shop.keys)).toBe(false);
      expect(await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1.", segments: 1 })).toEqual({ saved: false, reason: "duplicate" });
      expect(await shop.outbox("sms.send")).toHaveLength(1);
    });
  });

  it("rolls the reply back when another try of the job recorded the text while it was being saved", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      await startTextReplyWriting({ db: shop.db }, shop.keys);
      // Stands in for the other try, which records the text the moment the reply is saved.
      await asOwner(tx);
      await tx.execute(sql.raw(`create function public.test_decides_meanwhile() returns trigger language plpgsql as $$ begin update public.text_reply_runs set outcome = 'failed', reason = 'interrupted' where inbound_message_id = '${shop.textId}'; return new; end $$`));
      await tx.execute(sql.raw(`create trigger test_decides_meanwhile after insert on public.messages for each row when (new.business_id = '${shop.businessId}' and new.direction = 'outbound') execute function public.test_decides_meanwhile()`));
      await asWorker(tx);
      expect(await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1.", segments: 1 })).toEqual({ saved: false, reason: "duplicate" });
      expect((await shop.thread()).filter((row) => row.direction === "outbound")).toEqual([]);
      expect(await shop.outbox("sms.send")).toEqual([]);
      expect(await shop.alerts()).toEqual([]);
    });
  });

  it("counts every reply the model wrote toward the conversation's and the business's caps, sent or not, and only those sent toward the deployment's", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const second = await shop.insert({ body: "And Sunday?", direction: "inbound", at: minutesAgo(1) });
      const counts = async () => {
        await asWorker(tx);
        return (await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: second, hasMedia: false }))!.decision.answered;
      };
      const before = await counts();
      expect(before).toMatchObject({ conversationHour: 0, conversationDay: 0, businessDay: 0 });
      await asWorker(tx);
      await startTextReplyWriting({ db: shop.db }, shop.keys);
      const writing = { conversationHour: 1, conversationDay: 1, businessDay: 1, deploymentDay: before.deploymentDay };
      expect(await counts()).toEqual(writing);
      // The reply stayed quiet, as the newer text came in: the model ran all the same.
      await asWorker(tx);
      expect(await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, 9 to 1.", segments: 1 })).toEqual({ saved: false, reason: "newer_text" });
      expect(await counts()).toEqual(writing);
      // A run where the model never ran, such as a cap's, counts for nothing.
      const other = await seed(tx);
      await asWorker(tx);
      await recordQuietTextReply({ db: other.db }, { ...other.keys, outcome: "quiet", reason: "cap_business_day", alert: "none" });
      expect((await loadWork({ db: other.db }, { businessId: other.businessId, messageId: other.textId, hasMedia: false }))).toBeNull();
      await asOwner(tx);
      const extra = await other.insert({ body: "Hello?", direction: "inbound", at: minutesAgo(1) });
      await asWorker(tx);
      expect((await loadWork({ db: other.db }, { businessId: other.businessId, messageId: extra, hasMedia: false }))!.decision.answered).toMatchObject({ conversationHour: 0, conversationDay: 0, businessDay: 0 });
    });
  });
});

describe.skipIf(!client)("the loop guard after it stopped the replies", () => {
  it("reads only what came after it last stopped them, so a conversation given back isn't stopped again at once", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      for (const minutes of [4, 3, 2]) await shop.insert({ body: "Your code is 123456 thanks", direction: "inbound", at: minutesAgo(minutes) });
      const last = await shop.insert({ body: "Your code is 123456 thanks", direction: "inbound", at: minutesAgo(1) });
      await asWorker(tx);
      expect((await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: last, hasMedia: false }))!.decision.loop).toEqual({ repeated: true, fast: false });
      await recordQuietTextReply({ db: shop.db }, { ...shop.keys, messageId: last, outcome: "quiet", reason: "loop_repeated", alert: "loop" });

      // The team gave the conversation back, and the customer texted again.
      await asOwner(tx);
      await tx.update(conversations).set({ automationState: "ai_active", automationPausedAt: null }).where(eq(conversations.id, shop.conversationId));
      const after = await shop.insert({ body: "Your code is 123456 thanks", direction: "inbound", at: new Date(Date.now() + 1_000) });
      await asWorker(tx);
      expect((await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: after, hasMedia: false }))!.decision.loop).toEqual({ repeated: false, fast: false });
    });
  });
});

describe.skipIf(!client)("a text the team sent the customer from another conversation", () => {
  const callPage = async (tx: DatabaseTransaction, shop: Awaited<ReturnType<typeof seed>>, at: Date) => {
    await asOwner(tx);
    // The customer's call, whose page in Messages texts them from the call's own conversation.
    const [call] = await tx.insert(conversations).values({ businessId: shop.businessId, contactId: shop.contactId, channel: "voice" }).returning({ id: conversations.id });
    await shop.insert({ body: "Hi, it's the front desk following up on your call.", direction: "outbound", at, sentByUserId: shop.owner, conversation: call!.id });
  };

  it("counts as someone replying since the text, unless the receptionist acted for the customer", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await callPage(tx, shop, minutesAgo(1));
      await asWorker(tx);
      expect(await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1.", segments: 1 })).toEqual({ saved: false, reason: "replied_since" });

      const booked = await seed(tx);
      await callPage(tx, booked, minutesAgo(1));
      await asWorker(tx);
      expect((await saveTextReply({ db: booked.db }, { ...booked.keys, body: "You're booked for Saturday at 10.", segments: 1, acted: true, tools: ["bookAppointment"] })).saved).toBe(true);

      // One sent before the text isn't a reply to it.
      const earlier = await seed(tx);
      await callPage(tx, earlier, minutesAgo(30));
      await asWorker(tx);
      expect((await saveTextReply({ db: earlier.db }, { ...earlier.keys, body: "Yes, Saturday 9 to 1.", segments: 1 })).saved).toBe(true);
    });
  });

  it("keeps the customer's next texts with the team for 12 hours from it", async () => {
    await rollbackTest(async (tx) => {
      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      const shop = await seed(tx);
      const sentAt = minutesAgo(30);
      await callPage(tx, shop, sentAt);
      await asWorker(tx);
      const received = await receiveInboundSms({ db: shop.db }, { businessId: shop.businessId, providerMessageId: `SM${randomUUID().replace(/-/g, "")}`, from: shop.texter, to: shop.number, body: "Thanks, can I come Saturday?", payload: { NumMedia: 0 }, textReplies: true });
      expect(await shop.outbox("sms.answer")).toEqual([]);
      expect(await shop.alerts()).toEqual([todaysAlert(received.messageId!)]);
      expect(await shop.conversation()).toMatchObject({ state: "human_handoff", pausedAt: sentAt, pausedBy: shop.owner, teamRequestedAt: null });

      // Older than 12 hours, it changes nothing.
      const quiet = await seed(tx);
      await callPage(tx, quiet, minutesAgo(13 * 60));
      await asWorker(tx);
      await receiveInboundSms({ db: quiet.db }, { businessId: quiet.businessId, providerMessageId: `SM${randomUUID().replace(/-/g, "")}`, from: quiet.texter, to: quiet.number, body: "Can I come Saturday?", payload: { NumMedia: 0 }, textReplies: true });
      expect(await quiet.outbox("sms.answer")).toHaveLength(1);
      expect((await quiet.conversation())?.state).toBe("ai_active");
    });
  });

  it("leaves the team's texts in the text conversation itself to Take over and Resume AI, so Resume AI gives it back at once", async () => {
    await rollbackTest(async (tx) => {
      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      const shop = await seed(tx);
      // The team replied in the text conversation five minutes ago, which took it over, then gave it back with Resume AI.
      await shop.insert({ body: "Hi, it's the front desk. Saturday works.", direction: "outbound", at: minutesAgo(5), sentByUserId: shop.owner });
      await tx.update(conversations).set({ automationState: "ai_active", automationPausedAt: null, automationPausedByUserId: null }).where(eq(conversations.id, shop.conversationId));
      await asWorker(tx);
      const received = await receiveInboundSms({ db: shop.db }, { businessId: shop.businessId, providerMessageId: `SM${randomUUID().replace(/-/g, "")}`, from: shop.texter, to: shop.number, body: "Also, do you take new patients?", payload: { NumMedia: 0 }, textReplies: true });
      expect(await shop.outbox("sms.answer")).toEqual([expect.objectContaining({ dedupeKey: `message:${received.messageId}:answer` })]);
      expect(await shop.alerts()).toEqual([]);
      expect((await shop.conversation())?.state).toBe("ai_active");
    });
  });
});

describe.skipIf(!client)("what the team reads when a reply goes wrong", () => {
  it("names what the receptionist did in the team's words", () => {
    expect(describeTextReplyActions(["bookAppointment"])).toBe("booked an appointment");
    expect(describeTextReplyActions(["bookAppointment", "takeMessage", "bookAppointment", "lookUpHours"])).toBe("booked an appointment and took a message");
    expect(describeTextReplyActions(["cancelAppointment", "takeMessage", "sendInfoPackage"])).toBe("cancelled an appointment, took a message and emailed an info package");
    expect(describeTextReplyActions(undefined)).toBe("");
  });

  it("tells the team what the receptionist did when the reply failed after acting, or couldn't go", async () => {
    await rollbackTest(async (tx) => {
      const failed = await seed(tx);
      await asWorker(tx);
      await recordQuietTextReply({ db: failed.db }, { ...failed.keys, outcome: "failed", reason: "save_failed", acted: true, tools: ["bookAppointment", "takeMessage"] });
      expect((await failed.alerts()).find((alert) => alert.eventKey === `aiReplyFailed:${failed.textId}`)?.body).toContain("after it had already booked an appointment and took a message");

      const tookOver = await seed(tx);
      await tookOver.handOver(minutesAgo(1), { by: tookOver.owner });
      await asWorker(tx);
      expect(await saveTextReply({ db: tookOver.db }, { ...tookOver.keys, body: "You're booked for Saturday at 10.", segments: 1, acted: true, tools: ["bookAppointment"] })).toEqual({ saved: false, reason: "team_has_it" });
      expect(await tookOver.alerts()).toEqual(expect.arrayContaining([todaysAlert(tookOver.textId), { eventKey: `aiReplyFailed:${tookOver.textId}`, subject: "The receptionist acted, but its reply wasn't sent", body: expect.stringContaining("The receptionist booked an appointment for a customer who texted, just as your team took the conversation over") }]));
    });
  });

  it("says whether the customer was told someone will text them back", async () => {
    await rollbackTest(async (tx) => {
      const told = await seed(tx);
      await asWorker(tx);
      await saveTextReply({ db: told.db }, { ...told.keys, body: "Someone from the team will text you back here soon.", segments: 1, passToTeam: {} });
      expect((await told.alerts())[0]?.body).toContain("The receptionist told them someone from the team will text them back.");
      const silent = await seed(tx);
      await asWorker(tx);
      await saveTextReply({ db: silent.db }, { ...silent.keys, body: "", segments: 0, passToTeam: {} });
      expect((await silent.alerts())[0]?.body).toContain("they haven't heard yet that someone will text them back");
    });
  });

  it("keys the once-a-day alerts on the business's own date, not UTC's", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      // 03:00 UTC on December 20 is still the evening of December 19 in Toronto.
      await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "quiet", reason: "cap_conversation_day", alert: "cap", now: new Date("2026-12-20T03:00:00Z") });
      expect((await shop.alerts()).map((alert) => alert.eventKey)).toEqual([`pausedSms:cap:${shop.conversationId}:2026-12-19`]);
    });
  });

  it("says when more replies come: a pack's run out until another pack, a plan's until next month", async () => {
    await rollbackTest(async (tx) => {
      const prepaid = await seed(tx);
      await asWorker(tx);
      await recordQuietTextReply({ db: prepaid.db }, { ...prepaid.keys, outcome: "quiet", reason: "allowance_used", alert: "allowance", plan: "prepaid" });
      expect((await prepaid.alerts()).find((alert) => alert.subject === "Text replies paused for the business")?.body).toContain("with another pack, or on a monthly plan");
      const monthly = await seed(tx);
      await asWorker(tx);
      await recordQuietTextReply({ db: monthly.db }, { ...monthly.keys, outcome: "quiet", reason: "allowance_used", alert: "allowance", plan: "starter" });
      expect((await monthly.alerts()).find((alert) => alert.subject === "Text replies paused for the business")?.body).toContain("next month, or on another plan or a pack");
    });
  });
});

describe.skipIf(!client)("a text the receptionist doesn't answer", () => {
  it("alerts once a day per conversation for a cap, and hands a bot's conversation to the team", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const second = await shop.insert({ body: "Are you there?", direction: "inbound", at: minutesAgo(4) });
      await asWorker(tx);
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "quiet", reason: "cap_conversation_hour", alert: "cap" })).toBe(true);
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, messageId: second, outcome: "quiet", reason: "cap_conversation_hour", alert: "cap" })).toBe(true);
      // The same text again: another run of the job already recorded it.
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "quiet", reason: "cap_conversation_hour", alert: "cap" })).toBe(false);
      expect(await shop.alerts()).toEqual([{ eventKey: `pausedSms:cap:${shop.conversationId}:${today()}`, subject: "Text replies paused in a conversation", body: expect.stringContaining("in an hour") }]);

      const bot = await seed(tx);
      await asWorker(tx);
      await recordQuietTextReply({ db: bot.db }, { ...bot.keys, outcome: "quiet", reason: "loop_repeated", alert: "loop" });
      expect(await bot.conversation()).toMatchObject({ state: "human_handoff", pausedBy: null, teamRequestedAt: null });
      expect((await bot.alerts()).map((alert) => alert.subject)).toEqual(["Text replies stopped in a conversation"]);
    });
  });

  it("alerts each text and once a day for the business while the deployment's cap pauses replies", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const second = await shop.insert({ body: "Are you there?", direction: "inbound", at: minutesAgo(4) });
      await asWorker(tx);
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "quiet", reason: "cap_deployment_day", alert: "deployment" })).toBe(true);
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, messageId: second, outcome: "quiet", reason: "cap_deployment_day", alert: "deployment" })).toBe(true);
      const alerts = await shop.alerts();
      expect(alerts).toHaveLength(3);
      expect(alerts).toEqual(expect.arrayContaining([todaysAlert(shop.textId), todaysAlert(second), { eventKey: `pausedSms:deployment:${today()}`, subject: "Text replies paused for now", body: expect.stringContaining("can't answer texts right now") }]));
      expect(await shop.runs()).toMatchObject([{ outcome: "quiet", reason: "cap_deployment_day" }, { outcome: "quiet", reason: "cap_deployment_day" }]);
      expect(await shop.conversation()).toMatchObject({ state: "ai_active" });
    });
  });

  it("tells the team twice about a reply that failed: the text needs a reply, and the receptionist couldn't write one", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "failed", reason: "generation_timeout" });
      expect(await shop.runs()).toMatchObject([{ outcome: "failed", reason: "generation_timeout", segments: null }]);
      expect(new Set((await shop.alerts()).map((alert) => alert.eventKey))).toEqual(new Set([`pausedSms:${shop.textId}`, `aiReplyFailed:${shop.textId}`]));
      // Nothing was done for the customer: the receptionist answers their next text.
      expect((await shop.conversation())?.state).toBe("ai_active");
    });
  });

  it("hands the conversation to the team when the reply failed after the receptionist acted for the customer, and says so", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "failed", reason: "generation_failed", acted: true })).toBe(true);
      expect(await shop.conversation()).toMatchObject({ state: "human_handoff", pausedBy: null, teamRequestedAt: null });
      expect(await shop.alerts()).toEqual(expect.arrayContaining([todaysAlert(shop.textId), { eventKey: `aiReplyFailed:${shop.textId}`, subject: "The receptionist couldn't answer a text", body: expect.stringContaining("your team has the conversation") }]));
    });
  });
});

describe.skipIf(!client)("an opt-out the customer asks for in their own words", () => {
  it("opts the number out with a consent event and one confirmation, in French when they wrote in French", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      expect(await recordAssistantOptOut({ db: shop.db }, { ...shop.keys, language: "fr" })).toBe(true);
      expect(await shop.contact()).toEqual({ consent: "opted_out", source: "assistant:opt_out_request" });
      await asOwner(tx);
      expect(await tx.select({ action: smsConsentEvents.action, source: smsConsentEvents.source, phone: smsConsentEvents.phone }).from(smsConsentEvents).where(eq(smsConsentEvents.businessId, shop.businessId))).toEqual([{ action: "opted_out", source: "assistant:opt_out_request", phone: shop.texter }]);
      const confirmation = (await shop.thread()).at(-1);
      expect(confirmation).toMatchObject({ direction: "outbound", aiGenerated: false, providerStatus: "compliance_reply", body: expect.stringContaining("Vous ne recevrez plus de textos de ce numéro.") });
      expect((await shop.outbox("sms.send")).map((job) => job.payload.messageId)).toEqual([confirmation?.id]);
      expect(await shop.runs()).toMatchObject([{ outcome: "quiet", reason: "opted_out" }]);
      expect(await shop.alerts()).toEqual([]);
      // The job ran again: no second confirmation.
      await asWorker(tx);
      expect(await recordAssistantOptOut({ db: shop.db }, { ...shop.keys, language: "fr" })).toBe(false);
      expect(await shop.outbox("sms.send")).toHaveLength(1);
    });
  });

  it("sends nothing to a customer who had already opted out", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asOwner(tx);
      await tx.update(contacts).set({ smsConsentStatus: "opted_out", smsConsentSource: "STOP" }).where(eq(contacts.id, shop.contactId));
      await asWorker(tx);
      expect(await recordAssistantOptOut({ db: shop.db }, { ...shop.keys, language: "en" })).toBe(true);
      expect(await shop.contact()).toEqual({ consent: "opted_out", source: "STOP" });
      expect(await shop.outbox("sms.send")).toEqual([]);
    });
  });
});

describe.skipIf(!client)("the reply's share of the allowance", () => {
  type Shop = Awaited<ReturnType<typeof seed>>;
  /** The business on Starter, which includes replies to texts each month. */
  const onStarter = async (tx: DatabaseTransaction, shop: Shop) => {
    await asOwner(tx);
    await tx.insert(billingAccounts).values({ businessId: shop.businessId, billingKey: `business:${shop.businessId}`, plan: "starter", billingInterval: "monthly", subscriptionState: "active" });
  };
  /** The usage row of the reply to a text, or null when it has none. */
  const usageOf = async (tx: DatabaseTransaction, shop: Shop, textId: string = shop.textId) => {
    await asOwner(tx);
    const [row] = await tx.select({ usageKind: billingUsageEvents.usageKind, quantity: billingUsageEvents.quantity, isFinal: billingUsageEvents.isFinal, syncStatus: billingUsageEvents.syncStatus }).from(billingUsageEvents).where(and(eq(billingUsageEvents.businessId, shop.businessId), eq(billingUsageEvents.sourceKey, textReplyUsageKey(textId))));
    return row ?? null;
  };
  const hold = async (tx: DatabaseTransaction, shop: Shop, textId: string = shop.textId) => {
    await asWorker(tx);
    return await holdTextReplyUsage({ db: shop.db }, { businessId: shop.businessId, messageId: textId });
  };
  /** Holds, then saves a reply of 2 segments, as the job does; returns the reply's message. */
  const answer = async (tx: DatabaseTransaction, shop: Shop) => {
    expect((await hold(tx, shop)).allowed).toBe(true);
    await asWorker(tx);
    const saved = await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1. We're at 12 King St.", segments: 2 });
    if (!saved.saved || !saved.replyMessageId) throw new Error("The reply wasn't saved.");
    return saved.replyMessageId;
  };
  /** The reply as the sms.send job leaves it: still sending, or sent with Twilio's SID. */
  const sendAs = async (tx: DatabaseTransaction, replyId: string, status: "sending" | "sent") => {
    const sid = `SM${randomUUID().replace(/-/g, "")}`;
    await asOwner(tx);
    await tx.update(messages).set({ status, ...(status === "sent" ? { providerMessageId: sid, providerStatus: "sent" } : {}) }).where(eq(messages.id, replyId));
    return sid;
  };

  it("holds a segment before the receptionist writes, then settles on the reply's segments and on Twilio's count", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await onStarter(tx, shop);
      const held = await hold(tx, shop);
      expect(held).toMatchObject({ allowed: true, plan: "starter", quantity: 1, syncNeeded: false });
      expect(await usageOf(tx, shop)).toEqual({ usageKind: "ai_sms_segments", quantity: 1, isFinal: false, syncStatus: "skipped" });
      // The job ran again before the receptionist wrote: nothing more is held.
      expect((await hold(tx, shop)).usageEventId).toBe(held.usageEventId);

      await asWorker(tx);
      const saved = await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1. We're at 12 King St.", segments: 2 });
      if (!saved.saved || !saved.replyMessageId) throw new Error("The reply wasn't saved.");
      expect(await usageOf(tx, shop)).toEqual({ usageKind: "ai_sms_segments", quantity: 2, isFinal: true, syncStatus: "skipped" });
      // The text is decided: a job run again reads nothing, so it neither holds nor answers.
      await asWorker(tx);
      expect(await loadWork({ db: shop.db }, { businessId: shop.businessId, messageId: shop.textId, hasMedia: false })).toBeNull();

      const sid = await sendAs(tx, saved.replyMessageId, "sent");
      await asWorker(tx);
      expect(await recordSmsProviderPricing({ db: shop.db }, { businessId: shop.businessId, providerMessageId: sid, providerNumSegments: 3, providerCostUsd: 0.0249 })).toBe(true);
      expect(await usageOf(tx, shop)).toMatchObject({ quantity: 3, isFinal: true });
    });
  });

  it("gives back the segment it held when the receptionist stays quiet, fails or the customer opts out", async () => {
    await rollbackTest(async (tx) => {
      const tookOver = await seed(tx);
      await onStarter(tx, tookOver);
      await hold(tx, tookOver);
      await tookOver.handOver(minutesAgo(1), { by: tookOver.owner });
      await asWorker(tx);
      expect(await saveTextReply({ db: tookOver.db }, { ...tookOver.keys, body: "Yes.", segments: 1 })).toEqual({ saved: false, reason: "team_has_it" });
      expect(await usageOf(tx, tookOver)).toMatchObject({ quantity: 0, isFinal: true });

      const failed = await seed(tx);
      await onStarter(tx, failed);
      await hold(tx, failed);
      await asWorker(tx);
      await recordQuietTextReply({ db: failed.db }, { ...failed.keys, outcome: "failed", reason: "generation_timeout" });
      expect(await usageOf(tx, failed)).toMatchObject({ quantity: 0 });

      const optedOut = await seed(tx);
      await onStarter(tx, optedOut);
      await hold(tx, optedOut);
      await asWorker(tx);
      expect(await recordAssistantOptOut({ db: optedOut.db }, { ...optedOut.keys, language: "en" })).toBe(true);
      expect(await usageOf(tx, optedOut)).toMatchObject({ quantity: 0 });

      // Passed to the team without words: nothing was sent.
      const silent = await seed(tx);
      await onStarter(tx, silent);
      await hold(tx, silent);
      await asWorker(tx);
      expect(await saveTextReply({ db: silent.db }, { ...silent.keys, body: "", segments: 0, passToTeam: {} })).toEqual({ saved: true, replyMessageId: null });
      expect(await usageOf(tx, silent)).toMatchObject({ quantity: 0 });

      // A text the receptionist never wrote for, such as one past a cap, holds nothing and records nothing.
      const capped = await seed(tx);
      await onStarter(tx, capped);
      await asWorker(tx);
      await recordQuietTextReply({ db: capped.db }, { ...capped.keys, outcome: "quiet", reason: "cap_conversation_hour", alert: "cap" });
      expect(await usageOf(tx, capped)).toBeNull();
    });
  });

  it("gives back a reply that never left or that Twilio failed to send, and keeps one it couldn't deliver", async () => {
    await rollbackTest(async (tx) => {
      const unsent = await seed(tx);
      await onStarter(tx, unsent);
      const unsentReply = await answer(tx, unsent);
      await sendAs(tx, unsentReply, "sending");
      await asWorker(tx);
      await markSmsFailed({ db: unsent.db }, { businessId: unsent.businessId, messageId: unsentReply, failure: { unsent: 30001 } });
      expect(await usageOf(tx, unsent)).toMatchObject({ quantity: 0 });

      const failed = await seed(tx);
      await onStarter(tx, failed);
      const failedSid = await sendAs(tx, await answer(tx, failed), "sent");
      await asWorker(tx);
      expect(await updateSmsDeliveryStatus({ db: failed.db }, { businessId: failed.businessId, providerMessageId: failedSid, providerStatus: "failed" })).toBe(true);
      expect(await usageOf(tx, failed)).toMatchObject({ quantity: 0 });
      // Its price check comes after: it stays at none.
      await asWorker(tx);
      await recordSmsProviderPricing({ db: failed.db }, { businessId: failed.businessId, providerMessageId: failedSid, providerNumSegments: 2, providerCostUsd: 0 });
      expect(await usageOf(tx, failed)).toMatchObject({ quantity: 0 });

      // Twilio bills a text the carrier didn't deliver, so its segments stay.
      const undelivered = await seed(tx);
      await onStarter(tx, undelivered);
      const undeliveredSid = await sendAs(tx, await answer(tx, undelivered), "sent");
      await asWorker(tx);
      expect(await updateSmsDeliveryStatus({ db: undelivered.db }, { businessId: undelivered.businessId, providerMessageId: undeliveredSid, providerStatus: "undelivered" })).toBe(true);
      expect(await usageOf(tx, undelivered)).toMatchObject({ quantity: 2 });
    });
  });

  it("leaves texts to the team once the allowance is used, telling it why once a day", async () => {
    await rollbackTest(async (tx) => {
      // Free includes no replies to texts.
      const shop = await seed(tx);
      const second = await shop.insert({ body: "Hello?", direction: "inbound", at: minutesAgo(4) });
      expect(await hold(tx, shop)).toMatchObject({ allowed: false, errorCode: "ai_sms_limit_reached" });
      await asWorker(tx);
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, outcome: "quiet", reason: "allowance_used", alert: "allowance" })).toBe(true);
      expect(await recordQuietTextReply({ db: shop.db }, { ...shop.keys, messageId: second, outcome: "quiet", reason: "allowance_used", alert: "allowance" })).toBe(true);
      const alerts = await shop.alerts();
      expect(alerts).toHaveLength(3);
      expect(alerts).toEqual(expect.arrayContaining([todaysAlert(shop.textId), todaysAlert(second), { eventKey: `pausedSms:allowance:${today()}`, subject: "Text replies paused for the business", body: expect.stringContaining("used all the replies to texts") }]));
      expect(await shop.runs()).toMatchObject([{ outcome: "quiet", reason: "allowance_used" }, { outcome: "quiet", reason: "allowance_used" }]);
      expect(await usageOf(tx, shop)).toBeNull();
    });
  });
});

describe.skipIf(!client)("what a reply to a text costs", () => {
  it("counts the receptionist's model and Twilio's price as what texts cost, not the dashboard", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await asWorker(tx);
      const saved = await saveTextReply({ db: shop.db }, { ...shop.keys, body: "Yes, Saturday 9 to 1.", segments: 1 });
      if (!saved.saved || !saved.replyMessageId) throw new Error("The reply wasn't saved.");
      const replyId = saved.replyMessageId;
      // What the worker records once the receptionist has written.
      await recordAiGenerationEvent({ db: shop.db }, { businessId: shop.businessId, operation: "text.reply", provider: "openai", model: "gpt-test", latencyMs: 900, totalCostUsd: 0.0042, conversationId: shop.conversationId, messageId: replyId });
      const sid = `SM${randomUUID().replace(/-/g, "")}`;
      await asOwner(tx);
      await tx.update(messages).set({ status: "sent", providerMessageId: sid, providerStatus: "sent" }).where(eq(messages.id, replyId));
      await asWorker(tx);
      expect(await recordSmsProviderPricing({ db: shop.db }, { businessId: shop.businessId, providerMessageId: sid, providerNumSegments: 1, providerCostUsd: 0.0083 })).toBe(true);

      await asOwner(tx);
      const costs = await tx.select({ kind: unitEconomicsEvents.eventKind, channel: unitEconomicsEvents.channel, costUsd: unitEconomicsEvents.costUsd, operation: unitEconomicsEvents.operation, messageId: unitEconomicsEvents.messageId }).from(unitEconomicsEvents).where(eq(unitEconomicsEvents.businessId, shop.businessId)).orderBy(asc(unitEconomicsEvents.eventKind));
      expect(costs).toEqual([
        { kind: "sms_ai", channel: "sms", costUsd: 0.0042, operation: "text.reply", messageId: replyId },
        { kind: "sms_provider", channel: "sms", costUsd: 0.0083, operation: null, messageId: replyId },
      ]);
      await asWorker(tx);
      await refreshUnitEconomicsMonth({ db: shop.db }, { businessId: shop.businessId });
      await asOwner(tx);
      const [month] = await tx.select({ providerCostUsd: unitEconomicsRollups.providerCostUsd, aiCostUsd: unitEconomicsRollups.aiCostUsd, smsCostUsd: unitEconomicsRollups.smsCostUsd, outboundSmsCount: unitEconomicsRollups.outboundSmsCount, smsThreadCount: unitEconomicsRollups.smsThreadCount }).from(unitEconomicsRollups).where(eq(unitEconomicsRollups.businessId, shop.businessId));
      expect(month).toEqual({ providerCostUsd: 0.0083, aiCostUsd: 0.0042, smsCostUsd: 0.0125, outboundSmsCount: 1, smsThreadCount: 1 });
    });
  });
});
