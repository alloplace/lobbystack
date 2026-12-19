import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { businessMemberships, businessPublicProfiles, businesses, createDatabaseClient, users, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { getBusinessDetails } from "./businessDetails";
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
