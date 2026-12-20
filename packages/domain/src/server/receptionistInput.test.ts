import { randomUUID } from "node:crypto";

import { MAX_RECEPTIONISTS_PER_REQUEST, NO_LISTING_DETAILS, RECEPTIONIST_DESCRIPTION_MAX_LENGTH, RECEPTIONIST_HANDLE_MAX_LENGTH, RECEPTIONIST_NAME_MAX_LENGTH } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { countKnowledgeTokens } from "../knowledgeRanking";
import {
  readListedReceptionists,
  readReceptionistCreateInput,
  readReceptionistHours,
  readReceptionistIdentityPatch,
  readReceptionistLocation,
  readReceptionistLocationPatch,
  readReceptionistOrder,
  readReceptionistStatus,
  receptionistLocationIssues,
} from "./receptionistInput";

// The dashboard shows these messages and codes, so moving the rules must not change them.

/** The error a reader throws, or a failed test when it accepts the value. */
function refusal(read: () => unknown): Error & { status?: unknown; code?: unknown } {
  try {
    read();
  } catch (error) {
    return error as Error & { status?: unknown; code?: unknown };
  }
  throw new Error("The reader accepted the value.");
}

const id = "0b0e7a52-8f5d-4c47-9a39-1f1d3c8a2b6e";
const upperId = id.toUpperCase();
const tooMany = () => Array.from({ length: MAX_RECEPTIONISTS_PER_REQUEST + 1 }, () => randomUUID());

describe("readReceptionistCreateInput", () => {
  it("keeps the fields sent, tidied", () => {
    expect(readReceptionistCreateInput({ name: "  Main   Street ", description: " Rentals\n and  returns ", handle: " Main-Street ", locale: "fr", knowledgeScope: "audience", listed: false, copyFromId: upperId }))
      .toEqual({ name: "Main Street", description: "Rentals and returns", handle: "main-street", locale: "fr", knowledgeScope: "audience", listed: false, copyFromId: id });
  });

  it("leaves out what the body leaves out, and reads an empty handle or copyFromId as none", () => {
    expect(readReceptionistCreateInput({ name: "Gastown" })).toEqual({ name: "Gastown" });
    expect(readReceptionistCreateInput({ name: "Gastown", handle: "", copyFromId: null })).toEqual({ name: "Gastown" });
    expect(readReceptionistCreateInput({ name: "Gastown", handle: null })).toEqual({ name: "Gastown" });
    // A null description is an empty one; a null or empty language means the business's.
    expect(readReceptionistCreateInput({ name: "Gastown", description: null, locale: null })).toEqual({ name: "Gastown", description: "", locale: null });
    expect(readReceptionistCreateInput({ name: "Gastown", locale: "" })).toEqual({ name: "Gastown", locale: null });
  });

  it("accepts each field at its limit", () => {
    const body = { name: "n".repeat(RECEPTIONIST_NAME_MAX_LENGTH), description: "d".repeat(RECEPTIONIST_DESCRIPTION_MAX_LENGTH), handle: "h".repeat(RECEPTIONIST_HANDLE_MAX_LENGTH) };
    expect(readReceptionistCreateInput(body)).toEqual(body);
  });

  it.each([
    ["no body", null, "invalid_body", "A receptionist object is required."],
    ["an array", [], "invalid_body", "A receptionist object is required."],
    ["no name", {}, "invalid_name", "name must be a string."],
    ["a name that isn't text", { name: 7 }, "invalid_name", "name must be a string."],
    ["a blank name", { name: " \n " }, "invalid_name", "Give the receptionist a name."],
    ["a name past the limit", { name: "n".repeat(RECEPTIONIST_NAME_MAX_LENGTH + 1) }, "invalid_name", `Names can be up to ${RECEPTIONIST_NAME_MAX_LENGTH} characters.`],
    ["a description that isn't text", { name: "Gastown", description: 3 }, "invalid_description", "description must be a string."],
    ["a description past the limit", { name: "Gastown", description: "d".repeat(RECEPTIONIST_DESCRIPTION_MAX_LENGTH + 1) }, "invalid_description", `"What it helps with" can be up to ${RECEPTIONIST_DESCRIPTION_MAX_LENGTH} characters.`],
    ["a handle that isn't text", { name: "Gastown", handle: 5 }, "invalid_handle", "handle must be a string."],
    ["a handle with a space", { name: "Gastown", handle: "main street" }, "invalid_handle", `A page address is up to ${RECEPTIONIST_HANDLE_MAX_LENGTH} lower-case letters and digits, joined by single dashes.`],
    ["a handle with a double dash", { name: "Gastown", handle: "main--street" }, "invalid_handle", `A page address is up to ${RECEPTIONIST_HANDLE_MAX_LENGTH} lower-case letters and digits, joined by single dashes.`],
    ["a handle past the limit", { name: "Gastown", handle: "h".repeat(RECEPTIONIST_HANDLE_MAX_LENGTH + 1) }, "invalid_handle", `A page address is up to ${RECEPTIONIST_HANDLE_MAX_LENGTH} lower-case letters and digits, joined by single dashes.`],
    ["a language calls don't open in", { name: "Gastown", locale: "xx" }, "invalid_locale", "locale is not a language calls support."],
    ["an unknown knowledge setting", { name: "Gastown", knowledgeScope: "own" }, "invalid_knowledge_scope", "knowledgeScope must be all or audience."],
    ["listed as text", { name: "Gastown", listed: "true" }, "invalid_listed", "listed must be true or false."],
    ["a copyFromId that isn't an id", { name: "Gastown", copyFromId: "front-desk" }, "invalid_copy_from", "copyFromId must be a receptionist id."],
  ])("refuses %s", (_case, body, code, message) => {
    expect(refusal(() => readReceptionistCreateInput(body))).toMatchObject({ status: 400, code, message });
  });
});

