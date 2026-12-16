import { z } from "zod";

import { LISTING_STANDARD_STATUSES, LIVING_AREA_UNITS, RECEPTIONIST_LISTING_LIMITS, RECEPTIONIST_LOCATION_LIMITS, receptionistLocationFields, type ReceptionistLocationPatch } from "../receptionistLocations";
import { timestamp } from "./primitives";

// A receptionist's location in the v1 API
// (docs/features/receptionists.md#give-each-receptionist-its-location): the
// address fields a real estate listing uses, named as RESO and CREA's DDF name
// them, and About this location, which its calls and chats read before any
// knowledge. GET /receptionists shows it on each receptionist; PATCH and
// DELETE /receptionists/{receptionist_id}/location change it. A property
// listing's typed details go with it, named as RESO names them: list_price
// with its currency, standard_status, bedrooms_total and the rest.

const regionNote = "A two-letter code in Canada and the United States, such as BC; elsewhere the region as written.";
const summaryNote = "About this location: what the receptionist's calls and chats read before any knowledge, as plain text with paragraphs. Write facts, not instructions.";
const details = {
  list_price: "A property listing's asking price, such as 1250000, in list_price_currency.",
  list_price_currency: "The asking price's currency: a three-letter code, such as CAD.",
  standard_status: `The listing's status, as RESO's StandardStatus: ${LISTING_STANDARD_STATUSES.join(", ")}. Its calls and chats say a property that isn't active or coming_soon isn't for sale now.`,
  bedrooms_total: "How many bedrooms.",
  bathrooms_total_integer: "How many bathrooms, full and partial.",
  living_area: "The living area, in living_area_units.",
  living_area_units: "square_feet or square_meters.",
  year_built: "The year it was built.",
  listing_id: "The listing's MLS® number, or another number people know it by.",
} as const;

export const apiReceptionistLocationSchema = z.object({
  unit_number: z.string().nullable().describe("The unit, such as 1504 or Suite 200."),
  street_number: z.string().nullable().describe("The number on the street, such as 100."),
  street_name: z.string().nullable().describe("The street with its direction and suffix, such as West Pender Street."),
  city: z.string().nullable(),
  state_or_province: z.string().nullable().describe(regionNote),
  postal_code: z.string().nullable().describe("As the country writes it: V6C 0A1 in Canada, 98101 or 98101-1234 in the United States."),
  country_code: z.string().describe("Two-letter country code, such as CA."),
  summary: z.string().nullable().describe(summaryNote),
  list_price: z.number().nullable().describe(details.list_price),
  list_price_currency: z.string().nullable().describe(details.list_price_currency),
  standard_status: z.enum(LISTING_STANDARD_STATUSES).nullable().describe(details.standard_status),
  bedrooms_total: z.int().nullable().describe(details.bedrooms_total),
  bathrooms_total_integer: z.int().nullable().describe(details.bathrooms_total_integer),
  living_area: z.number().nullable().describe(details.living_area),
  living_area_units: z.enum(LIVING_AREA_UNITS).nullable().describe(details.living_area_units),
  year_built: z.int().nullable().describe(details.year_built),
  listing_id: z.string().nullable().describe(details.listing_id),
  updated_at: timestamp,
}).describe("Where a receptionist is: the address its calls and chats give and its page shows, in place of the business page's, and About this location; and, for a property listing, its typed details, null when not set. It has at least a street, a city or a postal code.");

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
  list_price: receptionistLocationFields.listPrice.optional().describe(`${details.list_price} Above 0, to the cent; it needs list_price_currency. null removes it.`),
  list_price_currency: receptionistLocationFields.listPriceCurrency.optional().describe(`${details.list_price_currency} Saved in capitals, and only with list_price. ${cleared}`),
  standard_status: receptionistLocationFields.standardStatus.optional().describe(`${details.standard_status} null removes it.`),
  bedrooms_total: receptionistLocationFields.bedroomsTotal.optional().describe(`${details.bedrooms_total} 0 to ${RECEPTIONIST_LISTING_LIMITS.bedroomsTotal}. null removes it.`),
  bathrooms_total_integer: receptionistLocationFields.bathroomsTotalInteger.optional().describe(`${details.bathrooms_total_integer} 0 to ${RECEPTIONIST_LISTING_LIMITS.bathroomsTotalInteger}. null removes it.`),
  living_area: receptionistLocationFields.livingArea.optional().describe(`${details.living_area} Above 0, to two decimal places; it needs living_area_units. null removes it.`),
  living_area_units: receptionistLocationFields.livingAreaUnits.optional().describe(`${details.living_area_units} Only with living_area. null removes it.`),
  year_built: receptionistLocationFields.yearBuilt.optional().describe(`${details.year_built} ${RECEPTIONIST_LISTING_LIMITS.yearBuilt.min} to ${RECEPTIONIST_LISTING_LIMITS.yearBuilt.max}. null removes it.`),
  listing_id: receptionistLocationFields.listingId.optional().describe(`${details.listing_id} Up to ${RECEPTIONIST_LISTING_LIMITS.listingId} characters. ${cleared}`),
}).describe("Changes the fields sent and keeps the rest. A location needs a street, a city or a postal code, and a unit or street number only with its street; a price needs its currency and a living area its units.");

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
  list_price: "listPrice",
  list_price_currency: "listPriceCurrency",
  standard_status: "standardStatus",
  bedrooms_total: "bedroomsTotal",
  bathrooms_total_integer: "bathroomsTotalInteger",
  living_area: "livingArea",
  living_area_units: "livingAreaUnits",
  year_built: "yearBuilt",
  listing_id: "listingId",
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
