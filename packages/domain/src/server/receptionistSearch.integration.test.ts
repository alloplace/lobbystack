import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { businesses, businessPublicProfiles, createDatabaseClient, receptionistLocations, receptionistProfiles, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { findListedReceptionists, type ReceptionistSearch } from "./receptionistSearch";

// The receptionist's findReceptionists tool reads the business's other listed
// receptionists from the database when the prompt names only some of them
// (receptionistSearch.ts). Fixture rows are written as the migrator; each
// search runs as the worker role, as chats and calls do.

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Receptionist search integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

beforeEach(() => { vi.stubEnv("APP_BASE_URL", "https://app.example.com"); });
afterEach(() => { vi.unstubAllEnvs(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

type Place = { unitNumber?: string; streetNumber?: string; streetName?: string; city?: string; stateOrProvince?: string; postalCode?: string };
type Listing = { listPrice?: number; listPriceCurrency?: string; standardStatus?: string; bedroomsTotal?: number; bathroomsTotalInteger?: number; listingId?: string };
type Desk = { name: string; handle?: string; description?: string; order: number; status?: "active" | "paused"; listed?: boolean; archived?: boolean; place?: Place & Listing };

/** A business with a published page, its default receptionist renamed Main office, and the receptionists given. */
async function seed(tx: DatabaseTransaction, desks: Desk[], input: { published?: boolean } = {}) {
  await tx.execute(sql`reset role`);
  const businessId = randomUUID();
  const slug = `rs-${businessId}`;
  await tx.insert(businesses).values({ id: businessId, slug, name: "Sample Realty", timezone: "America/Vancouver", businessType: "test", telemetryEnabled: false });
  await tx.insert(businessPublicProfiles).values({ businessId, published: input.published ?? true });
  await tx.update(receptionistProfiles).set({ name: "Main office", description: "General questions" }).where(eq(receptionistProfiles.businessId, businessId));
  const [main] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(eq(receptionistProfiles.businessId, businessId));
  const ids = new Map<string, string>([["Main office", main!.id]]);
  for (const desk of desks) {
    const [row] = await tx.insert(receptionistProfiles).values({
      businessId,
      name: desk.name,
      description: desk.description ?? "",
      handle: desk.handle ?? desk.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      sortOrder: desk.order,
      isDefault: false,
      listed: desk.listed ?? true,
      status: desk.status ?? "active",
      ...(desk.archived ? { archivedAt: new Date() } : {}),
      greeting: "Hi",
      tone: "warm",
      bookingPolicy: "Book",
      transferMode: "on_request",
    }).returning({ id: receptionistProfiles.id });
    ids.set(desk.name, row!.id);
    if (desk.place) await tx.insert(receptionistLocations).values({ businessId, receptionistId: row!.id, countryCode: "CA", ...desk.place });
  }
  /** A search as a chat or call of this business runs it: the worker role. */
  const find = async (search: Omit<ReceptionistSearch, "businessId">) => {
    await tx.execute(sql.raw("set local role lobbystack_worker"));
    try {
      return await findListedReceptionists({ db: tx as unknown as Database }, { businessId, listings: true, ...search });
    } finally {
      await tx.execute(sql`reset role`);
    }
  };
  const names = async (search: Omit<ReceptionistSearch, "businessId">) => (await find(search)).receptionists.map((found) => found.name);
  return { businessId, slug, ids, find, names };
}

const HARBOUR: Desk = { name: "Harbour desk", handle: "harbour", order: 1, description: "The harbour condo", place: { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", listPrice: 1250000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 2, bathroomsTotalInteger: 2, listingId: "R0000001" } };
const KITSILANO: Desk = { name: "Kitsilano house", handle: "kitsilano", order: 2, place: { streetNumber: "22", streetName: "Other Road", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6K 1A1", listPrice: 2100000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 4, bathroomsTotalInteger: 3, listingId: "R0000002" } };
const SOLD: Desk = { name: "Sold loft", order: 3, place: { streetNumber: "5", streetName: "Old Lane", city: "Burnaby", stateOrProvince: "BC", postalCode: "V5H 0A1", listPrice: 700000, listPriceCurrency: "CAD", standardStatus: "closed", bedroomsTotal: 1, bathroomsTotalInteger: 1 } };
const UNSEEN: Desk[] = [
  { name: "Paused desk", order: 4, status: "paused", place: { city: "Vancouver" } },
  { name: "Hidden desk", order: 5, listed: false, place: { city: "Vancouver" } },
  { name: "Archived desk", order: 6, archived: true, place: { city: "Vancouver" } },
];

describe("finding a business's other receptionists", () => {
  it.skipIf(!testUrl)("finds each receptionist whose name, description, address or MLS® number holds every word, case ignored", async () => {
    await rollbackTest(async (tx) => {
      const { names } = await seed(tx, [HARBOUR, KITSILANO, SOLD]);
      expect(await names({ query: "sample STREET" })).toEqual(["Harbour desk"]);
      expect(await names({ query: "unit 1504," })).toEqual([]);
      expect(await names({ query: "#1504 harbour" })).toEqual(["Harbour desk"]);
      expect(await names({ query: "condo" })).toEqual(["Harbour desk"]);
      // A postal code matches with or without its space.
      expect(await names({ query: "v6c 0a1" })).toEqual(["Harbour desk"]);
      expect(await names({ query: "V6C0A1" })).toEqual(["Harbour desk"]);
      expect(await names({ query: "r0000002" })).toEqual(["Kitsilano house"]);
      expect(await names({ query: "Vancouver bc" })).toEqual(["Harbour desk", "Kitsilano house"]);
      expect(await names({ query: "general" })).toEqual(["Main office"]);
      // No single receptionist holds both words.
      expect(await names({ query: "harbour kitsilano" })).toEqual([]);
    });
  });

  it.skipIf(!testUrl)("finds nobody for a query without a word on other brands, where only words search", async () => {
    await rollbackTest(async (tx) => {
      const { names } = await seed(tx, [HARBOUR, KITSILANO]);
      expect(await names({ query: "?", listings: false })).toEqual([]);
      expect(await names({ query: " -- ", listings: false })).toEqual([]);
      expect(await names({ query: "harbour", listings: false })).toEqual(["Harbour desk"]);
    });
  });

  it.skipIf(!testUrl)("matches % and _ as themselves", async () => {
    await rollbackTest(async (tx) => {
      const { names } = await seed(tx, [
        { name: "A_B desk", order: 1, description: "Save 50%off" },
        { name: "AXB desk", order: 2, description: "Save 50 percent off" },
      ]);
      expect(await names({ query: "A_B" })).toEqual(["A_B desk"]);
      expect(await names({ query: "50%off" })).toEqual(["A_B desk"]);
    });
  });

  it.skipIf(!testUrl)("never lists the one answering, nor a paused, unlisted or archived receptionist", async () => {
    await rollbackTest(async (tx) => {
      const { names, ids } = await seed(tx, [HARBOUR, KITSILANO, ...UNSEEN]);
      expect(await names({ query: "vancouver" })).toEqual(["Harbour desk", "Kitsilano house"]);
      expect(await names({ query: "vancouver", answeringReceptionistId: ids.get("Harbour desk")! })).toEqual(["Kitsilano house"]);
      // The default receptionist is listed whatever its flags say, except while it answers.
      expect(await names({})).toEqual(["Main office", "Harbour desk", "Kitsilano house"]);
      expect(await names({ answeringReceptionistId: ids.get("Main office")! })).toEqual(["Harbour desk", "Kitsilano house"]);
    });
  });

  it.skipIf(!testUrl)("leaves sold and off-market listings out unless asked for, and keeps them on other brands", async () => {
    await rollbackTest(async (tx) => {
      const { names } = await seed(tx, [HARBOUR, SOLD, { name: "On hold", order: 4, place: { city: "Burnaby", standardStatus: "hold" } }, { name: "Withdrawn", order: 5, place: { city: "Burnaby", standardStatus: "withdrawn" } }, { name: "Expired", order: 6, place: { city: "Burnaby", standardStatus: "expired" } }, { name: "Cancelled", order: 7, place: { city: "Burnaby", standardStatus: "canceled" } }]);
      expect(await names({ query: "burnaby" })).toEqual(["On hold"]);
      expect(await names({ query: "burnaby", includeOffMarket: true })).toEqual(["Sold loft", "On hold", "Withdrawn", "Expired", "Cancelled"]);
      expect(await names({ query: "burnaby", listings: false })).toEqual(["Sold loft", "On hold", "Withdrawn", "Expired", "Cancelled"]);
    });
  });

  it.skipIf(!testUrl)("filters listings by the highest price and the fewest bedrooms and bathrooms, leaving out those without the detail", async () => {
    await rollbackTest(async (tx) => {
      const { names } = await seed(tx, [HARBOUR, KITSILANO, SOLD]);
      expect(await names({ maxPrice: 1300000 })).toEqual(["Harbour desk"]);
      expect(await names({ maxPrice: 1250000 })).toEqual(["Harbour desk"]);
      expect(await names({ minBedrooms: 3 })).toEqual(["Kitsilano house"]);
      expect(await names({ minBathrooms: 2, maxPrice: 3000000 })).toEqual(["Harbour desk", "Kitsilano house"]);
      expect(await names({ maxPrice: 800000, includeOffMarket: true })).toEqual(["Sold loft"]);
      expect(await names({ query: "vancouver", minBedrooms: 5 })).toEqual([]);
    });
  });

  it.skipIf(!testUrl)("gives five at most in the Receptionists page's order, and says when more match", async () => {
    await rollbackTest(async (tx) => {
      const wings = Array.from({ length: 6 }, (_, index): Desk => ({ name: `Wing ${6 - index}`, order: 10 - index, description: "A wing of the building" }));
      const { find, ids } = await seed(tx, wings);
      const six = await find({ query: "wing" });
      expect(six.receptionists.map((found) => found.name)).toEqual(["Wing 1", "Wing 2", "Wing 3", "Wing 4", "Wing 5"]);
      expect(six.more).toBe(true);
      // While one of them answers, the other five are all there is.
      const five = await find({ query: "wing", answeringReceptionistId: ids.get("Wing 3")! });
      expect(five.receptionists.map((found) => found.name)).toEqual(["Wing 1", "Wing 2", "Wing 4", "Wing 5", "Wing 6"]);
      expect(five.more).toBe(false);
    });
  });

  it.skipIf(!testUrl)("gives each one's page while the business page is published, where it is and its listing details", async () => {
    await rollbackTest(async (tx) => {
      const { find, slug } = await seed(tx, [HARBOUR]);
      expect((await find({})).receptionists).toEqual([
        { name: "Main office", description: "General questions", place: null, pageUrl: `https://app.example.com/profile/${slug}`, listing: null },
        {
          name: "Harbour desk",
          description: "The harbour condo",
          place: "Unit 1504, 100 Sample Street, Vancouver",
          pageUrl: `https://app.example.com/profile/${slug}/harbour`,
          listing: { listPrice: 1250000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 2, bathroomsTotalInteger: 2, listingId: "R0000001" },
        },
      ]);
      const hidden = await seed(tx, [HARBOUR], { published: false });
      expect((await hidden.find({})).receptionists.map((found) => found.pageUrl)).toEqual([null, null]);
    });
  });

  it.skipIf(!testUrl)("keeps to the business's own receptionists", async () => {
    await rollbackTest(async (tx) => {
      const mine = await seed(tx, [HARBOUR]);
      const theirs = await seed(tx, [{ ...HARBOUR, name: "Their sample desk" }]);
      expect(await mine.names({ query: "sample" })).toEqual(["Harbour desk"]);
      expect(await theirs.names({ query: "sample" })).toEqual(["Their sample desk"]);
      // Another business's receptionist named as the one answering changes nothing.
      expect(await mine.names({ query: "sample", answeringReceptionistId: theirs.ids.get("Their sample desk")! })).toEqual(["Harbour desk"]);
    });
  });
});
