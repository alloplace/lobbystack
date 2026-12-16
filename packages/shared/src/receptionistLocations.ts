import { z } from "zod";

import { plainTextLine, plainTextParagraphs, type PublicProfileAddress } from "./publicProfile";

// Where each receptionist is (docs/features/receptionists.md#give-each-receptionist-its-location):
// the address fields a real estate listing uses, named as RESO and CREA's DDF
// name them, and "About this location", which the receptionist's chats and
// calls read before any knowledge. The dashboard, the v1 API, the CLI and MCP
// check a location with the rules here, and the database checks the same
// shape again (migration 0178).

export const RECEPTIONIST_LOCATION_LIMITS = {
  unitNumber: 20,
  streetNumber: 20,
  streetName: 200,
  city: 120,
  stateOrProvince: 120,
  postalCode: 20,
  summary: 2_000,
} as const;

/**
 * How many tokens, by the knowledge search's estimate (countKnowledgeTokens in
 * @lobbystack/domain), a summary may take, checked on save: 2,000 characters
 * come to about 650 in English and about 950 in Serbian Cyrillic, but Chinese
 * would reach 1,000 near 900 characters. It bounds the summary's room in a
 * call's instructions in every language.
 */
export const RECEPTIONIST_LOCATION_SUMMARY_MAX_TOKENS = 1_000;

const ISO_3166_COUNTRIES = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW";

/**
 * The countries a location can be in: ISO 3166-1's codes, and the three the
 * dashboard's country list adds, Ascension (AC), Tristan da Cunha (TA) and
 * Kosovo (XK). Intl knows names for codes that aren't countries, such as EU
 * and UN, so it can't be the list.
 */
export const LOCATION_COUNTRY_CODES: ReadonlySet<string> = new Set([...ISO_3166_COUNTRIES.split(" "), "AC", "TA", "XK"]);

/** Canada's provinces and territories, as listings and Canada Post write them. */
export const CANADIAN_PROVINCE_CODES = ["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"] as const;

/** The states, the District of Columbia and the inhabited territories, as USPS writes them. */
export const US_STATE_CODES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO",
  "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
  "DC", "AS", "GU", "MP", "PR", "VI",
] as const;

/** The provinces or states a country's locations must use, for the two countries that have a list. */
export function regionCodesFor(countryCode: string | null | undefined): readonly string[] | null {
  return countryCode === "CA" ? CANADIAN_PROVINCE_CODES : countryCode === "US" ? US_STATE_CODES : null;
}

/** A receptionist's location as code passes it around: every field but the country may be null, never blank. */
export type ReceptionistLocationFields = {
  unitNumber: string | null;
  streetNumber: string | null;
  /** With its direction and suffix, such as West Pender Street. */
  streetName: string | null;
  city: string | null;
  /** A two-letter code in Canada and the United States; elsewhere the region as written. */
  stateOrProvince: string | null;
  postalCode: string | null;
  countryCode: string;
  /** About this location: what the receptionist's prompts read first. */
  summary: string | null;
};

export const RECEPTIONIST_LOCATION_FIELDS = ["unitNumber", "streetNumber", "streetName", "city", "stateOrProvince", "postalCode", "countryCode", "summary"] as const satisfies ReadonlyArray<keyof ReceptionistLocationFields>;

const countryCode = z.string()
  .overwrite((value) => value.trim().toUpperCase())
  .regex(/^[A-Z]{2}$/, "Use a two-letter country code, such as CA.");

/**
 * Each field, cleaned as the business page's address is: one line of plain
 * text, empty as null; the summary keeps its paragraphs. A plain string to zod,
 * so the API documents each as text.
 */
export const receptionistLocationFields = {
  unitNumber: plainTextLine(RECEPTIONIST_LOCATION_LIMITS.unitNumber),
  streetNumber: plainTextLine(RECEPTIONIST_LOCATION_LIMITS.streetNumber),
  streetName: plainTextLine(RECEPTIONIST_LOCATION_LIMITS.streetName),
  city: plainTextLine(RECEPTIONIST_LOCATION_LIMITS.city),
  stateOrProvince: plainTextLine(RECEPTIONIST_LOCATION_LIMITS.stateOrProvince),
  postalCode: plainTextLine(RECEPTIONIST_LOCATION_LIMITS.postalCode),
  countryCode,
  summary: plainTextParagraphs(RECEPTIONIST_LOCATION_LIMITS.summary),
} as const;

