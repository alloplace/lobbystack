import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  auditLogs,
  billingAccounts,
  emailSuppressions,
  infoPackageDeliveries,
  infoPackageSettings,
  operatorNotificationDeliveries,
  outboxMessages,
  providerEvents,
  withBusinessTransaction,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";

import { reconcileResendProviderEvent } from "../email";
import { runPrivacyRetentionSweep } from "../privacy";
import { applyInfoPackageEmailEventInTransaction, type InfoPackageEmailEventInput } from "./events";
import { activePackage, chat, infoPackageTestClient, owner, rollbackTest as rollback, seedBusiness, type Seeded } from "./fixtures.testing";
import { alertInfoPackageLimitInTransaction } from "./pausing";
import { requestInfoPackageSendInTransaction, type InfoPackageSendRequest } from "./sending";
import { resumeInfoPackageSendingInTransaction } from "./settings";
import { infoPackageAddressHash } from "./tokens";

// Part 4's guards on PostgreSQL: what Resend's events make of a package email,
// the deployment's suppression list they fill, pausing a business whose
// emails bounce or are marked as spam, the team's alert when the plan's limit
// stops a send, and the privacy sweep's deletion of old emails. Steps run
// under the worker's own login where an alert is checked, since the database
// names an alert's recipients to that login alone.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: Parameters<typeof rollback>[1]) => rollback(client!, run);

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Runs a step in the business's transaction under the worker's login, as the worker's jobs and the chat route do. */
async function asWorkerLogin<T>(tx: DatabaseTransaction, businessId: string, run: (scoped: DatabaseTransaction) => Promise<T>): Promise<T> {
  await tx.execute(sql`set local session authorization lobbystack_worker`);
  try { return await withBusinessTransaction(tx as unknown as Database, { businessId, actorType: "worker" }, run); } finally { await tx.execute(sql`reset session authorization`); }
}

type Email = { id: string; emailId: string; address: string; hash: string };

/** A package email that went out through Resend, saved as the worker leaves it. */
async function sentEmail(tx: DatabaseTransaction, seeded: Seeded, packageId: string, patch: Partial<typeof infoPackageDeliveries.$inferInsert> = {}): Promise<Email> {
  const id = randomUUID();
  const address = `${id.slice(0, 8)}@example.com`;
  const hash = infoPackageAddressHash(address);
  const createdAt = patch.createdAt ?? new Date(Date.now() - HOUR_MS);
  await tx.insert(infoPackageDeliveries).values({
    id, businessId: seeded.businessId, packageId, packageName: "Move-in package", packageRevision: 1, channel: "chat", request: "asked",
    recipientEmail: address, recipientHash: hash, status: "sent", provider: "resend", providerMessageId: `re_${id}`, sentAt: createdAt,
    linkExpiresAt: new Date(Date.now() + 30 * DAY_MS), retentionUntil: new Date(Date.now() + 365 * DAY_MS), createdAt, updatedAt: createdAt, ...patch,
  });
  return { id, emailId: `re_${id}`, address, hash };
}

async function apply(tx: DatabaseTransaction, seeded: Seeded, email: Email, eventType: string, details: Partial<InfoPackageEmailEventInput> = {}) {
  return await asWorkerLogin(tx, seeded.businessId, (scoped) => applyInfoPackageEmailEventInTransaction(scoped, { businessId: seeded.businessId, emailId: email.emailId, eventType, ...details }));
}

async function delivery(tx: DatabaseTransaction, id: string) {
  const [row] = await tx.select({ status: infoPackageDeliveries.status, statusReason: infoPackageDeliveries.statusReason, sentAt: infoPackageDeliveries.sentAt }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.id, id));
  return row;
}

async function globallySuppressed(tx: DatabaseTransaction, hash: string): Promise<string | null> {
  const rows = await tx.execute<{ reason: string }>(sql`select reason from public.email_suppressions_global where address_hash = ${hash}`);
  return rows.rows[0]?.reason ?? null;
}

