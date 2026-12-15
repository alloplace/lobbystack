import { randomUUID } from "node:crypto";

import { and, count, eq, sql, type SQL } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  calls,
  contacts,
  conversations,
  emailSuppressions,
  infoPackageDeliveries,
  infoPackageItems,
  infoPackageSettings,
  outboxMessages,
  type DatabaseTransaction,
} from "@lobbystack/db";

import {
  listInfoPackageDeliveriesInTransaction,
  loadInfoPackageUnsubscribeInTransaction,
  openInfoPackageLinkInTransaction,
  recordInfoPackageDownloadInTransaction,
  resendInfoPackageDeliveryInTransaction,
  turnOffInfoPackageLinkInTransaction,
  unsubscribeInfoPackageAddressInTransaction,
} from "./deliveries";
import { activePackage, as, asOwner, asWorker, chat, failure, infoPackageTestClient, owner, phoneCall, rollbackTest as rollback, seedBusiness, settings, worker, type Conversation, type Seeded } from "./fixtures.testing";
import { createInfoPackageInTransaction, getInfoPackageInTransaction, setInfoPackageStatusInTransaction, updateInfoPackageInTransaction } from "./library";
import { followInfoPackageDownload, loadInfoPackageUnsubscribe, openInfoPackageLink, unsubscribeInfoPackageAddress } from "./links";
import { finishInfoPackageSend, loadInfoPackageSend } from "./send";
import { requestInfoPackageSendInTransaction, type InfoPackageSendOutcome, type InfoPackageSendRequest } from "./sending";
import { saveInfoPackageSettingsInTransaction } from "./settings";
import { createInfoPackageLinkToken, createInfoPackageUnsubscribeToken, infoPackageAddressHash } from "./tokens";

// Sending a package email on PostgreSQL (migration 0168): the request's checks
// and six limits, the delivery and its outbox job, the Sent log, the download
// and unsubscribe pages, what the worker's job reads and writes, and row level
// security, including the deployment's suppression list that only its
// functions reach.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: Parameters<typeof rollback>[1]) => rollback(client!, run);

const DAY_MS = 24 * 60 * 60 * 1000;

/** What the receptionist asks for when someone in a chat asks for a package. */
function asked(seeded: Seeded, packageId: string, where: Conversation, email = "jane@example.com", extra: Partial<InfoPackageSendRequest> = {}): InfoPackageSendRequest {
  return {
    businessId: seeded.businessId,
    packageId,
    email,
    firstName: "Jane",
    channel: where.callId ? "call" : "chat",
    request: "asked",
    evidence: "Can you email me the move-in package?",
    receptionistId: seeded.mainId,
    conversationId: where.conversationId,
    callId: where.callId ?? null,
    contactId: where.contactId,
    locale: "en",
    ...extra,
  };
}

/** What the team asks for from the dashboard: a test to themselves, or the package again. */
function fromTeam(seeded: Seeded, packageId: string, request: "team" | "test", email: string): InfoPackageSendRequest {
  return { businessId: seeded.businessId, packageId, email, channel: "dashboard", request, requestedByUserId: seeded.userId };
}

async function send(tx: DatabaseTransaction, seeded: Seeded, request: InfoPackageSendRequest, now?: Date): Promise<InfoPackageSendOutcome> {
  return await asWorker(tx, seeded.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, request, now));
}

async function sendAsOwner(tx: DatabaseTransaction, seeded: Seeded, request: InfoPackageSendRequest, now?: Date): Promise<InfoPackageSendOutcome> {
  return await owner(tx, seeded, () => requestInfoPackageSendInTransaction(tx, request, now));
}

function queued(outcome: InfoPackageSendOutcome): string {
  if (outcome.status !== "queued") throw new Error(`Expected a queued email, got ${outcome.reason}.`);
  return outcome.deliveryId;
}

/** Package emails the business sent at `at`, written straight to the table, for the plan's limits. */
async function pastSends(tx: DatabaseTransaction, seeded: Seeded, packageId: string, total: number, at: Date) {
  await tx.insert(infoPackageDeliveries).values(Array.from({ length: total }, (_, index) => {
    const email = `past${index}@example.com`;
    return {
      businessId: seeded.businessId, packageId, packageName: "Move-in package", packageRevision: 1, channel: "chat" as const, request: "asked" as const,
      recipientEmail: email, recipientHash: infoPackageAddressHash(email), locale: "en", status: "sent" as const,
      linkExpiresAt: new Date(at.getTime() + 30 * DAY_MS), retentionUntil: new Date(at.getTime() + 365 * DAY_MS), sentAt: at, createdAt: at, updatedAt: at,
    };
  }));
}

const PERMISSION_DENIED = "42501";

