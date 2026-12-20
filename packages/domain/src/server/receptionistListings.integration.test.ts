import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  billingAccounts,
  businessContextSnapshots,
  createDatabaseClient,
  knowledgeDocuments,
  knowledgeSnippetReceptionists,
  knowledgeSnippets,
  outboxMessages,
  receptionistProfiles,
  rlsContextStatement,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import type { BusinessContextSnapshot } from "@lobbystack/shared";

import { refreshBusinessSnapshot } from "./knowledge";
import { deleteReceptionistLocationInTransaction, loadReceptionistLocationInTransaction, saveReceptionistLocationInTransaction } from "./receptionistLocations";
import { archiveReceptionistInTransaction, createReceptionistInTransaction, makeDefaultReceptionistInTransaction, setReceptionistStatusInTransaction, updateReceptionistInTransaction } from "./receptionists";
import { createBusiness } from "./tenancy";

// Where receptionists are listings (brand.json's receptionistsAreListings, on
// for RealInfoBot): each needs its address, and the default listing starts
// with the articles for everyone and its own. Each function takes `listings`,
// which defaults to the brand, so both kinds run here. Pages that borrow no
// address are in publicProfiles.integration.test.ts.

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Receptionist listing integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });
const env = { MAX_RECEPTIONISTS_PER_BUSINESS: "50" };

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    // Each business gets a billing account, and its snapshot reads the plans.
    // The billing tests that change those tables hold this lock alone, so wait
    // for them first rather than meet them halfway (a deadlock with
    // billingStorage's migration test on PostgreSQL 16, 12-19). Shared, so
    // these tests still run beside each other.
    await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('lobbystack.billing_catalog'))`);
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

async function as(tx: DatabaseTransaction, role: "lobbystack_app" | "lobbystack_worker" | null) {
  await tx.execute(sql`reset role`);
  if (role) await tx.execute(sql.raw(`set local role ${role}`));
}

async function asOwner(tx: DatabaseTransaction, input: { userId: string; businessId: string }) {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: input.userId, businessId: input.businessId, actorType: "operator" }));
}

/** Runs a step that should fail in a savepoint, so the transaction goes on after it. */
async function refusal(tx: DatabaseTransaction, run: (inner: DatabaseTransaction) => Promise<unknown>): Promise<unknown> {
  return await tx.transaction(async (inner) => { await run(inner); }).then(() => null, (error: unknown) => error);
}

async function seedBusiness(tx: DatabaseTransaction, listings: boolean) {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const { businessId } = await createBusiness({ db: tx as unknown as Database }, { userId, name: "Sample Realty", timezone: "America/Vancouver", businessType: "real_estate", deploymentMode: "cloud", listings });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const [frontDesk] = await tx.select({ id: receptionistProfiles.id, knowledgeScope: receptionistProfiles.knowledgeScope }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  return { userId, businessId, frontDeskId: frontDesk!.id, frontDeskScope: frontDesk!.knowledgeScope };
}

async function scopeOf(tx: DatabaseTransaction, receptionistId: string) {
  await as(tx, null);
  const [row] = await tx.select({ knowledgeScope: receptionistProfiles.knowledgeScope }).from(receptionistProfiles).where(eq(receptionistProfiles.id, receptionistId));
  return row!.knowledgeScope;
}

const home = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: "Asking $1,299,000. Two bedrooms." };
const otherHome = { unitNumber: null, streetNumber: "22", streetName: "Other Road", city: "Burnaby", stateOrProvince: "BC", postalCode: null, countryCode: "CA", summary: null };

describe.skipIf(!client)("listings against PostgreSQL under RLS", () => {
  it("needs a listing's address to add it, keeps it from being removed, and lets everything else about a listing without one go on", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx, true);
      await asOwner(tx, { userId, businessId });
      expect(await refusal(tx, (inner) => createReceptionistInTransaction(inner, { businessId, actorUserId: userId, receptionist: { name: "22 Other Road" }, env, listings: true })))
        .toMatchObject({ status: 400, code: "location_listing_address", field: "streetName", message: "A listing needs its address: give its street, city or postal code." });
      const other = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "22 Other Road", location: otherHome }, env, listings: true });
      expect((await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: other.id }))?.streetName).toBe("Other Road");

      // The dialog's empty Location section, and the API's DELETE, can't take it away.
      expect(await refusal(tx, (inner) => updateReceptionistInTransaction(inner, { businessId, actorUserId: userId, receptionistId: other.id, patch: { location: null }, listings: true })))
        .toMatchObject({ status: 400, code: "location_listing_address" });
      expect(await refusal(tx, (inner) => deleteReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: other.id, listings: true })))
        .toMatchObject({ status: 409, code: "location_listing_address" });
      await asOwner(tx, { userId, businessId });
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: other.id })).not.toBeNull();

      // The first listing, from before, has none: it can still be renamed, made default and back, paused and archived.
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { name: "First listing" }, listings: true });
      await asOwner(tx, { userId, businessId });
      await makeDefaultReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: other.id, listings: true });
      await asOwner(tx, { userId, businessId });
      await setReceptionistStatusInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, status: "paused", env });
      await asOwner(tx, { userId, businessId });
      await archiveReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId });
    });
  });

  it("asks for a listing's address only on a listing the business has: any other id is a 404", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId } = await seedBusiness(tx, true);
      const elsewhere = await seedBusiness(tx, true);
      await asOwner(tx, { userId, businessId });
      const sold = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "22 Other Road", location: otherHome }, env, listings: true });
      await asOwner(tx, { userId, businessId });
      await archiveReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: sold.id });
      await asOwner(tx, { userId, businessId });
      for (const receptionistId of [randomUUID(), sold.id, elsewhere.frontDeskId]) {
        expect(await refusal(tx, (inner) => updateReceptionistInTransaction(inner, { businessId, actorUserId: userId, receptionistId, patch: { location: null }, listings: true })))
          .toMatchObject({ status: 404 });
      }
    });
  });

  it("leaves the rules as they were where receptionists aren't listings", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId, frontDeskScope } = await seedBusiness(tx, false);
      expect(frontDeskScope).toBe("all");
      await asOwner(tx, { userId, businessId });
      const desk = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Harbour desk" }, env, listings: false });
      await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: desk.id, patch: home });
      expect(await deleteReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: desk.id, listings: false })).toBe(true);
      await asOwner(tx, { userId, businessId });
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { location: null }, listings: false });
      // Make default gives the new default every article.
      await asOwner(tx, { userId, businessId });
      await makeDefaultReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: desk.id, listings: false });
      expect(await scopeOf(tx, desk.id)).toBe("all");
    });
  });

  it("starts the default listing with the articles for everyone and its own, and Make default keeps a listing's choice", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId, frontDeskScope } = await seedBusiness(tx, true);
      expect(frontDeskScope).toBe("audience");
      await asOwner(tx, { userId, businessId });
      const other = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "22 Other Road", location: otherHome }, env, listings: true });
      await asOwner(tx, { userId, businessId });
      await makeDefaultReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: other.id, listings: true });
      expect(await scopeOf(tx, other.id)).toBe("audience");
      expect(await scopeOf(tx, frontDeskId)).toBe("audience");
    });
  });

  it("keeps archived listings in the snapshot to name, newest first, and only where receptionists are listings", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId } = await seedBusiness(tx, true);
      await asOwner(tx, { userId, businessId });
      const first = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "100 Sample Street", location: home }, env, listings: true });
      await asOwner(tx, { userId, businessId });
      const second = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "22 Other Road", location: otherHome }, env, listings: true });
      for (const id of [first.id, second.id]) {
        await asOwner(tx, { userId, businessId });
        await archiveReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: id });
      }
      await as(tx, null);
      // Two archives in one transaction share now(): the later one is newer by its own clock here.
      await tx.update(receptionistProfiles).set({ archivedAt: new Date("2026-12-01T00:00:00Z") }).where(eq(receptionistProfiles.id, first.id));
      await tx.update(receptionistProfiles).set({ archivedAt: new Date("2026-12-02T00:00:00Z") }).where(eq(receptionistProfiles.id, second.id));
      const snapshot = async (listings: boolean) => {
        await as(tx, "lobbystack_worker");
        const version = await refreshBusinessSnapshot({ db: tx as unknown as Database }, { businessId, listings });
        await as(tx, null);
        const [row] = await tx.select({ snapshot: businessContextSnapshots.snapshot }).from(businessContextSnapshots).where(and(eq(businessContextSnapshots.businessId, businessId), eq(businessContextSnapshots.version, version)));
        return row!.snapshot as unknown as BusinessContextSnapshot;
      };
      expect((await snapshot(true)).archivedReceptionists).toEqual([
        { id: second.id, name: "22 Other Road", place: "22 Other Road, Burnaby" },
        { id: first.id, name: "100 Sample Street", place: "Unit 1504, 100 Sample Street, Vancouver" },
      ]);
      expect(await snapshot(false)).not.toHaveProperty("archivedReceptionists");
    });
  });
});

describe.skipIf(!client)("the listings snapshot refresh (migration 0180)", () => {
  it("queues a refresh, a quarter of an hour out, for each business with an archived receptionist or an article chosen for no receptionist that answers", async () => {
    await rollbackTest(async (tx) => {
      const migration = readFileSync(new URL("../../../db/migrations/0180_listings_snapshot_refresh.sql", import.meta.url), "utf8");
      // A listing archived before the deploy: the snapshot must name it.
      const archived = await seedBusiness(tx, true);
      await asOwner(tx, archived);
      const sold = await createReceptionistInTransaction(tx, { businessId: archived.businessId, actorUserId: archived.userId, receptionist: { name: "22 Other Road", location: otherHome }, env, listings: true });
      await asOwner(tx, archived);
      await archiveReceptionistInTransaction(tx, { businessId: archived.businessId, actorUserId: archived.userId, receptionistId: sold.id });
      await as(tx, null);
      // A text entry and a document chosen for nobody: the default reads them no more.
      const orphanEntry = await seedBusiness(tx, true);
      await tx.insert(knowledgeSnippets).values({ businessId: orphanEntry.businessId, title: "Open house", content: "Saturday, 2 to 4 pm.", audience: "chosen" });
      const orphanDocument = await seedBusiness(tx, true);
      await tx.insert(knowledgeDocuments).values({ businessId: orphanDocument.businessId, sourceType: "upload", title: "Spring sale.pdf", audience: "chosen" });
      // Chosen for a receptionist that answers, and an article for everyone: nothing changes.
      const settled = await seedBusiness(tx, true);
      const [entry] = await tx.insert(knowledgeSnippets).values({ businessId: settled.businessId, title: "Parking", content: "One stall.", audience: "chosen" }).returning({ id: knowledgeSnippets.id });
      await tx.insert(knowledgeSnippetReceptionists).values({ businessId: settled.businessId, snippetId: entry!.id, receptionistId: settled.frontDeskId });
      await tx.insert(knowledgeDocuments).values({ businessId: settled.businessId, sourceType: "upload", title: "Strata minutes.pdf" });

      const startedAt = (await tx.execute(sql`select now() as now`)).rows[0] as { now: Date | string };
      await tx.execute(sql.raw(migration));
      // A second run queues nothing new.
      await tx.execute(sql.raw(migration));
      const queued = async (businessId: string) => (await tx.select({ payload: outboxMessages.payload, availableAt: outboxMessages.availableAt }).from(outboxMessages)
        .where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.dedupeKey, `business:${businessId}:snapshot:listings-backfill`))));
      for (const { businessId } of [archived, orphanEntry, orphanDocument]) {
        const [row, ...others] = await queued(businessId);
        expect(others).toEqual([]);
        expect(row?.payload).toEqual({ businessId, reason: "listings_backfill" });
        // The release being replaced is gone by then, so its worker can't build the snapshot the old way.
        expect(row!.availableAt.getTime() - new Date(startedAt.now).getTime()).toBeGreaterThanOrEqual(15 * 60_000 - 1_000);
      }
      expect(await queued(settled.businessId)).toEqual([]);
    });
  });
});
