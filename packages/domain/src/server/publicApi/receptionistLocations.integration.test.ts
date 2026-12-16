import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, businessPublicProfiles, outboxMessages, receptionistLocations, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { apiReceptionistLocationSchema, apiReceptionistProfileSchema } from "@lobbystack/shared";

import { infoPackageTestClient, owner, rollbackTest as rollback, seedBusiness, worker, type Seeded } from "../infoPackages/fixtures.testing";
import { saveReceptionistLocationInTransaction } from "../receptionistLocations";
import { archiveReceptionistInTransaction } from "../receptionists";
import { PublicApiError } from "./errors";
import { getReceptionistProfileForApi, listReceptionistsForApi, type ApiKeyCaller } from "./operations";
import { createReceptionistForApi } from "./receptionistCreate";
import { deleteReceptionistLocationForApi, getReceptionistLocationForApi, updateReceptionistLocationForApi } from "./receptionistLocations";

// A receptionist's location through the v1 API
// (docs/features/receptionists.md#give-each-receptionist-its-location), on
// PostgreSQL as the API reads it: the worker's role, with only the caller to
// say whose business it is.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

const keyOf = (seeded: Seeded): ApiKeyCaller => ({ businessId: seeded.businessId, apiKeyId: randomUUID() });

async function api<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  return await worker(tx, run);
}