/** The SQLSTATE a statement fails with, in a savepoint so the test goes on, or null when it runs. */
async function sqlState(tx: DatabaseTransaction, statement: SQL): Promise<string | null> {
  const error = await failure(tx, () => tx.execute(statement)) as { code?: string; cause?: { code?: string } } | null;
  return error ? error.cause?.code ?? error.code ?? "unknown" : null;
}

async function deliveryCount(tx: DatabaseTransaction, businessId: string): Promise<number> {
  const [row] = await tx.select({ total: count() }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, businessId));
  return row?.total ?? 0;
}

describe.skipIf(!client)("asking for a package email", () => {
  it("saves the email with its job, fills the contact's empty address and never replaces one", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const first = await chat(tx, maple);
      const outcome = await send(tx, maple, asked(maple, packageId, first, " Jane@Example.com "));
      expect(outcome).toMatchObject({ status: "queued", packageName: "Move-in package", to: "J•••@Example.com" });
      const deliveryId = queued(outcome);
      const [delivery] = await tx.select().from(infoPackageDeliveries).where(eq(infoPackageDeliveries.id, deliveryId));
      expect(delivery).toMatchObject({
        status: "queued", channel: "chat", request: "asked", recipientEmail: "Jane@Example.com", recipientHash: infoPackageAddressHash("jane@example.com"),
        firstName: "Jane", locale: "en", receptionistId: maple.mainId, conversationId: first.conversationId, contactId: first.contactId,
        requestEvidence: "Can you email me the move-in package?", linkVersion: 1, downloads: 0, sentAt: null,
      });
      expect(delivery!.linkExpiresAt.getTime() - delivery!.createdAt.getTime()).toBe(30 * DAY_MS);
      expect(delivery!.retentionUntil.getTime() - delivery!.createdAt.getTime()).toBe(365 * DAY_MS);
      const jobs = await tx.select().from(outboxMessages).where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "package.send")));
      expect(jobs).toEqual([expect.objectContaining({ aggregateType: "info_package_delivery", aggregateId: deliveryId, dedupeKey: `package-send:${deliveryId}`, payload: { deliveryId } })]);
      const [filled] = await tx.select({ email: contacts.email }).from(contacts).where(eq(contacts.id, first.contactId));
      expect(filled?.email).toBe("Jane@Example.com");
      const second = await chat(tx, maple, { email: "jane.doe@work.example" });
      queued(await send(tx, maple, asked(maple, packageId, second, "jane@example.org")));
      const [kept] = await tx.select({ email: contacts.email }).from(contacts).where(eq(contacts.id, second.contactId));
      expect(kept?.email).toBe("jane.doe@work.example");
    });
  });

  it("refuses, saving nothing, an address that isn't one, a package that isn't on or offered, paused sending, a stopped address and a blocked contact", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const leasingOnly = await activePackage(tx, maple, "Leasing package", { audience: "selected", receptionistIds: [maple.leasingId] });
      const draft = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Price list" } }));
      const where = await chat(tx, maple);
      expect(await send(tx, maple, asked(maple, packageId, where, "jane at example dot com"))).toEqual({ status: "refused", reason: "invalid_email" });
      expect(await send(tx, maple, asked(maple, draft.id, where))).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await send(tx, maple, asked(maple, leasingOnly, where))).toEqual({ status: "refused", reason: "package_unavailable" });
      expect(await send(tx, maple, asked(maple, randomUUID(), where))).toEqual({ status: "refused", reason: "package_unavailable" });
      // A test may go from a draft, once the draft has a subject and something to send.
      expect(await sendAsOwner(tx, maple, fromTeam(maple, draft.id, "test", "robin@example.com"))).toEqual({ status: "refused", reason: "not_ready" });

      await tx.update(infoPackageSettings).set({ pausedAt: new Date(), pausedReason: "Too many bounces" }).where(eq(infoPackageSettings.businessId, maple.businessId));
      expect(await send(tx, maple, asked(maple, packageId, where))).toEqual({ status: "refused", reason: "sending_paused" });
      await tx.update(infoPackageSettings).set({ pausedAt: null, pausedReason: null }).where(eq(infoPackageSettings.businessId, maple.businessId));

      await tx.insert(emailSuppressions).values({ businessId: maple.businessId, addressHash: infoPackageAddressHash("jane@example.com"), reason: "unsubscribed" });
      expect(await send(tx, maple, asked(maple, packageId, where, "JANE@example.com"))).toEqual({ status: "refused", reason: "unsubscribed" });
      await as(tx, "lobbystack_worker");
      await tx.execute(sql`select app.add_info_package_global_suppression(${infoPackageAddressHash("bounced@example.com")}, 'bounced')`);
      await as(tx, null);
      expect(await send(tx, maple, asked(maple, packageId, where, "bounced@example.com"))).toEqual({ status: "refused", reason: "unsubscribed" });

      const blocked = await chat(tx, maple, { operatorBlockedAt: new Date() });
      expect(await send(tx, maple, asked(maple, packageId, blocked, "sam@example.com"))).toEqual({ status: "refused", reason: "blocked" });

      expect(await deliveryCount(tx, maple.businessId)).toBe(0);
      const jobs = await tx.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "package.send")));
      expect(jobs).toEqual([]);
    });
  });

  it("emails a package again to the address it went to once 30 seconds have passed, and never to a second address from the same call", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movingIn = await activePackage(tx, maple);
      const where = await phoneCall(tx, maple);
      const start = Date.now();
      const at = (seconds: number) => new Date(start + seconds * 1000);
      const first = queued(await send(tx, maple, asked(maple, movingIn, where), at(0)));
      // Asked for again within 30 seconds, it is the same request: one request never sends two emails.
      expect(await send(tx, maple, asked(maple, movingIn, where), at(29))).toEqual({ status: "refused", reason: "just_sent" });
      // Asked for again later, as when the email was deleted, went to spam or never came, it goes again with a link of its own.
      const again = queued(await send(tx, maple, asked(maple, movingIn, where, "JANE@example.com"), at(30)));
      expect(again).not.toBe(first);
      // Never to another address from the same call.
      expect(await send(tx, maple, asked(maple, movingIn, where, "sam@example.com"), at(90))).toEqual({ status: "refused", reason: "already_sent" });
      const sent = await tx.select({ id: infoPackageDeliveries.id, to: infoPackageDeliveries.recipientHash, callId: infoPackageDeliveries.callId }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, maple.businessId));
      expect(sent.map((row) => ({ to: row.to, callId: row.callId }))).toEqual([{ to: infoPackageAddressHash("jane@example.com"), callId: where.callId }, { to: infoPackageAddressHash("jane@example.com"), callId: where.callId }]);
      const jobs = await tx.select({ aggregateId: outboxMessages.aggregateId }).from(outboxMessages).where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "package.send")));
      expect(jobs.map((job) => job.aggregateId).sort()).toEqual([first, again].sort());
    });
  });

  it("emails two packages at most from a call or a chat, however often each goes again", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const [movingIn, prices, parking] = [await activePackage(tx, maple), await activePackage(tx, maple, "Price list"), await activePackage(tx, maple, "Parking")];
      const where = await chat(tx, maple);
      const start = Date.now();
      const at = (minutes: number) => new Date(start + minutes * 60_000);
      queued(await send(tx, maple, asked(maple, movingIn!, where), at(0)));
      queued(await send(tx, maple, asked(maple, movingIn!, where), at(1)));
      queued(await send(tx, maple, asked(maple, prices!, where), at(2)));
      expect(await send(tx, maple, asked(maple, parking!, where, "sam@example.com"), at(3))).toEqual({ status: "refused", reason: "conversation_limit" });
      queued(await send(tx, maple, asked(maple, prices!, where), at(4)));
    });
  });

  it("counts no email that never went toward a call's or a chat's packages, so one to a misheard address can go to the right one", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const [movingIn, prices, parking] = [await activePackage(tx, maple), await activePackage(tx, maple, "Price list"), await activePackage(tx, maple, "Parking")];
      const where = await chat(tx, maple);
      const start = Date.now();
      const at = (minutes: number) => new Date(start + minutes * 60_000);
      const misheard = queued(await send(tx, maple, asked(maple, movingIn!, where, "jane@exmaple.com"), at(0)));
      const held = queued(await send(tx, maple, asked(maple, prices!, where, "jane@exmaple.com"), at(1)));
      // Neither went: the provider refused one and its suppression list held the other.
      await tx.update(infoPackageDeliveries).set({ status: "failed", statusReason: "provider_failed" }).where(eq(infoPackageDeliveries.id, misheard));
      await tx.update(infoPackageDeliveries).set({ status: "suppressed", statusReason: "provider_suppressed" }).where(eq(infoPackageDeliveries.id, held));
      queued(await send(tx, maple, asked(maple, movingIn!, where), at(2)));
      queued(await send(tx, maple, asked(maple, parking!, where), at(3)));
      // The two that went are the chat's two packages.
      expect(await send(tx, maple, asked(maple, prices!, where), at(4))).toEqual({ status: "refused", reason: "conversation_limit" });
    });
  });

  it("gives one address 4 package emails a day from the business, the team's too, so a package can go 3 more times", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const [movingIn, parking] = [await activePackage(tx, maple), await activePackage(tx, maple, "Parking")];
      const start = Date.now();
      const at = (minutes: number) => new Date(start + minutes * 60_000);
      // The same person asks for the same package in a new chat each time.
      for (const minutes of [0, 10, 20]) queued(await send(tx, maple, asked(maple, movingIn!, await chat(tx, maple)), at(minutes)));
      // The team may send it again at once: that is what Send again is for. It is the address's fourth email of the day.
      queued(await sendAsOwner(tx, maple, fromTeam(maple, movingIn!, "team", "jane@example.com"), at(20)));
      expect(await send(tx, maple, asked(maple, movingIn!, await chat(tx, maple)), at(30))).toEqual({ status: "refused", reason: "recipient_limit" });
      expect(await sendAsOwner(tx, maple, fromTeam(maple, movingIn!, "team", "jane@example.com"), at(30))).toEqual({ status: "refused", reason: "recipient_limit" });
      // A test doesn't count for the person it goes to.
      queued(await sendAsOwner(tx, maple, fromTeam(maple, parking!, "test", "jane@example.com"), at(30)));
      // A day after the first, one more may go.
      queued(await send(tx, maple, asked(maple, movingIn!, await chat(tx, maple)), at(24 * 60 + 1)));
      expect(await send(tx, maple, asked(maple, movingIn!, await chat(tx, maple)), at(24 * 60 + 2))).toEqual({ status: "refused", reason: "recipient_limit" });
    });
  });

  it("holds every business's sends to an address while one to it is asked for, and no other address's", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      queued(await send(tx, maple, asked(maple, packageId, await chat(tx, maple), "sam@example.com")));
      // Another business's send takes this lock first (lockAddress), so it waits here until this transaction ends.
      const other = await client!.pool.connect();
      try {
        const tryLock = async (email: string) => (await other.query<{ got: boolean }>("select pg_try_advisory_lock(hashtextextended($1, 0)) as got", [`info_package_address:${infoPackageAddressHash(email)}`])).rows[0]?.got;
        expect(await tryLock("sam@example.com")).toBe(false);
        expect(await tryLock("lee@example.com")).toBe(true);
      } finally {
        await other.query("select pg_advisory_unlock_all()");
        other.release();
      }
    });
  });

  it("counts one person's emails from every business, and the deployment's in the hour", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Other Strata");
      const maplePackage = await activePackage(tx, maple);
      const otherPackage = await activePackage(tx, other, "Welcome package");
      // Tests to the address count for no limit of the person's.
      for (let sent = 0; sent < 2; sent += 1) queued(await sendAsOwner(tx, maple, fromTeam(maple, maplePackage, "test", "sam@example.com")));
      for (let sent = 0; sent < 3; sent += 1) queued(await sendAsOwner(tx, maple, fromTeam(maple, maplePackage, "team", "sam@example.com")));
      for (let sent = 0; sent < 2; sent += 1) queued(await sendAsOwner(tx, other, fromTeam(other, otherPackage, "team", "sam@example.com")));
      expect(await sendAsOwner(tx, other, fromTeam(other, otherPackage, "team", "sam@example.com"))).toEqual({ status: "refused", reason: "recipient_limit" });
      const otherChat = await chat(tx, other);
      expect(await send(tx, other, asked(other, otherPackage, otherChat, "lee@example.com", { deploymentPerHour: 7 }))).toEqual({ status: "refused", reason: "deployment_limit" });
      queued(await send(tx, other, asked(other, otherPackage, otherChat, "lee@example.com", { deploymentPerHour: 8 })));
    });
  });

  it("keeps to the plan's emails in the month and a quarter of them in a day, and ten tests a day", async () => {
    await rollbackTest(async (tx) => {
      const now = new Date("2026-11-20T12:00:00Z");
      const monthly = await seedBusiness(tx, "starter", "Monthly Strata");
      const monthlyPackage = await activePackage(tx, monthly);
      await pastSends(tx, monthly, monthlyPackage, 200, new Date("2026-11-05T12:00:00Z"));
      expect(await send(tx, monthly, asked(monthly, monthlyPackage, await chat(tx, monthly)), now)).toEqual({ status: "refused", reason: "monthly_limit" });
      // A new month starts the count again.
      queued(await send(tx, monthly, asked(monthly, monthlyPackage, await chat(tx, monthly)), new Date("2026-12-01T00:05:00Z")));

      const daily = await seedBusiness(tx, "starter", "Daily Strata");
      const dailyPackage = await activePackage(tx, daily);
      await pastSends(tx, daily, dailyPackage, 50, new Date(now.getTime() - 60 * 60 * 1000));
      expect(await send(tx, daily, asked(daily, dailyPackage, await chat(tx, daily)), now)).toEqual({ status: "refused", reason: "daily_limit" });
      // Unsent emails don't count.
      await tx.update(infoPackageDeliveries).set({ status: "failed" }).where(and(eq(infoPackageDeliveries.businessId, daily.businessId), eq(infoPackageDeliveries.recipientEmail, "past0@example.com")));
      queued(await send(tx, daily, asked(daily, dailyPackage, await chat(tx, daily)), now));

      for (let sent = 0; sent < 10; sent += 1) queued(await sendAsOwner(tx, daily, fromTeam(daily, dailyPackage, "test", "robin@example.com"), now));
      expect(await sendAsOwner(tx, daily, fromTeam(daily, dailyPackage, "test", "robin@example.com"), now)).toEqual({ status: "refused", reason: "test_limit" });
      const audits = await tx.select({ eventType: auditLogs.eventType }).from(auditLogs).where(and(eq(auditLogs.businessId, daily.businessId), eq(auditLogs.eventType, "info_package.test_sent")));
      expect(audits).toHaveLength(10);
    });
  });
});

