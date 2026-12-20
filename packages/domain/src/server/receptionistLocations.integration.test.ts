import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  billingAccounts,
  businessContextSnapshots,
  businessPublicProfiles,
  createDatabaseClient,
  outboxMessages,
  receptionistLocations,
  receptionistProfiles,
  rlsContextStatement,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { locationAddressKey, type BusinessContextSnapshot } from "@lobbystack/shared";

import { snapshotForReceptionist } from "../snapshot";
import { refreshBusinessSnapshot } from "./knowledge";
import {
  businessPageAddressInTransaction,
  copySignUpAddressToFirstListingInTransaction,
  deleteReceptionistLocationInTransaction,
  loadReceptionistLocationInTransaction,
  loadReceptionistLocationsInTransaction,
  receptionistPlacesInTransaction,
  saveReceptionistLocationInTransaction,
} from "./receptionistLocations";
import { getBusinessPublicProfileSettings } from "./publicProfiles";
import { archiveReceptionistInTransaction, createReceptionistInTransaction, listReceptionistsInTransaction, updateReceptionistInTransaction } from "./receptionists";
import { createBusiness } from "./tenancy";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Receptionist location integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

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

/** Acts as the business's owner in the dashboard: the app role under the business's row level security. */
async function asOwner(tx: DatabaseTransaction, input: { userId: string; businessId: string }) {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: input.userId, businessId: input.businessId, actorType: "operator" }));
}

/** Runs a step that should fail in a savepoint, so the transaction goes on after it. */
async function refusal(tx: DatabaseTransaction, run: (inner: DatabaseTransaction) => Promise<unknown>): Promise<unknown> {
  return await tx.transaction(async (inner) => { await run(inner); }).then(() => null, (error: unknown) => error);
}

async function seedBusiness(tx: DatabaseTransaction, name = "Sample Realty") {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const { businessId } = await createBusiness({ db: tx as unknown as Database }, { userId, name, timezone: "America/Vancouver", businessType: "real_estate", deploymentMode: "cloud" });
  await as(tx, null);
  // Pro, so a test can add receptionists.
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const [frontDesk] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  return { userId, businessId, frontDeskId: frontDesk!.id };
}

const address = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "bc", postalCode: "v6c0a1", countryCode: "CA" };

async function auditRows(tx: DatabaseTransaction, businessId: string, eventType: string) {
  await as(tx, null);
  return await tx.select({ actorUserId: auditLogs.actorUserId, entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs)
    .where(and(eq(auditLogs.businessId, businessId), eq(auditLogs.eventType, eventType)));
}

async function snapshotRefreshes(tx: DatabaseTransaction, businessId: string) {
  await as(tx, null);
  return (await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "snapshot.refresh"))))
    .map((row) => (row.payload as { reason?: string }).reason);
}

/** The refreshes queued since `before` was read. The outbox gives rows no order: their ids are random and one
 * transaction gives them all the same time, so this takes away one of each earlier reason rather than slicing
 * (PostgreSQL 18 returned them in another order, 12-19). */
function refreshesSince(before: Array<string | undefined>, now: Array<string | undefined>): Array<string | undefined> {
  const left = [...now];
  for (const reason of before) {
    const index = left.indexOf(reason);
    if (index >= 0) left.splice(index, 1);
  }
  return left;
}

/** Runs a step as the worker, which refreshes snapshots. */
async function worker<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_worker");
  try { return await run({ db: tx as unknown as Database }); } finally { await as(tx, null); }
}