/** The v1 error an API call ends in, with the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<unknown>): Promise<{ status: number; code: string; message: string; details: unknown }> {
  const error = await api(tx, (context) => tx.transaction(async (inner) => { await run({ ...context, db: inner as unknown as Database }); }).then(() => null, (thrown: unknown) => thrown));
  if (!(error instanceof PublicApiError)) throw new Error(`Expected a v1 error, got ${String(error)}`);
  return { status: error.status, code: error.code, message: error.message, details: error.details };
}

async function pageCountry(tx: DatabaseTransaction, seeded: Seeded, countryCode: string): Promise<void> {
  await tx.insert(businessPublicProfiles).values({ businessId: seeded.businessId, countryCode }).onConflictDoUpdate({ target: businessPublicProfiles.businessId, set: { countryCode } });
}

const auditOf = async (tx: DatabaseTransaction, seeded: Seeded, eventType: string) =>
  await tx.select({ actorUserId: auditLogs.actorUserId, entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, seeded.businessId), eq(auditLogs.eventType, eventType)));

const refreshes = async (tx: DatabaseTransaction, seeded: Seeded) =>
  (await tx.select({ topic: outboxMessages.topic }).from(outboxMessages).where(and(eq(outboxMessages.businessId, seeded.businessId), eq(outboxMessages.topic, "snapshot.refresh")))).length;

describe.skipIf(!client)("a receptionist's location in the v1 API", () => {
  it("gives a new location the business page's country, keeps what a change leaves out, and records the key that made it", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      await pageCountry(tx, maple, "CA");
      const caller = keyOf(maple);
      const before = await refreshes(tx, maple);

      const created = await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId.toUpperCase(), { unit_number: "1504", street_number: "100", street_name: "Sample Street", city: "Vancouver", state_or_province: "bc", postal_code: "v6c0a1" }));
      expect(apiReceptionistLocationSchema.parse(created)).toEqual(created);
      expect(created).toMatchObject({ unit_number: "1504", street_number: "100", street_name: "Sample Street", city: "Vancouver", state_or_province: "BC", postal_code: "V6C 0A1", country_code: "CA", summary: null });
      expect(await refreshes(tx, maple)).toBe(before + 1);
      expect(await auditOf(tx, maple, "api.receptionist_location.saved")).toEqual([{ actorUserId: null, entityId: maple.leasingId, payload: { actor: "api_key", apiKeyId: caller.apiKeyId, created: true, fields: ["city", "countryCode", "postalCode", "stateOrProvince", "streetName", "streetNumber", "unitNumber"] } }]);

      // Zapier can send the summary alone, and the address stays.
      const described = await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { summary: "Two bedrooms on the 15th floor." }));
      expect(described).toMatchObject({ street_name: "Sample Street", postal_code: "V6C 0A1", summary: "Two bedrooms on the 15th floor." });
      expect(await api(tx, (context) => getReceptionistLocationForApi(context, caller, maple.leasingId))).toEqual(described);

      // What it already has changes nothing: no row, no refresh.
      const audits = (await auditOf(tx, maple, "api.receptionist_location.saved")).length;
      const refreshed = await refreshes(tx, maple);
      expect(await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { postal_code: "V6C 0A1", summary: "Two bedrooms on the 15th floor." }))).toEqual(described);
      expect((await auditOf(tx, maple, "api.receptionist_location.saved")).length).toBe(audits);
      expect(await refreshes(tx, maple)).toBe(refreshed);
    });
  });

  it("refuses a location that can't be saved, naming the field, and an empty change", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);

      // No country sent, and the business page has none.
      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { city: "Vancouver" }))).toEqual({
        status: 400, code: "invalid_request", message: "Choose the country the receptionist is in.", details: [{ path: "country_code", message: "Choose the country the receptionist is in.", code: "country" }],
      });
      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { street_number: "100", country_code: "CA" }))).toMatchObject({ status: 400, code: "invalid_request", details: [{ path: "street_name", code: "street_parts" }] });
      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { city: "Vancouver", postal_code: "12345", country_code: "CA" }))).toMatchObject({ status: 400, details: [{ path: "postal_code", code: "postal_code", message: "Use a Canadian postal code, such as V6C 0A1." }] });
      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { city: "Seattle", state_or_province: "British Columbia", country_code: "US" }))).toMatchObject({ status: 400, details: [{ path: "state_or_province", code: "region" }] });
      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, {}))).toEqual({ status: 400, code: "invalid_request", message: "Send at least one field to update.", details: undefined });
      expect(await tx.select().from(receptionistLocations).where(eq(receptionistLocations.businessId, maple.businessId))).toEqual([]);
    });
  });

  it("answers 404 for a receptionist without a location, or one the business doesn't have", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const other = await seedBusiness(tx, "pro", "Other Strata");
      await owner(tx, other, (actor) => saveReceptionistLocationInTransaction(tx, { ...actor, receptionistId: other.leasingId, patch: { city: "Vancouver", countryCode: "CA" } }));
      const caller = keyOf(maple);

      expect(await refused(tx, (context) => getReceptionistLocationForApi(context, caller, maple.leasingId, { listings: false }))).toMatchObject({ status: 404, code: "not_found", message: "This receptionist has no location of its own: it gives the business page's address while the page is published." });
      // A listing never borrows the business page's address.
      expect(await refused(tx, (context) => getReceptionistLocationForApi(context, caller, maple.leasingId, { listings: true }))).toMatchObject({ status: 404, code: "not_found", message: "This listing has no location of its own, so it gives no address." });
      // Another business's receptionist, and its location, are out of sight, whatever the call.
      for (const call of [
        (context: { db: Database }) => getReceptionistLocationForApi(context, caller, other.leasingId),
        (context: { db: Database }) => updateReceptionistLocationForApi(context, caller, other.leasingId, { city: "Burnaby" }),
        (context: { db: Database }) => deleteReceptionistLocationForApi(context, caller, other.leasingId),
        (context: { db: Database }) => getReceptionistLocationForApi(context, caller, "not-a-uuid"),
      ]) expect(await refused(tx, call)).toMatchObject({ status: 404, code: "not_found", message: "Receptionist not found." });
      expect(await tx.select({ city: receptionistLocations.city }).from(receptionistLocations).where(eq(receptionistLocations.receptionistId, other.leasingId))).toEqual([{ city: "Vancouver" }]);
    });
  });

  it("removes a location once, and leaves an archived receptionist's alone", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.mainId, { city: "Vancouver", country_code: "CA" }));
      await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { city: "Burnaby", country_code: "CA" }));

      expect(await api(tx, (context) => deleteReceptionistLocationForApi(context, caller, maple.mainId))).toEqual({ id: maple.mainId, deleted: true });
      expect(await refused(tx, (context) => getReceptionistLocationForApi(context, caller, maple.mainId))).toMatchObject({ status: 404 });
      // Again: nothing to remove, the same answer, and one record of it.
      expect(await api(tx, (context) => deleteReceptionistLocationForApi(context, caller, maple.mainId))).toEqual({ id: maple.mainId, deleted: true });
      expect(await auditOf(tx, maple, "api.receptionist_location.removed")).toEqual([{ actorUserId: null, entityId: maple.mainId, payload: { actor: "api_key", apiKeyId: caller.apiKeyId } }]);

      await owner(tx, maple, (actor) => archiveReceptionistInTransaction(tx, { ...actor, receptionistId: maple.leasingId }));
      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { city: "New Westminster" }))).toMatchObject({ status: 409, code: "conflict", message: "Restore the receptionist before changing its location." });
      expect(await refused(tx, (context) => deleteReceptionistLocationForApi(context, caller, maple.leasingId))).toMatchObject({ status: 409, code: "conflict" });
      expect(await api(tx, (context) => getReceptionistLocationForApi(context, caller, maple.leasingId))).toMatchObject({ city: "Burnaby" });
    });
  });

  it("keeps a listing's address where receptionists are listings: DELETE is a 409 naming the street", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.mainId, { street_number: "100", street_name: "Sample Street", city: "Vancouver", country_code: "CA" }));
      expect(await refused(tx, (context) => deleteReceptionistLocationForApi(context, caller, maple.mainId, { listings: true }))).toEqual({
        status: 409,
        code: "conflict",
        message: "A listing needs its address: give its street, city or postal code.",
        details: [{ path: "street_name", message: "A listing needs its address: give its street, city or postal code.", code: "listing_address" }],
      });
      expect(await api(tx, (context) => getReceptionistLocationForApi(context, caller, maple.mainId))).toMatchObject({ street_name: "Sample Street" });
      // A listing without one has nothing to remove: the same answer as anywhere.
      expect(await api(tx, (context) => deleteReceptionistLocationForApi(context, caller, maple.leasingId, { listings: true }))).toEqual({ id: maple.leasingId, deleted: true });
      expect(await auditOf(tx, maple, "api.receptionist_location.removed")).toEqual([]);
    });
  });

  it("saves a listing's details with the address, gives them back, clears them with null, and names list_price_currency when a price has none", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      const details = { list_price: 1_250_000, list_price_currency: "CAD", standard_status: "active" as const, bedrooms_total: 2, bathrooms_total_integer: 2, living_area: 812.5, living_area_units: "square_feet" as const, year_built: 2016, listing_id: "R0000001" };

      const saved = await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { street_number: "100", street_name: "Sample Street", city: "Vancouver", country_code: "CA", ...details, list_price_currency: "cad" }));
      expect(apiReceptionistLocationSchema.parse(saved)).toEqual(saved);
      expect(saved).toMatchObject(details);
      expect(await api(tx, (context) => getReceptionistLocationForApi(context, caller, maple.leasingId))).toEqual(saved);
      expect((await auditOf(tx, maple, "api.receptionist_location.saved"))[0]!.payload).toMatchObject({ fields: expect.arrayContaining(["listPrice", "listPriceCurrency", "standardStatus", "listingId"]) });

      // A status alone changes, and the rest stays; null clears a price with its currency.
      const sold = await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { standard_status: "closed", list_price: null }));
      expect(sold).toMatchObject({ ...details, standard_status: "closed", list_price: null, list_price_currency: null, street_name: "Sample Street" });

      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { list_price: 900_000 }))).toEqual({
        status: 400, code: "invalid_request", message: "Choose the asking price's currency, such as CAD.", details: [{ path: "list_price_currency", message: "Choose the asking price's currency, such as CAD.", code: "price_currency" }],
      });
      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { living_area: 60, living_area_units: null }))).toMatchObject({ status: 400, details: [{ path: "living_area_units", code: "area_units" }] });
      // A location of only a listing's details has no address.
      expect(await refused(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.mainId, { bedrooms_total: 2, country_code: "CA" }))).toMatchObject({ status: 400, details: [{ code: "ungrounded" }] });
    });
  });

  it("shows each receptionist's location on GET /receptionists and GET /receptionists/{receptionist_id}", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);
      const location = await api(tx, (context) => updateReceptionistLocationForApi(context, caller, maple.leasingId, { street_name: "Sample Street", city: "Vancouver", country_code: "CA" }));

      const listed = await api(tx, (context) => listReceptionistsForApi(context, caller));
      for (const row of listed) expect(apiReceptionistProfileSchema.parse(row)).toEqual(row);
      expect(listed.map((row) => [row.name, row.location])).toEqual([[expect.any(String), null], ["Leasing", location]]);
      expect((await api(tx, (context) => getReceptionistProfileForApi(context, caller, maple.leasingId))).location).toEqual(location);
    });
  });
});

describe.skipIf(!client)("a location sent with a new receptionist in the v1 API", () => {
  it("saves it with the receptionist in one change, in the business page's country", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      await pageCountry(tx, maple, "CA");
      const caller = keyOf(maple);
      const before = await refreshes(tx, maple);

      const created = await api(tx, (context) => createReceptionistForApi(context, caller, { name: "Harbour desk", location: { unit_number: "1504", street_number: "100", street_name: "Sample Street", city: "Vancouver", state_or_province: "bc", postal_code: "v6c0a1", summary: "Two bedrooms on the 15th floor." } }));
      expect(apiReceptionistProfileSchema.parse(created)).toEqual(created);
      expect(created.location).toMatchObject({ unit_number: "1504", street_number: "100", street_name: "Sample Street", city: "Vancouver", state_or_province: "BC", postal_code: "V6C 0A1", country_code: "CA", summary: "Two bedrooms on the 15th floor." });
      expect(await api(tx, (context) => getReceptionistLocationForApi(context, caller, created.id))).toEqual(created.location);
      // One snapshot refresh for the receptionist and its location, and the location's own record.
      expect(await refreshes(tx, maple)).toBe(before + 1);
      expect(await auditOf(tx, maple, "receptionist.location_saved")).toEqual([{ actorUserId: null, entityId: created.id, payload: { created: true, fields: ["city", "countryCode", "postalCode", "stateOrProvince", "streetName", "streetNumber", "summary", "unitNumber"] } }]);
      expect(await auditOf(tx, maple, "api.receptionist_profile.created")).toMatchObject([{ entityId: created.id, payload: { actor: "api_key", apiKeyId: caller.apiKeyId } }]);

      // Left out, the receptionist has none, as before.
      expect((await api(tx, (context) => createReceptionistForApi(context, caller, { name: "Valet desk" }))).location).toBeNull();
    });
  });

  it("adds nothing when the location can't be saved, and names its field under location", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const caller = keyOf(maple);

      // No country sent, and the business page has none.
      expect(await refused(tx, (context) => createReceptionistForApi(context, caller, { name: "Harbour desk", location: { city: "Vancouver" } }))).toEqual({
        status: 400, code: "invalid_request", message: "Choose the country the receptionist is in.", details: [{ path: "location.country_code", message: "Choose the country the receptionist is in.", code: "country" }],
      });
      expect(await refused(tx, (context) => createReceptionistForApi(context, caller, { name: "Harbour desk", location: { street_number: "100", country_code: "CA" } }))).toMatchObject({ status: 400, code: "invalid_request", details: [{ path: "location.street_name", code: "street_parts" }] });
      expect(await refused(tx, (context) => createReceptionistForApi(context, caller, { name: "Harbour desk", location: { city: "Vancouver", postal_code: "12345", country_code: "CA" } }))).toMatchObject({ status: 400, details: [{ path: "location.postal_code", code: "postal_code", message: "Use a Canadian postal code, such as V6C 0A1." }] });
      expect((await api(tx, (context) => listReceptionistsForApi(context, caller))).map((row) => row.name)).not.toContain("Harbour desk");
      expect(await tx.select().from(receptionistLocations).where(eq(receptionistLocations.businessId, maple.businessId))).toEqual([]);
    });
  });

  it("refuses a listing without its address where receptionists are listings, and adds one with it", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      await pageCountry(tx, maple, "CA");
      const caller = keyOf(maple);
      const message = "A listing needs its address: give its street, city or postal code.";

      expect(await refused(tx, (context) => createReceptionistForApi(context, caller, { name: "22 Other Road" }, { listings: true }))).toEqual({ status: 400, code: "invalid_request", message, details: [{ path: "location.street_name", message, code: "listing_address" }] });
      // A country alone is no address either, as in the dashboard.
      expect(await refused(tx, (context) => createReceptionistForApi(context, caller, { name: "22 Other Road", location: { country_code: "CA" } }, { listings: true }))).toEqual({ status: 400, code: "invalid_request", message, details: [{ path: "location.street_name", message, code: "listing_address" }] });
      expect((await api(tx, (context) => listReceptionistsForApi(context, caller))).map((row) => row.name)).not.toContain("22 Other Road");

      const listing = await api(tx, (context) => createReceptionistForApi(context, caller, { name: "22 Other Road", location: { street_number: "22", street_name: "Other Road", city: "Vancouver" } }, { listings: true }));
      expect(listing.location).toMatchObject({ street_number: "22", street_name: "Other Road", city: "Vancouver", country_code: "CA" });
    });
  });
});
