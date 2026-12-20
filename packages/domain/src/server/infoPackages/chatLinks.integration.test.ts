import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { billingAccounts, conversations, infoPackageDeliveries, infoPackageSettings, outboxMessages, type DatabaseTransaction } from "@lobbystack/db";

import { getInfoPackageEmailForApi, listInfoPackageEmailsForApi, readInfoPackageEmailsApiFilter } from "../publicApi/packages";
import { shareInfoPackageLinkForConversation, type InfoPackageChatLinkOutcome, type InfoPackageChatLinkRequest } from "./chatLinks";
import { deleteExpiredInfoPackageDeliveriesInTransaction, getInfoPackageDeliveryInTransaction, listInfoPackageDeliveriesInTransaction, openInfoPackageLinkInTransaction, resendInfoPackageDeliveryInTransaction, turnOffInfoPackageLinkInTransaction } from "./deliveries";
import { activePackage, asWorker, chat, failure, infoPackageTestClient, owner, phoneCall, rollbackTest as rollback, seedBusiness, textConversation, worker, type Conversation, type Seeded } from "./fixtures.testing";
import { deleteInfoPackageInTransaction, getInfoPackageInTransaction, setInfoPackageStatusInTransaction, updateInfoPackageInTransaction } from "./library";
import { infoPackageEmailsThisMonth } from "./sendCounts";
import { requestInfoPackageSendInTransaction, type InfoPackageSendOutcome } from "./sending";
import { loadSnapshotInfoPackages } from "./snapshot";
import { createInfoPackageLinkToken } from "./tokens";

// Download links shared in a website chat (migration 0173,
// docs/features/info-packages.md#share-a-link-in-a-chat), on PostgreSQL: the
// link as a delivery with no address, once a package a chat, renewed when it
// expired and never again once the team turned it off; the same package rules
// as an email; the email the chat may still send beside it; the limits and
// the plan's allowance, which count no link; the Sent log, the v1 API, and
// what deleting the chat leaves.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

beforeEach(() => { vi.stubEnv("PACKAGES_ENABLED", "true"); });
afterEach(() => { vi.unstubAllEnvs(); });

const DAY_MS = 24 * 60 * 60 * 1000;

/** What the receptionist's shareInfoPackageLink asks for in a website chat. */
async function share(tx: DatabaseTransaction, seeded: Seeded, packageId: string, where: Pick<Conversation, "conversationId">, now?: Date, extra: Partial<InfoPackageChatLinkRequest> = {}): Promise<InfoPackageChatLinkOutcome> {
  return await worker(tx, (context) => shareInfoPackageLinkForConversation(context, { businessId: seeded.businessId, packageId, conversationId: where.conversationId, request: "asked", evidence: "Can I see the move-in package?", locale: "fr", receptionistId: seeded.mainId, ...extra }, now));
}

function shared(outcome: InfoPackageChatLinkOutcome): Extract<InfoPackageChatLinkOutcome, { status: "shared" }> {
  if (outcome.status !== "shared") throw new Error(`Expected a shared link, got ${outcome.reason}.`);
  return outcome;
}

function queued(outcome: InfoPackageSendOutcome): string {
  if (outcome.status !== "queued") throw new Error(`Expected a queued email, got ${outcome.reason}.`);
  return outcome.deliveryId;
}

async function rows(tx: DatabaseTransaction, businessId: string) {
  return await tx.select().from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, businessId));
}