/**
 * A change to a location, as the dashboard sends it: each field sent replaces
 * the stored one, null or empty clears it, and a field left out stays. The
 * dashboard sends every field; the v1 API (snake_case) may send one.
 */
export const receptionistLocationPatchSchema = z.strictObject({
  unitNumber: receptionistLocationFields.unitNumber.optional(),
  streetNumber: receptionistLocationFields.streetNumber.optional(),
  streetName: receptionistLocationFields.streetName.optional(),
  city: receptionistLocationFields.city.optional(),
  stateOrProvince: receptionistLocationFields.stateOrProvince.optional(),
  postalCode: receptionistLocationFields.postalCode.optional(),
  countryCode: countryCode.optional(),
  summary: receptionistLocationFields.summary.optional(),
});

export type ReceptionistLocationPatch = z.output<typeof receptionistLocationPatchSchema>;

/** Why a location can't be saved, for the field the dashboard marks. */
export type ReceptionistLocationIssueCode = "country" | "ungrounded" | "street_parts" | "region" | "postal_code" | "summary_tokens" | "listing_address";

export type ReceptionistLocationIssue = { field: keyof ReceptionistLocationFields; code: ReceptionistLocationIssueCode; message: string };

/** The field each issue names, as checkReceptionistLocation and the server's token count report it. */
const LOCATION_ISSUE_FIELDS: Record<ReceptionistLocationIssueCode, keyof ReceptionistLocationFields> = {
  country: "countryCode",
  ungrounded: "streetName",
  street_parts: "streetName",
  region: "stateOrProvince",
  postal_code: "postalCode",
  summary_tokens: "summary",
  listing_address: "streetName",
};

/** Reads a refusal's location_<issue> code back as the issue and the field it names, so the dashboard can mark that field; null for any other code. */
export function receptionistLocationIssueFromCode(code: unknown): { field: keyof ReceptionistLocationFields; code: ReceptionistLocationIssueCode } | null {
  if (typeof code !== "string" || !code.startsWith("location_")) return null;
  const issue = code.slice("location_".length);
  return Object.hasOwn(LOCATION_ISSUE_FIELDS, issue) ? { field: LOCATION_ISSUE_FIELDS[issue as ReceptionistLocationIssueCode], code: issue as ReceptionistLocationIssueCode } : null;
}

const CANADIAN_POSTAL_CODE = /^([A-Z]\d[A-Z])[\s-]?(\d[A-Z]\d)$/;
const US_ZIP_CODE = /^(\d{5})(?:[\s-]?(\d{4}))?$/;

/** A postal code as listings write it: Canada's as A1A 1A1, a ZIP code as 12345 or 12345-6789, any other upper case. */
export function normalizeLocationPostalCode(postalCode: string, countryCode: string): string {
  const upper = postalCode.trim().toUpperCase();
  if (countryCode === "CA") {
    const match = CANADIAN_POSTAL_CODE.exec(upper);
    return match ? `${match[1]} ${match[2]}` : upper;
  }
  if (countryCode === "US") {
    const match = US_ZIP_CODE.exec(upper);
    return match ? (match[2] ? `${match[1]}-${match[2]}` : match[1]!) : upper;
  }
  return upper;
}

/**
 * A location in its stored spelling, with what keeps it from being saved: a
 * country from the list; a street, a city or a postal code; a unit or street
 * number only with a street; in Canada and the United States a province or
 * state from the list and a postal code in the country's form. Fields come in
 * cleaned (receptionistLocationFields); the summary's tokens are checked by
 * the caller, which has the knowledge search's estimate.
 */