async function pause(tx: DatabaseTransaction, businessId: string) {
  const [row] = await tx.select({ pausedAt: infoPackageSettings.pausedAt, pausedReason: infoPackageSettings.pausedReason }).from(infoPackageSettings).where(eq(infoPackageSettings.businessId, businessId));
  return row;
}

async function alerts(tx: DatabaseTransaction, businessId: string) {
  return await tx.select({ eventKind: operatorNotificationDeliveries.eventKind, eventKey: operatorNotificationDeliveries.eventKey, subject: operatorNotificationDeliveries.subject, body: operatorNotificationDeliveries.body })
    .from(operatorNotificationDeliveries).where(and(eq(operatorNotificationDeliveries.businessId, businessId), eq(operatorNotificationDeliveries.eventKind, "infoPackages")));
}

describe.skipIf(!client)("info package guards on PostgreSQL", () => {
  it("records what Resend says became of each email, and never lets a later event undo a stronger one", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const [arrived, full, refused, held, spam] = [await sentEmail(tx, maple, packageId), await sentEmail(tx, maple, packageId), await sentEmail(tx, maple, packageId), await sentEmail(tx, maple, packageId), await sentEmail(tx, maple, packageId)];

      expect(await apply(tx, maple, arrived, "email.delivered")).toMatchObject({ deliveryId: arrived.id, status: "delivered", paused: null });
      expect(await delivery(tx, arrived.id)).toMatchObject({ status: "delivered", statusReason: null });
      // A full mailbox may take mail later: the email bounced, but the address stays open.
      await apply(tx, maple, full, "email.bounced", { bounceType: "Transient" });
      expect(await delivery(tx, full.id)).toMatchObject({ status: "bounced", statusReason: "transient" });
      expect(await globallySuppressed(tx, full.hash)).toBeNull();
      // The worker marked one failed, but Resend delivered it after all.
      await apply(tx, maple, refused, "email.failed", { failedReason: "Reached daily quota" });
      expect(await delivery(tx, refused.id)).toMatchObject({ status: "failed", statusReason: "reached_daily_quota" });
      await apply(tx, maple, refused, "email.delivered");
      expect(await delivery(tx, refused.id)).toMatchObject({ status: "delivered", statusReason: null, sentAt: expect.any(Date) });
      // Resend's own list held one back: not sent, and no business sends to the address again.
      await apply(tx, maple, held, "email.suppressed");
      expect(await delivery(tx, held.id)).toMatchObject({ status: "suppressed", statusReason: "provider_suppressed" });
      expect(await globallySuppressed(tx, held.hash)).toBe("bounced");

      await apply(tx, maple, spam, "email.delivered");
      await apply(tx, maple, spam, "email.complained");
      expect(await apply(tx, maple, spam, "email.delivered")).toBeNull();
      expect(await apply(tx, maple, spam, "email.bounced")).toBeNull();
      expect(await delivery(tx, spam.id)).toMatchObject({ status: "complained" });
      // Events that change nothing, and an ID no package email of this business has.
      expect(await apply(tx, maple, arrived, "email.sent")).toBeNull();
      expect(await apply(tx, maple, arrived, "email.delivery_delayed")).toBeNull();
      expect(await apply(tx, maple, { ...arrived, emailId: "re_unknown" }, "email.bounced")).toBeNull();
      const other = await seedBusiness(tx, "pro", "Harbour Strata");
      expect(await apply(tx, other, arrived, "email.complained")).toBeNull();
      expect(await delivery(tx, arrived.id)).toMatchObject({ status: "delivered" });
    });
  });

  it("stops every business's emails to an address that bounced for good or marked one as spam", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const bounced = await sentEmail(tx, maple, packageId);
      const marked = await sentEmail(tx, maple, packageId);
      await apply(tx, maple, bounced, "email.bounced", { bounceType: "Permanent" });
      expect(await delivery(tx, bounced.id)).toMatchObject({ status: "bounced", statusReason: "permanent" });
      expect(await globallySuppressed(tx, bounced.hash)).toBe("bounced");
      // Without a bounce type, an email.bounced is a bounce for good, as Resend describes it.
      await apply(tx, maple, marked, "email.bounced");
      await apply(tx, maple, marked, "email.complained");
      expect(await globallySuppressed(tx, marked.hash)).toBe("complained");

      const harbour = await seedBusiness(tx, "pro", "Harbour Strata");
      const harbourPackage = await activePackage(tx, harbour, "Welcome package");
      const where = await chat(tx, harbour);
      const ask = (address: string): InfoPackageSendRequest => ({ businessId: harbour.businessId, packageId: harbourPackage, email: address, channel: "chat", request: "asked", receptionistId: harbour.mainId, conversationId: where.conversationId, contactId: where.contactId });
      expect(await asWorkerLogin(tx, harbour.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, ask(bounced.address.toUpperCase())))).toEqual({ status: "refused", reason: "unsubscribed" });
      expect(await asWorkerLogin(tx, harbour.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, ask(marked.address)))).toEqual({ status: "refused", reason: "unsubscribed" });
    });
  });

  it("pauses a business once more than 5% of 20 emails bounce for good, tells the team and the operator, and counts afresh after Resume sending", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const emails: Email[] = [];
      for (let index = 0; index < 20; index += 1) emails.push(await sentEmail(tx, maple, packageId));
      // A test email to the team's own inbox, older emails and ones that never went out don't count.
      const test = await sentEmail(tx, maple, packageId, { channel: "dashboard", request: "test" });
      await sentEmail(tx, maple, packageId, { createdAt: new Date(Date.now() - 31 * DAY_MS), status: "bounced", statusReason: "permanent" });
      await sentEmail(tx, maple, packageId, { status: "failed" });
      await apply(tx, maple, test, "email.bounced", { bounceType: "Permanent" });
      expect(await pause(tx, maple.businessId)).toMatchObject({ pausedAt: null });
      // Resuming a business that isn't paused changes nothing, so it can't wipe the bounces a pause counts.
      const resumes = async () => (await tx.select({ id: auditLogs.id }).from(auditLogs).where(and(eq(auditLogs.businessId, maple.businessId), eq(auditLogs.eventType, "info_package_sending.resumed")))).length;
      await owner(tx, maple, (actor) => resumeInfoPackageSendingInTransaction(tx, actor));
      expect(await resumes()).toBe(0);

      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      try {
        expect(await apply(tx, maple, emails[0]!, "email.bounced", { bounceType: "Permanent" })).toMatchObject({ paused: null });
        expect(await apply(tx, maple, emails[1]!, "email.bounced", { bounceType: "Permanent" })).toMatchObject({ paused: "bounces" });
        const lines = warn.mock.calls.map(([line]) => String(line)).filter((line) => line.includes("info_package.sending_paused"));
        expect(lines.map((line) => JSON.parse(line) as Record<string, unknown>)).toEqual([expect.objectContaining({ level: "warn", message: "info_package.sending_paused", businessId: maple.businessId, reason: "bounces", sent: 20, hardBounces: 2, complaints: 0 })]);
        expect(lines.join("")).not.toContain("@example.com");
      } finally {
        warn.mockRestore();
      }
      expect(await pause(tx, maple.businessId)).toMatchObject({ pausedAt: expect.any(Date), pausedReason: "bounces" });
      const audits = await tx.select({ actor: auditLogs.actorUserId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, maple.businessId), eq(auditLogs.eventType, "info_package_sending.paused")));
      expect(audits).toEqual([{ actor: null, payload: { reason: "bounces", sent: 20, hardBounces: 2, complaints: 0 } }]);
      const refreshes = await tx.select({ dedupeKey: outboxMessages.dedupeKey }).from(outboxMessages).where(and(eq(outboxMessages.businessId, maple.businessId), eq(outboxMessages.topic, "snapshot.refresh")));
      expect(refreshes.some((row) => row.dedupeKey?.includes(":paused:"))).toBe(true);
      expect(await alerts(tx, maple.businessId)).toEqual([expect.objectContaining({ eventKind: "infoPackages", subject: "Package emails are paused: too many bounced", body: expect.stringContaining("More than 5% of your info package emails from the last 30 days bounced") })]);
      // Paused, nothing more is asked for, and a third bounce doesn't pause it twice.
      const where = await chat(tx, maple);
      expect(await asWorkerLogin(tx, maple.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, { businessId: maple.businessId, packageId, email: "new@example.com", channel: "chat", request: "asked", receptionistId: maple.mainId, conversationId: where.conversationId, contactId: where.contactId }))).toEqual({ status: "refused", reason: "sending_paused" });
      expect(await apply(tx, maple, emails[2]!, "email.bounced", { bounceType: "Permanent" })).toMatchObject({ paused: null });
      expect(await alerts(tx, maple.businessId)).toHaveLength(1);

      // An owner resumes: the bounces before that don't count toward another pause.
      await owner(tx, maple, (actor) => resumeInfoPackageSendingInTransaction(tx, actor));
      expect(await pause(tx, maple.businessId)).toMatchObject({ pausedAt: null, pausedReason: null });
      expect(await resumes()).toBe(1);
      expect(await apply(tx, maple, emails[3]!, "email.bounced", { bounceType: "Permanent" })).toMatchObject({ paused: null });
      expect(await pause(tx, maple.businessId)).toMatchObject({ pausedAt: null });
    });
  });

  it("pauses a business at the second spam complaint about its emails of the last 7 days, whatever it sent", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const old = await sentEmail(tx, maple, packageId, { createdAt: new Date(Date.now() - 10 * DAY_MS) });
      const test = await sentEmail(tx, maple, packageId, { channel: "dashboard", request: "test" });
      const [first, second] = [await sentEmail(tx, maple, packageId), await sentEmail(tx, maple, packageId)];
      expect(await apply(tx, maple, old, "email.complained")).toMatchObject({ paused: null });
      expect(await apply(tx, maple, test, "email.complained")).toMatchObject({ paused: null });
      expect(await apply(tx, maple, first, "email.complained")).toMatchObject({ paused: null });
      expect(await apply(tx, maple, second, "email.complained")).toMatchObject({ paused: "complaints" });
      expect(await pause(tx, maple.businessId)).toMatchObject({ pausedReason: "complaints" });
      expect(await alerts(tx, maple.businessId)).toEqual([expect.objectContaining({ subject: "Package emails are paused: marked as spam" })]);
    });
  });

  it("tells the team once a day when the plan's limit stops the receptionist, and not for the dashboard's own sends", async () => {
    await rollbackTest(async (tx) => {
      // Starter: 200 emails a month, 50 of them in a day.
      const maple = await seedBusiness(tx, "starter");
      const packageId = await activePackage(tx, maple);
      for (let index = 0; index < 50; index += 1) await sentEmail(tx, maple, packageId);
      const team = await asWorkerLogin(tx, maple.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, { businessId: maple.businessId, packageId, email: "team@example.com", channel: "dashboard", request: "team", requestedByUserId: maple.userId }));
      expect(team).toEqual({ status: "refused", reason: "daily_limit" });
      expect(await alerts(tx, maple.businessId)).toEqual([]);

      for (const address of ["jane@example.com", "sam@example.com"]) {
        const where = await chat(tx, maple);
        const outcome = await asWorkerLogin(tx, maple.businessId, (scoped) => requestInfoPackageSendInTransaction(scoped, { businessId: maple.businessId, packageId, email: address, channel: "chat", request: "asked", receptionistId: maple.mainId, conversationId: where.conversationId, contactId: where.contactId }));
        expect(outcome).toEqual({ status: "refused", reason: "daily_limit" });
      }
      const sent = await alerts(tx, maple.businessId);
      expect(sent).toEqual([expect.objectContaining({ eventKey: `info-package-limit:${maple.businessId}:${new Date().toISOString().slice(0, 10)}`, subject: "Package emails reached their limit", body: expect.stringContaining("your business sent 50 in the last 24 hours") })]);
      expect(JSON.stringify(sent)).not.toMatch(/jane@|sam@/);

      // The month's allowance says how many the plan has; a plan without package emails tells nobody.
      await tx.delete(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, maple.businessId));
      await asWorkerLogin(tx, maple.businessId, (scoped) => alertInfoPackageLimitInTransaction(scoped, { businessId: maple.businessId, reason: "monthly_limit" }));
      expect(await alerts(tx, maple.businessId)).toEqual([expect.objectContaining({ body: expect.stringContaining("your plan's 200 package emails for this month are used") })]);
      await tx.update(billingAccounts).set({ plan: "free_cloud" }).where(eq(billingAccounts.businessId, maple.businessId));
      await tx.delete(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.businessId, maple.businessId));
      await asWorkerLogin(tx, maple.businessId, (scoped) => alertInfoPackageLimitInTransaction(scoped, { businessId: maple.businessId, reason: "monthly_limit" }));
      expect(await alerts(tx, maple.businessId)).toEqual([]);
    });
  });

  it("applies a stored Resend event through the worker's job, once", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const email = await sentEmail(tx, maple, packageId);
      const [event] = await tx.insert(providerEvents).values({ provider: "resend", providerEventId: `msg_${randomUUID()}`, eventType: "email.bounced", businessId: maple.businessId, payload: { emailId: email.emailId, eventType: "email.bounced", bounceType: "Permanent" } }).returning({ id: providerEvents.id });
      await tx.execute(sql`set local session authorization lobbystack_worker`);
      try {
        expect(await reconcileResendProviderEvent({ db: tx as unknown as Database }, { businessId: maple.businessId, providerEventId: event!.id })).toBe(true);
        expect(await reconcileResendProviderEvent({ db: tx as unknown as Database }, { businessId: maple.businessId, providerEventId: event!.id })).toBe(true);
      } finally {
        await tx.execute(sql`reset session authorization`);
      }
      expect(await delivery(tx, email.id)).toMatchObject({ status: "bounced", statusReason: "permanent" });
      expect(await globallySuppressed(tx, email.hash)).toBe("bounced");
      const [stored] = await tx.select({ status: providerEvents.status }).from(providerEvents).where(eq(providerEvents.id, event!.id));
      expect(stored).toEqual({ status: "processed" });
    });
  });

  it("deletes package emails past their keeping date in the privacy sweep, and keeps the suppression lists", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const packageId = await activePackage(tx, maple);
      const now = new Date();
      const expired = await sentEmail(tx, maple, packageId, { retentionUntil: new Date(now.getTime() - HOUR_MS) });
      const kept = await sentEmail(tx, maple, packageId, { retentionUntil: new Date(now.getTime() + HOUR_MS) });
      await tx.insert(emailSuppressions).values({ businessId: maple.businessId, addressHash: expired.hash, reason: "unsubscribed" });
      await tx.execute(sql`set local role lobbystack_worker`);
      const result = await runPrivacyRetentionSweep({ db: tx as unknown as Database }, { businessId: maple.businessId, now });
      await tx.execute(sql`reset role`);
      expect(result.deletedInfoPackageEmails).toBe(1);
      const left = await tx.select({ id: infoPackageDeliveries.id }).from(infoPackageDeliveries).where(eq(infoPackageDeliveries.businessId, maple.businessId));
      expect(left.map((row) => row.id)).toEqual([kept.id]);
      const suppressions = await tx.select({ hash: emailSuppressions.addressHash }).from(emailSuppressions).where(eq(emailSuppressions.businessId, maple.businessId));
      expect(suppressions).toEqual([{ hash: expired.hash }]);
    });
  });
});
