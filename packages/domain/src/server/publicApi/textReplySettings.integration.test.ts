import { randomInt, randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, contacts, conversations, messages, phoneNumbers, receptionistProfiles, textReplyReceptionists, textReplySettings, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { apiTextReplySettingsSchema, apiTextReplySettingsUpdatedSchema } from "@lobbystack/shared";

import { infoPackageTestClient, rollbackTest as rollback, seedBusiness, worker, type Seeded } from "../infoPackages/fixtures.testing";
import { PublicApiError } from "./errors";
import type { ApiKeyCaller } from "./operations";
import { getTextReplySettingsForApi, updateTextReplySettingsForApi } from "./textReplySettings";

// Answer texts through the v1 API (docs/roadmap/sms-ai-replies.md), on
// PostgreSQL as the API reads it: the worker's role, with only the caller to
// say whose business it is. The admin answers 404 before any of this while
// AI_TEXT_REPLIES_ENABLED is off.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

const keyOf = (seeded: Seeded): ApiKeyCaller => ({ businessId: seeded.businessId, apiKeyId: randomUUID() });
const torontoNumber = () => `+1437${randomInt(2, 10)}${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;

async function api<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  return await worker(tx, run);
}

/** The v1 error an API call ends in, with the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<unknown>): Promise<{ status: number; code: string; message: string }> {
  const error = await api(tx, (context) => tx.transaction(async (inner) => { await run({ ...context, db: inner as unknown as Database }); }).then(() => null, (thrown: unknown) => thrown));
  if (!(error instanceof PublicApiError)) throw new Error(`Expected a v1 error, got ${String(error)}`);
  return { status: error.status, code: error.code, message: error.message };
}

const audits = async (tx: DatabaseTransaction, seeded: Seeded) =>
  await tx.select({ actorUserId: auditLogs.actorUserId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, seeded.businessId), eq(auditLogs.eventType, "text_reply_settings.updated")));

/** A text conversation the owner answered an hour ago, which turning Answer texts on leaves with the team: the default receptionist's unless another is named. */
async function teamConversation(tx: DatabaseTransaction, seeded: Seeded, receptionistId: string | null = null): Promise<string> {
  const contactId = randomUUID();
  const conversationId = randomUUID();
  await tx.insert(contacts).values({ id: contactId, businessId: seeded.businessId, phone: torontoNumber() });
  await tx.insert(conversations).values({ id: conversationId, businessId: seeded.businessId, contactId, channel: "sms", ...(receptionistId ? { receptionistId } : {}) });
  const anHourAgo = new Date(Date.now() - 60 * 60_000);
  await tx.insert(messages).values([
    { businessId: seeded.businessId, conversationId, direction: "inbound", channel: "sms", body: "Is the unit still free?", status: "received", createdAt: new Date(anHourAgo.getTime() - 60_000) },
    { businessId: seeded.businessId, conversationId, direction: "outbound", channel: "sms", body: "Yes, until Friday.", status: "sent", sentByUserId: seeded.userId, createdAt: anHourAgo },
  ]);
  return conversationId;
}

/** The seeded business's receptionists as the API lists them, the default first, each answering its texts unless named. */
function everyoneAnswers(seeded: Seeded, switchedOff: string[] = []) {
  return [
    { receptionist_id: seeded.mainId, name: expect.any(String), is_default: true, answers: !switchedOff.includes(seeded.mainId) },
    { receptionist_id: seeded.leasingId, name: "Leasing", is_default: false, answers: !switchedOff.includes(seeded.leasingId) },
  ];
}

const receptionistAudits = async (tx: DatabaseTransaction, seeded: Seeded) =>
  await tx.select({ entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, seeded.businessId), eq(auditLogs.eventType, "text_reply_settings.receptionist_updated")));

describe.skipIf(!client)("Answer texts in the v1 API", () => {
  it("reads off for a business that never set it, and won't turn it on until the business texts from a Canadian local number", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      const read = await api(tx, (context) => getTextReplySettingsForApi(context, caller));
      expect(read).toEqual({ mode: "off", canadian_number: false, receptionists: everyoneAnswers(maple) });
      expect(apiTextReplySettingsSchema.parse(read)).toEqual(read);

      // A US number is no Canadian local number either.
      await tx.insert(phoneNumbers).values({ businessId: maple.businessId, e164: `+1212555${String(randomInt(0, 10_000)).padStart(4, "0")}` });
      expect(await refused(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }))).toEqual({
        status: 409,
        code: "conflict",
        message: "Answer texts needs a Canadian local number of the business's own, since replies go out only from one. Find one with POST /phone-numbers/search.",
      });
      expect(await api(tx, (context) => getTextReplySettingsForApi(context, caller))).toMatchObject({ mode: "off", canadian_number: false });

      // Off again is no change: nothing is saved or recorded.
      expect(await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "off" }))).toEqual({ mode: "off", canadian_number: false, receptionists: everyoneAnswers(maple), kept_with_team: 0 });
      expect(await tx.select().from(textReplySettings).where(eq(textReplySettings.businessId, maple.businessId))).toEqual([]);
      expect(await audits(tx, maple)).toEqual([]);
    });
  });

  it("turns it on with a Canadian local number, recording the key and keeping with the team what it answered lately, and changes nothing when sent again", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      await tx.insert(phoneNumbers).values({ businessId: maple.businessId, e164: torontoNumber() });
      const conversationId = await teamConversation(tx, maple);

      const changed = await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }));
      expect(changed).toEqual({ mode: "always", canadian_number: true, receptionists: everyoneAnswers(maple), kept_with_team: 1 });
      expect(apiTextReplySettingsUpdatedSchema.parse(changed)).toEqual(changed);
      const [conversation] = await tx.select({ state: conversations.automationState, pausedBy: conversations.automationPausedByUserId }).from(conversations).where(eq(conversations.id, conversationId));
      expect(conversation).toEqual({ state: "human_handoff", pausedBy: maple.userId });
      expect(await audits(tx, maple)).toEqual([{ actorUserId: null, payload: { mode: "always", previous: "off", keptWithTeam: 1, actor: "api_key", apiKeyId: caller.apiKeyId } }]);

      expect(await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }))).toMatchObject({ mode: "always", canadian_number: true, kept_with_team: 0 });
      expect(await audits(tx, maple)).toHaveLength(1);
      expect(await api(tx, (context) => getTextReplySettingsForApi(context, caller))).toMatchObject({ mode: "always", canadian_number: true });
    });
  });

  it("turns it off whatever number the business has, and keeps always for a business that lost its Canadian number", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      const [number] = await tx.insert(phoneNumbers).values({ businessId: maple.businessId, e164: torontoNumber() }).returning({ id: phoneNumbers.id });
      await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }));
      await tx.delete(phoneNumbers).where(eq(phoneNumbers.id, number!.id));

      // Saved as always, though nothing answers without the number.
      expect(await api(tx, (context) => getTextReplySettingsForApi(context, caller))).toMatchObject({ mode: "always", canadian_number: false });
      expect(await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }))).toMatchObject({ mode: "always", canadian_number: false, kept_with_team: 0 });
      expect(await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "off" }))).toMatchObject({ mode: "off", canadian_number: false, kept_with_team: 0 });
      // Both rows share the test transaction's time, so their order is the database's to pick.
      const changes = (await audits(tx, maple)).map((row) => row.payload);
      expect(changes).toHaveLength(2);
      expect(changes).toEqual(expect.arrayContaining([
        { mode: "always", previous: "off", actor: "api_key", apiKeyId: caller.apiKeyId },
        { mode: "off", previous: "always", actor: "api_key", apiKeyId: caller.apiKeyId },
      ]));
    });
  });
});

describe.skipIf(!client)("each receptionist's texts in the v1 API", () => {
  it("switches a receptionist's texts off and on, recording the key, and lists each one's switch", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      await tx.insert(phoneNumbers).values({ businessId: maple.businessId, e164: torontoNumber() });
      await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }));

      const off = await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { receptionists: [{ receptionist_id: maple.leasingId, answers: false }] }));
      expect(off).toEqual({ mode: "always", canadian_number: true, receptionists: everyoneAnswers(maple, [maple.leasingId]), kept_with_team: 0 });
      expect(apiTextReplySettingsUpdatedSchema.parse(off)).toEqual(off);
      expect(await api(tx, (context) => getTextReplySettingsForApi(context, caller))).toEqual({ mode: "always", canadian_number: true, receptionists: everyoneAnswers(maple, [maple.leasingId]) });

      // Back on, with the mode it already has: the team keeps the conversation it texted in an hour ago.
      const conversationId = await teamConversation(tx, maple, maple.leasingId);
      const on = await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always", receptionists: [{ receptionist_id: maple.leasingId, answers: true }] }));
      expect(on).toEqual({ mode: "always", canadian_number: true, receptionists: everyoneAnswers(maple), kept_with_team: 1 });
      expect((await tx.select({ state: conversations.automationState }).from(conversations).where(eq(conversations.id, conversationId)))[0]?.state).toBe("human_handoff");
      // Both rows share the test transaction's time, so their order is the database's to pick.
      const switches = await receptionistAudits(tx, maple);
      expect(switches).toHaveLength(2);
      expect(switches).toEqual(expect.arrayContaining([
        { entityId: maple.leasingId, payload: { answers: false, previous: true, actor: "api_key", apiKeyId: caller.apiKeyId } },
        { entityId: maple.leasingId, payload: { answers: true, previous: false, keptWithTeam: 1, actor: "api_key", apiKeyId: caller.apiKeyId } },
      ]));
      expect(await audits(tx, maple)).toHaveLength(1);
    });
  });

  it("refuses a receptionist the business doesn't have with a 404 and an archived one with a 409, changing nothing", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Other Strata");
      const caller = keyOf(maple);
      await tx.insert(phoneNumbers).values({ businessId: maple.businessId, e164: torontoNumber() });
      for (const receptionistId of [randomUUID(), other.leasingId]) {
        expect(await refused(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always", receptionists: [{ receptionist_id: maple.leasingId, answers: false }, { receptionist_id: receptionistId, answers: false }] }))).toEqual({
          status: 404,
          code: "not_found",
          message: `Receptionist ${receptionistId} not found.`,
        });
      }
      await tx.update(receptionistProfiles).set({ archivedAt: new Date() }).where(eq(receptionistProfiles.id, maple.leasingId));
      expect(await refused(tx, (context) => updateTextReplySettingsForApi(context, caller, { receptionists: [{ receptionist_id: maple.leasingId, answers: false }] }))).toEqual({
        status: 409,
        code: "conflict",
        message: `Restore receptionist ${maple.leasingId} first.`,
      });
      // Nothing of the refused requests stayed, the mode included.
      expect(await api(tx, (context) => getTextReplySettingsForApi(context, caller))).toEqual({ mode: "off", canadian_number: true, receptionists: [everyoneAnswers(maple)[0]] });
      expect(await tx.select().from(textReplyReceptionists).where(eq(textReplyReceptionists.businessId, maple.businessId))).toEqual([]);
      expect(await audits(tx, maple)).toEqual([]);
    });
  });
});
