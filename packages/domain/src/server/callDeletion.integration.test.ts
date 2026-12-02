import { randomUUID } from "node:crypto";
import { and, count, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { aiTraces, appointments, auditLogs, billingUsageEvents, businessMemberships, businesses, calls, contacts, conversationSessions, conversations, createDatabaseClient, inboxItems, messages, outboxMessages, services, staff, storageObjects, transcripts, users, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { deleteCall } from "./callDeletion";
import { deleteContact, getContactDetail } from "./contacts";
import { liveCallHasRecording } from "./liveCalls";
import { deleteCallRecording } from "./storage";
import { periodKeyFor } from "./usage";
import { listCalls } from "./voice";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Call deletion integration tests require a dedicated local test database.");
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

/**
 * A business with a member of each role, a caller with a phone number and a
 * website caller (no number, no email), and another business. `call` makes an
 * ended call the way a real one ends up: its own voice conversation with a
 * summary and a message taken, a transcript, a follow-up, an AI trace and its
 * billed minutes, and a recording when asked.
 */
async function seed(tx: DatabaseTransaction) {
  const businessId = randomUUID();
  const otherBusinessId = randomUUID();
  const userIds = { owner: randomUUID(), admin: randomUUID(), scheduler: randomUUID(), viewer: randomUUID() };
  await tx.insert(businesses).values([
    { id: businessId, slug: businessId, name: "Call deletion test", timezone: "UTC", businessType: "test", telemetryEnabled: false },
    { id: otherBusinessId, slug: otherBusinessId, name: "Another business", timezone: "UTC", businessType: "test", telemetryEnabled: false },
  ]);
  for (const [role, id] of Object.entries(userIds)) {
    await tx.insert(users).values({ id, email: `${id}@example.invalid`, normalizedEmail: `${id}@example.invalid` });
    await tx.insert(businessMemberships).values({ businessId, userId: id, role: role === "owner" ? "business_owner" : role === "admin" ? "business_admin" : role });
  }
  const contactIds = { marie: randomUUID(), webCaller: randomUUID() };
  await tx.insert(contacts).values([
    { id: contactIds.marie, businessId, name: "Marie Tremblay", phone: "+14155550100" },
    { id: contactIds.webCaller, businessId },
  ]);
  const call = async (contactId: string | null, options: { business?: string; transport?: string; live?: boolean; conversationId?: string; recording?: boolean } = {}) => {
    const business = options.business ?? businessId;
    const conversationId = options.conversationId ?? randomUUID();
    if (!options.conversationId) await tx.insert(conversations).values({ id: conversationId, businessId: business, ...(contactId ? { contactId } : {}), channel: "voice" });
    const recordingObjectId = options.recording ? randomUUID() : null;
    if (recordingObjectId) await tx.insert(storageObjects).values({ id: recordingObjectId, businessId: business, objectKey: `businesses/${business}/recordings/${recordingObjectId}.wav`, purpose: "recording", fileName: "call.wav", contentType: "audio/wav", status: "ready" });
    const startedAt = new Date(Date.now() - 10 * 60_000);
    const [row] = await tx.insert(calls).values({ businessId: business, conversationId, ...(contactId ? { contactId } : {}), provider: "openai_live", providerCallId: `rtc_${randomUUID()}`, transport: options.transport ?? "voice", status: options.live ? "in_progress" : "completed", startedAt, endedAt: options.live ? null : new Date(startedAt.getTime() + 60_000), recordingObjectId }).returning({ id: calls.id });
    const callId = row!.id;
    const [session] = await tx.insert(conversationSessions).values({ businessId: business, conversationId, callId, channel: "voice", status: "closed", summaryKind: "message_taking", summary: { kind: "message_taking", text: "Asked about parking." } }).returning({ id: conversationSessions.id });
    await tx.insert(messages).values({ businessId: business, conversationId, conversationSessionId: session!.id, direction: "inbound", channel: "voice", body: "Please call me back about parking." });
    await tx.insert(transcripts).values({ businessId: business, callId, sequence: 1, speaker: "caller", text: "Is there parking?" });
    await tx.insert(inboxItems).values({ businessId: business, kind: "voice_message", title: "Call back", body: "Wants a call back about parking.", relatedCallId: callId });
    await tx.insert(aiTraces).values({ businessId: business, kind: "voice_session", channel: "voice", callId, conversationId, expiresAt: new Date(Date.now() + 86_400_000) });
    await tx.insert(billingUsageEvents).values({ businessId: business, periodKey: periodKeyFor(), sourceKey: `voice:${callId}`, usageKind: "voice_seconds", quantity: 60, syncStatus: "skipped" });
    return { callId, conversationId, sessionId: session!.id, recordingObjectId };
  };
  const appointmentFor = async (contactId: string) => {
    const [employee] = await tx.insert(staff).values({ businessId, name: "Sam", timezone: "UTC" }).returning();
    const [service] = await tx.insert(services).values({ businessId, name: "Consultation", slug: `consultation-${randomUUID()}`, durationMinutes: 30 }).returning();
    const startsAt = new Date(Date.now() + 86_400_000);
    await tx.insert(appointments).values({ businessId, contactId, staffId: employee!.id, serviceId: service!.id, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000), timezone: "UTC", sourceChannel: "web_voice" });
  };
  const db = tx as unknown as Database;
  const operator = async () => { await tx.execute(sql`set local role lobbystack_app`); };
  const asMigrator = async <T>(run: () => Promise<T>) => {
    await tx.execute(sql`reset role`);
    try { return await run(); } finally { await operator(); }
  };
  const remove = (userId: string, callId: string, business = businessId) => deleteCall({ db }, { userId, businessId: business, callId });
  const removeContact = (userId: string, contactId: string) => deleteContact({ db }, { userId, businessId, contactId });
  const rows = {
    call: async (callId: string) => (await tx.select({ id: calls.id }).from(calls).where(eq(calls.id, callId))).length,
    contact: async (contactId: string) => (await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.id, contactId))).length,
    conversation: async (conversationId: string) => (await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, conversationId))).length,
  };
  const audit = (entityId: string) => tx.select({ actorUserId: auditLogs.actorUserId, eventType: auditLogs.eventType, payload: auditLogs.payload }).from(auditLogs).where(eq(auditLogs.entityId, entityId));
  return { db, tx, businessId, otherBusinessId, userIds, contactIds, call, appointmentFor, operator, asMigrator, remove, removeContact, rows, audit };
}

