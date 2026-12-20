import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, contacts, infoPackageDeliveries, outboxMessages, type DatabaseTransaction } from "@lobbystack/db";

import { listCallInfoPackageLinks, shareInfoPackageLinkForCall, type InfoPackageCallLinkRequest, type InfoPackageChatLinkOutcome } from "./chatLinks";
import { listInfoPackageDeliveriesInTransaction, openInfoPackageLinkInTransaction, turnOffInfoPackageLinkInTransaction } from "./deliveries";
import { activePackage, asWorker, failure, infoPackageTestClient, owner, phoneCall, rollbackTest as rollback, seedBusiness, textConversation, websiteCall, worker, type Seeded } from "./fixtures.testing";
import { getInfoPackageInTransaction, updateInfoPackageInTransaction } from "./library";
import { createInfoPackageLinkToken } from "./tokens";

// Download links shown during a call from the website chat's call button
// (migration 0174, docs/features/info-packages.md#show-a-link-during-a-website-call),
// on PostgreSQL: the link as a delivery of the call, with no address, once a
// package a call, under the same rules as a chat's link; only on the
// business's own website calls; the call's links as the caller's browser
// reads them, during the call and for a while after; and what deleting the
// call leaves.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

beforeEach(() => { vi.stubEnv("PACKAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); });

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/** What the receptionist's shareInfoPackageLink asks for on a website call. */
async function share(tx: DatabaseTransaction, seeded: Seeded, packageId: string, callId: string, now?: Date, extra: Partial<InfoPackageCallLinkRequest> = {}): Promise<InfoPackageChatLinkOutcome> {
  return await worker(tx, (context) => shareInfoPackageLinkForCall(context, { businessId: seeded.businessId, packageId, callId, request: "asked", evidence: "Can I see the move-in package?", locale: "fr", receptionistId: seeded.mainId, ...extra }, now));
}

/** The call's links, as the caller's browser reads them. */
async function links(tx: DatabaseTransaction, seeded: Seeded, callId: string, now?: Date) {
  return await worker(tx, (context) => listCallInfoPackageLinks(context, { businessId: seeded.businessId, callId }, now));
}

function shared(outcome: InfoPackageChatLinkOutcome): Extract<InfoPackageChatLinkOutcome, { status: "shared" }> {
  if (outcome.status !== "shared") throw new Error(`Expected a shared link, got ${outcome.reason}.`);
  return outcome;
}

async function rows(tx: DatabaseTransaction, businessId: string) {
  return await tx.select().from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, businessId));
}

describe.skipIf(!client)("a package's link during a website call", () => {
  it("saves the link under the call with no address and no email, gives the call the same link when asked again, and lists it for the caller's browser", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const call = await websiteCall(tx, maple);
      const now = new Date();

      const first = shared(await share(tx, maple, movein, call.callId, now));
      expect(first).toEqual({
        status: "shared",
        deliveryId: expect.any(String),
        packageName: "Move-in package",
        token: createInfoPackageLinkToken({ businessId: maple.businessId, deliveryId: first.deliveryId, linkVersion: 1 }),
        expiresAt: new Date(now.getTime() + 30 * DAY_MS),
        again: false,
      });
      const [row] = await rows(tx, maple.businessId);
      expect(row).toMatchObject({
        id: first.deliveryId, status: "shared", channel: "call", request: "asked", requestEvidence: "Can I see the move-in package?", locale: "fr",
        callId: call.callId, conversationId: call.conversationId, contactId: call.contactId, receptionistId: maple.mainId,
        recipientEmail: null, recipientHash: null, firstName: null, sentAt: null, linkVersion: 1, downloads: 0, erasedAt: null,
      });
      // No email, so no job for the worker.
      expect(await tx.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "package.send")))).toEqual([]);

      const again = shared(await share(tx, maple, movein, call.callId, new Date(now.getTime() + MINUTE_MS), { request: "accepted_offer" }));
      expect(again).toEqual({ ...first, again: true });
      expect(await rows(tx, maple.businessId)).toHaveLength(1);

      expect(await links(tx, maple, call.callId, now)).toEqual([{ packageName: "Move-in package", token: first.token, expiresAt: first.expiresAt }]);
      // The download page sends the caller back to the website chat, where the call was.
      const page = await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, { businessId: maple.businessId, deliveryId: first.deliveryId, linkVersion: 1 }));
      expect(page).toMatchObject({ state: "open", packageName: "Move-in package", locale: "fr", via: "chat" });
      // The Sent log and the call's page list it as the call's link.
      const sent = await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, { ...actor, callId: call.callId }));
      expect(sent.deliveries).toEqual([expect.objectContaining({ id: first.deliveryId, status: "shared", channel: "call", callId: call.callId, recipientEmail: null, linkState: "on" })]);
    });
  });

  it("shows links only on the business's own website calls", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const phone = await phoneCall(tx, maple);
      const cedar = await seedBusiness(tx, "pro", "Cedar Strata");
      const cedarCall = await websiteCall(tx, cedar);

      // A phone call has no screen to show a link on.
      expect(await share(tx, maple, movein, phone.callId!)).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await share(tx, maple, movein, cedarCall.callId)).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await share(tx, maple, movein, randomUUID())).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await share(tx, maple, movein, "not-a-call")).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await share(tx, maple, "not-a-package", (await websiteCall(tx, maple)).callId)).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await rows(tx, maple.businessId)).toEqual([]);
      expect(await links(tx, maple, phone.callId!)).toEqual([]);
      expect(await links(tx, maple, cedarCall.callId)).toEqual([]);
      expect(await links(tx, maple, "not-a-call")).toEqual([]);
    });
  });

  it("follows a chat's rules: a package by email only, a blocked caller and PACKAGES_ENABLED off get no link", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const call = await websiteCall(tx, maple);

      const current = await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: movein }));
      const emailOnly = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: movein, patch: { revision: current!.revision, chatLink: false } }));
      expect(await share(tx, maple, movein, call.callId)).toEqual({ status: "refused", reason: "email_only" });
      await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: movein, patch: { revision: emailOnly.revision, chatLink: true } }));

      const blocked = await websiteCall(tx, maple);
      await tx.update(contacts).set({ operatorBlockedAt: new Date() }).where(eq(contacts.id, blocked.contactId));
      expect(await share(tx, maple, movein, blocked.callId)).toEqual({ status: "refused", reason: "blocked" });

      vi.stubEnv("PACKAGES_ENABLED", "false");
      expect(await share(tx, maple, movein, call.callId)).toEqual({ status: "refused", reason: "packages_off" });
      vi.stubEnv("PACKAGES_ENABLED", "true");

      expect(await rows(tx, maple.businessId)).toEqual([]);
      expect(shared(await share(tx, maple, movein, call.callId)).again).toBe(false);
    });
  });

  it("lists the call's links during the call and for 10 minutes after it ends, and never one the team turned off", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const prices = await activePackage(tx, maple, "Price list");
      const now = new Date();
      const ended = await websiteCall(tx, maple, { startedAt: new Date(now.getTime() - 15 * MINUTE_MS), endedAt: new Date(now.getTime() - 5 * MINUTE_MS) });
      const link = shared(await share(tx, maple, movein, ended.callId, new Date(now.getTime() - 6 * MINUTE_MS)));
      const second = shared(await share(tx, maple, prices, ended.callId, new Date(now.getTime() - 6 * MINUTE_MS + 1_000)));

      // In the order the call shared them.
      expect((await links(tx, maple, ended.callId, now)).map((entry) => entry.token)).toEqual([link.token, second.token]);
      expect(await links(tx, maple, ended.callId, new Date(now.getTime() + 4 * MINUTE_MS))).toHaveLength(2);
      expect(await links(tx, maple, ended.callId, new Date(now.getTime() + 6 * MINUTE_MS))).toEqual([]);

      await owner(tx, maple, (actor) => turnOffInfoPackageLinkInTransaction(tx, { ...actor, deliveryId: link.deliveryId }));
      expect((await links(tx, maple, ended.callId, now)).map((entry) => entry.token)).toEqual([second.token]);
      expect(await share(tx, maple, movein, ended.callId, now)).toEqual({ status: "refused", reason: "link_off" });
    });
  });

  it("erases the link with the call: the page opens nothing and the call lists nothing", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const call = await websiteCall(tx, maple);
      const link = shared(await share(tx, maple, movein, call.callId));

      await tx.delete(calls).where(eq(calls.id, call.callId));

      const [row] = await rows(tx, maple.businessId);
      expect(row).toMatchObject({ id: link.deliveryId, status: "shared", channel: "call", callId: null, recipientEmail: null, requestEvidence: "", erasedAt: expect.any(Date) });
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, { businessId: maple.businessId, deliveryId: link.deliveryId, linkVersion: 1 }))).toEqual({ state: "missing" });
      expect(await links(tx, maple, call.callId)).toEqual([]);
    });
  });

  it("keeps a shared link to a website chat, a call or a text conversation, as the database checks", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const call = await websiteCall(tx, maple);
      const base = { businessId: maple.businessId, packageId: movein, packageName: "Move-in package", packageRevision: 1, request: "asked" as const, status: "shared" as const, linkExpiresAt: new Date(Date.now() + DAY_MS), retentionUntil: new Date(Date.now() + 365 * DAY_MS) };

      // The driver's error, which the query builder keeps as its cause.
      const refusedBy = async (run: () => Promise<unknown>) => ((await failure(tx, run)) as { cause?: { code?: string; constraint?: string } } | null)?.cause;
      const refusal = { code: "23514", constraint: "info_package_deliveries_shared_in_conversation" };
      expect(await refusedBy(() => tx.insert(infoPackageDeliveries).values({ ...base, channel: "dashboard", conversationId: call.conversationId }))).toMatchObject(refusal);
      expect(await refusedBy(() => tx.insert(infoPackageDeliveries).values({ ...base, channel: "call", conversationId: call.conversationId }))).toMatchObject(refusal);
      expect(await refusedBy(() => tx.insert(infoPackageDeliveries).values({ ...base, channel: "call", callId: call.callId, conversationId: call.conversationId, recipientEmail: "sam@example.com", recipientHash: "a".repeat(64) }))).toMatchObject(refusal);
      expect(await failure(tx, () => tx.insert(infoPackageDeliveries).values({ ...base, channel: "call", callId: call.callId, conversationId: call.conversationId }))).toBeNull();
      // A texted link belongs to its text conversation (migration 0191).
      const texting = await textConversation(tx, maple);
      expect(await refusedBy(() => tx.insert(infoPackageDeliveries).values({ ...base, channel: "text" }))).toMatchObject(refusal);
      expect(await failure(tx, () => tx.insert(infoPackageDeliveries).values({ ...base, channel: "text", conversationId: texting.conversationId, contactId: texting.contactId }))).toBeNull();
      expect(await refusedBy(() => tx.insert(infoPackageDeliveries).values({ ...base, channel: "sms" as never, conversationId: texting.conversationId }))).toMatchObject({ code: "23514", constraint: "info_package_deliveries_channel_check" });
    });
  });
});
