import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, billingUsageEvents, businessMemberships, businesses, calls, contacts, conversations, createDatabaseClient, outboxMessages, phoneNumbers, receptionistProfiles, smsConsentEvents, staff, users, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { setCallCallerBlocked } from "./callBlocking";
import { listContacts } from "./contacts";
import { blockLiveCaller, finishLiveCall, startLivePhoneCall } from "./liveCalls";
import { setContactSmsManualBlock } from "./sms";
import { periodKeyFor } from "./usage";
import { getCallDetail } from "./voice";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Call blocking integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  try {
    await client!.db.transaction(async (tx) => {
      // billingStorage's tests change the billing tables' columns under the catalog lock. Hold it, shared,
      // before a test here reads the plans or adds usage, so it waits for that change instead of deadlocking with it.
      await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('lobbystack.billing_catalog'))`);
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

const CALLER = "+14165550134";

/**
 * A business on the free plan with a member of each role, a phone call from
 * CALLER, a website call, a call from a hidden number, and another business's
 * call. Runs as the app role, like the dashboard.
 */
async function seed(tx: DatabaseTransaction) {
  const businessId = randomUUID();
  const otherBusinessId = randomUUID();
  const userIds = { owner: randomUUID(), admin: randomUUID(), scheduler: randomUUID(), viewer: randomUUID() };
  await tx.insert(businesses).values([
    { id: businessId, slug: businessId, name: "Call blocking test", timezone: "UTC", businessType: "test", telemetryEnabled: false },
    { id: otherBusinessId, slug: otherBusinessId, name: "Another business", timezone: "UTC", businessType: "test", telemetryEnabled: false },
  ]);
  for (const [role, id] of Object.entries(userIds)) {
    await tx.insert(users).values({ id, email: `${id}@example.invalid`, normalizedEmail: `${id}@example.invalid` });
    await tx.insert(businessMemberships).values({ businessId, userId: id, role: role === "owner" ? "business_owner" : role === "admin" ? "business_admin" : role });
  }
  const contact = async (business: string, phone: string | null) => (await tx.insert(contacts).values({ businessId: business, phone }).returning({ id: contacts.id }))[0]!.id;
  const call = async (business: string, contactId: string, transport = "voice") => {
    const conversationId = (await tx.insert(conversations).values({ businessId: business, contactId, channel: "voice" }).returning({ id: conversations.id }))[0]!.id;
    return (await tx.insert(calls).values({ businessId: business, conversationId, contactId, provider: "openai_live", providerCallId: `rtc_${randomUUID()}`, transport, status: "completed", startedAt: new Date(Date.now() - 60_000), endedAt: new Date(Date.now() - 45_000) }).returning({ id: calls.id }))[0]!.id;
  };
  const callerId = await contact(businessId, CALLER);
  const phoneCall = await call(businessId, callerId);
  const webCall = await call(businessId, await contact(businessId, null), "web_voice");
  const hiddenCall = await call(businessId, await contact(businessId, null));
  const otherCall = await call(otherBusinessId, await contact(otherBusinessId, CALLER));
  await tx.execute(sql`set local role lobbystack_app`);
  const db = tx as unknown as Database;
  const asRole = (role: "lobbystack_worker" | "postgres") => async <T>(run: () => Promise<T>) => {
    await tx.execute(role === "postgres" ? sql`reset role` : sql`set local role lobbystack_worker`);
    try { return await run(); } finally { await tx.execute(sql`set local role lobbystack_app`); }
  };
  const block = (userId: string, callId: string, blocked = true, business = businessId) => setCallCallerBlocked({ db }, { userId, businessId: business, callId, blocked });
  const detail = async (callId: string) => (await getCallDetail({ db }, { userId: userIds.owner, businessId, callId }))?.contact;
  return { db, businessId, otherBusinessId, userIds, callerId, phoneCall, webCall, hiddenCall, otherCall, asMigrator: asRole("postgres"), asWorker: asRole("lobbystack_worker"), block, detail };
}

describe.skipIf(!client)("blocking a caller's number from the call's page", () => {
  it("blocks the number, says who did it, and refreshes the other dashboards", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, userIds, callerId, phoneCall, asMigrator, block, detail } = await seed(tx);
      const blocked = await block(userIds.owner, phoneCall);
      expect(blocked).toEqual({ contactId: callerId, blockedAt: expect.any(Date) });
      expect(await detail(phoneCall)).toMatchObject({ id: callerId, blockedAt: blocked!.blockedAt, blockedBy: "team" });

      // Blocking again keeps the first time and records nothing new.
      expect(await block(userIds.admin, phoneCall)).toEqual(blocked);

      await asMigrator(async () => {
        // Who and from where, without the number, since audit rows outlive the business.
        expect(await tx.select({ actorUserId: auditLogs.actorUserId, eventType: auditLogs.eventType, payload: auditLogs.payload }).from(auditLogs).where(eq(auditLogs.entityId, callerId))).toEqual([{ actorUserId: userIds.owner, eventType: "contact.blocked", payload: { source: "call_page", callId: phoneCall } }]);
        expect(await tx.select({ action: smsConsentEvents.action, source: smsConsentEvents.source }).from(smsConsentEvents).where(eq(smsConsentEvents.contactId, callerId))).toEqual([{ action: "manual_blocked", source: `operator:${userIds.owner}` }]);
        const published = await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(inArray(outboxMessages.aggregateId, [callerId, phoneCall]), eq(outboxMessages.topic, "realtime.publish")));
        expect(published.map((message) => message.payload)).toEqual(expect.arrayContaining([expect.objectContaining({ type: "conversation.updated", entityId: callerId }), expect.objectContaining({ type: "call.updated", entityId: phoneCall })]));
        expect(published).toHaveLength(2);
      });

      // Contacts lists it under Blocked.
      expect((await listContacts({ db }, { userId: userIds.viewer, businessId, blocked: true })).contacts.map((row) => row.id)).toEqual([callerId]);
      expect((await listContacts({ db }, { userId: userIds.viewer, businessId })).contacts).toHaveLength(3);

      const unblocked = await block(userIds.admin, phoneCall, false);
      expect(unblocked).toEqual({ contactId: callerId, blockedAt: null });
      expect(await detail(phoneCall)).toMatchObject({ blockedAt: null, blockedBy: null });
      expect((await listContacts({ db }, { userId: userIds.viewer, businessId, blocked: true })).contacts).toEqual([]);
      await asMigrator(async () => {
        const entries = await tx.select({ actorUserId: auditLogs.actorUserId, eventType: auditLogs.eventType }).from(auditLogs).where(eq(auditLogs.entityId, callerId));
        expect(entries).toHaveLength(2);
        expect(entries).toEqual(expect.arrayContaining([{ actorUserId: userIds.owner, eventType: "contact.blocked" }, { actorUserId: userIds.admin, eventType: "contact.unblocked" }]));
      });
    });
  });

  it("declines the number's next call without reserving minutes, even when the plan has none left", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, userIds, phoneCall, asMigrator, asWorker, block } = await seed(tx);
      // The free plan's 1,800 seconds are used up this month.
      await asMigrator(() => tx.insert(billingUsageEvents).values({ businessId, periodKey: periodKeyFor(), sourceKey: `voice:seed:${businessId}`, usageKind: "voice_seconds", quantity: 1_800, planAtRecordTime: "free_cloud", isFinal: true, syncStatus: "skipped", createdAt: new Date(Date.now() - 60_000) }));
      await block(userIds.owner, phoneCall);

      const next = await asWorker(() => startLivePhoneCall({ db: tx as unknown as Database }, { businessId, sessionId: `live_${randomUUID()}`, from: CALLER, to: "+15815550100" }));
      expect(next).toMatchObject({ blocked: true, maxDurationMs: undefined });
      // Any other caller hears busy, since there are no minutes left.
      await expect(asWorker(() => startLivePhoneCall({ db: tx as unknown as Database }, { businessId, sessionId: `live_${randomUUID()}`, from: "+14165550135", to: "+15815550100" }))).rejects.toMatchObject({ code: "voice_limit_reached" });

      // The webhook declines it and closes it at 0 seconds, which bills nothing.
      await asWorker(() => finishLiveCall({ db: tx as unknown as Database }, { businessId, callId: next.callId, seconds: 0, end: "blocked_contact" }));
      await asMigrator(async () => {
        expect((await tx.select({ status: calls.status, disposition: calls.disposition, billingExcluded: calls.billingExcluded }).from(calls).where(eq(calls.id, next.callId)))[0]).toEqual({ status: "blocked", disposition: "blocked_contact", billingExcluded: true });
        expect(await tx.select({ id: billingUsageEvents.id }).from(billingUsageEvents).where(eq(billingUsageEvents.sourceKey, `voice:${next.callId}`))).toEqual([]);
      });
    });
  });

  it("lets the number's calls through again once it's unblocked", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, userIds, phoneCall, asWorker, block } = await seed(tx);
      const start = () => asWorker(() => startLivePhoneCall({ db: tx as unknown as Database }, { businessId, sessionId: `live_${randomUUID()}`, from: CALLER, to: "+15815550100" }));
      await block(userIds.owner, phoneCall);
      expect(await start()).toMatchObject({ blocked: true });
      await block(userIds.owner, phoneCall, false);
      expect(await start()).toMatchObject({ blocked: false, maxDurationMs: 300_000 });
    });
  });

  it("lets only owners and admins block or unblock", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, phoneCall, detail, block } = await seed(tx);
      for (const userId of [userIds.scheduler, userIds.viewer]) {
        await expect(block(userId, phoneCall)).rejects.toMatchObject({ status: 403, code: "forbidden" });
      }
      expect((await detail(phoneCall))?.blockedAt).toBeNull();
      await block(userIds.admin, phoneCall);
      await expect(block(userIds.scheduler, phoneCall, false)).rejects.toMatchObject({ status: 403 });
      expect((await detail(phoneCall))?.blockedAt).toBeInstanceOf(Date);
    });
  });

  it("refuses a website call or a hidden number, which have no number to block", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, userIds, webCall, hiddenCall, asMigrator, block } = await seed(tx);
      for (const callId of [webCall, hiddenCall]) {
        await expect(block(userIds.owner, callId)).rejects.toMatchObject({ status: 409, code: "caller_has_no_number" });
      }
      await asMigrator(async () => {
        expect(await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.businessId, businessId), sql`${contacts.operatorBlockedAt} is not null`))).toEqual([]);
      });
    });
  });

  it("refuses to block the business's own numbers, but still unblocks one blocked before", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, userIds, phoneCall, asMigrator, block } = await seed(tx);
      const refused = { status: 409, code: "own_number" };
      // Blocked while it was still a caller's number.
      await block(userIds.owner, phoneCall);
      await asMigrator(() => tx.insert(phoneNumbers).values({ businessId, e164: CALLER }));
      expect(await block(userIds.owner, phoneCall, false)).toMatchObject({ blockedAt: null });
      await expect(block(userIds.owner, phoneCall)).rejects.toMatchObject(refused);

      // A released number is no longer the business's.
      await asMigrator(() => tx.update(phoneNumbers).set({ status: "reclaimed" }).where(eq(phoneNumbers.businessId, businessId)));
      // A staff member's transfer number, typed with spaces and brackets.
      await asMigrator(() => tx.insert(staff).values({ businessId, name: "Front desk phone", timezone: "UTC", transferNumber: "+1 (416) 555-0134" }));
      await expect(block(userIds.owner, phoneCall)).rejects.toMatchObject(refused);

      await asMigrator(async () => {
        await tx.update(staff).set({ transferNumber: null }).where(eq(staff.businessId, businessId));
        await tx.update(receptionistProfiles).set({ transferNumber: "+1 416-555-0134" }).where(eq(receptionistProfiles.businessId, businessId));
      });
      await expect(block(userIds.owner, phoneCall)).rejects.toMatchObject(refused);

      await asMigrator(() => tx.update(receptionistProfiles).set({ transferNumber: "+1 416-555-0199" }).where(eq(receptionistProfiles.businessId, businessId)));
      expect(await block(userIds.owner, phoneCall)).toMatchObject({ blockedAt: expect.any(Date) });
    });
  });

  it("can't reach another business's call", async () => {
    await rollbackTest(async (tx) => {
      const { userIds, otherBusinessId, otherCall, asMigrator, block } = await seed(tx);
      expect(await block(userIds.owner, otherCall)).toBeNull();
      // Nor by naming the other business, which the owner isn't a member of.
      await expect(block(userIds.owner, otherCall, true, otherBusinessId)).rejects.toMatchObject({ status: 403 });
      await asMigrator(async () => {
        expect(await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.businessId, otherBusinessId), sql`${contacts.operatorBlockedAt} is not null`))).toEqual([]);
      });
    });
  });
});

describe.skipIf(!client)("who blocked a number", () => {
  it("says the receptionist did, after it hung up on an abusive caller", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, userIds, callerId, phoneCall, asMigrator, asWorker, block, detail } = await seed(tx);
      await asWorker(() => blockLiveCaller({ db: tx as unknown as Database }, { businessId, callId: phoneCall }));
      expect(await detail(phoneCall)).toMatchObject({ blockedAt: expect.any(Date), blockedBy: "receptionist" });
      await asMigrator(async () => {
        expect(await tx.select({ actorUserId: auditLogs.actorUserId, eventType: auditLogs.eventType, payload: auditLogs.payload }).from(auditLogs).where(eq(auditLogs.entityId, callerId))).toEqual([{ actorUserId: null, eventType: "contact.blocked", payload: { source: "receptionist", callId: phoneCall } }]);
        // Consent events record what people decide, not the receptionist.
        expect(await tx.select({ id: smsConsentEvents.id }).from(smsConsentEvents).where(eq(smsConsentEvents.contactId, callerId))).toEqual([]);
      });

      // The owner unblocks it, and a later block is the team's.
      await block(userIds.owner, phoneCall, false);
      await block(userIds.owner, phoneCall);
      expect(await detail(phoneCall)).toMatchObject({ blockedBy: "team" });
    });
  });

  it("says the team did for a block from Contacts, and nothing for a block from before these records", async () => {
    await rollbackTest(async (tx) => {
      const { db, businessId, userIds, callerId, phoneCall, asMigrator, detail } = await seed(tx);
      expect(await setContactSmsManualBlock({ db }, { userId: userIds.admin, businessId, contactId: callerId, blocked: true })).toBe(true);
      expect(await detail(phoneCall)).toMatchObject({ blockedBy: "team" });
      await asMigrator(async () => {
        expect(await tx.select({ actorUserId: auditLogs.actorUserId, payload: auditLogs.payload }).from(auditLogs).where(eq(auditLogs.entityId, callerId))).toEqual([{ actorUserId: userIds.admin, payload: { source: "contacts" } }]);
        await tx.delete(auditLogs).where(eq(auditLogs.entityId, callerId));
      });
      expect(await detail(phoneCall)).toMatchObject({ blockedAt: expect.any(Date), blockedBy: null });
    });
  });
});