describe.skipIf(!client)("a package's link in a website chat", () => {
  it("saves the link with no address and no email, and gives the chat the same link when asked again", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const where = await chat(tx, maple, { email: "jane@example.com" });
      const now = new Date();

      const first = shared(await share(tx, maple, movein, where, now));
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
        id: first.deliveryId, status: "shared", channel: "chat", request: "asked", requestEvidence: "Can I see the move-in package?", locale: "fr",
        conversationId: where.conversationId, contactId: where.contactId, receptionistId: maple.mainId, callId: null,
        recipientEmail: null, recipientHash: null, firstName: null, sentAt: null, linkVersion: 1, downloads: 0, erasedAt: null,
      });
      // No email, so no job for the worker.
      expect(await tx.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "package.send")))).toEqual([]);

      const again = shared(await share(tx, maple, movein, where, new Date(now.getTime() + 60_000), { request: "accepted_offer" }));
      expect(again).toEqual({ ...first, again: true });
      expect(await rows(tx, maple.businessId)).toHaveLength(1);

      const page = await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, { businessId: maple.businessId, deliveryId: first.deliveryId, linkVersion: 1 }));
      expect(page).toMatchObject({ state: "open", packageName: "Move-in package", locale: "fr", via: "chat" });
    });
  });

  it("opens an expired link again for as long as a new one, and never one the team turned off", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const where = await chat(tx, maple);
      const now = new Date();
      const first = shared(await share(tx, maple, movein, where, new Date(now.getTime() - 31 * DAY_MS)));
      const token = { businessId: maple.businessId, deliveryId: first.deliveryId, linkVersion: 1 };
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, token, now))).toEqual({ state: "expired", senderName: "Maple Strata", locale: "fr", via: "chat" });

      const renewed = shared(await share(tx, maple, movein, where, now));
      expect(renewed).toMatchObject({ deliveryId: first.deliveryId, token: first.token, expiresAt: new Date(now.getTime() + 30 * DAY_MS), again: true });
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, token, now))).toMatchObject({ state: "open", via: "chat" });

      const off = await owner(tx, maple, (actor) => turnOffInfoPackageLinkInTransaction(tx, { ...actor, deliveryId: first.deliveryId }));
      expect(off).toMatchObject({ status: "shared", recipientEmail: null, linkState: "off" });
      expect(await share(tx, maple, movein, where, now)).toEqual({ status: "refused", reason: "link_off" });
      for (const linkVersion of [1, 2]) {
        expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, { ...token, linkVersion }, now))).toEqual({ state: "off", senderName: "Maple Strata", locale: "fr", via: "chat" });
      }
      // Another chat still gets its own link.
      const other = shared(await share(tx, maple, movein, await chat(tx, maple), now));
      expect(other.deliveryId).not.toBe(first.deliveryId);
    });
  });

  it("keeps a link opened again for a year from then, so the privacy sweep never deletes one that still works", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const where = await chat(tx, maple);
      const now = new Date();
      // Shared 340 days ago on a paid plan: kept 365 days, so 25 more, and expired long since.
      const first = shared(await share(tx, maple, movein, where, new Date(now.getTime() - 340 * DAY_MS)));
      const renewed = shared(await share(tx, maple, movein, where, now));
      expect(renewed).toMatchObject({ deliveryId: first.deliveryId, expiresAt: new Date(now.getTime() + 30 * DAY_MS) });
      const sweep = async (at: Date) => await asWorker(tx, maple.businessId, (scoped) => deleteExpiredInfoPackageDeliveriesInTransaction(scoped, { businessId: maple.businessId, now: at }));
      const token = { businessId: maple.businessId, deliveryId: first.deliveryId, linkVersion: 1 };

      const day29 = new Date(now.getTime() + 29 * DAY_MS);
      expect(await sweep(day29)).toBe(0);
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, token, day29))).toMatchObject({ state: "open", via: "chat" });
      // Past its link's days, the Sent log still shows it, as a link asked for that day.
      expect(await sweep(new Date(now.getTime() + 31 * DAY_MS))).toBe(0);
      expect(await rows(tx, maple.businessId)).toHaveLength(1);
      expect(await sweep(new Date(now.getTime() + 366 * DAY_MS))).toBe(1);
    });
  });

  it("refuses, saving nothing, a package by email only, one that isn't on or offered, paused or unfinished sending, a plan without package emails and a blocked visitor", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const where = await chat(tx, maple);

      const current = await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: movein }));
      expect(current?.chatLink).toBe(true);
      const emailOnly = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: movein, patch: { revision: current!.revision, chatLink: false } }));
      expect(emailOnly.chatLink).toBe(false);
      expect(await share(tx, maple, movein, where)).toEqual({ status: "refused", reason: "email_only" });
      // The snapshot says so, so the chat offers it by email only; it still offers it.
      const snapshot = await asWorker(tx, maple.businessId, (scoped) => loadSnapshotInfoPackages(scoped, { businessId: maple.businessId, receptionistIds: [maple.mainId] }));
      expect(snapshot.packages).toEqual([expect.objectContaining({ id: movein, chatLink: false })]);
      await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: movein, patch: { revision: emailOnly.revision, chatLink: true } }));
      const linked = await asWorker(tx, maple.businessId, (scoped) => loadSnapshotInfoPackages(scoped, { businessId: maple.businessId, receptionistIds: [maple.mainId] }));
      expect(linked.packages[0]).not.toHaveProperty("chatLink");

      const prices = await activePackage(tx, maple, "Price list", { audience: "selected", receptionistIds: [maple.leasingId] });
      expect(await share(tx, maple, prices, where)).toEqual({ status: "refused", reason: "package_unavailable" });
      await owner(tx, maple, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: movein, action: "pause" }));
      expect(await share(tx, maple, movein, where)).toEqual({ status: "refused", reason: "package_unavailable" });
      await owner(tx, maple, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: movein, action: "activate" }));

      await tx.update(infoPackageSettings).set({ pausedAt: new Date(), pausedReason: "Too many bounces" }).where(eq(infoPackageSettings.businessId, maple.businessId));
      expect(await share(tx, maple, movein, where)).toEqual({ status: "refused", reason: "sending_paused" });
      await tx.update(infoPackageSettings).set({ pausedAt: null, pausedReason: null, mailingAddress: "" }).where(eq(infoPackageSettings.businessId, maple.businessId));
      expect(await share(tx, maple, movein, where)).toEqual({ status: "refused", reason: "not_ready" });
      await tx.update(infoPackageSettings).set({ mailingAddress: "100 Main St, Vancouver, BC V6B 1A1" }).where(eq(infoPackageSettings.businessId, maple.businessId));

      await tx.update(billingAccounts).set({ plan: "free_cloud" }).where(eq(billingAccounts.businessId, maple.businessId));
      expect(await share(tx, maple, movein, where)).toEqual({ status: "refused", reason: "not_ready" });
      await tx.update(billingAccounts).set({ plan: "pro" }).where(eq(billingAccounts.businessId, maple.businessId));

      expect(await share(tx, maple, movein, await chat(tx, maple, { operatorBlockedAt: new Date() }))).toEqual({ status: "refused", reason: "blocked" });

      vi.stubEnv("PACKAGES_ENABLED", "false");
      expect(await share(tx, maple, movein, where)).toEqual({ status: "refused", reason: "packages_off" });
      vi.stubEnv("PACKAGES_ENABLED", "true");

      expect(await rows(tx, maple.businessId)).toEqual([]);
      expect(shared(await share(tx, maple, movein, where)).again).toBe(false);
    });
  });

  it("shows links only in the business's own website chats", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const call = await phoneCall(tx, maple);
      const cedar = await seedBusiness(tx, "pro", "Cedar Strata");
      const cedarChat = await chat(tx, cedar);

      expect(await share(tx, maple, movein, call)).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await share(tx, maple, movein, cedarChat)).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await share(tx, maple, movein, { conversationId: randomUUID() })).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await share(tx, maple, movein, { conversationId: "not-a-chat" })).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await share(tx, maple, "not-a-package", await chat(tx, maple))).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await rows(tx, maple.businessId)).toEqual([]);
    });
  });

  it("still emails the package in the same chat, and counts only the email toward the limits and the plan", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const where = await chat(tx, maple);
      const link = shared(await share(tx, maple, movein, where));
      const email = queued(await asWorker(tx, maple.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, { businessId: maple.businessId, packageId: movein, email: "jane@example.com", firstName: "Jane", channel: "chat", request: "asked", conversationId: where.conversationId, contactId: where.contactId, receptionistId: maple.mainId, locale: "en" })));
      expect(email).not.toBe(link.deliveryId);
      // Asked for again at once, the email is the same request: one email, as before.
      expect(await asWorker(tx, maple.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, { businessId: maple.businessId, packageId: movein, email: "jane@example.com", channel: "chat", request: "asked", conversationId: where.conversationId, contactId: where.contactId }))).toEqual({ status: "refused", reason: "just_sent" });

      expect(await worker(tx, async () => await infoPackageEmailsThisMonth(tx, maple.businessId))).toBe(1);
      // The deployment's hour counts emails across businesses, and no link.
      const deploymentHour = async () => (await tx.execute<{ deployment_hour: number }>(sql`select deployment_hour from app.info_package_send_counts(${"0".repeat(64)})`)).rows[0]?.deployment_hour;
      const before = await deploymentHour();
      shared(await share(tx, maple, movein, await chat(tx, maple)));
      expect(await deploymentHour()).toBe(before);
      expect(await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: movein }))).toMatchObject({ sentThisMonth: 1, everSent: true });
    });
  });

  it("keeps a package whose link was shared, to archive and never delete", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      shared(await share(tx, maple, movein, await chat(tx, maple)));
      expect(await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: movein }))).toMatchObject({ sentThisMonth: 0, everSent: true });
      const kept = await owner(tx, maple, (actor) => failure(tx, () => deleteInfoPackageInTransaction(tx, { ...actor, packageId: movein })));
      expect(kept?.code).toBe("info_package_sent");
    });
  });
});