describe.skipIf(!client)("deleting a call under operator RLS", () => {
  it("deletes an ended call with its transcript, summary, follow-up and recording, and keeps its billing", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, userIds, contactIds, call, operator, asMigrator, remove, rows, audit } = await seed(tx);
      const kept = await call(contactIds.marie);
      const gone = await call(contactIds.marie, { recording: true });
      await operator();

      expect(await remove(userIds.owner, gone.callId)).toEqual({ callId: gone.callId, contactId: contactIds.marie, contactDeleted: false });

      const owner = { userId: userIds.owner, businessId };
      expect((await listCalls({ db }, owner)).calls.map((listed) => listed.id)).toEqual([kept.callId]);
      // A caller with a number keeps their contact and the rest of their history.
      const contact = await getContactDetail({ db }, { ...owner, contactId: contactIds.marie });
      expect(contact.calls.map((listed) => listed.id)).toEqual([kept.callId]);
      expect(contact.activityCounts).toMatchObject({ calls: 1, conversations: 1 });

      await asMigrator(async () => {
        expect(await rows.call(gone.callId)).toBe(0);
        expect(await rows.conversation(gone.conversationId)).toBe(0);
        expect((await tx.select({ rows: count() }).from(transcripts).where(eq(transcripts.callId, gone.callId)))[0]?.rows).toBe(0);
        expect((await tx.select({ rows: count() }).from(aiTraces).where(eq(aiTraces.callId, gone.callId)))[0]?.rows).toBe(0);
        expect((await tx.select({ rows: count() }).from(messages).where(eq(messages.conversationId, gone.conversationId)))[0]?.rows).toBe(0);
        expect((await tx.select({ rows: count() }).from(conversationSessions).where(eq(conversationSessions.callId, gone.callId)))[0]?.rows).toBe(0);
        expect((await tx.select({ rows: count() }).from(inboxItems).where(eq(inboxItems.relatedCallId, gone.callId)))[0]?.rows).toBe(0);
        // The other call is untouched.
        expect(await rows.call(kept.callId)).toBe(1);
        expect((await tx.select({ rows: count() }).from(inboxItems).where(eq(inboxItems.relatedCallId, kept.callId)))[0]?.rows).toBe(1);
        // Its minutes stay billed.
        expect(await tx.select({ quantity: billingUsageEvents.quantity }).from(billingUsageEvents).where(and(eq(billingUsageEvents.businessId, businessId), eq(billingUsageEvents.sourceKey, `voice:${gone.callId}`)))).toEqual([{ quantity: 60 }]);
        // The recording's file goes after the commit, by the worker.
        const jobs = await tx.select({ topic: outboxMessages.topic, payload: outboxMessages.payload }).from(outboxMessages).where(eq(outboxMessages.aggregateId, gone.callId));
        expect(jobs).toEqual(expect.arrayContaining([
          { topic: "privacy.deleteRecording", payload: { callId: gone.callId, objectId: gone.recordingObjectId, source: "manual" } },
          { topic: "realtime.publish", payload: { type: "call.updated", entityId: gone.callId, deleted: true } },
        ]));
        expect(await audit(gone.callId)).toEqual([{ actorUserId: userIds.owner, eventType: "call.deleted", payload: { source: "call_page", transport: "voice", contactId: contactIds.marie } }]);
      });
    });
  });

  it("lets the worker delete the recording's file once the call is gone, and stops copying one", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, userIds, contactIds, call, operator, asMigrator, remove } = await seed(tx);
      const gone = await call(contactIds.marie, { recording: true });
      await operator();
      await remove(userIds.owner, gone.callId);

      await tx.execute(sql`set local role lobbystack_worker`);
      const storage = { deleteObject: vi.fn(async () => undefined), headObject: vi.fn(async () => null), createUpload: vi.fn(), createDownloadUrl: vi.fn() };
      expect(await deleteCallRecording({ db }, { businessId, callId: gone.callId, objectId: gone.recordingObjectId! }, storage)).toBe(true);
      expect(storage.deleteObject).toHaveBeenCalledWith({ key: `businesses/${businessId}/recordings/${gone.recordingObjectId}.wav` });
      // A copy job still queued for the call finds nothing to copy to.
      expect(await liveCallHasRecording({ db }, { businessId, callId: gone.callId })).toBe(true);
      await asMigrator(async () => {
        expect(await tx.select({ status: storageObjects.status }).from(storageObjects).where(eq(storageObjects.id, gone.recordingObjectId!))).toEqual([{ status: "deleted" }]);
      });
    });
  });

  it("never lets that job delete a recording a call still holds", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, contactIds, call, asMigrator } = await seed(tx);
      const kept = await call(contactIds.marie, { recording: true });
      await tx.execute(sql`set local role lobbystack_worker`);
      const storage = { deleteObject: vi.fn(async () => undefined), headObject: vi.fn(async () => null), createUpload: vi.fn(), createDownloadUrl: vi.fn() };
      // The job for a deleted call names its own call, not the one holding the recording.
      expect(await deleteCallRecording({ db }, { businessId, callId: randomUUID(), objectId: kept.recordingObjectId! }, storage)).toBe(false);
      expect(storage.deleteObject).not.toHaveBeenCalled();
      await asMigrator(async () => {
        expect(await tx.select({ status: storageObjects.status }).from(storageObjects).where(eq(storageObjects.id, kept.recordingObjectId!))).toEqual([{ status: "ready" }]);
      });
    });
  });

  it("takes a website caller's contact with its last call, not before", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, operator, asMigrator, remove, rows, audit } = await seed(tx);
      const first = await call(contactIds.webCaller, { transport: "web_voice" });
      const last = await call(contactIds.webCaller, { transport: "web_voice" });
      await operator();

      expect(await remove(userIds.admin, first.callId)).toMatchObject({ contactDeleted: false });
      await asMigrator(async () => expect(await rows.contact(contactIds.webCaller)).toBe(1));

      expect(await remove(userIds.admin, last.callId)).toEqual({ callId: last.callId, contactId: contactIds.webCaller, contactDeleted: true });
      await asMigrator(async () => {
        expect(await rows.contact(contactIds.webCaller)).toBe(0);
        expect(await audit(contactIds.webCaller)).toEqual([{ actorUserId: userIds.admin, eventType: "contact.deleted", payload: { source: "call_page", callId: last.callId } }]);
        expect(await audit(last.callId)).toEqual([{ actorUserId: userIds.admin, eventType: "call.deleted", payload: { source: "call_page", transport: "web_voice", contactId: contactIds.webCaller, contactDeleted: true } }]);
      });
    });
  });

  it("keeps a website caller's contact that has an appointment", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, appointmentFor, operator, asMigrator, remove, rows } = await seed(tx);
      const only = await call(contactIds.webCaller, { transport: "web_voice" });
      await appointmentFor(contactIds.webCaller);
      await operator();
      expect(await remove(userIds.owner, only.callId)).toMatchObject({ contactDeleted: false });
      await asMigrator(async () => {
        expect(await rows.call(only.callId)).toBe(0);
        expect(await rows.contact(contactIds.webCaller)).toBe(1);
      });
    });
  });

  it("refuses a call that is still going on, and leaves it whole", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, operator, asMigrator, remove, rows } = await seed(tx);
      const live = await call(contactIds.webCaller, { transport: "web_voice", live: true });
      await operator();
      await expect(remove(userIds.owner, live.callId)).rejects.toMatchObject({ status: 409, code: "call_in_progress" });
      await asMigrator(async () => {
        expect(await rows.call(live.callId)).toBe(1);
        expect(await rows.conversation(live.conversationId)).toBe(1);
        expect(await rows.contact(contactIds.webCaller)).toBe(1);
      });
    });
  });

  it("keeps a conversation another call shares, without this call's summary", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, operator, asMigrator, remove, rows } = await seed(tx);
      const kept = await call(contactIds.marie);
      const gone = await call(contactIds.marie, { conversationId: kept.conversationId });
      await operator();
      await remove(userIds.owner, gone.callId);
      await asMigrator(async () => {
        expect(await rows.conversation(kept.conversationId)).toBe(1);
        expect(await rows.call(kept.callId)).toBe(1);
        expect(await tx.select({ id: conversationSessions.id }).from(conversationSessions).where(eq(conversationSessions.conversationId, kept.conversationId))).toEqual([{ id: kept.sessionId }]);
      });
    });
  });

  it("lets only owners and admins delete a call", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, operator, asMigrator, remove, rows } = await seed(tx);
      const only = await call(contactIds.marie);
      await operator();
      for (const userId of [userIds.scheduler, userIds.viewer]) {
        await expect(remove(userId, only.callId)).rejects.toMatchObject({ status: 403, code: "forbidden" });
      }
      await asMigrator(async () => expect(await rows.call(only.callId)).toBe(1));
      expect(await remove(userIds.admin, only.callId)).toMatchObject({ callId: only.callId });
    });
  });

  it("can't reach another business's call", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, otherBusinessId, call, operator, asMigrator, remove, rows } = await seed(tx);
      const other = await call(null, { business: otherBusinessId });
      await operator();
      expect(await remove(userIds.owner, other.callId)).toBeNull();
      // Nor by naming the other business, which the owner isn't a member of.
      await expect(remove(userIds.owner, other.callId, otherBusinessId)).rejects.toMatchObject({ status: 403 });
      await asMigrator(async () => expect(await rows.call(other.callId)).toBe(1));
    });
  });
});

