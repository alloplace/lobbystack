import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  billingAccounts,
  businessContextSnapshots,
  createDatabaseClient,
  outboxMessages,
  receptionistContextSnapshots,
  receptionistProfiles,
  rlsContextStatement,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import type { BusinessContextSnapshot } from "@lobbystack/shared";

import { snapshotForReceptionist } from "../snapshot";
import { refreshBusinessSnapshot } from "./knowledge";
import { storeReceptionistViews } from "./receptionistSnapshots";
import { archiveReceptionistInTransaction, createReceptionistInTransaction, setReceptionistStatusInTransaction } from "./receptionists";
import { getCachedReceptionistSnapshot } from "./snapshotCache";
import { createBusiness } from "./tenancy";

const logs = vi.hoisted(() => ({ logEvent: vi.fn() }));
vi.mock("@lobbystack/telemetry/node", async (importOriginal) => ({ ...(await importOriginal<typeof import("@lobbystack/telemetry/node")>()), logEvent: logs.logEvent }));

// Each refresh writes every active receptionist's view and the default's
// (receptionist_context_snapshots, migration 0183), and a chat or call reads
// only its own. These tests compare each view with the one
// snapshotForReceptionist cuts from the business's snapshot, which readers
// used before and still use for a snapshot without views.

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Receptionist snapshot integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });
beforeEach(() => { logs.logEvent.mockClear(); });
const env = { MAX_RECEPTIONISTS_PER_BUSINESS: "50" };

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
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
  const [frontDesk] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  return { userId, businessId, frontDeskId: frontDesk!.id, context: { db: tx as unknown as Database } };
}

const home = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: "Asking $1,299,000. Two bedrooms." };
const otherHome = { unitNumber: null, streetNumber: "22", streetName: "Other Road", city: "Burnaby", stateOrProvince: "BC", postalCode: null, countryCode: "CA", summary: null };

/**
 * Refreshes the business's snapshot as the worker and answers it. Refreshes
 * in one test transaction share a generated_at, so the older snapshot goes
 * first, as a newer one's would by then.
 */
async function refreshed(tx: DatabaseTransaction, businessId: string, listings: boolean): Promise<BusinessContextSnapshot> {
  await as(tx, null);
  await tx.delete(businessContextSnapshots).where(eq(businessContextSnapshots.businessId, businessId));
  await as(tx, "lobbystack_worker");
  const version = await refreshBusinessSnapshot({ db: tx as unknown as Database }, { businessId, listings });
  await as(tx, null);
  const [row] = await tx.select({ snapshot: businessContextSnapshots.snapshot }).from(businessContextSnapshots).where(and(eq(businessContextSnapshots.businessId, businessId), eq(businessContextSnapshots.version, version)));
  return row!.snapshot as unknown as BusinessContextSnapshot;
}

async function storedViews(tx: DatabaseTransaction, businessId: string) {
  await as(tx, null);
  return await tx.select().from(receptionistContextSnapshots).where(eq(receptionistContextSnapshots.businessId, businessId));
}

/** What a chat or call reads for the receptionist, as the worker with no cache. */
async function read(tx: DatabaseTransaction, businessId: string, input: { receptionistId?: string | null; cameFromReceptionistId?: string | null; listings: boolean }) {
  await as(tx, "lobbystack_worker");
  const view = await getCachedReceptionistSnapshot({ db: tx as unknown as Database }, { businessId, ...input });
  await as(tx, null);
  return view;
}