describe.skipIf(!client)("a package's link in a text", () => {
  it("saves the link under the text conversation as a text's, once a package, and says so on the download page", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const texting = await textConversation(tx, maple);
      const now = new Date();

      const first = shared(await share(tx, maple, movein, texting, now, { locale: "en", evidence: "Can you text me the move-in package?" }));
      expect(first).toMatchObject({ packageName: "Move-in package", expiresAt: new Date(now.getTime() + 30 * DAY_MS), again: false });
      const [row] = await rows(tx, maple.businessId);
      expect(row).toMatchObject({
        id: first.deliveryId, status: "shared", channel: "text", request: "asked", requestEvidence: "Can you text me the move-in package?", locale: "en",
        conversationId: texting.conversationId, contactId: texting.contactId, receptionistId: maple.mainId, callId: null, recipientEmail: null, recipientHash: null,
      });
      expect(shared(await share(tx, maple, movein, texting, new Date(now.getTime() + 60_000)))).toEqual({ ...first, again: true });
      expect(await rows(tx, maple.businessId)).toHaveLength(1);

      const token = { businessId: maple.businessId, deliveryId: first.deliveryId, linkVersion: 1 };
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, token, now))).toMatchObject({ state: "open", packageName: "Move-in package", via: "text" });
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, token, new Date(now.getTime() + 31 * DAY_MS)))).toEqual({ state: "expired", senderName: "Maple Strata", locale: "en", via: "text" });
      await owner(tx, maple, (actor) => turnOffInfoPackageLinkInTransaction(tx, { ...actor, deliveryId: first.deliveryId }));
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, token, now))).toEqual({ state: "off", senderName: "Maple Strata", locale: "en", via: "text" });
      expect(await share(tx, maple, movein, texting, now)).toEqual({ status: "refused", reason: "link_off" });
    });
  });

  it("refuses a blocked customer and a package by email only, and lists the link in the Sent log as a text's", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const plans = await activePackage(tx, maple, "Floor plans");
      const current = await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: plans }));
      await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: plans, patch: { revision: current!.revision, chatLink: false } }));

      expect(await share(tx, maple, movein, await textConversation(tx, maple, { operatorBlockedAt: new Date() }))).toEqual({ status: "refused", reason: "blocked" });
      const texting = await textConversation(tx, maple);
      expect(await share(tx, maple, plans, texting)).toEqual({ status: "refused", reason: "email_only" });
      const link = shared(await share(tx, maple, movein, texting));

      const listed = await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, { businessId: actor.businessId }));
      expect(listed.deliveries).toEqual([expect.objectContaining({ id: link.deliveryId, channel: "text", status: "shared", recipientEmail: null, conversationId: texting.conversationId })]);
    });
  });
});