describe.skipIf(!client)("the Sent log", () => {
  it("lists the business's emails newest first a page at a time, sends one again as the team, and turns a link off for good", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const prices = await activePackage(tx, maple, "Price list");
      const start = Date.now() - 10 * 60 * 1000;
      const where = await phoneCall(tx, maple);
      const oldest = queued(await send(tx, maple, asked(maple, packageId, where), new Date(start)));
      const middle = queued(await send(tx, maple, asked(maple, prices, where), new Date(start + 60_000)));
      const test = queued(await sendAsOwner(tx, maple, fromTeam(maple, packageId, "test", "robin@example.com"), new Date(start + 120_000)));

      const first = await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, { ...actor, limit: 2 }));
      expect(first.deliveries.map((row) => row.id)).toEqual([test, middle]);
      expect(first.deliveries[1]).toMatchObject({ packageName: "Price list", channel: "call", request: "asked", status: "queued", linkState: "on", callId: where.callId, downloads: 0 });
      const second = await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, { ...actor, limit: 2, cursor: first.nextCursor! }));
      expect(second).toMatchObject({ deliveries: [expect.objectContaining({ id: oldest })], nextCursor: null });
      const ofPrices = await owner(tx, maple, (actor) => listInfoPackageDeliveriesInTransaction(tx, { ...actor, packageId: prices }));
      expect(ofPrices.deliveries.map((row) => row.id)).toEqual([middle]);

      const again = await owner(tx, maple, (actor) => resendInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId: oldest }));
      const againId = queued(again);
      const [copy] = await tx.select().from(infoPackageDeliveries).where(eq(infoPackageDeliveries.id, againId));
      expect(copy).toMatchObject({ channel: "dashboard", request: "team", callId: where.callId, conversationId: where.conversationId, requestedByUserId: maple.userId, recipientEmail: "jane@example.com" });
      const notAgain = await owner(tx, maple, (actor) => failure(tx, () => resendInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId: test })));
      expect(notAgain?.code).toBe("info_package_delivery_test");
      const missing = await owner(tx, maple, (actor) => failure(tx, () => resendInfoPackageDeliveryInTransaction(tx, { ...actor, deliveryId: randomUUID() })));
      expect(missing?.code).toBe("info_package_delivery_not_found");

      const off = await owner(tx, maple, (actor) => turnOffInfoPackageLinkInTransaction(tx, { ...actor, deliveryId: oldest }));
      expect(off.linkState).toBe("off");
      await owner(tx, maple, (actor) => turnOffInfoPackageLinkInTransaction(tx, { ...actor, deliveryId: oldest }));
      const [turnedOff] = await tx.select({ linkVersion: infoPackageDeliveries.linkVersion }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.id, oldest));
      expect(turnedOff?.linkVersion).toBe(2);
      const audits = await tx.select({ eventType: auditLogs.eventType }).from(auditLogs).where(and(eq(auditLogs.businessId, maple.businessId), eq(auditLogs.entityId, oldest)));
      expect(audits.map((row) => row.eventType)).toEqual(["info_package.link_turned_off"]);
      const resent = await tx.select({ eventType: auditLogs.eventType }).from(auditLogs).where(and(eq(auditLogs.businessId, maple.businessId), eq(auditLogs.eventType, "info_package.sent_again")));
      expect(resent).toHaveLength(1);
    });
  });
});

