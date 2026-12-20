import { describe, expect, it } from "vitest";

import { RECEPTIONIST_LOCATION_LIMITS } from "../receptionistLocations";
import { apiReceptionistLocationSchema, apiReceptionistLocationUpdateSchema, receptionistLocationFromApi } from "./locationSchemas";
import { apiComponentSchemas, apiOperations, buildOpenApiDocument } from "./operations";
import { apiReceptionistProfileSchema } from "./receptionistSchemas";
import { parseApiInput } from "./schemas";

const SAMPLE = {
  unit_number: "1504",
  street_number: "100",
  street_name: "Sample Street",
  city: "Vancouver",
  state_or_province: "BC",
  postal_code: "V6C 0A1",
  country_code: "CA",
  summary: "Two bedrooms on the 15th floor.",
  list_price: 1_250_000,
  list_price_currency: "CAD",
  standard_status: "active",
  bedrooms_total: 2,
  bathrooms_total_integer: 2,
  living_area: 812.5,
  living_area_units: "square_feet",
  year_built: 2016,
  listing_id: "R0000001",
  updated_at: "2026-12-16T08:00:00.000Z",
};

const NO_DETAILS = { list_price: null, list_price_currency: null, standard_status: null, bedrooms_total: null, bathrooms_total_integer: null, living_area: null, living_area_units: null, year_built: null, listing_id: null };

