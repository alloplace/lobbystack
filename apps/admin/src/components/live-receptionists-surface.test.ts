import { describe, expect, it } from "vitest";

import { NO_LISTING_DETAILS } from "@lobbystack/shared";

import en from "../../public/locales/en/receptionists.json";
import { movedReceptionistOrder, receptionistIdentityPatch, receptionistListUrl } from "./live-receptionists-surface";
import type { ReceptionistOption } from "./receptionists/receptionist-choices";
import type { ReceptionistEditorValues } from "./receptionists/receptionist-editor";
import { receptionistErrorMessage, receptionistLocationRefusal } from "./receptionists/receptionist-errors";

function receptionist(id: string, name: string, values: Partial<ReceptionistOption> = {}): ReceptionistOption {
  return { id, name, description: "", handle: null, isDefault: false, status: "active", listed: true, sortOrder: 0, locale: null, knowledgeScope: "audience", ...values };
}

const FRONT_DESK = receptionist("front", "Front desk", { isDefault: true, knowledgeScope: "all" });
const KITSILANO = receptionist("kits", "Kitsilano clinic", { handle: "kitsilano", description: "West 4th", locale: "fr" });
const ECLAIR = receptionist("eclair", "Éclair counter", { handle: "eclair" });
const STORE_2 = receptionist("store-2", "Store 2", { handle: "store-2" });
const values = (overrides: Partial<ReceptionistEditorValues> = {}): ReceptionistEditorValues => ({ name: "Kitsilano clinic", description: "West 4th", handle: "kitsilano", locale: "fr", knowledgeScope: "audience", listed: true, copyFromId: null, location: null, ...overrides });
const SAMPLE_STREET = { unitNumber: null, streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: null, ...NO_LISTING_DETAILS };

describe("the table's API address", () => {
  it("asks for the receptionists that aren't archived, a status, a search and a page", () => {
    expect(receptionistListUrl("business", { status: "all", search: "", page: 1, pageSize: 10 })).toBe("/api/receptionists?businessId=business&page=1&pageSize=10");
    expect(receptionistListUrl("business", { status: "paused", search: "west 4th", page: 2, pageSize: 20 })).toBe("/api/receptionists?businessId=business&status=paused&search=west+4th&page=2&pageSize=20");
  });

  it("asks for the archived ones as their own view", () => {
    expect(receptionistListUrl("a&b", { status: "archived", search: "", page: 1, pageSize: 10 })).toBe("/api/receptionists?businessId=a%26b&view=archived&page=1&pageSize=10");
  });
});

describe("what an edit sends", () => {
  it("is only what changed", () => {
    expect(receptionistIdentityPatch(KITSILANO, values())).toEqual({});
    expect(receptionistIdentityPatch(KITSILANO, values({ name: "Kitsilano", locale: null, listed: false, knowledgeScope: "all" }))).toEqual({ name: "Kitsilano", locale: null, listed: false, knowledgeScope: "all" });
    expect(receptionistIdentityPatch(KITSILANO, values({ handle: "kits", description: "" }))).toEqual({ handle: "kits", description: "" });
  });

  it("keeps the page address when it is emptied", () => {
    expect(receptionistIdentityPatch(KITSILANO, values({ handle: "" }))).toEqual({});
  });

  it("never changes the default receptionist's page, language or listing", () => {
    expect(receptionistIdentityPatch(FRONT_DESK, { name: "Reception", description: "Everything", handle: "front", locale: "es", knowledgeScope: "audience", listed: false, copyFromId: null, location: null })).toEqual({ name: "Reception", description: "Everything", knowledgeScope: "audience" });
  });
});