describe.skipIf(!client)("receptionist views against PostgreSQL under RLS", () => {
  it("writes the view of every active receptionist and the default's with each refresh, as snapshotForReceptionist cuts it, and drops a paused one's", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx, false);
      await asOwner(tx, { userId, businessId });
      const gastown = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store", location: home }, env, listings: false });
      await asOwner(tx, { userId, businessId });
      const kitsilano = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Kitsilano store" }, env, listings: false });
      await asOwner(tx, { userId, businessId });
      const catering = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Catering", listed: false }, env, listings: false });

      const first = await refreshed(tx, businessId, false);
      const [{ generatedAt }] = await tx.select({ generatedAt: businessContextSnapshots.generatedAt }).from(businessContextSnapshots).where(eq(businessContextSnapshots.businessId, businessId)) as [{ generatedAt: Date }];
      const views = await storedViews(tx, businessId);
      expect(views.map((row) => row.receptionistId).sort()).toEqual([frontDeskId, gastown.id, kitsilano.id, catering.id].sort());
      for (const row of views) {
        expect(row).toMatchObject({ version: first.version, isDefault: row.receptionistId === frontDeskId, generatedAt });
        expect(row.snapshot).toEqual(snapshotForReceptionist(first, row.receptionistId, { listings: false }));
      }
      // Where receptionists aren't listings, the default's view names no other.
      expect(views.find((row) => row.isDefault)?.snapshot).not.toHaveProperty("inactiveCandidates");

      await asOwner(tx, { userId, businessId });
      await setReceptionistStatusInTransaction(tx, { businessId, actorUserId: userId, receptionistId: kitsilano.id, status: "paused", env });
      const second = await refreshed(tx, businessId, false);
      const after = await storedViews(tx, businessId);
      expect(after.map((row) => row.receptionistId).sort()).toEqual([frontDeskId, gastown.id, catering.id].sort());
      expect(after.every((row) => row.version === second.version)).toBe(true);

      // Each reads its own view; the paused one, an unknown one and none read the default's.
      expect(await read(tx, businessId, { receptionistId: gastown.id, listings: false })).toEqual(snapshotForReceptionist(second, gastown.id, { listings: false }));
      for (const receptionistId of [kitsilano.id, randomUUID(), "not-a-receptionist", null]) {
        expect(await read(tx, businessId, { receptionistId, listings: false })).toEqual(snapshotForReceptionist(second, null, { listings: false }));
      }
    });
  });

  it("reads the stored view, not the business's snapshot, and the business's snapshot while its newest version has no views", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx, false);
      await asOwner(tx, { userId, businessId });
      const gastown = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store" }, env, listings: false });
      const snapshot = await refreshed(tx, businessId, false);
      // Marks the stored views, so a read shows where it came from.
      await tx.update(receptionistContextSnapshots).set({ snapshot: sql`jsonb_set(${receptionistContextSnapshots.snapshot}, '{greeting}', '"From the view"')` }).where(eq(receptionistContextSnapshots.businessId, businessId));
      expect((await read(tx, businessId, { receptionistId: gastown.id, listings: false }))?.greeting).toBe("From the view");
      expect(await read(tx, businessId, { receptionistId: null, listings: false })).toMatchObject({ greeting: "From the view", receptionist: { id: frontDeskId } });

      // Views of an older version, as when a newer refresh hasn't written its own yet, are never read.
      await tx.update(receptionistContextSnapshots).set({ version: "1" }).where(eq(receptionistContextSnapshots.businessId, businessId));
      expect(await read(tx, businessId, { receptionistId: gastown.id, listings: false })).toEqual(snapshotForReceptionist(snapshot, gastown.id, { listings: false }));
      // Nor any, as for a snapshot built before views.
      await tx.delete(receptionistContextSnapshots).where(eq(receptionistContextSnapshots.businessId, businessId));
      expect(await read(tx, businessId, { receptionistId: gastown.id, listings: false })).toEqual(snapshotForReceptionist(snapshot, gastown.id, { listings: false }));
      // A business without a snapshot has no view.
      await tx.delete(businessContextSnapshots).where(eq(businessContextSnapshots.businessId, businessId));
      expect(await read(tx, businessId, { receptionistId: gastown.id, listings: false })).toBeNull();
    });
  });

  it("names a paused or archived listing from the default's view, as the business's snapshot does", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx, true);
      await asOwner(tx, { userId, businessId });
      const condo = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Unit 1504", location: home }, env, listings: true });
      await asOwner(tx, { userId, businessId });
      const paused = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "22 Other Road", location: otherHome }, env, listings: true });
      await asOwner(tx, { userId, businessId });
      await setReceptionistStatusInTransaction(tx, { businessId, actorUserId: userId, receptionistId: paused.id, status: "paused", env });
      await asOwner(tx, { userId, businessId });
      const sold = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Sold listing", location: { ...otherHome, streetNumber: "24" } }, env, listings: true });
      await asOwner(tx, { userId, businessId });
      await archiveReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: sold.id });

      const snapshot = await refreshed(tx, businessId, true);
      const views = await storedViews(tx, businessId);
      expect(views.map((row) => row.receptionistId).sort()).toEqual([frontDeskId, condo.id].sort());
      expect(views.find((row) => row.isDefault)?.snapshot).toMatchObject({ listing: true, inactiveCandidates: [
        { id: paused.id, name: "22 Other Road", place: "22 Other Road, Burnaby" },
        { id: sold.id, name: "Sold listing", place: "24 Other Road, Burnaby" },
      ] });
      expect(views.find((row) => !row.isDefault)?.snapshot).not.toHaveProperty("inactiveCandidates");

      const cases: Array<{ receptionistId?: string | null; cameFromReceptionistId?: string | null }> = [
        { receptionistId: condo.id },
        { receptionistId: paused.id },
        { receptionistId: sold.id },
        { receptionistId: randomUUID() },
        { receptionistId: null },
        // The default answering for a sign of a listing gone since names it; an active listing answers for itself.
        { receptionistId: frontDeskId, cameFromReceptionistId: sold.id },
        { receptionistId: null, cameFromReceptionistId: paused.id },
        { receptionistId: condo.id, cameFromReceptionistId: paused.id },
        { receptionistId: paused.id, cameFromReceptionistId: sold.id },
      ];
      for (const input of cases) {
        const view = await read(tx, businessId, { ...input, listings: true });
        expect(view).toEqual(snapshotForReceptionist(snapshot, input.receptionistId, { cameFromReceptionistId: input.cameFromReceptionistId, listings: true }));
        expect(view).not.toHaveProperty("inactiveCandidates");
      }
      expect((await read(tx, businessId, { receptionistId: paused.id, listings: true }))?.inactiveListing).toEqual({ name: "22 Other Road", place: "22 Other Road, Burnaby" });
      // Views cut for listings answer nothing where receptionists aren't: the business's snapshot does.
      expect(await read(tx, businessId, { receptionistId: condo.id, listings: false })).toEqual(snapshotForReceptionist(snapshot, condo.id, { listings: false }));
    });
  });

  it("never lets an older refresh's views replace a newer one's, and writes none for a snapshot a newer one replaced", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId, context } = await seedBusiness(tx, false);
      await asOwner(tx, { userId, businessId });
      const gastown = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store" }, env, listings: false });
      const newer = await refreshed(tx, businessId, false);
      const [{ generatedAt }] = await tx.select({ generatedAt: businessContextSnapshots.generatedAt }).from(businessContextSnapshots).where(eq(businessContextSnapshots.businessId, businessId)) as [{ generatedAt: Date }];

      // A refresh that started a minute earlier and finished after it, with Gastown still the only other receptionist and an older greeting.
      const older = { ...newer, version: "1", greeting: "Older greeting", receptionists: newer.receptionists!.map((entry) => ({ ...entry, greeting: "Older greeting" })) };
      await tx.insert(businessContextSnapshots).values({ businessId, version: older.version, snapshot: older as unknown as Record<string, unknown>, generatedAt: new Date(generatedAt.getTime() - 60_000) });
      await as(tx, "lobbystack_worker");
      expect(await storeReceptionistViews(context, { businessId, snapshot: older, listings: false })).toBe(0);
      const kept = await storedViews(tx, businessId);
      expect(kept.map((row) => [row.receptionistId, row.version]).sort()).toEqual([[frontDeskId, newer.version], [gastown.id, newer.version]].sort());
      expect(kept.every((row) => (row.snapshot as { greeting?: string }).greeting !== "Older greeting")).toBe(true);

      // Its snapshot gone, as a newer refresh deletes the older rows, it writes nothing either.
      await tx.delete(businessContextSnapshots).where(and(eq(businessContextSnapshots.businessId, businessId), eq(businessContextSnapshots.version, older.version)));
      await as(tx, "lobbystack_worker");
      expect(await storeReceptionistViews(context, { businessId, snapshot: older, listings: false })).toBe(0);

      // A newer one replaces them all, and the views it no longer has go.
      const newest = { ...newer, version: "9999999999999", greeting: "Newest greeting", receptionists: newer.receptionists!.filter((entry) => entry.isDefault).map((entry) => ({ ...entry, greeting: "Newest greeting" })) };
      await tx.insert(businessContextSnapshots).values({ businessId, version: newest.version, snapshot: newest as unknown as Record<string, unknown>, generatedAt: new Date(generatedAt.getTime() + 60_000) });
      await as(tx, "lobbystack_worker");
      expect(await storeReceptionistViews(context, { businessId, snapshot: newest, listings: false })).toBe(1);
      expect((await storedViews(tx, businessId)).map((row) => [row.receptionistId, row.version, (row.snapshot as { greeting?: string }).greeting])).toEqual([[frontDeskId, newest.version, "Newest greeting"]]);
    });
  });

  it("logs a write that fails and keeps the refresh, whose readers cut the business's snapshot", async () => {
    await rollbackTest(async (tx) => {
      const { businessId, context } = await seedBusiness(tx, false);
      const snapshot = await refreshed(tx, businessId, false);
      // A view for a receptionist the business doesn't have breaks the write: the foreign key refuses it.
      const broken = { ...snapshot, receptionists: [...(snapshot.receptionists ?? []), { ...snapshot.receptionists![0]!, id: randomUUID(), isDefault: false }] };
      await as(tx, "lobbystack_worker");
      expect(await storeReceptionistViews(context, { businessId, snapshot: broken, listings: false })).toBe(0);
      expect(logs.logEvent).toHaveBeenCalledWith("warn", "snapshot.receptionist_views_failed", expect.objectContaining({ businessId, error: expect.anything() }));
      expect((await storedViews(tx, businessId)).every((row) => row.version === snapshot.version)).toBe(true);
    });
  });

  it("keeps each business's views to itself, and to its own receptionists", async () => {
    await rollbackTest(async (tx) => {
      const ours = await seedBusiness(tx, false);
      const theirs = await seedBusiness(tx, false);
      await refreshed(tx, ours.businessId, false);
      await refreshed(tx, theirs.businessId, false);

      // The worker answering one business's calls sees only that business's views, and can't write another's.
      await as(tx, "lobbystack_worker");
      await tx.execute(rlsContextStatement({ businessId: ours.businessId, actorType: "worker" }));
      expect((await tx.select({ businessId: receptionistContextSnapshots.businessId }).from(receptionistContextSnapshots)).map((row) => row.businessId)).toEqual([ours.businessId]);
      expect(await refusal(tx, (inner) => inner.insert(receptionistContextSnapshots).values({ businessId: theirs.businessId, receptionistId: theirs.frontDeskId, version: "1", snapshot: {}, generatedAt: new Date() }))).toBeInstanceOf(Error);
      expect(await tx.update(receptionistContextSnapshots).set({ version: "2" }).where(eq(receptionistContextSnapshots.businessId, theirs.businessId)).returning()).toEqual([]);
      // The owner's dashboard reads its own business's.
      await asOwner(tx, ours);
      expect((await tx.select({ businessId: receptionistContextSnapshots.businessId }).from(receptionistContextSnapshots)).map((row) => row.businessId)).toEqual([ours.businessId]);
      // No row can name another business's receptionist.
      await as(tx, null);
      expect(await refusal(tx, (inner) => inner.insert(receptionistContextSnapshots).values({ businessId: ours.businessId, receptionistId: theirs.frontDeskId, version: "3", snapshot: {}, generatedAt: new Date() }))).toMatchObject({ cause: expect.objectContaining({ constraint: "receptionist_context_snapshots_receptionist_fk" }) });
    });
  });
});

