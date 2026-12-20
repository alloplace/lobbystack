import { randomInt, randomUUID } from "node:crypto";

import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { auditLogs, businessMemberships, businesses, contacts, conversations, createDatabaseClient, messages, operatorNotificationDeliveries, outboxMessages, phoneNumbers, receptionistProfiles, textReplyReceptionists, users, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { appendMessage } from "../conversations";
import { listHandoffConversations } from "../operatorActivity";
import { receiveInboundSms } from "../sms";
import { loadTextReplyWork } from "./job";
import { answeringReceptionistAnswersInTransaction, listTextReplyReceptionistsInTransaction, saveTextReplyReceptionistInTransaction, textRepliesOnInTransaction } from "./receptionists";
import { saveTextReplyModeInTransaction } from "./settings";

// Answer texts for each receptionist (migration 0189): while the business's
// Answer texts is on, a receptionist switched off leaves the texts that come
// to it to the team, at the webhook, in the reply job and in the team's
// take-over, against PostgreSQL with the app's and the worker's roles.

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

/** A Canadian local number in Toronto's 437 area code. */
const torontoNumber = () => `+1437${randomInt(2, 10)}${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

/**
 * A business with an owner, its default receptionist, a second one,
 * Kitsilano clinic, answering a Canadian local number of its own, and
 * Answer texts as asked.
 */
async function seed(tx: DatabaseTransaction, options: { mode?: "off" | "always" } = {}) {
  await asOwner(tx);
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Dental", timezone: "America/Toronto", businessType: "test", telemetryEnabled: false });
  const owner = randomUUID();
  const email = `owner.${owner}@example.test`;
  await tx.insert(users).values({ id: owner, email, normalizedEmail: email });
  await tx.insert(businessMemberships).values({ businessId, userId: owner, role: "business_owner" });
  const [frontDesk] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  const [kitsilano] = await tx.insert(receptionistProfiles).values({ businessId, name: "Kitsilano clinic", handle: "kitsilano", sortOrder: 1, isDefault: false, greeting: "Hi", tone: "warm", bookingPolicy: "", transferMode: "never" }).returning({ id: receptionistProfiles.id });
  const kitsilanoNumber = torontoNumber();
  await tx.insert(phoneNumbers).values({ businessId, e164: kitsilanoNumber, receptionistId: kitsilano!.id });
  const db = tx as unknown as Database;
  if ((options.mode ?? "always") === "always") {
    await asApp(tx);
    await withBusinessTransaction(db, { businessId, userId: owner, actorType: "operator" }, async (appTx) => await saveTextReplyModeInTransaction(appTx, { businessId, mode: "always", audit: { actorUserId: owner } }));
  }
  const asOperator = async <T>(run: (appTx: DatabaseTransaction) => Promise<T>, inBusiness = businessId) => { await asApp(tx); return await withBusinessTransaction(db, { businessId: inBusiness, userId: owner, actorType: "operator" }, run); };
  const asWorkerTx = async <T>(run: (workerTx: DatabaseTransaction) => Promise<T>) => { await asWorker(tx); return await withBusinessTransaction(db, { businessId, actorType: "worker" }, run); };
  /** A text conversation answered by the receptionist named, the default when none is, with the customer's text and the team's as asked. */
  const conversation = async (receptionistId: string | null, values: { customerTextAt?: Date; teamTextAt?: Date } = {}) => {
    await asOwner(tx);
    const [contact] = await tx.insert(contacts).values({ businessId, phone: torontoNumber() }).returning({ id: contacts.id });
    // Left out, the database gives it the default receptionist.
    const [row] = await tx.insert(conversations).values({ businessId, contactId: contact!.id, channel: "sms", ...(receptionistId ? { receptionistId } : {}) }).returning({ id: conversations.id });
    if (values.customerTextAt) await tx.insert(messages).values({ businessId, conversationId: row!.id, direction: "inbound", channel: "sms", body: "Are you open Saturday?", status: "received", createdAt: values.customerTextAt });
    if (values.teamTextAt) await tx.insert(messages).values({ businessId, conversationId: row!.id, direction: "outbound", channel: "sms", body: "We have an opening at 3.", status: "sent", sentByUserId: owner, createdAt: values.teamTextAt });
    return row!.id;
  };
  const state = async (conversationId: string) => {
    await asOwner(tx);
    return (await tx.select({ state: conversations.automationState }).from(conversations).where(eq(conversations.id, conversationId)))[0]?.state;
  };
  const switchReceptionist = async (receptionistId: string, answers: boolean) => await asOperator(async (appTx) => await saveTextReplyReceptionistInTransaction(appTx, { businessId, receptionistId, answers, audit: { actorUserId: owner } }));
  return { db, businessId, owner, frontDeskId: frontDesk!.id, kitsilanoId: kitsilano!.id, kitsilanoNumber, asOperator, asWorkerTx, conversation, state, switchReceptionist };
}

describe.skipIf(!client)("Answer texts for each receptionist", () => {
  it("has every receptionist answer until one is switched off, and records each change once", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const list = async () => await shop.asOperator(async (appTx) => await listTextReplyReceptionistsInTransaction(appTx, { businessId: shop.businessId }));
      expect(await list()).toEqual([
        { receptionistId: shop.frontDeskId, name: "Front desk", isDefault: true, answers: true },
        { receptionistId: shop.kitsilanoId, name: "Kitsilano clinic", isDefault: false, answers: true },
      ]);

      expect(await shop.switchReceptionist(shop.kitsilanoId, false)).toEqual({ ok: true, answers: false, keptWithTeam: 0 });
      // Switching it to what it already is changes nothing and records nothing.
      expect(await shop.switchReceptionist(shop.kitsilanoId, false)).toEqual({ ok: true, answers: false, keptWithTeam: 0 });
      expect((await list()).map((entry) => entry.answers)).toEqual([true, false]);
      expect((await shop.asWorkerTx(async (workerTx) => await listTextReplyReceptionistsInTransaction(workerTx, { businessId: shop.businessId }))).map((entry) => entry.answers)).toEqual([true, false]);

      // Back on: the row stays, saying so.
      expect(await shop.switchReceptionist(shop.kitsilanoId, true)).toEqual({ ok: true, answers: true, keptWithTeam: 0 });
      await asOwner(tx);
      expect(await tx.select({ answers: textReplyReceptionists.answers, updatedByUserId: textReplyReceptionists.updatedByUserId }).from(textReplyReceptionists).where(eq(textReplyReceptionists.businessId, shop.businessId))).toEqual([{ answers: true, updatedByUserId: shop.owner }]);
      // Both rows share the test transaction's time, so their order is the database's to pick.
      const audit = await tx.select({ actorUserId: auditLogs.actorUserId, entityType: auditLogs.entityType, entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, shop.businessId), eq(auditLogs.eventType, "text_reply_settings.receptionist_updated")));
      expect(audit).toHaveLength(2);
      expect(audit).toEqual(expect.arrayContaining([
        { actorUserId: shop.owner, entityType: "receptionist", entityId: shop.kitsilanoId, payload: { answers: false, previous: true } },
        { actorUserId: shop.owner, entityType: "receptionist", entityId: shop.kitsilanoId, payload: { answers: true, previous: false } },
      ]));
    });
  });

  it("asks the receptionist that answers each conversation: its own, or the default while its own is paused", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const kitsilanoTexts = await shop.conversation(shop.kitsilanoId);
      const defaultTexts = await shop.conversation(null);
      const answers = async (conversationId: string) => await shop.asWorkerTx(async (workerTx) => await answeringReceptionistAnswersInTransaction(workerTx, { businessId: shop.businessId, conversationId }));
      expect([await answers(kitsilanoTexts), await answers(defaultTexts)]).toEqual([true, true]);

      await shop.switchReceptionist(shop.kitsilanoId, false);
      expect([await answers(kitsilanoTexts), await answers(defaultTexts)]).toEqual([false, true]);

      // A paused receptionist's texts go to the default, which answers.
      await asOwner(tx);
      await tx.update(receptionistProfiles).set({ status: "paused" }).where(eq(receptionistProfiles.id, shop.kitsilanoId));
      expect(await answers(kitsilanoTexts)).toBe(true);
      await tx.update(receptionistProfiles).set({ status: "active" }).where(eq(receptionistProfiles.id, shop.kitsilanoId));

      await shop.switchReceptionist(shop.frontDeskId, false);
      expect([await answers(kitsilanoTexts), await answers(defaultTexts)]).toEqual([false, false]);
      // A conversation the business doesn't have has no receptionist to answer it.
      expect(await answers(randomUUID())).toBe(false);
    });
  });

  it("keeps with the team, when a receptionist goes back on, the conversations it texted in during the last 12 hours", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await shop.switchReceptionist(shop.kitsilanoId, false);
      const recent = await shop.conversation(shop.kitsilanoId, { teamTextAt: minutesAgo(60) });
      const older = await shop.conversation(shop.kitsilanoId, { teamTextAt: minutesAgo(13 * 60) });
      const defaults = await shop.conversation(null, { teamTextAt: minutesAgo(60) });

      expect(await shop.switchReceptionist(shop.kitsilanoId, true)).toEqual({ ok: true, answers: true, keptWithTeam: 1 });
      expect([await shop.state(recent), await shop.state(older), await shop.state(defaults)]).toEqual(["human_handoff", "ai_active", "ai_active"]);
      await asOwner(tx);
      // The switch off and back on share the test transaction's time: tell them apart by what they say.
      const audits = await tx.select({ payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, shop.businessId), eq(auditLogs.eventType, "text_reply_settings.receptionist_updated")));
      expect(audits.map((audit) => audit.payload)).toHaveLength(2);
      expect(audits.map((audit) => audit.payload)).toEqual(expect.arrayContaining([{ answers: false, previous: true }, { answers: true, previous: false, keptWithTeam: 1 }]));
    });
  });

  it("keeps nothing with the team while the business's Answer texts is off", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx, { mode: "off" });
      await shop.switchReceptionist(shop.kitsilanoId, false);
      const recent = await shop.conversation(shop.kitsilanoId, { teamTextAt: minutesAgo(60) });
      expect(await shop.switchReceptionist(shop.kitsilanoId, true)).toEqual({ ok: true, answers: true, keptWithTeam: 0 });
      expect(await shop.state(recent)).toBe("ai_active");
    });
  });

  it("refuses a receptionist the business doesn't have, or an archived one, and keeps each business's switches to itself", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const other = await seed(tx);
      expect(await shop.switchReceptionist(randomUUID(), false)).toEqual({ ok: false, reason: "not_found" });
      expect(await shop.switchReceptionist(other.kitsilanoId, false)).toEqual({ ok: false, reason: "not_found" });
      await asOwner(tx);
      await tx.update(receptionistProfiles).set({ archivedAt: new Date() }).where(eq(receptionistProfiles.id, shop.kitsilanoId));
      expect(await shop.switchReceptionist(shop.kitsilanoId, false)).toEqual({ ok: false, reason: "archived" });
      expect((await shop.asOperator(async (appTx) => await listTextReplyReceptionistsInTransaction(appTx, { businessId: shop.businessId }))).map((entry) => entry.receptionistId)).toEqual([shop.frontDeskId]);

      await shop.switchReceptionist(shop.frontDeskId, false);
      // Another business's owner, in their own business, sees none of it.
      expect(await other.asOperator(async (appTx) => await appTx.select().from(textReplyReceptionists))).toEqual([]);
      // Nobody deletes a switch: turning it back on updates it.
      expect(await shop.asOperator(async (appTx) => {
        try {
          await appTx.transaction(async (inner) => { await inner.delete(textReplyReceptionists).where(eq(textReplyReceptionists.businessId, shop.businessId)); });
          return "deleted";
        } catch (error) {
          return String((error as { cause?: unknown }).cause ?? error);
        }
      })).toMatch(/permission denied/);
    });
  });
});

describe.skipIf(!client)("a receptionist switched off leaves its texts to the team", () => {
  const receive = async (tx: DatabaseTransaction, shop: Awaited<ReturnType<typeof seed>>) => {
    await asWorker(tx);
    const received = await receiveInboundSms({ db: shop.db }, { businessId: shop.businessId, providerMessageId: `SM${randomUUID().replace(/-/g, "")}`, from: torontoNumber(), to: shop.kitsilanoNumber, body: "Do you take new patients?", payload: { NumMedia: 0 }, textReplies: true });
    return received.messageId!;
  };
  const alerts = async (tx: DatabaseTransaction, businessId: string) => {
    await asOwner(tx);
    return (await tx.select({ eventKey: operatorNotificationDeliveries.eventKey }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, businessId))).map((row) => row.eventKey);
  };
  const answerJobs = async (tx: DatabaseTransaction, businessId: string) => {
    await asOwner(tx);
    return await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "sms.answer")));
  };

  it("alerts the team at the webhook, as with Answer texts off, and queues the reply job once it's back on", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      await shop.switchReceptionist(shop.kitsilanoId, false);
      const first = await receive(tx, shop);
      expect(await alerts(tx, shop.businessId)).toEqual([`pausedSms:${first}`]);
      expect(await answerJobs(tx, shop.businessId)).toEqual([]);

      await shop.switchReceptionist(shop.kitsilanoId, true);
      const second = await receive(tx, shop);
      expect((await answerJobs(tx, shop.businessId)).map((job) => job.payload.messageId)).toEqual([second]);
    });
  });

  it("tells the reply job, so a text queued before the switch went off stays quiet", async () => {
    await rollbackTest(async (tx) => {
      const shop = await seed(tx);
      const messageId = await receive(tx, shop);
      await shop.switchReceptionist(shop.kitsilanoId, false);
      await asWorker(tx);
      const work = await loadTextReplyWork({ db: shop.db }, { businessId: shop.businessId, messageId, hasMedia: false });
      expect(work && !("interrupted" in work) ? work.decision : undefined).toMatchObject({ mode: "always", receptionistAnswers: false });
    });
  });

  it("lets a team text take the conversation over only while its receptionist answers texts", async () => {
    await rollbackTest(async (tx) => {
      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      const shop = await seed(tx);
      await shop.switchReceptionist(shop.kitsilanoId, false);
      // The customer texted first, so the team may text back.
      const kitsilanoTexts = await shop.conversation(shop.kitsilanoId, { customerTextAt: minutesAgo(5) });
      const on = async () => await shop.asOperator(async (appTx) => await textRepliesOnInTransaction(appTx, { businessId: shop.businessId, conversationId: kitsilanoTexts }));
      expect(await on()).toBe(false);
      const teamText = async () => {
        await asApp(tx);
        await appendMessage({ db: shop.db }, { businessId: shop.businessId, conversationId: kitsilanoTexts, body: "Yes, from 9 to 1.", direction: "outbound", channel: "sms", userId: shop.owner });
      };
      await teamText();
      expect(await shop.state(kitsilanoTexts)).toBe("ai_active");

      await shop.switchReceptionist(shop.kitsilanoId, true);
      expect(await on()).toBe(true);
      await teamText();
      expect(await shop.state(kitsilanoTexts)).toBe("human_handoff");
    });
  });

  it("says the receptionist isn't answering a conversation it may not text: a texter outside Canada, or a business without a Canadian local number", async () => {
    await rollbackTest(async (tx) => {
      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      const shop = await seed(tx);
      const texts = await shop.conversation(shop.kitsilanoId, { customerTextAt: minutesAgo(5) });
      const on = async () => await shop.asOperator(async (appTx) => await textRepliesOnInTransaction(appTx, { businessId: shop.businessId, conversationId: texts }));
      expect(await on()).toBe(true);
      const contactOf = async () => { await asOwner(tx); return (await tx.select({ contactId: conversations.contactId }).from(conversations).where(eq(conversations.id, texts)))[0]!.contactId!; };
      const contactId = await contactOf();
      const canadian = (await tx.select({ phone: contacts.phone }).from(contacts).where(eq(contacts.id, contactId)))[0]!.phone;

      // A Seattle phone: phase 1 texts only Canadian phones, so the reply job stays quiet (texter_number).
      await tx.update(contacts).set({ phone: "+12065550123" }).where(eq(contacts.id, contactId));
      expect(await on()).toBe(false);
      // The business's own number is never answered either.
      await asOwner(tx);
      await tx.update(contacts).set({ phone: shop.kitsilanoNumber }).where(eq(contacts.id, contactId));
      expect(await on()).toBe(false);

      await asOwner(tx);
      await tx.update(contacts).set({ phone: canadian }).where(eq(contacts.id, contactId));
      expect(await on()).toBe(true);
      // A toll-free number in place of the Canadian local one: the job stays quiet (business_number).
      await tx.update(phoneNumbers).set({ e164: "+18885550142" }).where(eq(phoneNumbers.e164, shop.kitsilanoNumber));
      expect(await on()).toBe(false);
    });
  });

  it("lists a text conversation handed to the team in Action required only where the receptionist answers its texts, or the customer asked for a person", async () => {
    await rollbackTest(async (tx) => {
      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      const shop = await seed(tx);
      const frontDeskTexts = await shop.conversation(null, { customerTextAt: minutesAgo(30) });
      const kitsilanoTexts = await shop.conversation(shop.kitsilanoId, { customerTextAt: minutesAgo(20) });
      const askedForPerson = await shop.conversation(null, { customerTextAt: minutesAgo(10) });
      await asOwner(tx);
      const [chat] = await tx.insert(conversations).values({ businessId: shop.businessId, channel: "web_chat" }).returning({ id: conversations.id });
      await tx.update(conversations).set({ automationState: "human_handoff", automationPausedAt: minutesAgo(5) }).where(inArray(conversations.id, [frontDeskTexts, kitsilanoTexts, askedForPerson, chat!.id]));
      await tx.update(conversations).set({ teamRequestedAt: minutesAgo(10) }).where(eq(conversations.id, askedForPerson));
      const listed = async () => (await shop.asOperator(async (appTx) => await listHandoffConversations(appTx, shop.businessId))).map((row) => row.id).sort();

      expect(await listed()).toEqual([frontDeskTexts, kitsilanoTexts, askedForPerson, chat!.id].sort());
      // Kitsilano clinic's texts go to the team as if Answer texts were off.
      await shop.switchReceptionist(shop.kitsilanoId, false);
      expect(await listed()).toEqual([frontDeskTexts, askedForPerson, chat!.id].sort());
      // Answer texts off: every text conversation is the team's, so only a customer waiting for a person needs action.
      await shop.asOperator(async (appTx) => await saveTextReplyModeInTransaction(appTx, { businessId: shop.businessId, mode: "off", audit: { actorUserId: shop.owner } }));
      expect(await listed()).toEqual([askedForPerson, chat!.id].sort());
      await shop.asOperator(async (appTx) => await saveTextReplyModeInTransaction(appTx, { businessId: shop.businessId, mode: "always", audit: { actorUserId: shop.owner } }));
      expect(await listed()).toEqual([frontDeskTexts, askedForPerson, chat!.id].sort());
      // The same where the deployment doesn't answer texts.
      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "false");
      expect(await listed()).toEqual([askedForPerson, chat!.id].sort());
    });
  });
});