describe.skipIf(!client)("the download page", () => {
  it("shows the package's files and links while the link works, counts each download, and opens nothing once the link is off or expired", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const deliveryId = queued(await send(tx, maple, asked(maple, packageId, await chat(tx, maple))));
      const token = { businessId: maple.businessId, deliveryId, linkVersion: 1 };
      const page = await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, token));
      expect(page).toMatchObject({ state: "open", packageName: "Move-in package", senderName: "Maple Strata", locale: "en", via: "email" });
      if (page.state !== "open") throw new Error("Expected an open page.");
      expect(page.items.map((item) => [item.name, item.kind, item.contentType, item.sizeBytes])).toEqual([["Bylaws", "file", "application/pdf", 1000], ["Elevator booking", "link", null, null]]);

      const [file, link] = page.items;
      const opened = await asWorker(tx, maple.businessId, (scoped) => recordInfoPackageDownloadInTransaction(scoped, { ...token, itemId: file!.id }));
      expect(opened).toEqual({ kind: "file", objectKey: expect.stringMatching(new RegExp(`^${maple.businessId}/package/`)) });
      expect(await asWorker(tx, maple.businessId, (scoped) => recordInfoPackageDownloadInTransaction(scoped, { ...token, itemId: link!.id }))).toEqual({ kind: "link", url: "https://maple.example/elevator" });
      const otherPackage = await activePackage(tx, maple, "Price list");
      const [foreignItem] = await tx.select({ id: infoPackageItems.id }).from(infoPackageItems).where(eq(infoPackageItems.packageId, otherPackage)).limit(1);
      expect(await asWorker(tx, maple.businessId, (scoped) => recordInfoPackageDownloadInTransaction(scoped, { ...token, itemId: foreignItem!.id }))).toBeNull();
      const [counted] = await tx.select({ downloads: infoPackageDeliveries.downloads, last: infoPackageDeliveries.lastDownloadedAt }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.id, deliveryId));
      expect(counted?.downloads).toBe(2);
      expect(counted?.last).not.toBeNull();

      const later = new Date(Date.now() + 31 * DAY_MS);
      expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, token, later))).toEqual({ state: "expired", senderName: "Maple Strata", locale: "en", via: "email" });
      expect(await asWorker(tx, maple.businessId, (scoped) => recordInfoPackageDownloadInTransaction(scoped, { ...token, itemId: file!.id }, later))).toBeNull();

      const other = await seedBusiness(tx, "pro", "Other Strata");
      expect(await asWorker(tx, other.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, { ...token, businessId: other.businessId }))).toEqual({ state: "missing" });

      await owner(tx, maple, (actor) => turnOffInfoPackageLinkInTransaction(tx, { ...actor, deliveryId }));
      for (const linkVersion of [1, 2]) {
        expect(await asWorker(tx, maple.businessId, (scoped) => openInfoPackageLinkInTransaction(scoped, { ...token, linkVersion }))).toEqual({ state: "off", senderName: "Maple Strata", locale: "en", via: "email" });
      }
      expect(await asWorker(tx, maple.businessId, (scoped) => recordInfoPackageDownloadInTransaction(scoped, { ...token, linkVersion: 2, itemId: file!.id }))).toBeNull();
    });
  });
  it("opens the page from the token in its address, and nothing for a token this deployment didn't make or an item that isn't one", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const deliveryId = queued(await send(tx, maple, asked(maple, packageId, await chat(tx, maple))));
      const token = createInfoPackageLinkToken({ businessId: maple.businessId, deliveryId, linkVersion: 1 });
      const page = await worker(tx, (context) => openInfoPackageLink(context, token));
      expect(page).toMatchObject({ state: "open", senderName: "Maple Strata", timeZone: "America/Vancouver" });
      if (page.state !== "open") throw new Error("Expected an open page.");
      // A link checker that only looks is sent on, and nothing is counted.
      expect(await worker(tx, (context) => followInfoPackageDownload(context, { token, itemId: page.items[1]!.id, count: false }))).toEqual({ kind: "link", url: "https://maple.example/elevator" });
      const [looked] = await tx.select({ downloads: infoPackageDeliveries.downloads }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.id, deliveryId));
      expect(looked?.downloads).toBe(0);
      expect(await worker(tx, (context) => followInfoPackageDownload(context, { token, itemId: "../../etc/passwd", count: true }))).toBeNull();
      const forged = `${token.slice(0, -2)}${token.endsWith("AA") ? "AB" : "AA"}`;
      expect(await worker(tx, (context) => openInfoPackageLink(context, forged))).toEqual({ state: "missing" });
      expect(await worker(tx, (context) => openInfoPackageLink(context, "not-a-token"))).toEqual({ state: "missing" });

      const unsubscribe = createInfoPackageUnsubscribeToken({ businessId: maple.businessId, addressHash: infoPackageAddressHash("jane@example.com") });
      expect(await worker(tx, (context) => loadInfoPackageUnsubscribe(context, unsubscribe))).toEqual({ senderName: "Maple Strata", unsubscribed: false });
      expect(await worker(tx, (context) => unsubscribeInfoPackageAddress(context, unsubscribe))).toEqual({ senderName: "Maple Strata" });
      expect(await worker(tx, (context) => loadInfoPackageUnsubscribe(context, unsubscribe))).toEqual({ senderName: "Maple Strata", unsubscribed: true });
      expect(await worker(tx, (context) => unsubscribeInfoPackageAddress(context, token))).toBeNull();
    });
  });
});