describe("readReceptionistIdentityPatch", () => {
  // The dialog sends a location's changed fields, so a change made elsewhere since it opened stays (saveReceptionistLocationInTransaction merges).
  it("keeps only the location fields sent, null for a cleared one, and null to remove it", () => {
    expect(readReceptionistIdentityPatch({ location: { summary: "Next door.", postalCode: null } })).toEqual({ location: { summary: "Next door.", postalCode: null } });
    expect(readReceptionistIdentityPatch({ location: null })).toEqual({ location: null });
    expect(refusal(() => readReceptionistIdentityPatch({ location: { city: 5 } }))).toMatchObject({ status: 400, code: "invalid_location" });
  });

  it("keeps only the fields sent", () => {
    expect(readReceptionistIdentityPatch({ listed: true })).toEqual({ listed: true });
    expect(readReceptionistIdentityPatch({ name: " Yaletown ", description: "", handle: "Yaletown", locale: null, knowledgeScope: "all" }))
      .toEqual({ name: "Yaletown", description: "", handle: "yaletown", locale: null, knowledgeScope: "all" });
  });

  it.each([
    ["no body", "Yaletown", "invalid_body", "A receptionist object is required."],
    ["nothing to change", {}, "invalid_body", "Send at least one field to change."],
    // Only the fields the Receptionists page changes count; the rest belong to other routes.
    ["only fields it doesn't change", { copyFromId: id, status: "paused" }, "invalid_body", "Send at least one field to change."],
    // Adding one reads an empty handle as "make it from the name"; a change can't empty it.
    ["an empty handle", { handle: "" }, "invalid_handle", `A page address is up to ${RECEPTIONIST_HANDLE_MAX_LENGTH} lower-case letters and digits, joined by single dashes.`],
    ["a null handle", { handle: null }, "invalid_handle", "handle must be a string."],
    ["a blank name", { name: "" }, "invalid_name", "Give the receptionist a name."],
    ["listed as a number", { listed: 1 }, "invalid_listed", "listed must be true or false."],
  ])("refuses %s", (_case, body, code, message) => {
    expect(refusal(() => readReceptionistIdentityPatch(body))).toMatchObject({ status: 400, code, message });
  });
});

// A made-up listing, as the dialog's Location section sends it.
const section = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "bc", postalCode: "v6c0a1", countryCode: "ca", summary: "For sale, asking $1,299,000.\n\nTwo bedrooms." };
const stored = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: "For sale, asking $1,299,000.\n\nTwo bedrooms.", ...NO_LISTING_DETAILS };

