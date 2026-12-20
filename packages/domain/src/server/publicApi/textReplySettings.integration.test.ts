import { randomInt, randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, contacts, conversations, messages, phoneNumbers, textReplySettings, type Database, type DatabaseTransaction } from "@lobbystack/db";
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

/** A text conversation the owner answered an hour ago, which turning Answer texts on leaves with the team. */
async function teamConversation(tx: DatabaseTransaction, seeded: Seeded): Promise<string> {
  const contactId = randomUUID();
  const conversationId = randomUUID();
  await tx.insert(contacts).values({ id: contactId, businessId: seeded.businessId, phone: torontoNumber() });
  await tx.insert(conversations).values({ id: conversationId, businessId: seeded.businessId, contactId, channel: "sms" });
  const anHourAgo = new Date(Date.now() - 60 * 60_000);
  await tx.insert(messages).values([
    { businessId: seeded.businessId, conversationId, direction: "inbound", channel: "sms", body: "Is the unit still free?", status: "received", createdAt: new Date(anHourAgo.getTime() - 60_000) },
    { businessId: seeded.businessId, conversationId, direction: "outbound", channel: "sms", body: "Yes, until Friday.", status: "sent", sentByUserId: seeded.userId, createdAt: anHourAgo },
  ]);
  return conversationId;
}

describe.skipIf(!client)("Answer texts in the v1 API", () => {
  it("reads off for a business that never set it, and won't turn it on until the business texts from a Canadian local number", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      const read = await api(tx, (context) => getTextReplySettingsForApi(context, caller));
      expect(read).toEqual({ mode: "off", canadian_number: false });
      expect(apiTextReplySettingsSchema.parse(read)).toEqual(read);

      // A US number is no Canadian local number either.
      await tx.insert(phoneNumbers).values({ businessId: maple.businessId, e164: `+1212555${String(randomInt(0, 10_000)).padStart(4, "0")}` });
      expect(await refused(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }))).toEqual({
        status: 409,
        code: "conflict",
        message: "Answer texts needs a Canadian local number of the business's own, since replies go out only from one. Find one with POST /phone-numbers/search.",
      });
      expect(await api(tx, (context) => getTextReplySettingsForApi(context, caller))).toEqual({ mode: "off", canadian_number: false });

      // Off again is no change: nothing is saved or recorded.
      expect(await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "off" }))).toEqual({ mode: "off", canadian_number: false, kept_with_team: 0 });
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
      expect(changed).toEqual({ mode: "always", canadian_number: true, kept_with_team: 1 });
      expect(apiTextReplySettingsUpdatedSchema.parse(changed)).toEqual(changed);
      const [conversation] = await tx.select({ state: conversations.automationState, pausedBy: conversations.automationPausedByUserId }).from(conversations).where(eq(conversations.id, conversationId));
      expect(conversation).toEqual({ state: "human_handoff", pausedBy: maple.userId });
      expect(await audits(tx, maple)).toEqual([{ actorUserId: null, payload: { mode: "always", previous: "off", keptWithTeam: 1, actor: "api_key", apiKeyId: caller.apiKeyId } }]);

      expect(await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }))).toEqual({ mode: "always", canadian_number: true, kept_with_team: 0 });
      expect(await audits(tx, maple)).toHaveLength(1);
      expect(await api(tx, (context) => getTextReplySettingsForApi(context, caller))).toEqual({ mode: "always", canadian_number: true });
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
      expect(await api(tx, (context) => getTextReplySettingsForApi(context, caller))).toEqual({ mode: "always", canadian_number: false });
      expect(await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "always" }))).toEqual({ mode: "always", canadian_number: false, kept_with_team: 0 });
      expect(await api(tx, (context) => updateTextReplySettingsForApi(context, caller, { mode: "off" }))).toEqual({ mode: "off", canadian_number: false, kept_with_team: 0 });
      expect((await audits(tx, maple)).map((row) => row.payload)).toEqual([
        { mode: "always", previous: "off", actor: "api_key", apiKeyId: caller.apiKeyId },
        { mode: "off", previous: "always", actor: "api_key", apiKeyId: caller.apiKeyId },
      ]);
    });
  });
});