describe("what an edit sends about the location", () => {
  const located = { ...KITSILANO, location: { ...SAMPLE_STREET, updatedAt: "2026-12-01T18:30:00.000Z" } };

  it("sends nothing when the location is as saved, or still none", () => {
    expect(receptionistIdentityPatch(located, values({ location: SAMPLE_STREET }))).toEqual({});
    expect(receptionistIdentityPatch(KITSILANO, values({ location: null }))).toEqual({});
    expect(receptionistIdentityPatch({ ...KITSILANO, location: null }, values())).toEqual({});
  });

  // A field changed since the dialog opened, by the API or another tab, keeps its new value unless this edit changes it too.
  it("sends only the fields that changed, null for one cleared, and null to remove the location", () => {
    const moved = { ...SAMPLE_STREET, streetNumber: "102", summary: "Next door." };
    expect(receptionistIdentityPatch(located, values({ location: moved }))).toEqual({ location: { streetNumber: "102", summary: "Next door." } });
    expect(receptionistIdentityPatch(located, values({ location: { ...SAMPLE_STREET, postalCode: null } }))).toEqual({ location: { postalCode: null } });
    expect(receptionistIdentityPatch(located, values({ location: null }))).toEqual({ location: null });
  });

  it("sends a new location's fields that have a value", () => {
    const fields = { streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA" };
    expect(receptionistIdentityPatch(KITSILANO, values({ location: SAMPLE_STREET }))).toEqual({ location: fields });
  });

  it("changes the default receptionist's location like any other's", () => {
    expect(receptionistIdentityPatch(FRONT_DESK, values({ name: "Front desk", description: "", knowledgeScope: "all", location: SAMPLE_STREET }))).toEqual({ location: { streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA" } });
  });
});

describe("what an edit sends about the opening hours", () => {
  const SATURDAY = [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }];

  it("sends nothing when they are as saved, or still the business's", () => {
    expect(receptionistIdentityPatch({ ...KITSILANO, hours: SATURDAY }, values({ hours: SATURDAY.map((window) => ({ ...window })) }))).toEqual({});
    expect(receptionistIdentityPatch({ ...KITSILANO, hours: null }, values({ hours: null }))).toEqual({});
    expect(receptionistIdentityPatch(KITSILANO, values({ hours: null }))).toEqual({});
  });

  it("sends the whole week when it changed, and null for the business's again", () => {
    expect(receptionistIdentityPatch(KITSILANO, values({ hours: SATURDAY }))).toEqual({ hours: SATURDAY });
    const later = [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 900 }];
    expect(receptionistIdentityPatch({ ...KITSILANO, hours: SATURDAY }, values({ hours: later }))).toEqual({ hours: later });
    expect(receptionistIdentityPatch({ ...KITSILANO, hours: SATURDAY }, values({ hours: null }))).toEqual({ hours: null });
  });

  it("never sends the default receptionist's, which keeps the business's", () => {
    expect(receptionistIdentityPatch(FRONT_DESK, values({ name: "Front desk", description: "", knowledgeScope: "all", hours: SATURDAY }))).toEqual({});
  });
});

describe("the order", () => {
  const all = [FRONT_DESK, KITSILANO, ECLAIR, STORE_2];

  it("moves one receptionist a place, the default staying first", () => {
    expect(movedReceptionistOrder(all, ECLAIR.id, -1)).toEqual([FRONT_DESK.id, ECLAIR.id, KITSILANO.id, STORE_2.id]);
    expect(movedReceptionistOrder(all, ECLAIR.id, 1)).toEqual([FRONT_DESK.id, KITSILANO.id, STORE_2.id, ECLAIR.id]);
  });

  it("goes no further than the ends, and never moves the default", () => {
    expect(movedReceptionistOrder(all, KITSILANO.id, -1)).toBeNull();
    expect(movedReceptionistOrder(all, STORE_2.id, 1)).toBeNull();
    expect(movedReceptionistOrder(all, FRONT_DESK.id, 1)).toBeNull();
    expect(movedReceptionistOrder(all, "gone", 1)).toBeNull();
  });
});

describe("a refused change, in the dashboard's language", () => {
  const t = (key: string, options: Record<string, string>) => {
    const [section, name] = key.split(".") as [keyof typeof en, string];
    const text = (en[section] as Record<string, string>)[name] ?? key;
    return text.replace(/\{\{(\w+)\}\}/g, (_, variable: string) => options[variable] ?? "");
  };
  const refusal = (code: string) => Object.assign(new Error("English words from the server."), { code });

  it("explains the plan's limit, and what would raise it: a plan to buy, Enterprise through sales, or nothing", () => {
    expect(receptionistErrorMessage(refusal("receptionist_limit"), t, "add", { limit: 1, upgrade: "plan" })).toBe(en.errors.limitOne);
    expect(receptionistErrorMessage(refusal("receptionist_limit"), t, "resume", { limit: 3, upgrade: "plan" })).toBe(en.errors.limit);
    expect(receptionistErrorMessage(refusal("receptionist_limit"), t, "add", { limit: 1, upgrade: "sales" })).toBe(en.errors.limitOneSales);
    expect(receptionistErrorMessage(refusal("receptionist_limit"), t, "resume", { limit: 5, upgrade: "sales" })).toBe(en.errors.limitSales);
    expect(receptionistErrorMessage(refusal("receptionist_limit"), t, "resume", { limit: 50, upgrade: null })).toBe(en.errors.limitNone);
    // Before the page has the allowance, the plan's words.
    expect(receptionistErrorMessage(refusal("receptionist_limit"), t, "resume")).toBe(en.errors.limit);
  });

  it("says why the default receptionist can't do what was asked", () => {
    expect(receptionistErrorMessage(refusal("default_receptionist"), t, "pause")).toBe(en.errors.defaultPaused);
    expect(receptionistErrorMessage(refusal("default_receptionist"), t, "archive")).toBe(en.errors.defaultArchived);
    expect(receptionistErrorMessage(refusal("default_receptionist"), t, "edit")).toBe(en.errors.defaultListed);
    expect(receptionistErrorMessage(refusal("default_receptionist"), t, "order")).toBe(en.errors.generic);
  });

  it("names the other refusals the server sends", () => {
    expect(receptionistErrorMessage(refusal("handle_taken"), t, "edit")).toBe(en.errors.handleTaken);
    expect(receptionistErrorMessage(refusal("receptionist_cap"), t, "restore")).toBe(en.errors.cap);
    expect(receptionistErrorMessage(refusal("receptionist_paused"), t, "make_default")).toBe(en.errors.resumeFirst);
    expect(receptionistErrorMessage(refusal("receptionist_not_found"), t, "pause")).toBe(en.errors.notFound);
    expect(receptionistErrorMessage(refusal("invalid_handle"), t, "add")).toBe(en.errors.invalid);
  });

  it("names what the server found wrong with a location", () => {
    expect(receptionistErrorMessage(refusal("location_country"), t, "add")).toBe(en.errors.locationCountry);
    expect(receptionistErrorMessage(refusal("location_ungrounded"), t, "edit")).toBe(en.errors.locationUngrounded);
    expect(receptionistErrorMessage(refusal("location_street_parts"), t, "edit")).toBe(en.errors.locationStreetParts);
    expect(receptionistErrorMessage(refusal("location_region"), t, "edit")).toBe(en.errors.locationRegion);
    expect(receptionistErrorMessage(refusal("location_postal_code"), t, "edit")).toBe(en.errors.locationPostalCode);
    expect(receptionistErrorMessage(refusal("location_summary_tokens"), t, "edit")).toBe(en.errors.locationSummaryTokens);
    expect(receptionistErrorMessage(refusal("invalid_location"), t, "add")).toBe(en.errors.invalid);
  });

  it("names a listing's own words: its address needed, and About this listing too long", () => {
    expect(receptionistErrorMessage(refusal("location_listing_address"), t, "add")).toBe(en.errors.locationListingAddress);
    expect(receptionistErrorMessage(refusal("location_summary_tokens"), t, "edit", undefined, { listings: true })).toBe(en.errors.listingSummaryTokens);
    expect(receptionistErrorMessage(refusal("location_summary_tokens"), t, "edit", undefined, { listings: false })).toBe(en.errors.locationSummaryTokens);
    // A save that sent no location marks the street, which a listing's address starts with.
    expect(receptionistLocationRefusal(refusal("location_listing_address"), null)).toEqual({ field: "streetName", code: "listing_address", value: null });
  });

  it("explains a listing's price without its currency and an area without its units, and marks the field", () => {
    expect(receptionistErrorMessage(refusal("location_price_currency"), t, "edit")).toBe(en.errors.locationPriceCurrency);
    expect(receptionistErrorMessage(refusal("location_area_units"), t, "edit")).toBe(en.errors.locationAreaUnits);
    const sent = { ...SAMPLE_STREET, listPrice: 900_000 };
    expect(receptionistLocationRefusal(refusal("location_price_currency"), sent)).toEqual({ field: "listPriceCurrency", code: "price_currency", value: null });
  });

  it("names the Location field a refusal is about, with the value that was refused, so the dialog marks it", () => {
    const sent = { unitNumber: null, streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: "A long note.", ...NO_LISTING_DETAILS };
    expect(receptionistLocationRefusal(refusal("location_summary_tokens"), sent)).toEqual({ field: "summary", code: "summary_tokens", value: "A long note." });
    expect(receptionistLocationRefusal(refusal("location_postal_code"), sent)).toEqual({ field: "postalCode", code: "postal_code", value: "V6C 0A1" });
    // A refusal of something else, or a save that sent no location, marks nothing.
    expect(receptionistLocationRefusal(refusal("handle_taken"), sent)).toBeNull();
    expect(receptionistLocationRefusal(refusal("location_summary_tokens"), null)).toBeNull();
    expect(receptionistLocationRefusal(null, sent)).toBeNull();
  });

  it("gives a logged failure's error ID, and a general message for anything else", () => {
    expect(receptionistErrorMessage(Object.assign(new Error("Request failed."), { errorId: "4f1c" }), t, "add")).toBe(`${en.errors.generic} Error ID: 4f1c`);
    expect(receptionistErrorMessage(refusal("something_new"), t, "add")).toBe(en.errors.generic);
    expect(receptionistErrorMessage(new TypeError("Failed to fetch"), t, "add")).toBe(en.errors.generic);
    expect(receptionistErrorMessage(null, t, "add")).toBe(en.errors.generic);
  });
});