describe.skipIf(!testUrl)("receptionist locations against PostgreSQL under RLS", () => {
  it("saves a location in its stored spelling, then changes only the fields sent, and writes nothing for a save that changes nothing", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const first = await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: address });
      expect(first).toMatchObject({ created: true, location: { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: null } });
      expect([...first.fields].sort()).toEqual(["city", "countryCode", "postalCode", "stateOrProvince", "streetName", "streetNumber", "unitNumber"]);

      // A summary alone leaves the address as it was, as a feed or Zapier would send it.
      const second = await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: null, receptionistId: frontDeskId.toUpperCase(), patch: { summary: "For sale, asking $1,299,000." } });
      expect(second).toMatchObject({ created: false, fields: ["summary"], location: { streetName: "Sample Street", postalCode: "V6C 0A1", summary: "For sale, asking $1,299,000." } });

      // The same values again change nothing, and say so.
      const third = await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { ...address, summary: "For sale, asking $1,299,000." } });
      expect(third).toMatchObject({ created: false, fields: [] });
      expect(third.location.updatedAt).toEqual(second.location.updatedAt);

      // The test's one transaction gives both rows the same time, and the query
      // has no order, so compare them without one (PostgreSQL 18 swapped them, 12-19).
      const saves = await auditRows(tx, businessId, "receptionist.location_saved");
      expect(saves).toHaveLength(2);
      expect(saves).toEqual(expect.arrayContaining([
        { actorUserId: userId, entityId: frontDeskId, payload: { fields: ["city", "countryCode", "postalCode", "stateOrProvince", "streetName", "streetNumber", "unitNumber"], created: true } },
        { actorUserId: null, entityId: frontDeskId, payload: { fields: ["summary"], created: false } },
      ]));
      expect(await snapshotRefreshes(tx, businessId)).toEqual(expect.arrayContaining(["receptionist_location_saved"]));
      expect((await snapshotRefreshes(tx, businessId)).filter((reason) => reason === "receptionist_location_saved")).toHaveLength(2);

      // null clears a field; clearing the street clears what hangs on it, or the save is refused.
      await asOwner(tx, { userId, businessId });
      const unitAlone = await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { streetName: null } }));
      expect(unitAlone).toMatchObject({ status: 400, code: "location_street_parts" });
      const cityOnly = await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { unitNumber: null, streetNumber: null, streetName: null } });
      expect(cityOnly.location).toMatchObject({ unitNumber: null, streetNumber: null, streetName: null, city: "Vancouver", summary: "For sale, asking $1,299,000." });
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId })).toEqual(cityOnly.location);
    });
  });

  it("gives a first location the business page's country, and refuses one with no country to take", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const noCountry = await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { city: "Seattle" } }));
      expect(noCountry).toMatchObject({ status: 400, code: "location_country" });

      await as(tx, null);
      await tx.insert(businessPublicProfiles).values({ businessId, countryCode: "US" });
      await asOwner(tx, { userId, businessId });
      const saved = await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { city: "Seattle", stateOrProvince: "wa", postalCode: "98101 1234" } });
      expect(saved.location).toMatchObject({ city: "Seattle", stateOrProvince: "WA", postalCode: "98101-1234", countryCode: "US" });

      // Its country is its own from then on.
      await as(tx, null);
      await tx.update(businessPublicProfiles).set({ countryCode: "CA" }).where(eq(businessPublicProfiles.businessId, businessId));
      await asOwner(tx, { userId, businessId });
      expect((await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { summary: "Downtown office." } })).location.countryCode).toBe("US");
    });
  });

  it("tells the dashboard the business page's country, and whether a receptionist without a location gives its address", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      expect(await businessPageAddressInTransaction(tx, { businessId })).toEqual({ countryCode: null, published: false });

      await as(tx, null);
      await tx.insert(businessPublicProfiles).values({ businessId, countryCode: "CA", city: "Vancouver" });
      await asOwner(tx, { userId, businessId });
      // A private page's address is no one's to give.
      expect(await businessPageAddressInTransaction(tx, { businessId })).toEqual({ countryCode: "CA", published: false });

      await as(tx, null);
      await tx.update(businessPublicProfiles).set({ published: true }).where(eq(businessPublicProfiles.businessId, businessId));
      await asOwner(tx, { userId, businessId });
      expect(await businessPageAddressInTransaction(tx, { businessId })).toEqual({ countryCode: "CA", published: true });

      // A published page with only a country has no address to give.
      await as(tx, null);
      await tx.update(businessPublicProfiles).set({ city: null }).where(eq(businessPublicProfiles.businessId, businessId));
      await asOwner(tx, { userId, businessId });
      expect(await businessPageAddressInTransaction(tx, { businessId })).toEqual({ countryCode: "CA", published: false });
    });
  });

  it("refuses what the checks refuse, leaving the stored location, and the database holds the same shape", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: address });
      for (const [patch, code] of [
        [{ stateOrProvince: "British Columbia" }, "location_region"],
        [{ postalCode: "98101" }, "location_postal_code"],
        [{ countryCode: "UK" }, "location_country"],
        [{ summary: "两".repeat(1_001) }, "location_summary_tokens"],
      ] as const) {
        expect(await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch }))).toMatchObject({ status: 400, code });
      }
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId })).toMatchObject({ stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: null });

      // The table's own checks, for a writer that skips the code's.
      await as(tx, null);
      const insert = (values: Partial<typeof receptionistLocations.$inferInsert>) => refusal(tx, (inner) => inner.insert(receptionistLocations).values({ receptionistId: frontDeskId, businessId, countryCode: "CA", ...values })
        .onConflictDoUpdate({ target: receptionistLocations.receptionistId, set: { countryCode: "CA", ...values } }));
      for (const values of [{ city: null, streetName: null, postalCode: null }, { streetName: null, streetNumber: "100", city: "Vancouver" }, { city: "Vancouver", stateOrProvince: "bc" }, { city: " " }, { city: "Vancouver", summary: " " }, { city: "Vancouver", countryCode: "ca" }]) {
        expect(await insert(values)).toMatchObject({ cause: expect.objectContaining({ code: "23514" }) });
      }
    });
  });

  it("saves a listing's details as numbers with the address, clears a price with its currency, and the database holds their shape", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const details = { listPrice: 1_299_000, listPriceCurrency: "cad", standardStatus: "active", bedroomsTotal: 2, bathroomsTotalInteger: 2, livingArea: 1_150.5, livingAreaUnits: "square_feet", yearBuilt: 2015, listingId: "R1234567" } as const;
      const saved = await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { ...address, ...details } });
      expect(saved.location).toMatchObject({ ...details, listPriceCurrency: "CAD" });
      expect(typeof saved.location.listPrice).toBe("number");
      expect(typeof saved.location.livingArea).toBe("number");
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId })).toEqual(saved.location);

      // Clearing the price clears its currency; a price without one is refused, leaving the stored price.
      const cleared = await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { listPrice: null } });
      expect([...cleared.fields].sort()).toEqual(["listPrice", "listPriceCurrency"]);
      expect(cleared.location).toMatchObject({ listPrice: null, listPriceCurrency: null, bedroomsTotal: 2 });
      expect(await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { listPrice: 999_000 } }))).toMatchObject({ status: 400, code: "location_price_currency", field: "listPriceCurrency" });
      expect(await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { livingArea: 90, livingAreaUnits: null } }))).toMatchObject({ status: 400, code: "location_area_units", field: "livingAreaUnits" });
      // Details alone are no place: they need the address the row already requires.
      expect(await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { unitNumber: null, streetNumber: null, streetName: null, city: null, postalCode: null } }))).toMatchObject({ status: 400, code: "location_ungrounded" });

      // The table's own checks, for a writer that skips the code's.
      await as(tx, null);
      const insert = (values: Partial<typeof receptionistLocations.$inferInsert>) => refusal(tx, (inner) => inner.insert(receptionistLocations).values({ receptionistId: frontDeskId, businessId, countryCode: "CA", city: "Vancouver", ...values })
        .onConflictDoUpdate({ target: receptionistLocations.receptionistId, set: { countryCode: "CA", city: "Vancouver", listPrice: null, listPriceCurrency: null, livingArea: null, livingAreaUnits: null, ...values } }));
      for (const values of [
        { listPrice: 500_000 }, { listPriceCurrency: "CAD" }, { listPrice: 0, listPriceCurrency: "CAD" }, { listPrice: 500_000, listPriceCurrency: "cad" },
        { livingArea: 90 }, { livingAreaUnits: "square_feet" as const }, { livingArea: 90, livingAreaUnits: "acres" as never },
        { standardStatus: "sold" as never }, { bedroomsTotal: 100 }, { bathroomsTotalInteger: -1 }, { yearBuilt: 999 }, { listingId: " " },
      ]) {
        expect(await insert(values), JSON.stringify(values)).toMatchObject({ cause: expect.objectContaining({ code: "23514" }) });
      }
    });
  });

  // The policy's WITH CHECK, not only the domain's lookups, keeps the dashboard's role to its own business's rows.
  it("lets the dashboard's role write only its own business's locations, by row security's check", async () => {
    await rollbackTest(async (tx) => {
      const owner = await seedBusiness(tx);
      const other = await seedBusiness(tx, "Other Realty");
      const rowSecurity = expect.objectContaining({ cause: expect.objectContaining({ code: "42501" }) });
      await asOwner(tx, owner);
      const insert = async (values: { businessId: string; receptionistId: string }) => await refusal(tx, (inner) => inner.insert(receptionistLocations).values({ city: "Vancouver", countryCode: "CA", ...values }));
      expect(await insert({ businessId: owner.businessId, receptionistId: owner.frontDeskId })).toBeNull();
      // A row for another business, even its own receptionist, and moving its own row there.
      expect(await insert({ businessId: other.businessId, receptionistId: other.frontDeskId })).toEqual(rowSecurity);
      expect(await refusal(tx, (inner) => inner.update(receptionistLocations).set({ businessId: other.businessId, receptionistId: other.frontDeskId }).where(eq(receptionistLocations.receptionistId, owner.frontDeskId)))).toEqual(rowSecurity);
      // Another business's row is neither seen nor changed.
      await as(tx, null);
      await tx.insert(receptionistLocations).values({ businessId: other.businessId, receptionistId: other.frontDeskId, city: "Victoria", countryCode: "CA" });
      await asOwner(tx, owner);
      expect(await tx.update(receptionistLocations).set({ city: "Burnaby" }).where(eq(receptionistLocations.businessId, other.businessId)).returning()).toEqual([]);
      expect(await tx.delete(receptionistLocations).where(eq(receptionistLocations.businessId, other.businessId)).returning()).toEqual([]);
      await as(tx, null);
      expect((await tx.select({ city: receptionistLocations.city }).from(receptionistLocations).where(eq(receptionistLocations.businessId, other.businessId)))).toEqual([{ city: "Victoria" }]);
    });
  });

  it("removes a location, and refuses archived receptionists and other businesses' under row security", async () => {
    await rollbackTest(async (tx) => {
      const owner = await seedBusiness(tx);
      const other = await seedBusiness(tx, "Other Realty");
      const { userId, businessId, frontDeskId } = owner;
      await asOwner(tx, { userId: other.userId, businessId: other.businessId });
      await saveReceptionistLocationInTransaction(tx, { businessId: other.businessId, actorUserId: other.userId, receptionistId: other.frontDeskId, patch: { city: "Victoria", countryCode: "CA" } });

      await asOwner(tx, { userId, businessId });
      const showing = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "100 Sample Street", location: address } });
      expect(await loadReceptionistLocationsInTransaction(tx, { businessId })).toEqual(new Map([[showing.id, expect.objectContaining({ streetName: "Sample Street" })]]));

      // Another business's receptionist and location are out of reach, by id or in a list.
      expect(await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: other.frontDeskId, patch: { city: "Vancouver" } }))).toMatchObject({ status: 404, code: "receptionist_not_found" });
      expect(await refusal(tx, (inner) => deleteReceptionistLocationInTransaction(inner, { businessId: other.businessId, actorUserId: userId, receptionistId: other.frontDeskId }))).toMatchObject({ status: 404, code: "receptionist_not_found" });
      expect(await loadReceptionistLocationsInTransaction(tx, { businessId: other.businessId })).toEqual(new Map());
      expect(await tx.select({ receptionistId: receptionistLocations.receptionistId }).from(receptionistLocations)).toEqual([{ receptionistId: showing.id }]);
      expect(await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: "not-an-id", patch: { city: "Vancouver" } }))).toMatchObject({ status: 404 });

      expect(await deleteReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id })).toBe(true);
      expect(await deleteReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id })).toBe(false);
      expect(await auditRows(tx, businessId, "receptionist.location_removed")).toEqual([{ actorUserId: userId, entityId: showing.id, payload: {} }]);

      // An archived receptionist keeps its location, and changes after it's restored.
      await asOwner(tx, { userId, businessId });
      await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id, patch: address });
      await archiveReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id });
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: showing.id })).toMatchObject({ streetName: "Sample Street" });
      expect(await refusal(tx, (inner) => saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { summary: "Sold." } }))).toMatchObject({ status: 409, code: "receptionist_archived" });
      expect(await refusal(tx, (inner) => deleteReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId: showing.id }))).toMatchObject({ status: 409, code: "receptionist_archived" });
    });
  });

  it("puts each receptionist's location in the snapshot, and the business page's address only while the page is published", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      const showing = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "100 Sample Street", location: { ...address, summary: "For sale, asking $1,299,000.", listPrice: 1_299_000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 0 } } });
      await as(tx, null);
      await tx.insert(businessPublicProfiles).values({ businessId, published: false, addressLine1: "1 Head Office Way", city: "Vancouver", region: "BC", postalCode: "V6B 1A1", countryCode: "CA" });

      // Read by version: two refreshes in one transaction store the same generated_at.
      const snapshot = async () => {
        const version = await worker(tx, (context) => refreshBusinessSnapshot(context, { businessId }));
        const [row] = await tx.select({ snapshot: businessContextSnapshots.snapshot }).from(businessContextSnapshots).where(and(eq(businessContextSnapshots.businessId, businessId), eq(businessContextSnapshots.version, version)));
        return row!.snapshot as unknown as BusinessContextSnapshot;
      };
      const unpublished = await snapshot();
      expect(unpublished).not.toHaveProperty("businessAddress");
      expect(snapshotForReceptionist(unpublished, frontDeskId)).not.toHaveProperty("location");
      expect(snapshotForReceptionist(unpublished, showing.id).location).toEqual({
        address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" },
        summary: "For sale, asking $1,299,000.",
        listing: { listPrice: 1_299_000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 0 },
      });

      await tx.update(businessPublicProfiles).set({ published: true }).where(eq(businessPublicProfiles.businessId, businessId));
      const published = await snapshot();
      const front = snapshotForReceptionist(published, frontDeskId);
      expect(front.location).toEqual({ address: { line1: "1 Head Office Way", line2: null, city: "Vancouver", region: "BC", postalCode: "V6B 1A1", countryCode: "CA" }, fromBusiness: true });
      expect(front.otherReceptionists).toEqual([expect.objectContaining({ name: "100 Sample Street", place: "Unit 1504, 100 Sample Street, Vancouver" })]);
      expect(snapshotForReceptionist(published, showing.id).location?.summary).toBe("For sale, asking $1,299,000.");

      // Archived, it leaves the snapshot, and its id, like one nobody knows, gets the default's view and location.
      await asOwner(tx, { userId, businessId });
      await archiveReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id });
      const archived = await snapshot();
      expect(archived.receptionists?.map((receptionist) => receptionist.id)).toEqual([frontDeskId]);
      for (const id of [showing.id, randomUUID()]) {
        const view = snapshotForReceptionist(archived, id);
        expect(view.receptionist?.id).toBe(frontDeskId);
        expect(view.location).toEqual({ address: { line1: "1 Head Office Way", line2: null, city: "Vancouver", region: "BC", postalCode: "V6B 1A1", countryCode: "CA" }, fromBusiness: true });
      }
    });
  });

  it("lists, adds and changes receptionists with their locations, in one change each", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { city: "Vancouver", countryCode: "CA", summary: "Head office." } });
      // Copy settings from copies settings, never a location.
      const showing = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "22 Other Road", copyFromId: frontDeskId } });
      const listed = await listReceptionistsInTransaction(tx, { businessId });
      expect(listed.receptionists.map((row) => [row.name, row.location?.summary ?? null])).toEqual([["Front desk", "Head office."], ["22 Other Road", null]]);
      // Signs name a street, and the dialog compares street addresses: the front desk's location has none.
      expect(await receptionistPlacesInTransaction(tx, { businessId })).toEqual(new Map());

      // A location alone is a change, with one snapshot refresh; the same location again is none.
      const before = await snapshotRefreshes(tx, businessId);
      await asOwner(tx, { userId, businessId });
      const whole = { unitNumber: null, streetNumber: "22", streetName: "Other Road", city: "Vancouver", stateOrProvince: "BC", postalCode: null, countryCode: "CA", summary: "Open house Saturday." };
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { location: whole } });
      expect(refreshesSince(before, await snapshotRefreshes(tx, businessId))).toEqual(["receptionist_updated"]);
      await asOwner(tx, { userId, businessId });
      expect(await receptionistPlacesInTransaction(tx, { businessId })).toEqual(new Map([[showing.id, { street: "22 Other Road", addressKey: locationAddressKey(whole) }]]));
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { location: whole } });
      expect(refreshesSince(before, await snapshotRefreshes(tx, businessId))).toEqual(["receptionist_updated"]);
      expect(await auditRows(tx, businessId, "receptionist.updated")).toEqual([]);

      // A name and a location in one save; then none.
      await asOwner(tx, { userId, businessId });
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { name: "22 Other Road, upper", location: { ...whole, unitNumber: "2" } } });
      await asOwner(tx, { userId, businessId });
      expect((await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: showing.id }))?.unitNumber).toBe("2");
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { location: null } });
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: showing.id })).toBeNull();
      expect((await auditRows(tx, businessId, "receptionist.updated")).map((row) => row.payload)).toEqual([{ fields: ["name"] }]);
      expect(refreshesSince(before, await snapshotRefreshes(tx, businessId))).toEqual(["receptionist_updated", "receptionist_updated", "receptionist_updated"]);

      // An edit sends only the fields it changed, which merge into the stored ones: a summary changed elsewhere since stays, and the merged whole is checked and spelled.
      await asOwner(tx, { userId, businessId });
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { location: whole } });
      await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { summary: "Sold." } });
      await asOwner(tx, { userId, businessId });
      await updateReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { location: { postalCode: "v5k 1a1" } } });
      await asOwner(tx, { userId, businessId });
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: showing.id })).toMatchObject({ streetNumber: "22", streetName: "Other Road", postalCode: "V5K 1A1", summary: "Sold." });
      expect(await refusal(tx, (inner) => updateReceptionistInTransaction(inner, { businessId, actorUserId: userId, receptionistId: showing.id, patch: { location: { streetName: null } } })))
        .toMatchObject({ status: 400, code: "location_street_parts" });

      // A location the checks refuse undoes the whole add.
      await asOwner(tx, { userId, businessId });
      const refused = await refusal(tx, (inner) => createReceptionistInTransaction(inner, { businessId, actorUserId: userId, receptionist: { name: "Bad address", location: { streetNumber: "5", city: "Vancouver", countryCode: "CA" } } }));
      expect(refused).toMatchObject({ status: 400, code: "location_street_parts" });
      expect((await listReceptionistsInTransaction(tx, { businessId })).receptionists.map((row) => row.name)).not.toContain("Bad address");
    });
  });
});

