import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contacts, infoPackageDeliveries, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { deleteCall } from "../callDeletion";
import { deleteContact } from "../contacts";
import type { DomainContext } from "../context";
import { runPrivacyRetentionSweep } from "../privacy";
import { getInfoPackageDeliveryInTransaction, listInfoPackageDeliveriesInTransaction, openInfoPackageLinkInTransaction, resendInfoPackageDeliveryInTransaction } from "./deliveries";
import { activePackage, as, asWorker, chat, failure, infoPackageTestClient, owner, phoneCall, rollbackTest as rollback, seedBusiness, worker, type Seeded } from "./fixtures.testing";
import { getInfoPackageInTransaction, listInfoPackagesInTransaction } from "./library";
import { requestInfoPackageForConversation } from "./receptionist";
import { recordInfoPackageRequests, sendInfoPackageByHandInTransaction } from "./requests";
import { infoPackageEmailsSince, infoPackageEmailsThisMonth } from "./sendCounts";
import { requestInfoPackageSendInTransaction, type InfoPackageSendOutcome } from "./sending";
import { infoPackageAddressHash } from "./tokens";

// What deleting a call, a chat or a contact leaves of its package emails
// (migration 0171, docs/features/info-packages.md#limits), and the privacy
// sweep's stop for an email that waited too long to go, on PostgreSQL.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

beforeEach(() => { vi.stubEnv("PACKAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); });

const DAY_MS = 24 * 60 * 60 * 1000;

function queued(outcome: InfoPackageSendOutcome): string {
  if (outcome.status !== "queued") throw new Error(`Expected a queued email, got ${outcome.reason}.`);
  return outcome.deliveryId;
}

/** Runs a dashboard step that takes the domain's context, as the team's own request does. */
async function asTeam<T>(tx: DatabaseTransaction, run: (context: DomainContext) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_app");
  try { return await run({ db: tx as unknown as Database } as DomainContext); } finally { await as(tx, null); }
}

async function rows(tx: DatabaseTransaction, businessId: string) {
  return await tx.select().from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, businessId));
}

/** Every way the team or a link could still reach an email: none may. */
async function expectHidden(tx: DatabaseTransaction, seeded: Seeded, deliveryId: string) {
  expect(await owner(tx, seeded, (actor) => getInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId }))).toBeNull();
  expect((await failure(tx, () => owner(tx, seeded, (actor) => resendInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId }))))?.code).toBe("info_package_delivery_not_found");
  expect(await asWorker(tx, seeded.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, { businessId: seeded.businessId, deliveryId, linkVersion: 1 }))).toEqual({ state: "missing" });
}