describe.skipIf(!client)("the unsubscribe page", () => {
  it("stops one business's emails to an address for good, and only that business's", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Other Strata");
      const maplePackage = await activePackage(tx, maple);
      const otherPackage = await activePackage(tx, other, "Welcome package");
      const token = { businessId: maple.businessId, addressHash: infoPackageAddressHash("jane@example.com") };
      expect(await asWorker(tx, maple.businessId, (scoped) => loadInfoPackageUnsubscribeInTransaction(scoped, token))).toEqual({ senderName: "Maple Strata", unsubscribed: false });
      expect(await asWorker(tx, maple.businessId, (scoped) => unsubscribeInfoPackageAddressInTransaction(scoped, token))).toEqual({ senderName: "Maple Strata" });
      expect(await asWorker(tx, maple.businessId, (scoped) => unsubscribeInfoPackageAddressInTransaction(scoped, token))).toEqual({ senderName: "Maple Strata" });
      expect(await asWorker(tx, maple.businessId, (scoped) => loadInfoPackageUnsubscribeInTransaction(scoped, token))).toEqual({ senderName: "Maple Strata", unsubscribed: true });
      const kept = await tx.select({ reason: emailSuppressions.reason }).from(emailSuppressions).where(eq(emailSuppressions.businessId, maple.businessId));
      expect(kept).toEqual([{ reason: "unsubscribed" }]);
      expect(await send(tx, maple, asked(maple, maplePackage, await chat(tx, maple)))).toEqual({ status: "refused", reason: "unsubscribed" });
      queued(await send(tx, other, asked(other, otherPackage, await chat(tx, other))));
      const nobody = { businessId: randomUUID(), addressHash: token.addressHash };
      expect(await asWorker(tx, nobody.businessId, (scoped) => loadInfoPackageUnsubscribeInTransaction(scoped, nobody))).toBeNull();
    });
  });
});