export function checkReceptionistLocation(fields: ReceptionistLocationFields): { location: ReceptionistLocationFields; issues: ReceptionistLocationIssue[] } {
  const country = fields.countryCode.trim().toUpperCase();
  const regions = regionCodesFor(country);
  const location: ReceptionistLocationFields = {
    ...fields,
    countryCode: country,
    stateOrProvince: fields.stateOrProvince && regions ? fields.stateOrProvince.trim().toUpperCase() : fields.stateOrProvince,
    postalCode: fields.postalCode ? normalizeLocationPostalCode(fields.postalCode, country) : null,
  };
  const issues: ReceptionistLocationIssue[] = [];
  if (!LOCATION_COUNTRY_CODES.has(country)) issues.push({ field: "countryCode", code: "country", message: "Choose a country from the list, as a two-letter code such as CA." });
  // The more particular of the two first: a number without its street says what's missing.
  if (!location.streetName && (location.unitNumber || location.streetNumber)) issues.push({ field: "streetName", code: "street_parts", message: "Add the street name the unit or street number is on." });
  if (!location.streetName && !location.city && !location.postalCode) issues.push({ field: "streetName", code: "ungrounded", message: "Give a street, a city or a postal code, so the receptionist can say where it is." });
  if (regions && location.stateOrProvince && !regions.includes(location.stateOrProvince)) {
    issues.push({ field: "stateOrProvince", code: "region", message: country === "CA" ? "Use the two-letter code of a province or territory, such as BC." : "Use the two-letter code of a state, such as WA." });
  }
  if (country === "CA" && location.postalCode && !/^[A-Z]\d[A-Z] \d[A-Z]\d$/.test(location.postalCode)) issues.push({ field: "postalCode", code: "postal_code", message: "Use a Canadian postal code, such as V6C 0A1." });
  if (country === "US" && location.postalCode && !/^\d{5}(?:-\d{4})?$/.test(location.postalCode)) issues.push({ field: "postalCode", code: "postal_code", message: "Use a ZIP code, such as 98101 or 98101-1234." });
  return { location, issues };
}

/** Whether a location says nothing: no address part and no summary. The country alone is a default, not a place. */
export function isEmptyLocation(fields: { [Field in Exclude<keyof ReceptionistLocationFields, "countryCode">]?: string | null | undefined }): boolean {
  return !fields.unitNumber && !fields.streetNumber && !fields.streetName && !fields.city && !fields.stateOrProvince && !fields.postalCode && !fields.summary;
}

/**
 * A location's street address as one key, so the dashboard can warn when two
 * receptionists that aren't archived share one: the unit, street number,
 * street name, city and postal code, with case and spaces ignored, and the
 * postal code's hyphens too, so V6C-0A1 typed is the V6C 0A1 saved. Null
 * without a street name, since a city or a postal code alone names an area
 * that many receptionists can share, not an address.
 */
export function locationAddressKey(fields: Pick<ReceptionistLocationFields, "unitNumber" | "streetNumber" | "streetName" | "city" | "postalCode">): string | null {
  const part = (value: string | null) => (value ?? "").replace(/\s+/g, "").toLocaleLowerCase("en");
  if (!part(fields.streetName)) return null;
  // As a list, so parts that run together ("1" + "504", "15" + "04") stay apart.
  return JSON.stringify([...[fields.unitNumber, fields.streetNumber, fields.streetName, fields.city].map(part), part(fields.postalCode).replace(/-/g, "")]);
}

/**
 * Where receptionists are listings (receptionistsAreListings), each needs its
 * address: an issue when it has no location, or one of only a country. Any
 * other location is checkReceptionistLocation's to judge, which asks for a
 * street, a city or a postal code where it has a summary alone.
 */
export function listingAddressIssue(location: ReceptionistLocationFields | null): ReceptionistLocationIssue | null {
  if (location && !isEmptyLocation(location)) return null;
  return { field: "streetName", code: "listing_address", message: "A listing needs its address: give its street, city or postal code." };
}

/**
 * The street line typed on the first sign-up step (fork PR #311) as a
 * location's unit, street number and street name: "100 Sample Street" is
 * number 100 on Sample Street, "100, rue Sample" number 100 on rue Sample, and
 * "1504-100 Sample Street", as Canada Post writes a unit, unit 1504 at number
 * 100. A line without a number in front, or a number alone, is all street name.
 */