describe.skipIf(!client)("package emails of a deleted call, chat or contact", () => {
  it("keeps a deleted call's emails counted with no address, and sends none that waited", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const prices = await activePackage(tx, maple, "Price list");
      const parking = await activePackage(tx, maple, "Parking rules");
      const call = await phoneCall(tx, maple);
      const ask = (packageId: string) => worker(tx, (context) => requestInfoPackageForConversation(context, { businessId: maple.businessId, packageId, email: "sam@example.com", firstName: "Sam", request: "asked", evidence: "Email me the move-in package", channel: "call", callId: call.callId! }));
      const sent = queued(await ask(movein));
      const waiting = queued(await ask(prices));
      // The worker sent the first; the second still waits for its job.
      await tx.update(infoPackageDeliveries).set({ status: "sent", sentAt: new Date() }).where(eq(infoPackageDeliveries.id, sent));
      expect(await worker(tx, (context) => recordInfoPackageRequests(context, { businessId: maple.businessId, callId: call.callId!, callerName: "Sam Lee", requests: [{ packageId: parking, email: "sam.lee@example.com" }] }))).toBe(1);

      expect(await asTeam(tx, (context) => deleteCall(context, { userId: maple.userId, businessId: maple.businessId, callId: call.callId! }))).toMatchObject({ callId: call.callId });

      const left = await rows(tx, maple.businessId);
      expect(left).toHaveLength(3);
      for (const row of left) expect(row).toMatchObject({ callId: null, conversationId: null, contactId: call.contactId, recipientEmail: null, firstName: null, requestEvidence: "", erasedAt: expect.any(Date) });
      expect(left.find((row) => row.id === sent)).toMatchObject({ status: "sent", recipientHash: infoPackageAddressHash("sam@example.com") });
      expect(left.find((row) => row.id === waiting)).toMatchObject({ status: "failed", statusReason: "erased" });
      expect(left.find((row) => row.packageId === parking)).toMatchObject({ status: "failed", statusReason: "erased" });

      // The sent one still counts: toward the plan's month, the package's history and the address's day.
      expect(await worker(tx, async () => await infoPackageEmailsThisMonth(tx, maple.businessId))).toBe(1);
      expect(await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { ...actor, packageId: movein }))).toMatchObject({ everSent: true });
      // The list says so too, so the dashboard offers to archive it, never to delete it: a
      // package with any email, sent or not, keeps it. One that never had one can go.
      const unused = await activePackage(tx, maple, "Pet policy");
      const listed = await owner(tx, maple, (actor) => listInfoPackagesInTransaction(tx, actor));
      expect(Object.fromEntries(listed.map((row) => [row.id, row.everSent]))).toEqual({ [movein]: true, [prices]: true, [parking]: true, [unused]: false });
      // So asked for again a moment later, from another chat, it isn't sent a second time.
      const later = await chat(tx, maple);
      expect(await worker(tx, (context) => requestInfoPackageForConversation(context, { businessId: maple.businessId, packageId: movein, email: "sam@example.com", request: "asked", channel: "chat", conversationId: later.conversationId }))).toEqual({ status: "refused", reason: "just_sent" });

      // Nothing shows them any more.
      expect(await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, actor))).toEqual({ deliveries: [], nextCursor: null });
      for (const deliveryId of [sent, waiting]) await expectHidden(tx, maple, deliveryId);
    });
  });

  it("keeps a deleted contact's emails counted with no address", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const contactId = randomUUID();
      await tx.insert(contacts).values({ id: contactId, businessId: maple.businessId, name: "Pat Kim", email: "pat@example.com" });
      const sent = queued(await owner(tx, maple, (actor) => sendInfoPackageByHandInTransaction(tx, { businessId: actor.businessId, actorUserId: actor.actorUserId, email: "pat@example.com", firstName: "Pat", packageId: movein, contactId })));
      await tx.update(infoPackageDeliveries).set({ status: "delivered", sentAt: new Date() }).where(eq(infoPackageDeliveries.id, sent));

      expect(await asTeam(tx, (context) => deleteContact(context, { userId: maple.userId, businessId: maple.businessId, contactId }))).toBe(true);

      const [row] = await rows(tx, maple.businessId);
      expect(row).toMatchObject({ id: sent, status: "delivered", contactId: null, recipientEmail: null, firstName: null, recipientHash: infoPackageAddressHash("pat@example.com"), erasedAt: expect.any(Date) });
      expect(await worker(tx, async () => await infoPackageEmailsThisMonth(tx, maple.businessId))).toBe(1);
      await expectHidden(tx, maple, sent);
    });
  });
});

describe.skipIf(!client)("package emails that never went", () => {
  it("stops, in the privacy sweep, an email still waiting a day after it was asked for", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const [early, recent] = [await chat(tx, maple), await chat(tx, maple)];
      const now = new Date();
      const ask = (where: { conversationId: string; contactId: string }, email: string, at: Date) => asWorker(tx, maple.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, { businessId: maple.businessId, packageId: movein, email, channel: "chat", request: "asked", conversationId: where.conversationId, contactId: where.contactId }, at));
      const stale = queued(await ask(early, "early@example.com", new Date(now.getTime() - DAY_MS - 60_000)));
      const fresh = queued(await ask(recent, "recent@example.com", new Date(now.getTime() - DAY_MS + 60_000)));

      const swept = await worker(tx, (context) => runPrivacyRetentionSweep(context, { businessId: maple.businessId, now }));
      expect(swept.stoppedInfoPackageEmails).toBe(1);
      const left = await rows(tx, maple.businessId);
      expect(left.find((row) => row.id === stale)).toMatchObject({ status: "failed", statusReason: "not_sent_in_time" });
      expect(left.find((row) => row.id === fresh)).toMatchObject({ status: "queued", statusReason: null });
      // A failed email counts toward no limit.
      expect(await worker(tx, async () => await infoPackageEmailsSince(tx, maple.businessId, new Date(now.getTime() - 2 * DAY_MS)))).toBe(1);
    });
  });
});