describe.skipIf(!client)("the page settings and the default receptionist's location", () => {
  it("name the default receptionist's own location, which the business page shows in place of its address", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      expect((await getBusinessPublicProfileSettings(tx, { businessId })).pageLocation).toBeNull();
      // Another receptionist's location changes nothing on the business page.
      const harbour = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Harbour desk" } });
      await saveReceptionistLocationInTransaction(tx, { businessId, receptionistId: harbour.id, actorUserId: userId, patch: { ...address, streetName: "Harbour Road" } });
      expect((await getBusinessPublicProfileSettings(tx, { businessId })).pageLocation).toBeNull();
      await saveReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId, actorUserId: userId, patch: address });
      expect((await getBusinessPublicProfileSettings(tx, { businessId })).pageLocation).toEqual({ receptionistName: "Front desk", place: "100 Sample Street, Vancouver" });
    });
  });
});

describe.skipIf(!client)("the business address snapshot refresh (migration 0179)", () => {
  it("queues a refresh, a quarter of an hour out, for each business whose published address its newest snapshot doesn't carry yet", async () => {
    await rollbackTest(async (tx) => {
      const migration = readFileSync(new URL("../../../db/migrations/0179_business_address_snapshot_refresh.sql", import.meta.url), "utf8");
      const page = { published: true, addressLine1: "22 Other Road", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" };
      const snapshot = async (businessId: string, value: Record<string, unknown>) => {
        await tx.insert(businessContextSnapshots).values({ businessId, version: randomUUID(), snapshot: value });
      };
      // Built before businessAddress existed.
      const before = await seedBusiness(tx, "Sample Realty");
      await tx.insert(businessPublicProfiles).values({ businessId: before.businessId, ...page });
      await snapshot(before.businessId, { name: "Sample Realty" });
      // Already carries it, from a newer snapshot.
      const current = await seedBusiness(tx, "Maple Strata");
      await tx.insert(businessPublicProfiles).values({ businessId: current.businessId, ...page });
      await snapshot(current.businessId, { name: "Maple Strata", businessAddress: { line1: "22 Other Road", line2: null, city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" } });
      // A private page's address reaches no receptionist.
      const unpublished = await seedBusiness(tx, "Acme Plumbing");
      await tx.insert(businessPublicProfiles).values({ businessId: unpublished.businessId, ...page, published: false });
      await snapshot(unpublished.businessId, { name: "Acme Plumbing" });
      // A published page with only its country has no address to give.
      const countryOnly = await seedBusiness(tx, "Harbour Desk Co");
      await tx.insert(businessPublicProfiles).values({ businessId: countryOnly.businessId, published: true, countryCode: "CA" });
      await snapshot(countryOnly.businessId, { name: "Harbour Desk Co" });

      await as(tx, null);
      const startedAt = (await tx.execute(sql`select now() as now`)).rows[0] as { now: Date | string };
      await tx.execute(sql.raw(migration));
      // A second run queues nothing new.
      await tx.execute(sql.raw(migration));
      const queued = async (businessId: string) => (await tx.select({ payload: outboxMessages.payload, availableAt: outboxMessages.availableAt }).from(outboxMessages)
        .where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.dedupeKey, `business:${businessId}:snapshot:business-address-backfill`))));
      const [row, ...others] = await queued(before.businessId);
      expect(others).toEqual([]);
      expect(row?.payload).toEqual({ businessId: before.businessId, reason: "business_address_backfill" });
      // The release being replaced is gone by then, so its worker can't rebuild the snapshot without the address.
      expect(row!.availableAt.getTime() - new Date(startedAt.now).getTime()).toBeGreaterThanOrEqual(15 * 60_000 - 1_000);
      expect(await queued(current.businessId)).toEqual([]);
      expect(await queued(unpublished.businessId)).toEqual([]);
      expect(await queued(countryOnly.businessId)).toEqual([]);
    });
  });
});

describe.skipIf(!client)("the sign-up address copied into the first listing (fork PR #311)", () => {
  it("copies the street line, postal code and country into the default listing where receptionists are listings, while it has none", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: { line1: "1504-100 Sample Street", postalCode: "v6c0a1", countryCode: "CA" }, listings: true })).toBe(true);
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId })).toMatchObject({ unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: null, stateOrProvince: null, postalCode: "V6C 0A1", countryCode: "CA", summary: null });
      expect(await auditRows(tx, businessId, "receptionist.location_saved")).toEqual([{ actorUserId: userId, entityId: frontDeskId, payload: { created: true, fields: ["countryCode", "postalCode", "streetName", "streetNumber", "unitNumber"] } }]);
      expect(await snapshotRefreshes(tx, businessId)).toContain("receptionist_location_saved");

      // From then on each is edited on its own: the step saved again leaves the listing's location as it is.
      await asOwner(tx, { userId, businessId });
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: { line1: "22 Other Road", postalCode: null, countryCode: "CA" }, listings: true })).toBe(false);
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId })).toMatchObject({ streetName: "Sample Street", postalCode: "V6C 0A1" });
    });
  });

  it("replaces the copy of the step's previous address with the new one, but not a location changed since", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      const first = { line1: "1504-100 Sample Street", postalCode: "V6C 0A1", countryCode: "CA" };
      await asOwner(tx, { userId, businessId });
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: first, listings: true })).toBe(true);
      // The owner went back to the step and fixed the number: the copy follows.
      const fixed = { ...first, line1: "1504-110 Sample Street" };
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: fixed, previous: first, listings: true })).toBe(true);
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId })).toMatchObject({ unitNumber: "1504", streetNumber: "110", streetName: "Sample Street" });
      // Saving the same address again changes nothing.
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: fixed, previous: fixed, listings: true })).toBe(false);
      // A previous address that isn't what the listing holds means someone changed it: it stays.
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: { ...first, line1: "22 Other Road" }, previous: first, listings: true })).toBe(false);
      await saveReceptionistLocationInTransaction(tx, { businessId, actorUserId: userId, receptionistId: frontDeskId, patch: { summary: "Two bedrooms, a view of the water." } });
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: { ...first, line1: "22 Other Road" }, previous: fixed, listings: true })).toBe(false);
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId })).toMatchObject({ streetNumber: "110", streetName: "Sample Street", summary: "Two bedrooms, a view of the water." });
      // One transaction gives every row the same time, so compare the saves without an order.
      const saves = (await auditRows(tx, businessId, "receptionist.location_saved")).map((row) => (row.payload as { fields: string[] }).fields);
      expect(saves).toHaveLength(3);
      expect(saves).toEqual(expect.arrayContaining([
        ["countryCode", "postalCode", "streetName", "streetNumber", "unitNumber"],
        ["streetNumber"],
        ["summary"],
      ]));
    });
  });

  it("copies nothing where receptionists aren't listings, or when the step gave no place", async () => {
    await rollbackTest(async (tx) => {
      const { userId, businessId, frontDeskId } = await seedBusiness(tx);
      await asOwner(tx, { userId, businessId });
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: { line1: "100 Sample Street", postalCode: "V6C 0A1", countryCode: "CA" }, listings: false })).toBe(false);
      expect(await copySignUpAddressToFirstListingInTransaction(tx, { businessId, actorUserId: userId, address: { line1: null, postalCode: null, countryCode: "CA" }, listings: true })).toBe(false);
      expect(await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: frontDeskId })).toBeNull();
      expect(await auditRows(tx, businessId, "receptionist.location_saved")).toEqual([]);
    });
  });
});