describe("readReceptionistLocation", () => {
  it("reads the dialog's section in its stored spelling", () => {
    expect(readReceptionistLocation(section)).toEqual(stored);
  });

  it("clears what the section leaves out, so it replaces the stored location", () => {
    expect(readReceptionistLocation({ city: " Vancouver ", countryCode: "CA" })).toEqual({ unitNumber: null, streetNumber: null, streetName: null, city: "Vancouver", stateOrProvince: null, postalCode: null, countryCode: "CA", summary: null, ...NO_LISTING_DETAILS });
  });

  it("reads null, an empty section and a country alone as no location", () => {
    expect(readReceptionistLocation(null)).toBeNull();
    expect(readReceptionistLocation({})).toBeNull();
    expect(readReceptionistLocation({ unitNumber: " ", streetName: "", summary: " \n ", countryCode: "CA" })).toBeNull();
  });

  it("leaves the country to the save when the section has none, which then takes the business page's", () => {
    expect(readReceptionistLocation({ postalCode: "V6C 0A1" })).toEqual({ unitNumber: null, streetNumber: null, streetName: null, city: null, stateOrProvince: null, postalCode: "V6C 0A1", summary: null, ...NO_LISTING_DETAILS });
  });

  it.each([
    ["a street number without a street", { streetNumber: "100", city: "Vancouver", countryCode: "CA" }, "location_street_parts"],
    ["a summary alone", { summary: "Two bedrooms.", countryCode: "CA" }, "location_ungrounded"],
    ["a country that isn't one", { city: "Vancouver", countryCode: "EU" }, "location_country"],
    ["a province that isn't one", { city: "Vancouver", stateOrProvince: "British Columbia", countryCode: "CA" }, "location_region"],
    ["a ZIP code in Canada", { city: "Vancouver", postalCode: "98101", countryCode: "CA" }, "location_postal_code"],
    ["a field that isn't text", { city: 5, countryCode: "CA" }, "invalid_location"],
    ["a price without its currency", { city: "Vancouver", countryCode: "CA", listPrice: 950_000 }, "location_price_currency"],
    ["a price typed as text", { city: "Vancouver", countryCode: "CA", listPrice: "950000", listPriceCurrency: "CAD" }, "invalid_location"],
    ["a field it doesn't know", { city: "Vancouver", countryCode: "CA", latitude: 49.28 }, "invalid_location"],
    ["a list", [], "invalid_location"],
  ])("refuses %s", (_case, value, code) => {
    expect(refusal(() => readReceptionistLocation(value))).toMatchObject({ status: 400, code });
  });

  it("names the field a refusal is about", () => {
    expect(refusal(() => readReceptionistLocation({ city: "c".repeat(121), countryCode: "CA" })).message).toMatch(/^location\.city: /);
    expect(refusal(() => readReceptionistLocationPatch("Vancouver"))).toMatchObject({ code: "invalid_location", message: "location must be an object." });
  });
});

describe("readReceptionistLocationPatch", () => {
  it("keeps only the fields sent, so a summary alone leaves the address alone", () => {
    expect(readReceptionistLocationPatch({ summary: " Sold. " })).toEqual({ summary: "Sold." });
    expect(readReceptionistLocationPatch({ unitNumber: null, city: "" })).toEqual({ unitNumber: null, city: null });
  });
});

describe("receptionistLocationIssues", () => {
  it("refuses a summary past 1,000 tokens, which 2,000 characters of English stay within", () => {
    const english = "Two bedrooms, two bathrooms and a view of the water. ".repeat(37).slice(0, 2_000);
    expect(countKnowledgeTokens(english)).toBeLessThanOrEqual(1_000);
    expect(receptionistLocationIssues({ ...stored, summary: english }).issues).toEqual([]);
    // Each Han character is a token by the estimate, so 1,001 of them are one too many.
    const chinese = "两".repeat(1_001);
    expect(receptionistLocationIssues({ ...stored, summary: chinese }).issues).toEqual([expect.objectContaining({ field: "summary", code: "summary_tokens" })]);
  });

  it("reads a create's whole location, and a change's fields as sent, which the save merges and checks", () => {
    expect(readReceptionistCreateInput({ name: "100 Sample Street", location: section })).toEqual({ name: "100 Sample Street", location: stored });
    expect(readReceptionistCreateInput({ name: "100 Sample Street", location: null })).toEqual({ name: "100 Sample Street", location: null });
    expect(refusal(() => readReceptionistCreateInput({ name: "100 Sample Street", location: { streetNumber: "100", countryCode: "CA" } }))).toMatchObject({ status: 400, code: "location_street_parts" });
    // A location alone is a change; a street number alone may join the stored street.
    expect(readReceptionistIdentityPatch({ location: null })).toEqual({ location: null });
    expect(readReceptionistIdentityPatch({ location: { streetNumber: "100", countryCode: "CA" } })).toEqual({ location: { streetNumber: "100", countryCode: "CA" } });
  });
});