describe.skipIf(!client)("package emails and row level security", () => {
  it("keeps each business's emails and list to itself, and the deployment's list to its functions", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Other Strata");
      const packageId = await activePackage(tx, maple);
      queued(await send(tx, maple, asked(maple, packageId, await chat(tx, maple))));
      await tx.insert(emailSuppressions).values({ businessId: maple.businessId, addressHash: infoPackageAddressHash("sam@example.com"), reason: "team" });
      expect(await owner(tx, other, (actor) => listInfoPackageDeliveriesInTransaction(tx, actor))).toEqual({ deliveries: [], nextCursor: null });
      await asOwner(tx, other);
      expect(await tx.select().from(infoPackageDeliveries)).toEqual([]);
      expect(await tx.select().from(emailSuppressions)).toEqual([]);
      expect(await sqlState(tx, sql`select count(*) from public.email_suppressions_global`)).toBe(PERMISSION_DENIED);
      expect(await sqlState(tx, sql`select app.add_info_package_global_suppression(${infoPackageAddressHash("sam@example.com")}, 'bounced')`)).toBe(PERMISSION_DENIED);
      await as(tx, null);

      const hash = infoPackageAddressHash("lee@example.com");
      await as(tx, "lobbystack_worker");
      expect(await sqlState(tx, sql`select count(*) from public.email_suppressions_global`)).toBe(PERMISSION_DENIED);
      await tx.execute(sql`select app.add_info_package_global_suppression(${hash}, 'complained')`);
      await tx.execute(sql`select app.add_info_package_global_suppression(${hash}, 'bounced')`);
      expect(await sqlState(tx, sql`select app.add_info_package_global_suppression('not a hash', 'bounced')`)).not.toBeNull();
      await as(tx, null);
      const stored = await tx.execute<{ reason: string }>(sql`select reason from public.email_suppressions_global where address_hash = ${hash}`);
      expect(stored.rows).toEqual([{ reason: "complained" }]);
      await as(tx, "lobbystack_app");
      const suppressed = await tx.execute<{ suppressed: boolean }>(sql`select app.info_package_global_suppressed(${hash}) as suppressed`);
      await as(tx, null);
      expect(suppressed.rows).toEqual([{ suppressed: true }]);
    });
  });

  it("keeps a deleted call's, chat's and contact's package emails with no address, so the limits still count them", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const call = await phoneCall(tx, maple);
      const onChat = await chat(tx, maple);
      const byContact = await chat(tx, maple);
      const addresses = ["sam@example.com", "lee@example.com", "kim@example.com"];
      queued(await send(tx, maple, asked(maple, packageId, call, addresses[0])));
      queued(await send(tx, maple, asked(maple, packageId, onChat, addresses[1])));
      queued(await send(tx, maple, asked(maple, packageId, byContact, addresses[2])));
      const erased = async () => (await tx.select({ erasedAt: infoPackageDeliveries.erasedAt }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, maple.businessId))).filter((row) => row.erasedAt).length;
      expect(await erased()).toBe(0);
      await tx.delete(calls).where(eq(calls.id, call.callId!));
      expect(await erased()).toBe(1);
      await tx.delete(conversations).where(eq(conversations.id, onChat.conversationId));
      expect(await erased()).toBe(2);
      await tx.delete(contacts).where(eq(contacts.id, byContact.contactId));
      expect(await erased()).toBe(3);
      expect(await deliveryCount(tx, maple.businessId)).toBe(3);
      const left = await tx.select({ recipientEmail: infoPackageDeliveries.recipientEmail, recipientHash: infoPackageDeliveries.recipientHash }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, maple.businessId));
      expect(left.map((row) => row.recipientEmail)).toEqual([null, null, null]);
      expect(left.map((row) => row.recipientHash).sort()).toEqual(addresses.map((email) => infoPackageAddressHash(email)).sort());
    });
  });
});