describe.skipIf(!client)("chat links in the Sent log and the v1 API", () => {
  it("lists a chat's link beside the emails, with no address and nothing to send again, and leaves it out of the API", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const where = await chat(tx, maple);
      const email = queued(await asWorker(tx, maple.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, { businessId: maple.businessId, packageId: movein, email: "jane@example.com", channel: "chat", request: "asked", conversationId: where.conversationId, contactId: where.contactId }, new Date(Date.now() - 60_000))));
      const link = shared(await share(tx, maple, movein, where));

      const listed = await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, actor));
      expect(listed.deliveries.map((row) => row.id)).toEqual([link.deliveryId, email]);
      expect(listed.deliveries[0]).toMatchObject({ status: "shared", channel: "chat", recipientEmail: null, conversationId: where.conversationId, linkState: "on", downloads: 0 });
      expect((await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, { ...actor, status: "shared" }))).deliveries.map((row) => row.id)).toEqual([link.deliveryId]);
      expect((await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, { ...actor, emailsOnly: true }))).deliveries.map((row) => row.id)).toEqual([email]);
      expect(await owner(tx, maple, (actor) => getInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId: link.deliveryId }))).toMatchObject({ status: "shared" });
      expect(await owner(tx, maple, (actor) => getInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId: link.deliveryId, emailsOnly: true }))).toBeNull();
      const resent = await owner(tx, maple, (actor) => failure(tx, () => resendInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId: link.deliveryId })));
      expect(resent?.code).toBe("info_package_chat_link");

      const caller = { businessId: maple.businessId, apiKeyId: randomUUID() };
      expect((await worker(tx, (context) => listInfoPackageEmailsForApi(context, caller))).data.map((row) => row.id)).toEqual([email]);
      await expect(worker(tx, (context) => tx.transaction(async () => { await getInfoPackageEmailForApi(context, caller, link.deliveryId); }))).rejects.toMatchObject({ status: 404, code: "not_found" });
      expect(() => readInfoPackageEmailsApiFilter(new URLSearchParams({ status: "shared" }))).toThrow(/status must be one of/);
    });
  });
});

describe.skipIf(!client)("a deleted chat's links", () => {
  it("erases the link with the chat: the page opens nothing and the Sent log shows nothing", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple);
      const where = await chat(tx, maple);
      const link = shared(await share(tx, maple, movein, where));

      await tx.delete(conversations).where(eq(conversations.id, where.conversationId));

      const [row] = await rows(tx, maple.businessId);
      expect(row).toMatchObject({ id: link.deliveryId, status: "shared", conversationId: null, recipientEmail: null, requestEvidence: "", erasedAt: expect.any(Date) });
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, { businessId: maple.businessId, deliveryId: link.deliveryId, linkVersion: 1 }))).toEqual({ state: "missing" });
      expect(await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, actor))).toEqual({ deliveries: [], nextCursor: null });
      // The package keeps its history.
      expect(await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: movein }))).toMatchObject({ everSent: true });
    });
  });
});
