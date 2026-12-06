import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import {
  billingAccounts,
  createDatabaseClient,
  receptionistProfiles,
  rlsContextStatement,
  storageObjects,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";

import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";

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
  await expect(client.db.transaction(async (tx) => { await run(tx); throw rollback; })).rejects.toBe(rollback);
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
