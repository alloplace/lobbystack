import { randomUUID } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, businessMemberships, businesses, calls, contacts, conversations, createDatabaseClient, messages, outboxMessages, transcripts, users, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { finalizeConversationSession, insertMessageInTransaction, readConversationThreadInTransaction } from "./conversations";
import { loadCallTranslationInput, loadCallTranslationStateInTransaction, loadConversationTranslationInput, loadThreadTranslationStateInTransaction, loadTranslationLocaleInTransaction, requestCallTranslation, requestConversationTranslation, saveCallTranslations, saveMessageTranslations, saveTranslationLocaleInTransaction } from "./conversationTranslations";
import { receiveInboundSms } from "./sms";
import { getCallDetail, upsertTranscript } from "./voice";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Translation integration tests require a dedicated local test database.");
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

const spanishCall: Array<[string, string]> = [
  ["assistant", "Gracias por llamar a Maple Dental, ¿en qué puedo ayudarle?"],
  ["caller", "Quisiera una limpieza el viernes."],
  ["assistant", "El viernes a las 10 está libre."],
];

/** A business that translates into English, with an owner and a viewer, a finished Spanish call and a text conversation. */
async function seed(tx: DatabaseTransaction) {
  await asOwner(tx);
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Dental", timezone: "UTC", businessType: "test", telemetryEnabled: false });
  const member = async (role: string) => {
    const userId = randomUUID();
    const email = `${role}.${userId}@example.test`;
    await tx.insert(users).values({ id: userId, email, normalizedEmail: email });
    await tx.insert(businessMemberships).values({ businessId, userId, role });
    return userId;
  };
  const owner = await member("business_owner");
  const viewer = await member("viewer");
  const contactId = randomUUID();
  const callConversationId = randomUUID();
  const textConversationId = randomUUID();
  const callId = randomUUID();
  const startedAt = new Date(Date.now() - 300_000);
  await tx.insert(contacts).values({ id: contactId, businessId, phone: "+14165550134", name: "Marta" });
  await tx.insert(conversations).values([{ id: callConversationId, businessId, contactId, channel: "voice" }, { id: textConversationId, businessId, contactId, channel: "sms" }]);
  await tx.insert(calls).values({ id: callId, businessId, conversationId: callConversationId, contactId, providerCallId: `rtc_${callId}`, transport: "phone", status: "completed", startedAt, endedAt: new Date(startedAt.getTime() + 120_000), disposition: "caller_finished" });
  await tx.insert(transcripts).values(spanishCall.map(([speaker, text], index) => ({ businessId, callId, sequence: index + 1, speaker, text, final: true, createdAt: new Date(startedAt.getTime() + (index + 1) * 5_000) })));
  const db = tx as unknown as Database;
  const asWorkerTx = async <T>(run: (workerTx: DatabaseTransaction) => Promise<T>) => { await asWorker(tx); return await withBusinessTransaction(db, { businessId, actorType: "worker" }, run); };
  const asOperator = async <T>(userId: string, run: (appTx: DatabaseTransaction) => Promise<T>) => { await asApp(tx); return await withBusinessTransaction(db, { businessId, userId, actorType: "operator" }, run); };
  const turns = async () => { await asOwner(tx); return await tx.select({ id: transcripts.id, sequence: transcripts.sequence, revision: transcripts.revision, text: transcripts.text, translation: transcripts.translation, translationLocale: transcripts.translationLocale, sourceLocale: transcripts.sourceLocale }).from(transcripts).where(eq(transcripts.callId, callId)).orderBy(asc(transcripts.sequence)); };
  const outbox = async (topic: string) => { await asOwner(tx); return await tx.select({ dedupeKey: outboxMessages.dedupeKey, payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, topic))); };
  const setLocale = async (locale: "en" | "fr" | null) => await asOperator(owner, async (appTx) => await saveTranslationLocaleInTransaction(appTx, { businessId, locale, audit: { actorUserId: owner } }));
  return { db, businessId, owner, viewer, contactId, callConversationId, textConversationId, callId, asWorkerTx, asOperator, turns, outbox, setLocale };
}

