import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import {
  billingAccounts,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  receptionistProfiles,
  rlsContextStatement,
  storageObjects,
  users,
  withBusinessTransaction,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";

import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { createInfoPackageInTransaction, setInfoPackageStatusInTransaction, updateInfoPackageInTransaction } from "./library";
import { saveInfoPackageSettingsInTransaction } from "./settings";

// What the info package integration tests share: a client on a dedicated local
// test database, a transaction that always rolls back, the database roles, and
// a strata management business with two receptionists. Not used outside tests.

export type TestClient = ReturnType<typeof createDatabaseClient>;

/** A client on LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL, or undefined when it isn't set so the suite skips. */
export function infoPackageTestClient(): TestClient | undefined {
  const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
  if (!testUrl) return undefined;
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Info package integration tests require a dedicated local test database.");
  }
  return createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl });
}

export async function rollbackTest(client: TestClient, run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client.db.transaction(async (tx) => {
    // Each business gets a billing account, which reads the plans. The billing
    // tests that change those tables hold this lock alone, so wait for them
    // first rather than meet them halfway (a deadlock on PostgreSQL 16, 12-07).
    // Shared, so these tests still run beside each other.
    await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('lobbystack.billing_catalog'))`);
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

/** Acts as a runtime role from here on, or as the migrator again with null. */
export async function as(tx: DatabaseTransaction, role: "lobbystack_app" | "lobbystack_worker" | null) {
  await tx.execute(sql`reset role`);
  if (role) await tx.execute(sql.raw(`set local role ${role}`));
}

/** The error a step throws, in a savepoint so the test's transaction goes on, or null when it succeeds. */
export async function failure(tx: DatabaseTransaction, run: () => Promise<unknown>): Promise<{ code?: string; message: string } | null> {
  return await tx.transaction(async () => { await run(); }).then(() => null, (error: unknown) => error as { code?: string; message: string });
}

/** A strata management business on the plan given, with its default receptionist and one more. */
export async function seedBusiness(tx: DatabaseTransaction, plan: "pro" | "starter" | "free_cloud" = "pro", name = "Maple Strata") {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Robin Owner" });
  await as(tx, "lobbystack_app");
  const { businessId } = await createBusiness({ db: tx as unknown as Database }, { userId, name, timezone: "America/Vancouver", businessType: "property_management", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const [main] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  await asOwner(tx, { userId, businessId });
  const leasing = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Leasing", description: "Answers leasing questions", handle: "leasing" } });
  await as(tx, null);
  // A business moved down to another plan keeps its receptionists.
  if (plan !== "pro") await tx.update(billingAccounts).set({ plan }).where(eq(billingAccounts.businessId, businessId));
  return { userId, businessId, mainId: main!.id, leasingId: leasing.id };
}
export type Seeded = Awaited<ReturnType<typeof seedBusiness>>;

export async function asOwner(tx: DatabaseTransaction, input: { userId: string; businessId: string }) {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: input.userId, businessId: input.businessId, actorType: "operator" }));
}

/** Runs a step as the business's owner, then goes back to the migrator. */
export async function owner<T>(tx: DatabaseTransaction, seeded: Seeded, run: (actor: { businessId: string; actorUserId: string }) => Promise<T>): Promise<T> {
  await asOwner(tx, seeded);
  try { return await run({ businessId: seeded.businessId, actorUserId: seeded.userId }); } finally { await as(tx, null); }
}

/** A finished upload of the business, as the upload route leaves it. */
export async function upload(tx: DatabaseTransaction, businessId: string, purpose = "package", length = 1000) {
  const id = randomUUID();
  await tx.insert(storageObjects).values({ id, businessId, objectKey: `${businessId}/${purpose}/${id}/bylaws.pdf`, purpose, fileName: "bylaws.pdf", contentType: "application/pdf", contentLength: length, status: "ready" });
  return id;
}

export const settings = { senderName: "Maple Strata", replyTo: "office@maple.example", mailingAddress: "100 Main St, Vancouver, BC V6B 1A1", contactLine: "604-555-0100", privacyUrl: null };

/** Runs a step in the business's own transaction as the worker, as the chat route and the worker's job do. */
export async function asWorker<T>(tx: DatabaseTransaction, businessId: string, run: (scoped: DatabaseTransaction) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_worker");
  try { return await withBusinessTransaction(tx as unknown as Database, { businessId, actorType: "worker" }, run); } finally { await as(tx, null); }
}

/** The worker's domain context, on the test's transaction. */
export async function worker<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_worker");
  try { return await run({ db: tx as unknown as Database }); } finally { await as(tx, null); }
}

/** A package that is on: a subject, the text, a file and a link, with the business's sending settings saved. */
export async function activePackage(tx: DatabaseTransaction, seeded: Seeded, name = "Move-in package", patch: { audience?: "all" | "selected"; receptionistIds?: string[] } = {}): Promise<string> {
  await owner(tx, seeded, (actor) => saveInfoPackageSettingsInTransaction(tx, { ...actor, settings }));
  const fileId = await upload(tx, seeded.businessId);
  const created = await owner(tx, seeded, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name } }));
  await owner(tx, seeded, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: created.id, patch: {
    revision: created.revision,
    emailSubject: "Your {{package_name}} from {{business_name}}",
    emailBody: "Hi {{first_name}},\n\nHere is what you asked for.",
    items: [{ storageObjectId: fileId, displayName: "Bylaws" }, { url: "https://maple.example/elevator", displayName: "Elevator booking" }],
    ...patch,
  } }));
  const on = await owner(tx, seeded, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: created.id, action: "activate" }));
  return on.id;
}

export type Conversation = { contactId: string; conversationId: string; callId?: string };

/** A chat on the website with a visitor the business knows by name. */
export async function chat(tx: DatabaseTransaction, seeded: Seeded, contact: { email?: string; operatorBlockedAt?: Date } = {}): Promise<Conversation> {
  const contactId = randomUUID(), conversationId = randomUUID();
  await tx.insert(contacts).values({ id: contactId, businessId: seeded.businessId, name: "Jane Doe", ...contact });
  await tx.insert(conversations).values({ id: conversationId, businessId: seeded.businessId, contactId, channel: "web_chat" });
  return { contactId, conversationId };
}

let texters = 0;

/** A text conversation with a customer who texted the business's number, each from a number of their own. */
export async function textConversation(tx: DatabaseTransaction, seeded: Seeded, contact: { email?: string; operatorBlockedAt?: Date } = {}): Promise<Conversation> {
  const contactId = randomUUID(), conversationId = randomUUID();
  texters = (texters + 1) % 10_000;
  await tx.insert(contacts).values({ id: contactId, businessId: seeded.businessId, phone: `+1416555${String(texters).padStart(4, "0")}`, name: "Ana Lopez", ...contact });
  await tx.insert(conversations).values({ id: conversationId, businessId: seeded.businessId, contactId, channel: "sms" });
  return { contactId, conversationId };
}

/** A finished phone call with its conversation. */
export async function phoneCall(tx: DatabaseTransaction, seeded: Seeded): Promise<Conversation> {
  const contactId = randomUUID(), conversationId = randomUUID(), callId = randomUUID();
  await tx.insert(contacts).values({ id: contactId, businessId: seeded.businessId, phone: "+16045550134", name: "Sam Lee" });
  await tx.insert(conversations).values({ id: conversationId, businessId: seeded.businessId, contactId, channel: "voice" });
  await tx.insert(calls).values({ id: callId, businessId: seeded.businessId, conversationId, contactId, providerCallId: `rtc_${callId}`, transport: "phone", status: "completed", startedAt: new Date(), endedAt: new Date(), disposition: "caller_finished" });
  return { contactId, conversationId, callId };
}

/**
 * A call from the website chat's call button, as startLiveWebCall saves one:
 * a contact with no number and the call's own conversation. Still under way
 * unless `endedAt` says when it ended.
 */
export async function websiteCall(tx: DatabaseTransaction, seeded: Seeded, timing: { startedAt?: Date; endedAt?: Date } = {}): Promise<Conversation & { callId: string }> {
  const contactId = randomUUID(), conversationId = randomUUID(), callId = randomUUID();
  await tx.insert(contacts).values({ id: contactId, businessId: seeded.businessId });
  await tx.insert(conversations).values({ id: conversationId, businessId: seeded.businessId, contactId, channel: "voice" });
  await tx.insert(calls).values({
    id: callId, businessId: seeded.businessId, conversationId, contactId, provider: "openai_live", providerCallId: `rtc_${callId}`, transport: "web_voice", widgetId: "lobbystack-widget",
    status: timing.endedAt ? "completed" : "started", startedAt: timing.startedAt ?? new Date(), ...(timing.endedAt ? { endedAt: timing.endedAt, disposition: "caller_finished" } : {}),
  });
  return { contactId, conversationId, callId };
}
