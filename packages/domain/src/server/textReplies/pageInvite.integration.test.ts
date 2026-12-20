import { randomInt, randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  billingAccounts,
  createDatabaseClient,
  entryLinks,
  phoneNumbers,
  receptionistLocations,
  receptionistProfiles,
  rlsContextStatement,
  textReplyReceptionists,
  textReplySettings,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { entryLinkCode } from "@lobbystack/shared";

import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { pageTextInviteInTransaction } from "./pageInvite";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Page text invite integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });
afterEach(() => { vi.unstubAllEnvs(); });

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

/** A number with a real exchange, which starts with 2 to 9, so it reads as a Canadian local number. */
const vancouver = () => `+1604${randomInt(2_000_000, 10_000_000)}`;
const newYork = () => `+1212${randomInt(2_000_000, 10_000_000)}`;
/** A sign's code, drawn as the dashboard draws one; codes are unique across businesses. */
const newCode = () => entryLinkCode((size) => randomInt(size));
/** A made-up MLS® number, unique to the test. */
const newListingId = () => `R${randomInt(10_000_000, 99_999_999)}`;

/**
 * A real estate team that answers texts: its front desk, the default
 * receptionist, which its Vancouver number names, a condo with an MLS® number
 * and a sign, and a house with only a sign.
 */
async function seedTeam(tx: DatabaseTransaction) {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name: "Harbour Homes", timezone: "America/Vancouver", businessType: "real_estate", deploymentMode: "cloud" });
  await as(tx, null);
  // Pro, which has room for the listings.
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId, businessId, actorType: "operator" }));
  const condo = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Sample Street condo", description: "Unit 1504" } });
  const house = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Other Road house", description: "Four bedrooms" } });
  await as(tx, null);
  const [main] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  const number = vancouver();
  await tx.insert(phoneNumbers).values({ businessId, e164: number, receptionistId: main!.id, createdAt: new Date(Date.now() - 60_000) });
  const codes = { condo: newCode(), house: newCode() };
  await tx.insert(entryLinks).values([
    { businessId, receptionistId: condo.id, code: codes.condo, label: "Lawn sign" },
    { businessId, receptionistId: house.id, code: codes.house, label: "Lawn sign" },
  ]);
  const listingId = newListingId();
  await tx.insert(receptionistLocations).values({ businessId, receptionistId: condo.id, streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", countryCode: "CA", listingId });
  await tx.insert(textReplySettings).values({ businessId, mode: "always" });
  return { userId, businessId, number, mainId: main!.id, condoId: condo.id, houseId: house.id, codes, listingId };
}

type Team = Awaited<ReturnType<typeof seedTeam>>;

/** What a page invites texts with, read as the public page reads it: the worker role, under the business's row level security. */
async function invite(tx: DatabaseTransaction, team: Team, receptionistId: string, businessPage = false) {
  await as(tx, "lobbystack_worker");
  await tx.execute(rlsContextStatement({ businessId: team.businessId, actorType: "worker" }));
  try {
    return await pageTextInviteInTransaction(tx, { businessId: team.businessId, receptionistId, businessPage });
  } finally {
    await as(tx, null);
  }
}

describe.skipIf(!testUrl)("the Text link on a public page, against PostgreSQL under RLS", () => {
  it("invites texts only while the deployment and the business answer them, at a Canadian local number", async () => {
    await rollbackTest(async (tx) => {
      const team = await seedTeam(tx);
      // The deployment's switch is off.
      expect(await invite(tx, team, team.mainId, true)).toBeNull();
      expect(await invite(tx, team, team.condoId)).toBeNull();

      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      // The business page needs no code: the number reaches its receptionist.
      expect(await invite(tx, team, team.mainId, true)).toEqual({ number: team.number, code: null });
      // A listing's page carries its MLS® number, so the text reaches the listing, whatever the conversation was about before.
      expect(await invite(tx, team, team.condoId)).toEqual({ number: team.number, code: team.listingId });

      // Answer texts is off: the team answers, so no page asks for texts.
      await tx.update(textReplySettings).set({ mode: "off" }).where(eq(textReplySettings.businessId, team.businessId));
      expect(await invite(tx, team, team.mainId, true)).toBeNull();
      expect(await invite(tx, team, team.condoId)).toBeNull();
      await tx.update(textReplySettings).set({ mode: "always" }).where(eq(textReplySettings.businessId, team.businessId));

      // The business now texts from a New York number, which replies don't go out from.
      await tx.insert(phoneNumbers).values({ businessId: team.businessId, e164: newYork(), receptionistId: team.mainId });
      expect(await invite(tx, team, team.mainId, true)).toBeNull();
      expect(await invite(tx, team, team.condoId)).toBeNull();
    });
  });

  it("brings the text to the page's receptionist by its MLS® number, else its newest active sign's code, else its own number", async () => {
    await rollbackTest(async (tx) => {
      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      const team = await seedTeam(tx);
      // The house has no MLS® number: its sign's code, as the sign prints it.
      expect(await invite(tx, team, team.houseId)).toEqual({ number: team.number, code: team.codes.house.toUpperCase() });
      // A newer sign is the one, unless it's paused; an external link names nobody.
      const newer = newCode();
      await tx.insert(entryLinks).values({ businessId: team.businessId, receptionistId: team.houseId, code: newer, label: "Open house", createdAt: new Date(Date.now() + 60_000) });
      expect((await invite(tx, team, team.houseId))?.code).toBe(newer.toUpperCase());
      await tx.update(entryLinks).set({ status: "paused" }).where(eq(entryLinks.code, newer));
      expect((await invite(tx, team, team.houseId))?.code).toBe(team.codes.house.toUpperCase());

      // An MLS® number a text can't carry, such as one with a dash, gives way to the sign's code.
      await tx.update(receptionistLocations).set({ listingId: "V-1234567" }).where(eq(receptionistLocations.receptionistId, team.condoId));
      expect((await invite(tx, team, team.condoId))?.code).toBe(team.codes.condo.toUpperCase());

      // Without a code, the page invites texts only where its own number is the one to text.
      await tx.update(entryLinks).set({ status: "paused" }).where(eq(entryLinks.receptionistId, team.houseId));
      expect(await invite(tx, team, team.houseId)).toBeNull();
      const housesNumber = vancouver();
      await tx.insert(phoneNumbers).values({ businessId: team.businessId, e164: housesNumber, receptionistId: team.houseId });
      expect(await invite(tx, team, team.houseId)).toEqual({ number: housesNumber, code: null });
      // The business page's text would reach the house now, so it doesn't ask for one.
      expect(await invite(tx, team, team.mainId, true)).toBeNull();
    });
  });

  it("leaves the link out where the page's receptionist doesn't answer its texts", async () => {
    await rollbackTest(async (tx) => {
      vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
      const team = await seedTeam(tx);
      await tx.insert(textReplyReceptionists).values({ businessId: team.businessId, receptionistId: team.condoId, answers: false });
      expect(await invite(tx, team, team.condoId)).toBeNull();
      expect(await invite(tx, team, team.mainId, true)).toEqual({ number: team.number, code: null });

      await tx.insert(textReplyReceptionists).values({ businessId: team.businessId, receptionistId: team.mainId, answers: false });
      expect(await invite(tx, team, team.mainId, true)).toBeNull();
      // The house still answers, and its code brings the text to it.
      expect(await invite(tx, team, team.houseId)).toEqual({ number: team.number, code: team.codes.house.toUpperCase() });
    });
  });
});