describe.skipIf(!client)("deleting a contact under operator RLS", () => {
  it("deletes a website caller together with its calls", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, operator, asMigrator, removeContact, rows, audit } = await seed(tx);
      const first = await call(contactIds.webCaller, { transport: "web_voice", recording: true });
      const second = await call(contactIds.webCaller, { transport: "web_voice" });
      await operator();

      expect(await removeContact(userIds.owner, contactIds.webCaller)).toBe(true);
      await asMigrator(async () => {
        expect(await rows.contact(contactIds.webCaller)).toBe(0);
        for (const gone of [first, second]) {
          expect(await rows.call(gone.callId)).toBe(0);
          expect(await rows.conversation(gone.conversationId)).toBe(0);
          expect(await audit(gone.callId)).toEqual([{ actorUserId: userIds.owner, eventType: "call.deleted", payload: { source: "contact", transport: "web_voice", contactId: contactIds.webCaller } }]);
        }
        expect(await audit(contactIds.webCaller)).toEqual([{ actorUserId: userIds.owner, eventType: "contact.deleted", payload: { source: "contacts", calls: 2 } }]);
        expect((await tx.select({ rows: count() }).from(outboxMessages).where(and(eq(outboxMessages.aggregateId, first.callId), eq(outboxMessages.topic, "privacy.deleteRecording"))))[0]?.rows).toBe(1);
      });
    });
  });

  it("refuses a contact with a phone number while it has calls, saying why", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, operator, asMigrator, removeContact, rows } = await seed(tx);
      const kept = await call(contactIds.marie);
      await operator();
      await expect(removeContact(userIds.owner, contactIds.marie)).rejects.toMatchObject({ status: 409, code: "contact_has_history" });
      await asMigrator(async () => {
        expect(await rows.contact(contactIds.marie)).toBe(1);
        expect(await rows.call(kept.callId)).toBe(1);
      });
    });
  });

  it("refuses a website caller with an appointment, and deletes none of its calls", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, appointmentFor, operator, asMigrator, removeContact, rows } = await seed(tx);
      const kept = await call(contactIds.webCaller, { transport: "web_voice", recording: true });
      await appointmentFor(contactIds.webCaller);
      await operator();
      await expect(removeContact(userIds.owner, contactIds.webCaller)).rejects.toMatchObject({ status: 409, code: "contact_has_history" });
      await asMigrator(async () => {
        expect(await rows.contact(contactIds.webCaller)).toBe(1);
        expect(await rows.call(kept.callId)).toBe(1);
        expect(await rows.conversation(kept.conversationId)).toBe(1);
        expect((await tx.select({ rows: count() }).from(outboxMessages).where(eq(outboxMessages.aggregateId, kept.callId)))[0]?.rows).toBe(0);
      });
    });
  });

  it("refuses a website caller whose call is still going on", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, call, operator, asMigrator, removeContact, rows } = await seed(tx);
      const ended = await call(contactIds.webCaller, { transport: "web_voice" });
      await call(contactIds.webCaller, { transport: "web_voice", live: true });
      await operator();
      await expect(removeContact(userIds.owner, contactIds.webCaller)).rejects.toMatchObject({ status: 409, code: "call_in_progress" });
      await asMigrator(async () => {
        expect(await rows.contact(contactIds.webCaller)).toBe(1);
        expect(await rows.call(ended.callId)).toBe(1);
      });
    });
  });

  it("still deletes a contact nothing points at, and only for owners and admins", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, contactIds, operator, asMigrator, removeContact, rows } = await seed(tx);
      await operator();
      await expect(removeContact(userIds.scheduler, contactIds.webCaller)).rejects.toMatchObject({ status: 403 });
      expect(await removeContact(userIds.admin, contactIds.webCaller)).toBe(true);
      expect(await removeContact(userIds.admin, contactIds.webCaller)).toBe(false);
      await asMigrator(async () => expect(await rows.contact(contactIds.webCaller)).toBe(0));
    });
  });
});
