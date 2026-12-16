import { z } from "zod";

import { RECEPTIONIST_LOCATION_LIMITS, receptionistLocationFields, type ReceptionistLocationPatch } from "../receptionistLocations";
import { timestamp } from "./primitives";

// A receptionist's location in the v1 API
// (docs/features/receptionists.md#give-each-receptionist-its-location): the
// address fields a real estate listing uses, named as RESO and CREA's DDF name
// them, and About this location, which its calls and chats read before any
// knowledge. GET /receptionists shows it on each receptionist; PATCH and
// DELETE /receptionists/{receptionist_id}/location change it.

const regionNote = "A two-letter code in Canada and the United States, such as BC; elsewhere the region as written.";
const summaryNote = "About this location: what the receptionist's calls and chats read before any knowledge, as plain text with paragraphs. Write facts, not instructions.";

export const apiReceptionistLocationSchema = z.object({
  unit_number: z.string().nullable().describe("The unit, such as 1504 or Suite 200."),
  street_number: z.string().nullable().describe("The number on the street, such as 100."),
  street_name: z.string().nullable().describe("The street with its direction and suffix, such as West Pender Street."),
  city: z.string().nullable(),
  state_or_province: z.string().nullable().describe(regionNote),
  postal_code: z.string().nullable().describe("As the country writes it: V6C 0A1 in Canada, 98101 or 98101-1234 in the United States."),
  country_code: z.string().describe("Two-letter country code, such as CA."),
  summary: z.string().nullable().describe(summaryNote),
  updated_at: timestamp,
}).describe("Where a receptionist is: the address its calls and chats give and its page shows, in place of the business page's, and About this location. It has at least a street, a city or a postal code.");

const cleared = "An empty string or null removes it.";

export const apiReceptionistLocationUpdateSchema = z.strictObject({
  unit_number: receptionistLocationFields.unitNumber.optional().describe(`Up to ${RECEPTIONIST_LOCATION_LIMITS.unitNumber} characters, with a street. ${cleared}`),
  street_number: receptionistLocationFields.streetNumber.optional().describe(`Up to ${RECEPTIONIST_LOCATION_LIMITS.streetNumber} characters, with a street. ${cleared}`),
  street_name: receptionistLocationFields.streetName.optional().describe(`With its direction and suffix, up to ${RECEPTIONIST_LOCATION_LIMITS.streetName} characters. ${cleared}`),
  city: receptionistLocationFields.city.optional().describe(`Up to ${RECEPTIONIST_LOCATION_LIMITS.city} characters. ${cleared}`),
  state_or_province: receptionistLocationFields.stateOrProvince.optional().describe(`${regionNote} ${cleared}`),
  postal_code: receptionistLocationFields.postalCode.optional().describe(`Saved as the country writes it, so v6c0a1 becomes V6C 0A1. ${cleared}`),
  country_code: receptionistLocationFields.countryCode.optional().describe("Two-letter country code, such as CA. A new location without one takes the business page's country."),
  summary: receptionistLocationFields.summary.optional().describe(`${summaryNote} Up to ${RECEPTIONIST_LOCATION_LIMITS.summary.toLocaleString("en-US")} characters, and about 1,000 tokens in any language. ${cleared}`),
}).describe("Changes the fields sent and keeps the rest. A location needs a street, a city or a postal code, and a unit or street number only with its street.");

export type ApiReceptionistLocation = z.infer<typeof apiReceptionistLocationSchema>;
export type ApiReceptionistLocationUpdate = z.output<typeof apiReceptionistLocationUpdateSchema>;

const domainFields = {
  unit_number: "unitNumber",
  street_number: "streetNumber",
  street_name: "streetName",
  city: "city",
  state_or_province: "stateOrProvince",
  postal_code: "postalCode",
  country_code: "countryCode",
  summary: "summary",
} as const satisfies Record<keyof ApiReceptionistLocationUpdate, keyof ReceptionistLocationPatch>;

/** The API's field for each of the domain's, for refusals that name the field. */
export const apiReceptionistLocationFieldOf = Object.fromEntries(Object.entries(domainFields).map(([api, domain]) => [domain, api])) as Record<keyof ReceptionistLocationPatch, keyof ApiReceptionistLocationUpdate>;

/** A v1 change in the domain's field names, with only the fields it sends. */
export function receptionistLocationFromApi(input: ApiReceptionistLocationUpdate): ReceptionistLocationPatch {
  return Object.fromEntries(Object.entries(domainFields).flatMap(([api, domain]) => {
    const value = input[api as keyof ApiReceptionistLocationUpdate];
    return value === undefined ? [] : [[domain, value]];
  })) as ReceptionistLocationPatch;
}