describe.skipIf(!client)("the receptionist views refresh (migration 0183)", () => {
  it("queues a refresh, a quarter of an hour out, for each business with more than one receptionist that isn't archived", async () => {
    await rollbackTest(async (tx) => {
      const migration = readFileSync(new URL("../../../db/migrations/0183_receptionist_context_snapshots.sql", import.meta.url), "utf8");
      const several = await seedBusiness(tx, false);
      await asOwner(tx, several);
      await createReceptionistInTransaction(tx, { businessId: several.businessId, actorUserId: several.userId, receptionist: { name: "Gastown store" }, env, listings: false });
      // Two, but one archived: its snapshot holds one receptionist.
      await as(tx, null);
      const one = await seedBusiness(tx, false);
      await asOwner(tx, one);
      const gone = await createReceptionistInTransaction(tx, { businessId: one.businessId, actorUserId: one.userId, receptionist: { name: "Old store" }, env, listings: false });
      await asOwner(tx, one);
      await archiveReceptionistInTransaction(tx, { businessId: one.businessId, actorUserId: one.userId, receptionistId: gone.id });
      await as(tx, null);

      const startedAt = (await tx.execute(sql`select now() as now`)).rows[0] as { now: Date | string };
      await tx.execute(sql.raw(migration));
      // A second run queues nothing new.
      await tx.execute(sql.raw(migration));
      const queued = async (businessId: string) => (await tx.select({ payload: outboxMessages.payload, availableAt: outboxMessages.availableAt }).from(outboxMessages)
        .where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.dedupeKey, `business:${businessId}:snapshot:receptionist-views-backfill`))));
      const [row, ...others] = await queued(several.businessId);
      expect(others).toEqual([]);
      expect(row?.payload).toEqual({ businessId: several.businessId, reason: "receptionist_views_backfill" });
      expect(row!.availableAt.getTime() - new Date(startedAt.now).getTime()).toBeGreaterThanOrEqual(15 * 60_000 - 1_000);
      expect(await queued(one.businessId)).toEqual([]);
    });
  });
});
