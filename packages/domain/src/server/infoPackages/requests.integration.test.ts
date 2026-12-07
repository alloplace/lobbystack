import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auditLogs, businesses, contacts, conversations, infoPackageDeliveries, infoPackageSettings, outboxMessages, users, type DatabaseTransaction } from "@lobbystack/db";

import { loadCallSummaryInput } from "../conversations";
import { listInfoPackageDeliveriesInTransaction, resendInfoPackageDeliveryInTransaction, turnOffInfoPackageLinkInTransaction } from "./deliveries";
import { activePackage, asOwner, failure, infoPackageTestClient, owner, phoneCall, rollbackTest as rollback, seedBusiness, worker, type Seeded } from "./fixtures.testing";
import { deleteInfoPackageInTransaction, getInfoPackageInTransaction, setInfoPackageStatusInTransaction } from "./library";
import { requestInfoPackageForConversation } from "./receptionist";
import { countInfoPackageRequestsInTransaction, dismissInfoPackageRequestInTransaction, recordInfoPackageRequests, sendInfoPackageByHandInTransaction } from "./requests";
import { infoPackageEmailsThisMonth } from "./sendCounts";

// Requests that weren't sent, and the team's sends by hand, on PostgreSQL
// (docs/features/info-packages.md#requests-that-werent-sent): what a call's
// summary may name, the requests it leaves, which nothing counts and the worker
// never sends, and the team's Send, Dismiss and sends from a contact or a call.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

beforeEach(() => { vi.stubEnv("PACKAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); });

const request = (tx: DatabaseTransaction, seeded: Seeded, callId: string, requests: Array<{ packageId: string; email: string | null }>, callerName: string | null = "Sam Lee") =>
  worker(tx, (context) => recordInfoPackageRequests(context, { businessId: seeded.businessId, callId, callerName, requests }));

async function rows(tx: DatabaseTransaction, businessId: string) {
  return await tx.select().from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, businessId));
}

async function audits(tx: DatabaseTransaction, businessId: string, eventType: string) {
  return await tx.select({ entityId: auditLogs.entityId, actorUserId: auditLogs.actorUserId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, businessId), eq(auditLogs.eventType, eventType)));
}