export function streetLineParts(line: string): Pick<ReceptionistLocationFields, "unitNumber" | "streetNumber" | "streetName"> {
  const trimmed = line.trim();
  const match = /^(?:(\d+[A-Za-z]?)-)?(\d+[A-Za-z]?),?\s+(\S.*)$/.exec(trimmed);
  if (!match) return { unitNumber: null, streetNumber: null, streetName: trimmed || null };
  return { unitNumber: match[1] ?? null, streetNumber: match[2]!, streetName: match[3]! };
}

/**
 * Where receptionists are listings, the address typed on the first sign-up
 * step (fork PR #311: a street line, a postal code and a country) as the first
 * listing's own location, cleaned and checked as the dashboard saves one. A
 * part the rules refuse is left out, such as a postal code not in the
 * country's form, or a street past its length with the number on it; null
 * when no country or no place is left.
 */
export function locationFromSignUpAddress(address: { line1?: string | null; postalCode?: string | null; countryCode?: string | null }): ReceptionistLocationFields | null {
  const clean = (field: Exclude<keyof ReceptionistLocationFields, "countryCode" | "summary">, value: string | null | undefined): string | null => {
    const parsed = receptionistLocationFields[field].safeParse(value ?? "");
    return parsed.success ? parsed.data : null;
  };
  const country = countryCode.safeParse(address.countryCode ?? "");
  if (!country.success) return null;
  const street = streetLineParts(address.line1 ?? "");
  const streetName = clean("streetName", street.streetName);
  let fields: ReceptionistLocationFields = {
    unitNumber: streetName ? clean("unitNumber", street.unitNumber) : null,
    streetNumber: streetName ? clean("streetNumber", street.streetNumber) : null,
    streetName,
    city: null,
    stateOrProvince: null,
    postalCode: clean("postalCode", address.postalCode),
    countryCode: country.data,
    summary: null,
  };
  let checked = checkReceptionistLocation(fields);
  if (checked.issues.some((issue) => issue.field === "postalCode")) {
    fields = { ...fields, postalCode: null };
    checked = checkReceptionistLocation(fields);
  }
  return checked.issues.length || isEmptyLocation(checked.location) ? null : checked.location;
}

/**
 * A unit as an address line: "Unit 1504" for a unit of one word, such as 1504
 * or PH3, and the unit as written when it names its own kind or has a #, such
 * as "Suite 200", "app. 1504" or "#5". A page passes `named` to say "Unit" in
 * its own language; prompts and the API keep the English.
 */
export function locationUnitLine(unit: string, named: (unit: string) => string = (value) => `Unit ${value}`): string {
  return /\s|^#/.test(unit) ? unit : named(unit);
}

/**
 * A location in the business page's address shape, which the pages, the map
 * and both prompts read: line 1 the street with its number, line 2 the unit.
 */
export function locationAddress(fields: Pick<ReceptionistLocationFields, "unitNumber" | "streetNumber" | "streetName" | "city" | "stateOrProvince" | "postalCode" | "countryCode">): PublicProfileAddress {
  return {
    line1: fields.streetName ? [fields.streetNumber, fields.streetName].filter(Boolean).join(" ") : null,
    line2: fields.streetName && fields.unitNumber ? locationUnitLine(fields.unitNumber) : null,
    city: fields.city,
    region: fields.stateOrProvince,
    postalCode: fields.postalCode,
    countryCode: fields.countryCode,
  };
}

/** Where an address is, in a few words: the street and city, the street or city alone, else the postal code. Null when it has none of them. */
export function locationPlace(address: Pick<PublicProfileAddress, "line1" | "city" | "postalCode">): string | null {
  return [address.line1, address.city].filter(Boolean).join(", ") || address.postalCode || null;
}

/** Where a receptionist is, as the business snapshot keeps it: the address in the business page's shape, and its summary. */
export type SnapshotLocation = {
  address: PublicProfileAddress;
  /** About this location. Only a receptionist's own location has one. */
  summary?: string;
};