describe.skipIf(!testUrl)("translated transcripts against PostgreSQL under RLS", () => {
  it("translate a call's turns beside its summary, for the revision each was read at, and leave a changed turn waiting", async () => {
    await rollbackTest(async (tx) => {
      const fixture = await seed(tx);
      await asWorker(tx);
      const pending = await loadCallTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId, unlessFinalized: true });
      expect(pending).toMatchObject({ callId: fixture.callId, conversationId: fixture.callConversationId, targetLocale: "en", context: [] });
      expect(pending?.turns.map((turn) => [turn.speaker, turn.text])).toEqual([["business", spanishCall[0]![1]], ["customer", spanishCall[1]![1]], ["business", spanishCall[2]![1]]]);

      // The last turn changes while it's translated, so its translation would be of words it no longer says.
      await upsertTranscript({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId, sequence: 3, speaker: "assistant", text: "El viernes a las 11 está libre.", final: true });
      const english = ["Thanks for calling Maple Dental, how can I help you?", "I'd like a cleaning on Friday.", "Friday at 10 is open."];
      await asWorker(tx);
      expect(await finalizeConversationSession({ db: fixture.db }, {
        businessId: fixture.businessId,
        callId: fixture.callId,
        translations: { targetLocale: "en", turns: pending!.turns.map((turn, index) => ({ id: turn.id, revision: turn.revision!, language: "es-MX", translation: english[index]! })) },
        translateLater: true,
      })).toMatchObject({ finalized: true });

      const saved = await fixture.turns();
      expect(saved.map(({ translation, translationLocale, sourceLocale }) => ({ translation, translationLocale, sourceLocale }))).toEqual([
        { translation: english[0], translationLocale: "en", sourceLocale: "es" },
        { translation: english[1], translationLocale: "en", sourceLocale: "es" },
        { translation: null, translationLocale: null, sourceLocale: null },
      ]);
      expect(await fixture.outbox("conversation.translate")).toEqual([{ dedupeKey: `call:${fixture.callId}:translate:after-call`, payload: { callId: fixture.callId } }]);
      // The summary's own conversation.updated refreshes the call's page.
      expect((await fixture.outbox("realtime.publish")).filter((row) => row.payload.type === "transcript.translated")).toEqual([]);

      // A retried summary job leaves the rest to that follow-up, which reads it with the turns before it.
      await asWorker(tx);
      expect(await loadCallTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId, unlessFinalized: true })).toBeUndefined();
      const rest = await loadCallTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId });
      expect(rest?.turns.map((turn) => turn.text)).toEqual(["El viernes a las 11 está libre."]);
      expect(rest?.context.map((turn) => turn.text)).toEqual([spanishCall[0]![1], spanishCall[1]![1]]);
      expect(await saveCallTranslations({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId, targetLocale: "en", turns: [{ id: rest!.turns[0]!.id, revision: rest!.turns[0]!.revision!, language: "es", translation: "Friday at 11 is open." }] })).toBe(1);
      expect((await fixture.outbox("realtime.publish")).filter((row) => row.payload.type === "transcript.translated")).toEqual([expect.objectContaining({ payload: expect.objectContaining({ entityId: fixture.callId }) })]);
      await asWorker(tx);
      expect(await loadCallTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId })).toBeUndefined();

      // A turn that changes after its translation waits for a new one.
      await upsertTranscript({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId, sequence: 2, speaker: "caller", text: "Quisiera una limpieza el sábado.", final: true });
      expect((await fixture.turns())[1]).toMatchObject({ translation: null, translationLocale: null, sourceLocale: null });
    });
  });

  it("show a call's translations on its page and offer Translate once its summary job left turns waiting, to people who can reply", async () => {
    await rollbackTest(async (tx) => {
      const fixture = await seed(tx);
      const detail = async () => await fixture.asOperator(fixture.owner, async () => await getCallDetail({ db: fixture.db }, { userId: fixture.owner, businessId: fixture.businessId, callId: fixture.callId }));
      expect((await detail())?.translation).toEqual({ locale: "en", pending: 3, requestable: false });

      await asWorker(tx);
      await finalizeConversationSession({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId });
      const finalized = await detail();
      expect(finalized?.translation).toEqual({ locale: "en", pending: 3, requestable: true });
      expect(finalized?.transcript[0]).toMatchObject({ translation: null, translationLocale: null, sourceLocale: null });

      const request = async (userId: string, callId = fixture.callId) => await fixture.asOperator(userId, async () => await requestCallTranslation({ db: fixture.db }, { userId, businessId: fixture.businessId, callId }));
      await expect(request(fixture.viewer)).rejects.toMatchObject({ status: 403 });
      expect(await request(fixture.owner, randomUUID())).toBeNull();
      expect(await request(fixture.owner)).toEqual({ queued: true });
      // A second press in the same minute queues nothing more.
      expect(await request(fixture.owner)).toEqual({ queued: true });
      const queued = await fixture.outbox("conversation.translate");
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({ dedupeKey: expect.stringMatching(new RegExp(`^call:${fixture.callId}:translate:request:\\d+$`)), payload: { callId: fixture.callId } });

      await asWorker(tx);
      const pending = await loadCallTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId });
      await saveCallTranslations({ db: fixture.db }, { businessId: fixture.businessId, callId: fixture.callId, targetLocale: "en", turns: pending!.turns.map((turn) => ({ id: turn.id, revision: turn.revision!, language: "es", translation: `EN ${turn.text}` })) });
      const translated = await detail();
      expect(translated?.translation).toEqual({ locale: "en", pending: 0, requestable: false });
      expect(translated?.transcript[1]).toMatchObject({ text: spanishCall[1]![1], translation: `EN ${spanishCall[1]![1]}`, translationLocale: "en", sourceLocale: "es" });
      expect(await request(fixture.owner)).toEqual({ queued: false });

      // Another language makes the call wait again, and Off offers nothing.
      expect(await fixture.setLocale("fr")).toBe("fr");
      expect((await detail())?.translation).toEqual({ locale: "fr", pending: 3, requestable: true });
      expect(await fixture.setLocale(null)).toBeNull();
      expect((await detail())?.translation).toEqual({ locale: null, pending: 0, requestable: false });
      expect(await request(fixture.owner)).toEqual({ queued: false });
      await asOwner(tx);
      const audits = await tx.select({ payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, fixture.businessId), eq(auditLogs.eventType, "translation_settings.updated"))).orderBy(asc(auditLogs.createdAt));
      // Both rows are written in this test's one transaction, so created_at (now()) is the same for both and doesn't order them: each payload's previous locale shows the order.
      expect(audits.map((row) => row.payload)).toHaveLength(2);
      expect(audits.map((row) => row.payload)).toEqual(expect.arrayContaining([{ locale: "fr", previous: "en" }, { locale: null, previous: "fr" }]));
    });
  });

  it("queue a translation for each new message while the business translates, and read the waiting ones with the translated ones before them", async () => {
    await rollbackTest(async (tx) => {
      const fixture = await seed(tx);
      expect(await fixture.asOperator(fixture.owner, async (appTx) => await loadTranslationLocaleInTransaction(appTx, { businessId: fixture.businessId }))).toBe("en");
      const conversationId = fixture.textConversationId;
      // Rows saved in one transaction share its time, so each message gets a minute of its own, in order.
      let minute = 0;
      const startedAt = Date.now() - 3_600_000;
      const written = async (id: string | null) => { await asOwner(tx); await tx.update(messages).set({ createdAt: new Date(startedAt + ++minute * 60_000) }).where(eq(messages.id, id!)); return id; };
      const insert = async (body: string, direction: "inbound" | "outbound" = "inbound") => await written(await fixture.asWorkerTx(async (workerTx) => await insertMessageInTransaction(workerTx, { businessId: fixture.businessId, conversationId, body, direction, channel: "sms", providerMessageId: randomUUID() })));
      const first = await insert("Hola, ¿abren el sábado?");
      const second = await insert("Sí, de 9 a 1.", "outbound");
      expect((await fixture.outbox("conversation.translate")).map((row) => row.dedupeKey).sort()).toEqual([`conversation:${conversationId}:translate:message:${first}`, `conversation:${conversationId}:translate:message:${second}`].sort());

      await asWorker(tx);
      const pending = await loadConversationTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, conversationId });
      expect(pending).toMatchObject({ conversationId, targetLocale: "en", context: [], turns: [{ id: first, speaker: "customer", text: "Hola, ¿abren el sábado?" }, { id: second, speaker: "business", text: "Sí, de 9 a 1." }] });
      expect(await saveMessageTranslations({ db: fixture.db }, { businessId: fixture.businessId, conversationId, targetLocale: "en", turns: [{ id: first!, language: "es", translation: "Hi, are you open on Saturday?" }] })).toBe(1);
      expect((await fixture.outbox("realtime.publish")).filter((row) => row.payload.type === "message.translated")).toEqual([expect.objectContaining({ payload: expect.objectContaining({ entityId: conversationId }) })]);

      // Retention's blank and a body about to expire have nothing left to translate.
      await asOwner(tx);
      const blanked = await tx.insert(messages).values([
        { businessId: fixture.businessId, conversationId, direction: "inbound", channel: "sms", body: "[content expired]" },
        { businessId: fixture.businessId, conversationId, direction: "inbound", channel: "sms", body: "Gracias", contentExpiresAt: new Date(Date.now() - 1_000) },
      ]).returning({ id: messages.id });
      for (const row of blanked) await written(row.id);
      const third = await insert("¿Y el domingo?");
      await asWorker(tx);
      const rest = await loadConversationTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, conversationId });
      expect(rest?.turns.map((turn) => turn.id)).toEqual([second, third]);
      expect(rest?.context.map((turn) => turn.id)).toEqual([first]);

      // The thread says which translations are on their way, and offers Translate once a message has waited longer than a translation takes.
      const thread = await fixture.asOperator(fixture.owner, async (appTx) => {
        const rows = await readConversationThreadInTransaction(appTx, { businessId: fixture.businessId, conversationId });
        const newest = rows.at(-1)!.createdAt.getTime();
        return { rows, soon: await loadThreadTranslationStateInTransaction(appTx, { businessId: fixture.businessId, messages: rows.slice(-1), now: new Date(newest + 60_000) }), later: await loadThreadTranslationStateInTransaction(appTx, { businessId: fixture.businessId, messages: rows.slice(-1), now: new Date(newest + 180_000) }) };
      });
      expect(thread.rows.map((row) => row.id)).toEqual([first, second, ...blanked.map((row) => row.id), third]);
      expect(thread.rows[0]).toMatchObject({ translation: "Hi, are you open on Saturday?", translationLocale: "en", sourceLocale: "es" });
      expect(thread.soon).toEqual({ locale: "en", translating: new Set([third]), requestable: false });
      expect(thread.later).toEqual({ locale: "en", translating: new Set(), requestable: true });

      const request = async (userId: string, id = conversationId) => await fixture.asOperator(userId, async () => await requestConversationTranslation({ db: fixture.db }, { userId, businessId: fixture.businessId, conversationId: id }));
      await expect(request(fixture.viewer)).rejects.toMatchObject({ status: 403 });
      expect(await request(fixture.owner, randomUUID())).toBeNull();
      expect(await request(fixture.owner)).toEqual({ queued: true });

      // Off: nothing waits, and new messages queue nothing.
      await fixture.setLocale(null);
      const before = (await fixture.outbox("conversation.translate")).length;
      await insert("¿Hola?");
      expect(await fixture.outbox("conversation.translate")).toHaveLength(before);
      await asWorker(tx);
      expect(await loadConversationTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, conversationId })).toBeUndefined();
      expect(await request(fixture.owner)).toEqual({ queued: false });
    });
  });

  it("queue a translation for each text a customer sends, which the keyword reply it gets goes with", async () => {
    await rollbackTest(async (tx) => {
      const fixture = await seed(tx);
      const text = async (body: string) => { await asWorker(tx); return await receiveInboundSms({ db: fixture.db }, { businessId: fixture.businessId, providerMessageId: `SM${randomUUID()}`, from: "+14165550177", to: "+14165550100", body, payload: {} }); };
      const { messageId } = await text("Hola, ¿abren el sábado?");
      const [queued] = await fixture.outbox("conversation.translate");
      const conversationId = (queued?.payload as { conversationId?: string } | undefined)?.conversationId;
      expect(queued?.dedupeKey).toBe(`conversation:${conversationId}:translate:message:${messageId}`);

      // HELP gets the keyword reply, saved after the text: it waits with it, for the same job.
      const help = await text("HELP");
      expect((await fixture.outbox("conversation.translate")).map((row) => row.dedupeKey)).toContain(`conversation:${conversationId}:translate:message:${help.messageId}`);
      await asWorker(tx);
      const pending = await loadConversationTranslationInput({ db: fixture.db }, { businessId: fixture.businessId, conversationId: conversationId! });
      // The text and its reply are saved together, at the same time, so their order isn't told.
      expect(pending?.turns.map((turn) => turn.speaker === "business" ? "the reply" : turn.text).sort()).toEqual(["HELP", "Hola, ¿abren el sábado?", "the reply"]);

      // Off: a text queues nothing.
      await fixture.setLocale(null);
      const before = (await fixture.outbox("conversation.translate")).length;
      await text("¿Hola?");
      expect(await fixture.outbox("conversation.translate")).toHaveLength(before);
    });
  });
});
