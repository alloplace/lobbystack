import { randomInt, randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  billingAccounts,
  conversations,
  createDatabaseClient,
  entryLinks,
  phoneNumbers,
  receptionistLocations,
  receptionistProfiles,
  rlsContextStatement,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { entryLinkCode } from "@lobbystack/shared";

import { archiveReceptionistInTransaction, createReceptionistInTransaction, setReceptionistStatusInTransaction } from "./receptionists";
import { receiveInboundSms } from "./sms";
import { textCodeInTransaction } from "./textCodes";
import { createBusiness } from "./tenancy";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Text code integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    // The fixtures add a billing account, which reads the billing plans: wait
    // out a billing storage test's DDL instead of deadlocking with it.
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

const phone = () => `+1604${Math.floor(Math.random() * 1e7).toString().padStart(7, "0")}`;
/** A sign's code, drawn as the dashboard draws one; codes are unique across businesses. */
const newCode = () => entryLinkCode((size) => randomInt(size));
/** A made-up MLS® number, unique to the test. */
const newListingId = () => `R${randomInt(10_000_000, 99_999_999)}`;

/**
 * A real estate team: its front desk, the default receptionist, which its
 * number names, and two listings, a condo and a house, each with a sign and an
 * MLS® number.
 */
async function seedListings(tx: DatabaseTransaction) {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name: "Harbour Homes", timezone: "America/Vancouver", businessType: "real_estate", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const [main] = await tx.select().from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  await asOwner(tx, { userId, businessId });
  const condo = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Sample Street condo", description: "Unit 1504" } });
  const house = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Other Road house", description: "Four bedrooms" } });
  await as(tx, null);
  const number = phone();
  await tx.insert(phoneNumbers).values({ businessId, e164: number, receptionistId: main!.id });
  const codes = { condo: newCode(), house: newCode() };
  await tx.insert(entryLinks).values([
    { businessId, receptionistId: condo.id, code: codes.condo, label: "Lawn sign" },
    { businessId, receptionistId: house.id, code: codes.house, label: "Lawn sign" },
  ]);
  const listingIds = { condo: newListingId(), house: newListingId() };
  await tx.insert(receptionistLocations).values([
    { businessId, receptionistId: condo.id, streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", countryCode: "CA", listingId: listingIds.condo },
    { businessId, receptionistId: house.id, streetName: "Other Road", city: "Vancouver", stateOrProvince: "BC", countryCode: "CA", listingId: listingIds.house },
  ]);
  return { context, userId, businessId, number, mainId: main!.id, condoId: condo.id, houseId: house.id, codes, listingIds };
}

type Listings = Awaited<ReturnType<typeof seedListings>>;

/** Reads the code the texts name as the reply job does: the worker role, under the business's row level security. */
async function named(tx: DatabaseTransaction, team: Listings, bodies: string[]) {
  await as(tx, "lobbystack_worker");
  await tx.execute(rlsContextStatement({ businessId: team.businessId, actorType: "worker" }));
  try {
    return await textCodeInTransaction(tx, { businessId: team.businessId, bodies });
  } finally {
    await as(tx, null);
  }
}

/** A text from a customer to the team's number, as the webhook saves it. */
async function text(tx: DatabaseTransaction, team: Listings, from: string, body: string) {
  await as(tx, "lobbystack_worker");
  try {
    return await receiveInboundSms(team.context, { businessId: team.businessId, providerMessageId: `SM${randomUUID()}`, from, to: team.number, body, payload: {} });
  } finally {
    await as(tx, null);
  }
}

/** The receptionist of each of the business's text conversations, by the customer's number. */
async function textReceptionists(tx: DatabaseTransaction, team: Listings) {
  const rows = await tx.execute<{ phone: string; receptionist_id: string; id: string }>(sql`
    select contact.phone, conversation.receptionist_id, conversation.id
    from public.conversations conversation join public.contacts contact on contact.id = conversation.contact_id
    where conversation.business_id = ${team.businessId}::uuid and conversation.channel = 'sms'`);
  return new Map(rows.rows.map((row) => [row.phone, { receptionistId: row.receptionist_id, conversationId: row.id }]));
}

describe.skipIf(!testUrl)("codes in texts, against PostgreSQL under RLS", () => {
  it("names the receptionist an active sign's code or an MLS® number names, in any letter case", async () => {
    await rollbackTest(async (tx) => {
      const team = await seedListings(tx);
      expect(await named(tx, team, [team.codes.condo.toUpperCase()])).toEqual({ receptionistId: team.condoId, code: team.codes.condo.toUpperCase(), kind: "sign" });
      expect(await named(tx, team, [`Is ${team.listingIds.house.toLowerCase()} still for sale?`])).toEqual({ receptionistId: team.houseId, code: team.listingIds.house, kind: "listing" });
      expect(await named(tx, team, ["Is it still for sale?"])).toBeNull();
    });
  });

  it("names nobody by a paused sign's code, an external link's, or another business's", async () => {
    await rollbackTest(async (tx) => {
      const team = await seedListings(tx);
      const other = await seedListings(tx);
      const paused = newCode();
      const external = newCode();
      await tx.insert(entryLinks).values([
        { businessId: team.businessId, receptionistId: team.condoId, code: paused, label: "Old sign", status: "paused" },
        { businessId: team.businessId, externalUrl: "https://example.com/open-house", code: external, label: "Open house" },
      ]);
      expect(await named(tx, team, [paused])).toBeNull();
      expect(await named(tx, team, [external])).toBeNull();
      expect(await named(tx, team, [other.codes.condo, `Price of ${other.listingIds.house}?`])).toBeNull();
    });
  });

  it("reads the newest text first, and the first code in it", async () => {
    await rollbackTest(async (tx) => {
      const team = await seedListings(tx);
      expect(await named(tx, team, ["What's the price?", team.codes.house])).toMatchObject({ receptionistId: team.houseId });
      expect(await named(tx, team, [`${team.listingIds.condo} or ${team.codes.house}?`])).toMatchObject({ receptionistId: team.condoId, kind: "listing" });
      expect(await named(tx, team, [team.codes.house, team.listingIds.condo])).toMatchObject({ receptionistId: team.houseId, kind: "sign" });
    });
  });

  it("gives an MLS® number to a listing that isn't archived before one that is, and to an archived one alone", async () => {
    await rollbackTest(async (tx) => {
      const team = await seedListings(tx);
      // The house sold and was listed again as a new receptionist under the same number.
      await asOwner(tx, { userId: team.userId, businessId: team.businessId });
      await archiveReceptionistInTransaction(tx, { businessId: team.businessId, actorUserId: team.userId, receptionistId: team.houseId });
      const relisted = await createReceptionistInTransaction(tx, { businessId: team.businessId, actorUserId: team.userId, receptionist: { name: "Other Road house again", description: "Back on the market" } });
      await as(tx, null);
      expect(await named(tx, team, [team.listingIds.house])).toMatchObject({ receptionistId: team.houseId });
      await tx.insert(receptionistLocations).values({ businessId: team.businessId, receptionistId: relisted.id, streetName: "Other Road", city: "Vancouver", stateOrProvince: "BC", countryCode: "CA", listingId: team.listingIds.house });
      expect(await named(tx, team, [team.listingIds.house])).toMatchObject({ receptionistId: relisted.id });
    });
  });

  it("starts a text conversation with the receptionist a code names, and moves an open one to it", async () => {
    await rollbackTest(async (tx) => {
      const team = await seedListings(tx);
      const first = phone();
      await text(tx, team, first, "Hi, do you have anything near the park?");
      const before = (await textReceptionists(tx, team)).get(first);
      expect(before?.receptionistId).toBe(team.mainId);
      await text(tx, team, first, `${team.codes.condo.toUpperCase()} is this one still available?`);
      expect((await textReceptionists(tx, team)).get(first)).toEqual({ receptionistId: team.condoId, conversationId: before?.conversationId });
      // A later text without a code keeps it with the condo; another code moves it again.
      await text(tx, team, first, "What's the strata fee?");
      expect((await textReceptionists(tx, team)).get(first)?.receptionistId).toBe(team.condoId);
      await text(tx, team, first, team.listingIds.house);
      expect((await textReceptionists(tx, team)).get(first)).toEqual({ receptionistId: team.houseId, conversationId: before?.conversationId });
      const second = phone();
      await text(tx, team, second, team.codes.condo);
      expect((await textReceptionists(tx, team)).get(second)?.receptionistId).toBe(team.condoId);
    });
  });

  it("gives the code of a paused or archived listing to the default receptionist, which answers for it", async () => {
    await rollbackTest(async (tx) => {
      const team = await seedListings(tx);
      const texter = phone();
      await text(tx, team, texter, team.codes.house);
      expect((await textReceptionists(tx, team)).get(texter)?.receptionistId).toBe(team.houseId);
      await asOwner(tx, { userId: team.userId, businessId: team.businessId });
      await setReceptionistStatusInTransaction(tx, { businessId: team.businessId, actorUserId: team.userId, receptionistId: team.condoId, status: "paused" });
      await archiveReceptionistInTransaction(tx, { businessId: team.businessId, actorUserId: team.userId, receptionistId: team.houseId });
      await as(tx, null);
      await text(tx, team, texter, team.codes.condo);
      expect((await textReceptionists(tx, team)).get(texter)?.receptionistId).toBe(team.mainId);
      const another = phone();
      await text(tx, team, another, `About ${team.listingIds.house}`);
      expect((await textReceptionists(tx, team)).get(another)?.receptionistId).toBe(team.mainId);
      const rows = await tx.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.businessId, team.businessId), eq(conversations.channel, "sms")));
      expect(rows).toHaveLength(2);
    });
  });
});
