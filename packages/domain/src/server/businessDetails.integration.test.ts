import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { businessMemberships, businessPublicProfiles, businesses, createDatabaseClient, outboxMessages, receptionistLocations, receptionistProfiles, users, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";
import type { PublicProfileSettings } from "@lobbystack/shared";

import { getBusinessDetails } from "./businessDetails";
import { savePublicProfileInTransaction } from "./publicProfiles";
import { loadReceptionistLocationInTransaction, saveReceptionistLocationInTransaction } from "./receptionistLocations";
import { createBusiness, updateBusiness } from "./tenancy";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Business details integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  try {
    await client!.db.transaction(async (tx) => {
      // Each business gets a billing account, and its snapshot reads the plans.
      // The billing tests that change those tables hold this lock alone, so wait
      // for them first rather than meet them halfway (a deadlock with
      // billingStorage's migration test on PostgreSQL 16, 12-19). Shared, so
      // these tests still run beside each other.
      await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('lobbystack.billing_catalog'))`);
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

async function addUser(tx: DatabaseTransaction): Promise<string> {
  const id = randomUUID();
  await tx.insert(users).values({ id, email: `${id}@example.invalid`, normalizedEmail: `${id}@example.invalid` });
  return id;
}

const address = { line1: "418 Larkspur Street", postalCode: "V5T 1A1", countryCode: "CA" };

/** Runs a step as the dashboard's database role, then as the migrator again, which reads every row. */
async function asApp<T>(tx: DatabaseTransaction, run: (db: Database) => Promise<T>): Promise<T> {
  await tx.execute(sql`set local role lobbystack_app`);
  try {
    return await run(tx as unknown as Database);
  } finally {
    await tx.execute(sql`reset role`);
  }
}

async function savedRows(tx: DatabaseTransaction, businessId: string) {
  const [business] = await tx.select({ ownerName: businesses.ownerName }).from(businesses).where(eq(businesses.id, businessId));
  const pages = await tx.select().from(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, businessId));
  return { ownerName: business?.ownerName, pages };
}

describe.skipIf(!client)("the first onboarding step's details", () => {
  it("saves the owner's name on the business and the address on its unpublished page when the business is made", async () => {
    await rollbackTest(async (tx) => {
      const userId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId, name: "Northside Plumbing", timezone: "America/Vancouver", businessType: "service_company", details: { ownerName: "Jordan Lee", address } }));
      const { ownerName, pages } = await savedRows(tx, businessId);
      expect(ownerName).toBe("Jordan Lee");
      expect(pages).toEqual([expect.objectContaining({ published: false, publishedAt: null, settingsSaved: false, addressLine1: "418 Larkspur Street", addressLine2: null, city: null, region: null, postalCode: "V5T 1A1", countryCode: "CA" })]);
      expect(await asApp(tx, (db) => getBusinessDetails(db, { userId, businessId }))).toEqual({ ownerName: "Jordan Lee", address });
    });
  });

  it("makes no page and keeps no name for a business made without them, as every other caller makes one", async () => {
    await rollbackTest(async (tx) => {
      const userId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId, name: "Northside Plumbing", timezone: "UTC", businessType: "service_company" }));
      expect(await savedRows(tx, businessId)).toEqual({ ownerName: null, pages: [] });
      expect(await asApp(tx, (db) => getBusinessDetails(db, { userId, businessId }))).toEqual({ ownerName: null, address: { line1: null, postalCode: null, countryCode: null } });
    });
  });

  it("changes them with the name when the step is shown again, for an owner or admin only", async () => {
    await rollbackTest(async (tx) => {
      const ownerId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId: ownerId, name: "Northside Plumbing", timezone: "UTC", businessType: "service_company" }));
      const [adminId, viewerId] = [await addUser(tx), await addUser(tx)];
      await tx.insert(businessMemberships).values([{ businessId, userId: adminId, role: "business_admin" }, { businessId, userId: viewerId, role: "viewer" }]);

      await asApp(tx, (db) => updateBusiness({ db }, { userId: adminId, businessId, name: "Northside Plumbing Ltd.", details: { ownerName: "Jordan Lee", address } }));
      expect(await savedRows(tx, businessId)).toMatchObject({ ownerName: "Jordan Lee", pages: [{ settingsSaved: false, addressLine1: "418 Larkspur Street" }] });
      // Details alone are a change too, and a cleared field is cleared.
      await asApp(tx, (db) => updateBusiness({ db }, { userId: ownerId, businessId, details: { ownerName: null, address: { line1: null, postalCode: "V6B 1A1", countryCode: "CA" } } }));
      expect(await savedRows(tx, businessId)).toMatchObject({ ownerName: null, pages: [{ addressLine1: null, postalCode: "V6B 1A1", countryCode: "CA" }] });
      const [business] = await tx.select({ name: businesses.name }).from(businesses).where(eq(businesses.id, businessId));
      expect(business?.name).toBe("Northside Plumbing Ltd.");

      await expect(asApp(tx, (db) => updateBusiness({ db }, { userId: viewerId, businessId, details: { ownerName: "Someone Else" } }))).rejects.toMatchObject({ status: 403 });
      expect((await savedRows(tx, businessId)).ownerName).toBeNull();
      // A member who can't change them still sees them; someone outside can't.
      expect(await asApp(tx, (db) => getBusinessDetails(db, { userId: viewerId, businessId }))).toMatchObject({ address: { postalCode: "V6B 1A1" } });
      const outsiderId = await addUser(tx);
      await expect(asApp(tx, (db) => getBusinessDetails(db, { userId: outsiderId, businessId }))).rejects.toMatchObject({ status: 403 });
    });
  });

  it("holds an owner's name of 1 to 120 characters in the database", async () => {
    await rollbackTest(async (tx) => {
      const userId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId, name: "Northside Plumbing", timezone: "UTC", businessType: "service_company" }));
      for (const ownerName of ["", "a".repeat(121)]) {
        await expect(tx.transaction(async (inner) => {
          await inner.update(businesses).set({ ownerName }).where(eq(businesses.id, businessId));
        })).rejects.toMatchObject({ cause: { code: "23514", constraint: "businesses_owner_name_length" } });
      }
      await tx.update(businesses).set({ ownerName: "a".repeat(120) }).where(eq(businesses.id, businessId));
      expect((await savedRows(tx, businessId)).ownerName).toHaveLength(120);
    });
  });
});

describe.skipIf(!client)("the first step's address as the first listing's (receptionists are listings)", () => {
  /** The business's default receptionist, its first listing at sign-up. */
  async function firstListing(tx: DatabaseTransaction, businessId: string): Promise<string> {
    const [row] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
    return row!.id;
  }
  const listingOf = async (tx: DatabaseTransaction, businessId: string) => await loadReceptionistLocationInTransaction(tx, { businessId, receptionistId: await firstListing(tx, businessId) });
  const blankListing = { unitNumber: null, streetNumber: null, streetName: null, city: null, stateOrProvince: null, postalCode: null, countryCode: "CA", summary: null, listPrice: null, standardStatus: null, bedroomsTotal: null, listingId: null };

  it("makes the address the first listing's own location when the business is made, and leaves the page unpublished", async () => {
    await rollbackTest(async (tx) => {
      const userId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId, name: "Sample Street Condo", timezone: "America/Vancouver", businessType: "service_company", listings: true, details: { ownerName: "Jordan Lee", address: { line1: "1504-100 Sample Street", postalCode: "v6c0a1", countryCode: "CA" } } }));
      expect(await listingOf(tx, businessId)).toMatchObject({ ...blankListing, unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", postalCode: "V6C 0A1" });
      // The page keeps the address as it was typed; the listing's is in its own fields' form.
      expect((await savedRows(tx, businessId)).pages).toEqual([expect.objectContaining({ published: false, settingsSaved: false, addressLine1: "1504-100 Sample Street", postalCode: "v6c0a1", countryCode: "CA" })]);
    });
  });

  it("follows a fix made on the step while the listing still holds the step's copy, and keeps a location someone changed since", async () => {
    await rollbackTest(async (tx) => {
      const userId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId, name: "Sample Street Condo", timezone: "America/Vancouver", businessType: "service_company", listings: true, details: { address: { line1: "1504-100 Sample Street", postalCode: "V6C 0A1", countryCode: "CA" } } }));
      // Back on the step, the owner fixes the street number: the listing's copy is fixed with it.
      await asApp(tx, (db) => updateBusiness({ db }, { userId, businessId, listings: true, details: { address: { line1: "1504-110 Sample Street", postalCode: "V6C 0A1", countryCode: "CA" } } }));
      expect(await listingOf(tx, businessId)).toMatchObject({ unitNumber: "1504", streetNumber: "110", streetName: "Sample Street", postalCode: "V6C 0A1", city: null });

      // Once someone changes the listing's location, the step leaves it alone.
      const receptionistId = await firstListing(tx, businessId);
      await asApp(tx, (db) => withBusinessTransaction(db, { userId, businessId, actorType: "operator" }, async (inner) => await saveReceptionistLocationInTransaction(inner, { businessId, actorUserId: userId, receptionistId, patch: { city: "Vancouver" } })));
      await asApp(tx, (db) => updateBusiness({ db }, { userId, businessId, listings: true, details: { address: { line1: "22 Other Road", postalCode: "V5T 1A1", countryCode: "CA" } } }));
      expect(await listingOf(tx, businessId)).toMatchObject({ streetNumber: "110", streetName: "Sample Street", city: "Vancouver", postalCode: "V6C 0A1" });
      expect((await savedRows(tx, businessId)).pages).toEqual([expect.objectContaining({ addressLine1: "22 Other Road", postalCode: "V5T 1A1" })]);
    });
  });

  it("gives the listing the address the step adds later, and keeps it when the step's address is cleared", async () => {
    await rollbackTest(async (tx) => {
      const userId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId, name: "Sample Street Condo", timezone: "America/Vancouver", businessType: "service_company", listings: true, details: { ownerName: "Jordan Lee", address: { line1: null, postalCode: null, countryCode: "CA" } } }));
      expect(await listingOf(tx, businessId)).toBeNull();
      await asApp(tx, (db) => updateBusiness({ db }, { userId, businessId, listings: true, details: { address: { line1: "100 Sample Street", postalCode: null, countryCode: "CA" } } }));
      expect(await listingOf(tx, businessId)).toMatchObject({ streetNumber: "100", streetName: "Sample Street", postalCode: null });
      // A listing keeps its address: clearing the step's clears only the page's.
      await asApp(tx, (db) => updateBusiness({ db }, { userId, businessId, listings: true, details: { address: { line1: null, postalCode: null, countryCode: "CA" } } }));
      expect(await listingOf(tx, businessId)).toMatchObject({ streetNumber: "100", streetName: "Sample Street" });
      expect((await savedRows(tx, businessId)).pages).toEqual([expect.objectContaining({ addressLine1: null, postalCode: null, countryCode: "CA" })]);
    });
  });

  it("keeps the address to the page where receptionists aren't listings", async () => {
    await rollbackTest(async (tx) => {
      const userId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId, name: "Northside Plumbing", timezone: "America/Vancouver", businessType: "service_company", listings: false, details: { address } }));
      await asApp(tx, (db) => updateBusiness({ db }, { userId, businessId, listings: false, details: { address: { ...address, line1: "500 Main Street" } } }));
      expect(await tx.select().from(receptionistLocations).where(eq(receptionistLocations.businessId, businessId))).toEqual([]);
      expect((await savedRows(tx, businessId)).pages).toEqual([expect.objectContaining({ addressLine1: "500 Main Street" })]);
    });
  });
});

describe.skipIf(!client)("the first step's address on a published page", () => {
  const refreshes = async (tx: DatabaseTransaction, businessId: string) => (await tx.select({ payload: outboxMessages.payload }).from(outboxMessages)
    .where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "snapshot.refresh"))))
    .map((row) => (row.payload as { reason?: string }).reason)
    .filter((reason) => reason === "public_profile_address_changed");
  const settings = (overrides: Partial<PublicProfileSettings> = {}): PublicProfileSettings => ({
    published: true, category: null, description: null, address: { line1: "418 Larkspur Street", line2: null, city: "Vancouver", region: "BC", postalCode: "V5T 1A1", countryCode: "CA" },
    publicEmail: null, showPhone: true, showHours: true, showServices: true, showMap: true, widgetKeyId: null, widgetMode: "chat", ...overrides,
  });

  it("refreshes the snapshot when the step changes a published page's address, which receptionists without their own give", async () => {
    await rollbackTest(async (tx) => {
      const userId = await addUser(tx);
      const { businessId } = await asApp(tx, (db) => createBusiness({ db }, { userId, name: "Northside Plumbing", timezone: "America/Vancouver", businessType: "service_company", listings: false, details: { address } }));
      // Unpublished, the page's address reaches no receptionist, so nothing is refreshed for it.
      await asApp(tx, (db) => updateBusiness({ db }, { userId, businessId, listings: false, details: { address: { ...address, postalCode: "V6B 1A1" } } }));
      expect(await refreshes(tx, businessId)).toEqual([]);

      await asApp(tx, (db) => withBusinessTransaction(db, { userId, businessId, actorType: "operator" }, async (inner) => await savePublicProfileInTransaction(inner, { businessId, settings: settings(), audit: { actorUserId: userId } })));
      await asApp(tx, (db) => updateBusiness({ db }, { userId, businessId, listings: false, details: { address: { line1: "500 Main Street", postalCode: "V5T 1A1", countryCode: "CA" } } }));
      expect(await refreshes(tx, businessId)).toEqual(["public_profile_address_changed"]);
      // The same address again changes nothing, so nothing more is queued.
      await asApp(tx, (db) => updateBusiness({ db }, { userId, businessId, listings: false, details: { address: { line1: "500 Main Street", postalCode: "V5T 1A1", countryCode: "CA" } } }));
      expect(await refreshes(tx, businessId)).toEqual(["public_profile_address_changed"]);
      expect((await savedRows(tx, businessId)).pages).toEqual([expect.objectContaining({ published: true, settingsSaved: true, addressLine1: "500 Main Street", city: "Vancouver", region: "BC" })]);
    });
  });
});