describe.skipIf(!client)("requests that weren't sent", () => {
  it("lets a call's summary name only the packages the call's receptionist offered", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      await activePackage(tx, seeded, "Leasing brochure", { audience: "selected", receptionistIds: [seeded.leasingId] });
      const call = await phoneCall(tx, seeded);

      const input = await worker(tx, (context) => loadCallSummaryInput(context, { businessId: seeded.businessId, callId: call.callId! }));
      expect(input?.packages).toEqual([{ id: movein, name: "Move-in package" }]);

      vi.stubEnv("PACKAGES_ENABLED", "false");
      expect((await worker(tx, (context) => loadCallSummaryInput(context, { businessId: seeded.businessId, callId: call.callId! })))?.packages).toEqual([]);
    });
  });

  it("saves each package the caller didn't get once, as a request no limit counts and the worker never sends", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      const prices = await activePackage(tx, seeded, "Price list");
      const archived = await activePackage(tx, seeded, "Old brochure");
      await owner(tx, seeded, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: archived, action: "archive" }));
      const call = await phoneCall(tx, seeded);
      // The receptionist sent the price list during the call.
      expect(await worker(tx, (context) => requestInfoPackageForConversation(context, { businessId: seeded.businessId, packageId: prices, email: "sam@example.com", request: "asked", channel: "call", callId: call.callId! }))).toMatchObject({ status: "queued" });

      const saved = await request(tx, seeded, call.callId!, [{ packageId: movein, email: "sam.lee@example.com" }, { packageId: prices, email: null }, { packageId: archived, email: null }]);
      expect(saved).toBe(1);
      expect(await request(tx, seeded, call.callId!, [{ packageId: movein, email: null }])).toBe(0);

      const waiting = (await rows(tx, seeded.businessId)).filter((row) => row.status === "requested");
      expect(waiting).toHaveLength(1);
      expect(waiting[0]).toMatchObject({ packageId: movein, packageName: "Move-in package", channel: "call", request: "asked", recipientEmail: "sam.lee@example.com", recipientHash: null, firstName: "Sam", callId: call.callId, conversationId: call.conversationId, contactId: call.contactId, receptionistId: seeded.mainId, locale: "en" });
      const jobs = await tx.select({ aggregateId: outboxMessages.aggregateId }).from(outboxMessages).where(and(eq(outboxMessages.businessId, seeded.businessId), eq(outboxMessages.topic, "package.send")));
      expect(jobs.map((job) => job.aggregateId)).not.toContain(waiting[0]!.id);

      // Only the price list's email counts: toward the plan, the deployment's hour and the package's sends.
      expect(await worker(tx, async () => await infoPackageEmailsThisMonth(tx, seeded.businessId))).toBe(1);
      const counted = await tx.execute<{ deployment_hour: number }>(sql`select deployment_hour from app.info_package_send_counts(${"0".repeat(64)})`);
      const others = await tx.select({ id: infoPackageDeliveries.id }).from(infoPackageDeliveries).where(sql`${infoPackageDeliveries.createdAt} > now() - interval '1 hour' and ${infoPackageDeliveries.status} not in ('requested', 'suppressed', 'failed')`);
      expect(counted.rows[0]?.deployment_hour).toBe(others.length);
      const library = await owner(tx, seeded, (actor) => getInfoPackageInTransaction(tx, { ...actor, packageId: movein }));
      expect(library).toMatchObject({ sentThisMonth: 0, everSent: false });

      expect(await owner(tx, seeded, (actor) => countInfoPackageRequestsInTransaction(tx, actor.businessId))).toBe(1);
      const listed = await owner(tx, seeded, (actor) => listInfoPackageDeliveriesInTransaction(tx, { businessId: actor.businessId, status: "requested" }));
      expect(listed.deliveries.map((row) => [row.packageName, row.status, row.recipientEmail])).toEqual([["Move-in package", "requested", "sam.lee@example.com"]]);
    });
  });

  it("sends a request to the address the team checked, and the team's send takes the request's place", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      const call = await phoneCall(tx, seeded);
      await request(tx, seeded, call.callId!, [{ packageId: movein, email: "sam.lee@example.com" }]);
      const [waiting] = (await rows(tx, seeded.businessId)).filter((row) => row.status === "requested");

      // Nothing goes while sending is paused, and the request keeps waiting.
      await tx.update(infoPackageSettings).set({ pausedAt: new Date(), pausedReason: "bounces" }).where(eq(infoPackageSettings.businessId, seeded.businessId));
      expect(await owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, requestId: waiting!.id, email: "sam.lee@example.com" }))).toEqual({ status: "refused", reason: "sending_paused" });
      expect((await rows(tx, seeded.businessId)).map((row) => row.status)).toEqual(["requested"]);
      await tx.update(infoPackageSettings).set({ pausedAt: null, pausedReason: null }).where(eq(infoPackageSettings.businessId, seeded.businessId));

      const sent = await owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, requestId: waiting!.id, email: "sam.lee2@example.com" }));
      expect(sent).toMatchObject({ status: "queued", packageName: "Move-in package" });
      const [team] = await rows(tx, seeded.businessId);
      expect(team).toMatchObject({ status: "queued", channel: "dashboard", request: "team", recipientEmail: "sam.lee2@example.com", firstName: "Sam", callId: call.callId, conversationId: call.conversationId, contactId: call.contactId, receptionistId: seeded.mainId, requestedByUserId: seeded.userId });
      const jobs = await tx.select({ aggregateId: outboxMessages.aggregateId }).from(outboxMessages).where(and(eq(outboxMessages.businessId, seeded.businessId), eq(outboxMessages.topic, "package.send")));
      expect(jobs.map((job) => job.aggregateId)).toContain(team!.id);
      expect(await audits(tx, seeded.businessId, "info_package.request_sent")).toEqual([{ entityId: movein, actorUserId: seeded.userId, payload: { deliveryId: team!.id } }]);

      const again = await failure(tx, () => owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, requestId: waiting!.id, email: "sam.lee@example.com" })));
      expect(again?.code).toBe("info_package_request_not_found");
    });
  });

  it("dismisses a request for good, and Send again or Turn link off can't act on one", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      const call = await phoneCall(tx, seeded);
      await request(tx, seeded, call.callId!, [{ packageId: movein, email: null }], null);
      const [waiting] = await rows(tx, seeded.businessId);
      expect(waiting).toMatchObject({ status: "requested", recipientEmail: null, firstName: null });

      expect((await failure(tx, () => owner(tx, seeded, (actor) => resendInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId: waiting!.id }))))?.code).toBe("info_package_request_not_sent");
      expect((await failure(tx, () => owner(tx, seeded, (actor) => turnOffInfoPackageLinkInTransaction(tx, { ...actor, deliveryId: waiting!.id }))))?.code).toBe("info_package_request_not_sent");

      await owner(tx, seeded, (actor) => dismissInfoPackageRequestInTransaction(tx, { ...actor, deliveryId: waiting!.id }));
      expect(await rows(tx, seeded.businessId)).toEqual([]);
      expect(await audits(tx, seeded.businessId, "info_package.request_dismissed")).toEqual([{ entityId: movein, actorUserId: seeded.userId, payload: { callId: call.callId } }]);
      expect((await failure(tx, () => owner(tx, seeded, (actor) => dismissInfoPackageRequestInTransaction(tx, { ...actor, deliveryId: waiting!.id }))))?.code).toBe("info_package_request_not_found");
    });
  });

  it("sends nothing for a request a teammate dismissed while two others were sending it", async () => {
    // Committed rows, so the transactions really race; deleted at the end. Nothing here is sent, so no count of another test changes.
    const { seeded, requestId } = await client!.db.transaction(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple, "Move-in package");
      const call = await phoneCall(tx, maple);
      await request(tx, maple, call.callId!, [{ packageId: movein, email: "sam.lee@example.com" }]);
      const [waiting] = await rows(tx, maple.businessId);
      return { seeded: maple, requestId: waiting!.id };
    });
    const blocker = await client!.pool.connect();
    let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
    try {
      // The dismissal holds the request until it commits; both sends wait for it, then find the request gone.
      await blocker.query("begin");
      await blocker.query("delete from info_package_deliveries where id = $1", [requestId]);
      pending = Promise.allSettled([0, 1].map(() => client!.db.transaction(async (tx) => {
        await asOwner(tx, seeded);
        return await sendInfoPackageByHandInTransaction(tx, { businessId: seeded.businessId, actorUserId: seeded.userId, requestId, email: "sam.lee@example.com" });
      })));
      await vi.waitFor(async () => {
        // Count only the waiters behind this blocker, the second one queued behind the first: other test files run their own lock races in parallel.
        const result = await blocker.query<{ waiting: number }>(`
          with first as (select pid from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid)))
          select count(*)::int as waiting from pg_locks
          where not granted and (pid in (select pid from first) or exists (select 1 from first where first.pid = any(pg_blocking_pids(pg_locks.pid))))`);
        expect(result.rows[0]?.waiting).toBe(2);
      }, { timeout: 3000 });
      await blocker.query("commit");
      const results = await pending;
      expect(results.map((result) => (result.status === "rejected" ? (result.reason as { code?: string }).code : result.status))).toEqual(["info_package_request_not_found", "info_package_request_not_found"]);
      expect(await rows(client!.db as unknown as DatabaseTransaction, seeded.businessId)).toEqual([]);
    } finally {
      await blocker.query("rollback");
      blocker.release();
      await pending;
      await client!.db.delete(outboxMessages).where(eq(outboxMessages.businessId, seeded.businessId));
      await client!.db.delete(businesses).where(eq(businesses.id, seeded.businessId));
      await client!.db.delete(users).where(eq(users.id, seeded.userId));
    }
  });

  it("doesn't keep a package from being deleted, and goes with it", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      const call = await phoneCall(tx, seeded);
      await request(tx, seeded, call.callId!, [{ packageId: movein, email: null }]);

      await owner(tx, seeded, (actor) => deleteInfoPackageInTransaction(tx, { ...actor, packageId: movein }));
      expect(await rows(tx, seeded.businessId)).toEqual([]);
    });
  });
});