describe("a receptionist's location in the v1 API", () => {
  it("reads every address field, the country and its summary", () => {
    expect(apiReceptionistLocationSchema.parse(SAMPLE)).toEqual(SAMPLE);
    expect(apiReceptionistLocationSchema.parse({ ...SAMPLE, unit_number: null, street_number: null, street_name: null, summary: null })).toMatchObject({ unit_number: null, street_name: null, summary: null });
    expect(apiReceptionistProfileSchema.shape.location.parse(null)).toBeNull();
    expect(apiReceptionistProfileSchema.shape.location.parse(SAMPLE)).toEqual(SAMPLE);
  });

  it("cleans a change as the dashboard does: trimmed, empty as null, the country in capitals", () => {
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { street_name: "  Sample   Street ", city: "", postal_code: null, country_code: " ca ", summary: "First line.\r\n\r\n\r\nSecond line. " })).toEqual({
      ok: true,
      data: { street_name: "Sample Street", city: null, postal_code: null, country_code: "CA", summary: "First line.\n\nSecond line." },
    });
    // Each field may come alone, so Zapier can change the summary and leave the address.
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { summary: "Parking is under the building." })).toEqual({ ok: true, data: { summary: "Parking is under the building." } });
  });

  it("refuses an unknown field, a field past its limit, a country that isn't two letters and a cleared country", () => {
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { street: "Sample Street" })).toEqual({ ok: false, details: [{ path: "(body)", message: "Unrecognized key: \"street\"" }] });
    const long = parseApiInput(apiReceptionistLocationUpdateSchema, { street_name: "x".repeat(RECEPTIONIST_LOCATION_LIMITS.streetName + 1), summary: "y".repeat(RECEPTIONIST_LOCATION_LIMITS.summary + 1) });
    expect(long.ok ? [] : long.details.map((detail) => detail.path)).toEqual(["street_name", "summary"]);
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { country_code: "Canada" })).toEqual({ ok: false, details: [{ path: "country_code", message: "Use a two-letter country code, such as CA." }] });
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { country_code: null })).toMatchObject({ ok: false, details: [{ path: "country_code" }] });
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { city: "Vancouver\u0000" })).toEqual({ ok: false, details: [{ path: "city", message: "Use plain text." }] });
  });

  it("reads a location without a listing's details, each as null", () => {
    expect(apiReceptionistLocationSchema.parse({ ...SAMPLE, ...NO_DETAILS })).toEqual({ ...SAMPLE, ...NO_DETAILS });
  });

  it("takes a listing's details as numbers, money and area to the cent, and clears each with null", () => {
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { list_price: 1_250_000.555, list_price_currency: " cad ", standard_status: "active_under_contract", bedrooms_total: 0, bathrooms_total_integer: 1, living_area: 57.125, living_area_units: "square_meters", year_built: 1912, listing_id: "  R0000001 " })).toEqual({
      ok: true,
      data: { list_price: 1_250_000.56, list_price_currency: "CAD", standard_status: "active_under_contract", bedrooms_total: 0, bathrooms_total_integer: 1, living_area: 57.13, living_area_units: "square_meters", year_built: 1912, listing_id: "R0000001" },
    });
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { ...NO_DETAILS, list_price_currency: "" })).toEqual({ ok: true, data: NO_DETAILS });
  });

  it("refuses a listing's detail of the wrong kind, naming the field", () => {
    const paths = (body: Record<string, unknown>) => {
      const parsed = parseApiInput(apiReceptionistLocationUpdateSchema, body);
      return parsed.ok ? [] : parsed.details.map((detail) => detail.path);
    };
    expect(paths({ list_price: "1,250,000", standard_status: "sold", bedrooms_total: 1.5, bathrooms_total_integer: 100, living_area: 0, living_area_units: "acres", year_built: 999, listing_id: "x".repeat(41) })).toEqual(["list_price", "standard_status", "bedrooms_total", "bathrooms_total_integer", "living_area", "living_area_units", "year_built", "listing_id"]);
    expect(parseApiInput(apiReceptionistLocationUpdateSchema, { list_price_currency: "ZZZ" })).toEqual({ ok: false, details: [{ path: "list_price_currency", message: "Use a three-letter currency code, such as CAD." }] });
  });

  it("turns a change into the domain's fields, leaving out what wasn't sent", () => {
    expect(receptionistLocationFromApi({ unit_number: "1504", street_number: null, state_or_province: "BC", country_code: "CA" })).toEqual({ unitNumber: "1504", streetNumber: null, stateOrProvince: "BC", countryCode: "CA" });
    expect(receptionistLocationFromApi({})).toEqual({});
    expect(receptionistLocationFromApi({ list_price: 900_000, list_price_currency: "CAD", standard_status: "pending", bedrooms_total: 3, bathrooms_total_integer: null, living_area: 1_100, living_area_units: "square_feet", year_built: 1999, listing_id: "R0000002" })).toEqual({ listPrice: 900_000, listPriceCurrency: "CAD", standardStatus: "pending", bedroomsTotal: 3, bathroomsTotalInteger: null, livingArea: 1_100, livingAreaUnits: "square_feet", yearBuilt: 1999, listingId: "R0000002" });
  });

  it("registers GET, PATCH and DELETE on the receptionist's location, with the scopes of its receptionist", () => {
    expect(apiOperations.getReceptionistLocation).toMatchObject({ method: "GET", path: "/receptionists/{receptionist_id}/location", scope: "business:read", response: "ReceptionistLocation", status: 200 });
    expect(apiOperations.updateReceptionistLocation).toMatchObject({ method: "PATCH", path: "/receptionists/{receptionist_id}/location", scope: "business:write", request: "ReceptionistLocationUpdate", response: "ReceptionistLocation", status: 200 });
    expect(apiOperations.deleteReceptionistLocation).toMatchObject({ method: "DELETE", path: "/receptionists/{receptionist_id}/location", scope: "business:write", response: "Deleted", status: 200 });
    expect(apiComponentSchemas.ReceptionistLocation).toBe(apiReceptionistLocationSchema);
    expect(apiComponentSchemas.ReceptionistLocationUpdate).toBe(apiReceptionistLocationUpdateSchema);

    const document = buildOpenApiDocument({ serverUrl: "https://app.example.com/api/v1" }) as { paths: Record<string, Record<string, unknown>>; components: { schemas: Record<string, { properties?: Record<string, unknown> }> } };
    expect(Object.keys(document.paths["/receptionists/{receptionist_id}/location"]!).sort()).toEqual(["delete", "get", "patch"]);
    expect(Object.keys(document.components.schemas.ReceptionistLocation!.properties!)).toEqual(Object.keys(SAMPLE));
    expect(document.components.schemas.ReceptionistProfile!.properties!.location).toBeDefined();
  });
});