describe("readReceptionistHours", () => {
  const saturday = { dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 };
  const sunday = { dayOfWeek: 0, openMinutes: 720, closeMinutes: 960 };
  const windowShape = "Each opening window needs dayOfWeek, openMinutes and closeMinutes as whole numbers.";
  const listShape = "hours must be a list of up to 28 opening windows.";

  it("reads a week sorted by day and opening time, and null or an empty week as the business's hours", () => {
    expect(readReceptionistHours([saturday, sunday])).toEqual([sunday, saturday]);
    expect(readReceptionistHours(null)).toBeNull();
    expect(readReceptionistHours([])).toBeNull();
  });

  it("keeps only a window's own fields", () => {
    expect(readReceptionistHours([{ ...saturday, label: "Open house" }])).toEqual([saturday]);
  });

  it.each([
    ["a week that isn't a list", { saturday }, listShape],
    ["more than 28 windows", Array.from({ length: 29 }, (_, index) => ({ dayOfWeek: index % 7, openMinutes: Math.floor(index / 7) * 60, closeMinutes: Math.floor(index / 7) * 60 + 30 })), listShape],
    ["a window that isn't an object", [7], windowShape],
    ["a time as text", [{ ...saturday, openMinutes: "10:00" }], windowShape],
    ["a time with a fraction", [{ ...saturday, closeMinutes: 840.5 }], windowShape],
    ["a day outside the week", [{ ...saturday, dayOfWeek: 7 }], "Each day must be a weekday."],
    ["a window that closes before it opens", [{ ...saturday, closeMinutes: 540 }], "Closing time must be after opening time."],
    ["overlapping windows", [saturday, { dayOfWeek: 6, openMinutes: 780, closeMinutes: 900 }], "Opening windows on the same day can't overlap."],
    ["five windows on a day", Array.from({ length: 5 }, (_, index) => ({ dayOfWeek: 1, openMinutes: index * 60, closeMinutes: index * 60 + 30 })), "Each day can have up to 4 opening windows."],
  ])("refuses %s", (_case, value, message) => {
    expect(refusal(() => readReceptionistHours(value))).toMatchObject({ status: 400, code: "invalid_hours", message });
  });

  it("reads a create or a change with its hours", () => {
    expect(readReceptionistCreateInput({ name: "Harbour desk", hours: [saturday] })).toEqual({ name: "Harbour desk", hours: [saturday] });
    expect(readReceptionistCreateInput({ name: "Harbour desk", hours: [] })).toEqual({ name: "Harbour desk", hours: null });
    // Hours alone are a change, and null gives it the business's again.
    expect(readReceptionistIdentityPatch({ hours: null })).toEqual({ hours: null });
    expect(readReceptionistIdentityPatch({ hours: [saturday] })).toEqual({ hours: [saturday] });
    expect(refusal(() => readReceptionistIdentityPatch({ hours: "weekends" }))).toMatchObject({ status: 400, code: "invalid_hours", message: listShape });
  });
});

describe("readReceptionistStatus", () => {
  it.each(["active", "paused"])("reads %s", (status) => {
    expect(readReceptionistStatus(status)).toBe(status);
  });

  // Archiving has its own route, so it isn't a status.
  it.each(["archived", "ACTIVE", "", null, undefined])("refuses %j", (value) => {
    expect(refusal(() => readReceptionistStatus(value))).toMatchObject({ status: 400, code: "invalid_status", message: "status must be active or paused." });
  });
});

describe("readReceptionistOrder", () => {
  it("lower-cases the ids and keeps their order", () => {
    const second = randomUUID();
    expect(readReceptionistOrder([upperId, second])).toEqual([id, second]);
  });

  it.each([
    ["no list", undefined, "receptionistIds must list the receptionists in order."],
    ["an empty list", [], "receptionistIds must list the receptionists in order."],
    ["more ids than a request takes", tooMany(), "receptionistIds must list the receptionists in order."],
    ["something that isn't an id", [id, "front-desk"], "receptionistIds must list receptionist ids."],
    ["the same receptionist twice, in any letter case", [id, upperId], "A receptionist appears twice in the order."],
  ])("refuses %s", (_case, value, message) => {
    expect(refusal(() => readReceptionistOrder(value))).toMatchObject({ status: 400, code: "invalid_order", message });
  });
});

describe("readListedReceptionists", () => {
  it("allows none at all, and lower-cases the ids", () => {
    expect(readListedReceptionists([])).toEqual([]);
    expect(readListedReceptionists([upperId])).toEqual([id]);
  });

  it.each([
    ["no list", null, "receptionistIds must list the receptionists the business page shows."],
    ["more ids than a request takes", tooMany(), "receptionistIds must list the receptionists the business page shows."],
    ["something that isn't an id", [7], "receptionistIds must list receptionist ids."],
    ["the same receptionist twice", [id, upperId], "A receptionist appears twice."],
  ])("refuses %s", (_case, value, message) => {
    expect(refusal(() => readListedReceptionists(value))).toMatchObject({ status: 400, code: "invalid_listed", message });
  });
});