describe.skipIf(!client)("sending a package by hand", () => {
  it("sends to a contact in the contact's own language, and fills an empty email", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      const contactId = randomUUID();
      await tx.insert(contacts).values({ id: contactId, businessId: seeded.businessId, name: "Juliette Roy", preferredLocale: "fr" });

      const sent = await owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, packageId: movein, email: "juliette@example.com", firstName: "Juliette", contactId }));
      expect(sent).toMatchObject({ status: "queued", to: "j•••@example.com" });
      const [row] = await rows(tx, seeded.businessId);
      expect(row).toMatchObject({ channel: "dashboard", request: "team", contactId, callId: null, conversationId: null, locale: "fr", firstName: "Juliette", recipientEmail: "juliette@example.com" });
      const [contact] = await tx.select({ email: contacts.email }).from(contacts).where(eq(contacts.id, contactId));
      expect(contact?.email).toBe("juliette@example.com");
      expect(await audits(tx, seeded.businessId, "info_package.sent_by_hand")).toHaveLength(1);
    });
  });

  it("sends to a caller, linked to the call, its contact and its receptionist", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      const call = await phoneCall(tx, seeded);

      expect(await owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, packageId: movein, email: "sam@example.com", callId: call.callId }))).toMatchObject({ status: "queued" });
      const [row] = await rows(tx, seeded.businessId);
      expect(row).toMatchObject({ callId: call.callId, conversationId: call.conversationId, contactId: call.contactId, receptionistId: seeded.mainId, locale: "en" });
    });
  });

  it("writes in the person's language: the call's before the contact's, English for one it doesn't have, and the business's when neither is known", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      await tx.update(businesses).set({ defaultLocale: "es" }).where(eq(businesses.id, seeded.businessId));
      const locale = async (input: { callId?: string; contactId?: string }, email: string) => {
        await owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, packageId: movein, email, ...input }));
        const [row] = await tx.select({ locale: infoPackageDeliveries.locale }).from(infoPackageDeliveries).where(and(eq(infoPackageDeliveries.businessId, seeded.businessId), eq(infoPackageDeliveries.recipientEmail, email)));
        return row?.locale;
      };

      // A call in French, from a contact who prefers Serbian: the call's language.
      const call = await phoneCall(tx, seeded);
      await tx.update(conversations).set({ locale: "fr-CA" }).where(eq(conversations.id, call.conversationId));
      await tx.update(contacts).set({ preferredLocale: "sr" }).where(eq(contacts.id, call.contactId));
      expect(await locale({ callId: call.callId! }, "call@example.com")).toBe("fr");

      // A contact who prefers German: English, not the business's Spanish.
      const german = randomUUID();
      await tx.insert(contacts).values({ id: german, businessId: seeded.businessId, name: "Jonas Weber", preferredLocale: "de" });
      expect(await locale({ contactId: german }, "jonas@example.com")).toBe("en");

      // No language known: the business's.
      expect(await locale({}, "nobody@example.com")).toBe("es");
    });
  });

  it("names what's wrong: no package, a call or contact the business doesn't have", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const movein = await activePackage(tx, seeded, "Move-in package");
      const other = await seedBusiness(tx, "pro", "Cedar Strata");
      const theirs = await phoneCall(tx, other);

      expect((await failure(tx, () => owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, email: "sam@example.com" }))))?.code).toBe("invalid_package");
      expect((await failure(tx, () => owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, packageId: movein, email: "sam@example.com", callId: theirs.callId }))))?.code).toBe("not_found");
      expect((await failure(tx, () => owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, packageId: movein, email: "sam@example.com", contactId: theirs.contactId }))))?.code).toBe("not_found");
      expect(await owner(tx, seeded, (actor) => sendInfoPackageByHandInTransaction(tx, { ...actor, packageId: movein, email: "not an address" }))).toEqual({ status: "refused", reason: "invalid_email" });
      expect(await rows(tx, seeded.businessId)).toEqual([]);
    });
  });
});