describe.skipIf(!client)("the worker's send", () => {
  it("reads what the email needs, holds one that mustn't go, and records what became of it once", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const deliveryId = queued(await send(tx, maple, asked(maple, packageId, await chat(tx, maple))));
      const input = { businessId: maple.businessId, deliveryId };
      const work = await worker(tx, (context) => loadInfoPackageSend(context, input));
      expect(work).toMatchObject({
        packageName: "Move-in package",
        subject: "Your Move-in package from Maple Strata",
        body: "Hi Jane,\n\nHere is what you asked for.",
        attachFiles: false,
        settings: { senderName: "Maple Strata", replyTo: "office@maple.example" },
        timeZone: "America/Vancouver",
        hold: null,
        delivery: { id: deliveryId, status: "queued", request: "asked", channel: "chat", recipientEmail: "jane@example.com", linkVersion: 1, locale: "en" },
      });
      expect(work!.items.map((item) => [item.name, item.kind, item.objectKey === null])).toEqual([["Bylaws", "file", false], ["Elevator booking", "link", true]]);

      await tx.update(infoPackageSettings).set({ pausedAt: new Date(), pausedReason: "Too many bounces" }).where(eq(infoPackageSettings.businessId, maple.businessId));
      expect((await worker(tx, (context) => loadInfoPackageSend(context, input)))?.hold).toBe("sending_paused");
      await tx.update(infoPackageSettings).set({ pausedAt: null, pausedReason: null }).where(eq(infoPackageSettings.businessId, maple.businessId));
      await tx.insert(emailSuppressions).values({ businessId: maple.businessId, addressHash: infoPackageAddressHash("jane@example.com"), reason: "unsubscribed" });
      expect((await worker(tx, (context) => loadInfoPackageSend(context, input)))?.hold).toBe("unsubscribed");
      await owner(tx, maple, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId, action: "archive" }));
      expect((await worker(tx, (context) => loadInfoPackageSend(context, input)))?.hold).toBe("package_off");

      expect(await worker(tx, (context) => finishInfoPackageSend(context, { ...input, status: "sent", provider: "resend", providerMessageId: "email_123" }))).toBe(true);
      expect(await worker(tx, (context) => finishInfoPackageSend(context, { ...input, status: "failed", reason: "late" }))).toBe(false);
      const [row] = await tx.select({ status: infoPackageDeliveries.status, provider: infoPackageDeliveries.provider, providerMessageId: infoPackageDeliveries.providerMessageId, sentAt: infoPackageDeliveries.sentAt, statusReason: infoPackageDeliveries.statusReason })
        .from(infoPackageDeliveries).where(eq(infoPackageDeliveries.id, deliveryId));
      expect(row).toMatchObject({ status: "sent", provider: "resend", providerMessageId: "email_123", statusReason: null });
      expect(row?.sentAt).not.toBeNull();
      expect(await worker(tx, (context) => loadInfoPackageSend(context, input))).toBeNull();
      const resolved = await tx.execute<{ business_id: string }>(sql`select app.resolve_business_by_email_provider_id('email_123') as business_id`);
      expect(resolved.rows[0]?.business_id).toBe(maple.businessId);
    });
  });

  it("writes the email in the person's language when the package has its text, else in the main one", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const current = await owner(tx, maple, () => getInfoPackageInTransaction(tx, { businessId: maple.businessId, packageId }));
      await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId, patch: { revision: current!.revision, emailTranslations: { fr: { subject: "Votre {{package_name}}", body: "Bonjour {{first_name}}," } } } }));
      const french = queued(await send(tx, maple, asked(maple, packageId, await chat(tx, maple), "jane@example.com", { locale: "fr" })));
      const spanish = queued(await send(tx, maple, asked(maple, packageId, await chat(tx, maple), "juan@example.com", { locale: "es" })));
      const load = (deliveryId: string) => worker(tx, (context) => loadInfoPackageSend(context, { businessId: maple.businessId, deliveryId }));
      expect(await load(french)).toMatchObject({ subject: "Votre Move-in package", body: "Bonjour Jane,", delivery: { locale: "fr" } });
      expect(await load(spanish)).toMatchObject({ subject: "Your Move-in package from Maple Strata", body: "Hi Jane,\n\nHere is what you asked for.", delivery: { locale: "es" } });
    });
  });
});
