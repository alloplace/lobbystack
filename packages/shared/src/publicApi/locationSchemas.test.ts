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
  updated_at: "2026-12-16T08:00:00.000Z",
};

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

  it("turns a change into the domain's fields, leaving out what wasn't sent", () => {
    expect(receptionistLocationFromApi({ unit_number: "1504", street_number: null, state_or_province: "BC", country_code: "CA" })).toEqual({ unitNumber: "1504", streetNumber: null, stateOrProvince: "BC", countryCode: "CA" });
    expect(receptionistLocationFromApi({})).toEqual({});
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
