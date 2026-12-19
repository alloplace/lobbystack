import { describe, expect, it } from "vitest";

import {
  checkReceptionistLocation,
  isEmptyLocation,
  listingAddressIssue,
  LOCATION_COUNTRY_CODES,
  locationAddress,
  locationAddressKey,
  locationFromSignUpAddress,
  locationPlace,
  listingDetailsOf,
  LISTING_STANDARD_STATUSES,
  locationUnitLine,
  NO_LISTING_DETAILS,
  normalizeLocationPostalCode,
  receptionistLocationIssueFromCode,
  receptionistLocationPatchSchema,
  streetLineParts,
  type ReceptionistLocationFields,
} from "./receptionistLocations";

const listing: ReceptionistLocationFields = {
  unitNumber: "1504",
  streetNumber: "100",
  streetName: "Sample Street",
  city: "Vancouver",
  stateOrProvince: "BC",
  postalCode: "V6C 0A1",
  countryCode: "CA",
  summary: "For sale, asking $1,299,000.",
  ...NO_LISTING_DETAILS,
};

const blank: ReceptionistLocationFields = { unitNumber: null, streetNumber: null, streetName: null, city: null, stateOrProvince: null, postalCode: null, countryCode: "CA", summary: null, ...NO_LISTING_DETAILS };

describe("a location's fields", () => {
  it("cleans text as the business page does: one line, invisible characters out, empty as null", () => {
    const parsed = receptionistLocationPatchSchema.parse({ streetName: "  100­ Sample\n\tStreet ", city: "   ", unitNumber: "", countryCode: " ca ", summary: "  Two bedrooms.\r\n\r\n\r\n\r\nNew roof.  " });
    expect(parsed).toEqual({ streetName: "100 Sample Street", city: null, unitNumber: null, countryCode: "CA", summary: "Two bedrooms.\n\nNew roof." });
  });

  it("refuses text that would hide what's around it, and fields past their length", () => {
    expect(receptionistLocationPatchSchema.safeParse({ streetName: "Main‮Street" }).success).toBe(false);
    expect(receptionistLocationPatchSchema.safeParse({ unitNumber: "x".repeat(21) }).success).toBe(false);
    expect(receptionistLocationPatchSchema.safeParse({ summary: "x".repeat(2_001) }).success).toBe(false);
    expect(receptionistLocationPatchSchema.safeParse({ summary: "x".repeat(2_000) }).success).toBe(true);
    expect(receptionistLocationPatchSchema.safeParse({ countryCode: "Canada" }).success).toBe(false);
  });

  it("refuses fields it doesn't know", () => {
    expect(receptionistLocationPatchSchema.safeParse({ street: "Main" }).success).toBe(false);
  });

  it("keeps a field made only of joiners as null, and joiners inside words as they are", () => {
    const parsed = receptionistLocationPatchSchema.parse({ summary: "\u200C\u200D \u200D", city: "\u200D", streetName: "Teh\u200Cran Street" });
    expect(parsed).toEqual({ summary: null, city: null, streetName: "Teh\u200Cran Street" });
  });
});

describe("checking a location", () => {
  it("passes a full listing address and spells it as listings do", () => {
    const { location, issues } = checkReceptionistLocation({ ...listing, stateOrProvince: "bc", postalCode: "v6c0a1", countryCode: "ca" });
    expect(issues).toEqual([]);
    expect(location).toMatchObject({ stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA" });
  });

  it("grounds a receptionist by its postal code alone, or its city alone", () => {
    expect(checkReceptionistLocation({ ...blank, postalCode: "V6C 0A1" }).issues).toEqual([]);
    expect(checkReceptionistLocation({ ...blank, city: "Vancouver" }).issues).toEqual([]);
  });

  it("asks for a street, a city or a postal code when there's none, even with a summary", () => {
    expect(checkReceptionistLocation({ ...blank, summary: "Corner unit." }).issues).toEqual([expect.objectContaining({ field: "streetName", code: "ungrounded" })]);
  });

  it("asks for the street a unit or street number is on", () => {
    expect(checkReceptionistLocation({ ...blank, city: "Vancouver", unitNumber: "1504" }).issues).toEqual([expect.objectContaining({ code: "street_parts" })]);
    expect(checkReceptionistLocation({ ...blank, city: "Vancouver", streetNumber: "100" }).issues).toEqual([expect.objectContaining({ code: "street_parts" })]);
    // A number alone says what's missing first.
    expect(checkReceptionistLocation({ ...blank, streetNumber: "100" }).issues.map((issue) => issue.code)).toEqual(["street_parts", "ungrounded"]);
  });

  it("takes a province or state from Canada's and the United States' lists, and any region elsewhere", () => {
    expect(checkReceptionistLocation({ ...listing, stateOrProvince: "British Columbia" }).issues).toEqual([expect.objectContaining({ field: "stateOrProvince", code: "region" })]);
    expect(checkReceptionistLocation({ ...listing, stateOrProvince: "WA" }).issues).toEqual([expect.objectContaining({ code: "region" })]);
    expect(checkReceptionistLocation({ ...blank, city: "Seattle", stateOrProvince: "wa", countryCode: "US" }).location.stateOrProvince).toBe("WA");
    expect(checkReceptionistLocation({ ...blank, city: "Lyon", stateOrProvince: "Auvergne-Rhône-Alpes", countryCode: "FR" }).issues).toEqual([]);
  });

  it("checks Canadian postal codes and ZIP codes, and keeps other countries' as written in upper case", () => {
    expect(checkReceptionistLocation({ ...blank, postalCode: "V6C 0A", countryCode: "CA" }).issues).toEqual([expect.objectContaining({ field: "postalCode", code: "postal_code" })]);
    expect(checkReceptionistLocation({ ...blank, postalCode: "9810", countryCode: "US" }).issues).toEqual([expect.objectContaining({ code: "postal_code" })]);
    expect(checkReceptionistLocation({ ...blank, postalCode: "98101 1234", countryCode: "US" }).location.postalCode).toBe("98101-1234");
    expect(checkReceptionistLocation({ ...blank, postalCode: "sw1a 1aa", countryCode: "GB" })).toEqual({ location: expect.objectContaining({ postalCode: "SW1A 1AA" }), issues: [] });
  });

  it("takes a country from the list only, never a code Intl merely knows", () => {
    expect(LOCATION_COUNTRY_CODES.has("XK")).toBe(true);
    expect(LOCATION_COUNTRY_CODES.size).toBe(252);
    for (const code of ["EU", "UN", "ZZ", "UK"]) expect(checkReceptionistLocation({ ...blank, city: "Somewhere", countryCode: code }).issues).toEqual([expect.objectContaining({ field: "countryCode", code: "country" })]);
  });

  it("reads a refusal's location_<issue> code back as the issue and the field it names", () => {
    expect(receptionistLocationIssueFromCode("location_summary_tokens")).toEqual({ field: "summary", code: "summary_tokens" });
    expect(receptionistLocationIssueFromCode("location_street_parts")).toEqual({ field: "streetName", code: "street_parts" });
    expect(receptionistLocationIssueFromCode("location_ungrounded")).toEqual({ field: "streetName", code: "ungrounded" });
    expect(receptionistLocationIssueFromCode("location_region")).toEqual({ field: "stateOrProvince", code: "region" });
    expect(receptionistLocationIssueFromCode("location_postal_code")).toEqual({ field: "postalCode", code: "postal_code" });
    expect(receptionistLocationIssueFromCode("location_country")).toEqual({ field: "countryCode", code: "country" });
    expect(receptionistLocationIssueFromCode("location_listing_address")).toEqual({ field: "streetName", code: "listing_address" });
    for (const code of ["invalid_location", "location_", "location_toString", "handle_taken", undefined, null, 7]) expect(receptionistLocationIssueFromCode(code)).toBeNull();
  });

  it("normalizes postal codes per country", () => {
    expect(normalizeLocationPostalCode(" v6c-0a1 ", "CA")).toBe("V6C 0A1");
    expect(normalizeLocationPostalCode("98101", "US")).toBe("98101");
    expect(normalizeLocationPostalCode("1010 ab", "NL")).toBe("1010 AB");
  });

  it("keeps a postal code as typed when its capitals would run past the field's length, so it is never refused by the database", () => {
    const typed = "\u00DF".repeat(20);
    const checked = checkReceptionistLocation({ ...blank, city: "Berlin", countryCode: "DE", postalCode: typed });
    expect(checked.issues).toEqual([]);
    expect(checked.location.postalCode).toBe(typed);
    expect(normalizeLocationPostalCode("\u00DFx1", "DE")).toBe("SSX1");
  });
});

describe("a location as an address", () => {
  it("puts the street with its number on line 1 and the unit on line 2", () => {
    expect(locationAddress(listing)).toEqual({ line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" });
  });

  it("writes a unit of one word as Unit, and one that names its own kind as written", () => {
    expect(locationUnitLine("PH3")).toBe("Unit PH3");
    expect(locationUnitLine("Suite 200")).toBe("Suite 200");
    expect(locationUnitLine("app. 1504")).toBe("app. 1504");
    expect(locationUnitLine("#5")).toBe("#5");
    // A page names the unit in its own language; a unit typed with its word stays as typed.
    const french = (unit: string) => `Unité ${unit}`;
    expect(locationUnitLine("1504", french)).toBe("Unité 1504");
    expect(locationUnitLine("bureau 200", french)).toBe("bureau 200");
  });

  it("has no street line when the street is withheld", () => {
    expect(locationAddress({ ...blank, city: "Vancouver", postalCode: "V6C 0A1" })).toEqual({ line1: null, line2: null, city: "Vancouver", region: null, postalCode: "V6C 0A1", countryCode: "CA" });
  });

  it("names a place by its street and city, the city alone, else its postal code", () => {
    expect(locationPlace(locationAddress(listing))).toBe("100 Sample Street, Vancouver");
    expect(locationPlace({ line1: null, city: "Vancouver", postalCode: "V6C 0A1" })).toBe("Vancouver");
    expect(locationPlace({ line1: null, city: null, postalCode: "V6C 0A1" })).toBe("V6C 0A1");
    expect(locationPlace({ line1: null, city: null, postalCode: null })).toBeNull();
  });

  // Two listings in one building must not read the same in a prompt or the search.
  it("puts the unit first when asked, and only beside a street", () => {
    expect(locationPlace(locationAddress(listing), { withUnit: true })).toBe("Unit 1504, 100 Sample Street, Vancouver");
    expect(locationPlace({ line1: "100 Sample Street", line2: null, city: "Vancouver", postalCode: null }, { withUnit: true })).toBe("100 Sample Street, Vancouver");
    expect(locationPlace({ line1: null, line2: "Unit 1504", city: "Vancouver", postalCode: null }, { withUnit: true })).toBe("Vancouver");
  });

  it("calls a location of only a country empty", () => {
    expect(isEmptyLocation(blank)).toBe(true);
    expect(isEmptyLocation({ ...blank, summary: "Corner unit." })).toBe(false);
  });
});

describe("a listing's address", () => {
  it("is required: none, or only a country, asks for the street, city or postal code", () => {
    for (const location of [null, blank]) {
      expect(listingAddressIssue(location)).toEqual({ field: "streetName", code: "listing_address", message: "A listing needs its address: give its street, city or postal code." });
    }
  });

  it("leaves a location with any part of an address, or only a summary, to the location's own check", () => {
    expect(listingAddressIssue(listing)).toBeNull();
    expect(listingAddressIssue({ ...blank, postalCode: "V6C 0A1" })).toBeNull();
    // A summary alone is a location the location's own check refuses as ungrounded.
    expect(listingAddressIssue({ ...blank, summary: "Corner unit." })).toBeNull();
    expect(checkReceptionistLocation({ ...blank, summary: "Corner unit." }).issues.map((issue) => issue.code)).toEqual(["ungrounded"]);
  });
});

describe("a listing's details", () => {
  it("are RESO's StandardStatus values in snake case", () => {
    expect(LISTING_STANDARD_STATUSES).toEqual(["coming_soon", "active", "active_under_contract", "pending", "closed", "hold", "withdrawn", "expired", "canceled"]);
  });

  it("take the asking price rounded to cents with its currency, and counts and years as whole numbers", () => {
    expect(receptionistLocationPatchSchema.parse({ listPrice: 1_299_000.004, listPriceCurrency: " cad ", standardStatus: "active", bedroomsTotal: 2, bathroomsTotalInteger: 2, livingArea: 1_150.5, livingAreaUnits: "square_feet", yearBuilt: 2015, listingId: "  R1234567 " }))
      .toEqual({ listPrice: 1_299_000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 2, bathroomsTotalInteger: 2, livingArea: 1_150.5, livingAreaUnits: "square_feet", yearBuilt: 2015, listingId: "R1234567" });
    // null or an empty code clears a detail.
    expect(receptionistLocationPatchSchema.parse({ listPrice: null, listPriceCurrency: "", standardStatus: null, listingId: "" })).toEqual({ listPrice: null, listPriceCurrency: null, standardStatus: null, listingId: null });
  });

  it("refuse a price of nothing or past a trillion, a currency nobody uses, and counts, areas or years out of range", () => {
    for (const patch of [
      { listPrice: 0 }, { listPrice: 0.004 }, { listPrice: -5 }, { listPrice: 1e12 }, { listPrice: Number.POSITIVE_INFINITY }, { listPrice: "1299000" },
      { listPriceCurrency: "CA$" }, { listPriceCurrency: "ZZZ" }, { listPriceCurrency: "CADX" },
      { standardStatus: "sold" }, { standardStatus: "Active" },
      { bedroomsTotal: 100 }, { bedroomsTotal: -1 }, { bedroomsTotal: 2.5 }, { bathroomsTotalInteger: 1.5 },
      { livingArea: 0 }, { livingArea: 100_000_000 }, { livingAreaUnits: "acres" },
      { yearBuilt: 999 }, { yearBuilt: 2101 }, { yearBuilt: 1999.5 },
      { listingId: "x".repeat(41) },
    ]) {
      expect(receptionistLocationPatchSchema.safeParse(patch).success, JSON.stringify(patch)).toBe(false);
    }
  });

  it("ask for the currency of a price and the units of an area, and drop a currency or units left without one", () => {
    const priced = { ...listing, listPrice: 1_299_000, listPriceCurrency: null };
    expect(checkReceptionistLocation(priced).issues).toEqual([{ field: "listPriceCurrency", code: "price_currency", message: "Choose the asking price's currency, such as CAD." }]);
    expect(checkReceptionistLocation({ ...listing, livingArea: 1_150, livingAreaUnits: null }).issues).toEqual([{ field: "livingAreaUnits", code: "area_units", message: "Choose square feet or square metres for the living area." }]);
    // A caller that skips the field schemas still gets the stored spelling, or the refusal.
    expect(checkReceptionistLocation({ ...listing, listPrice: 1_299_000, listPriceCurrency: " cad " }).location.listPriceCurrency).toBe("CAD");
    expect(checkReceptionistLocation({ ...listing, listPrice: 1_299_000, listPriceCurrency: "ZZZ" }).issues).toEqual([{ field: "listPriceCurrency", code: "price_currency", message: "Use a three-letter currency code, such as CAD." }]);
    const alone = checkReceptionistLocation({ ...listing, listPriceCurrency: "CAD", livingAreaUnits: "square_meters" });
    expect(alone.issues).toEqual([]);
    expect(alone.location).toMatchObject({ listPrice: null, listPriceCurrency: null, livingArea: null, livingAreaUnits: null });
    expect(receptionistLocationIssueFromCode("location_price_currency")).toEqual({ field: "listPriceCurrency", code: "price_currency" });
    expect(receptionistLocationIssueFromCode("location_area_units")).toEqual({ field: "livingAreaUnits", code: "area_units" });
  });

  it("count as something said, so details alone ask for the address they're about", () => {
    expect(isEmptyLocation({ ...blank, bedroomsTotal: 0 })).toBe(false);
    expect(isEmptyLocation({ ...blank, standardStatus: "active" })).toBe(false);
    expect(checkReceptionistLocation({ ...blank, standardStatus: "active" }).issues.map((issue) => issue.code)).toEqual(["ungrounded"]);
  });

  it("go into the snapshot with only the details set, and nothing when none is", () => {
    expect(listingDetailsOf(listing)).toBeUndefined();
    expect(listingDetailsOf({ ...listing, listPrice: 1_299_000, listPriceCurrency: "CAD", bedroomsTotal: 0, standardStatus: "pending" }))
      .toEqual({ listPrice: 1_299_000, listPriceCurrency: "CAD", bedroomsTotal: 0, standardStatus: "pending" });
    // A price without its currency, as a stored row never has, says nothing about money.
    expect(listingDetailsOf({ ...listing, listPrice: 1_299_000 })).toBeUndefined();
  });
});

describe("two receptionists at the same address", () => {
  const street = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", postalCode: "V6C 0A1" };

  it("compare the unit, street number, street, city and postal code, with case and spaces ignored", () => {
    expect(locationAddressKey(street)).toBe(locationAddressKey({ unitNumber: " 1504", streetNumber: "100", streetName: "SAMPLE  street", city: "vancouver ", postalCode: "v6c0a1" }));
    expect(locationAddressKey(street)).not.toBe(locationAddressKey({ ...street, unitNumber: "1505" }));
    expect(locationAddressKey(street)).not.toBe(locationAddressKey({ ...street, unitNumber: null }));
    expect(locationAddressKey(street)).not.toBe(locationAddressKey({ ...street, streetNumber: "22" }));
    expect(locationAddressKey(street)).not.toBe(locationAddressKey({ ...street, city: "Burnaby" }));
    expect(locationAddressKey(street)).not.toBe(locationAddressKey({ ...street, postalCode: null }));
  });

  it("match a postal code typed with a hyphen, or without one, to the one saved", () => {
    const street = { unitNumber: null, streetNumber: "100", streetName: "Sample Street", city: "Seattle", postalCode: "98101-1234" };
    expect(locationAddressKey(street)).toBe(locationAddressKey({ ...street, postalCode: "981011234" }));
    expect(locationAddressKey(street)).toBe(locationAddressKey({ ...street, postalCode: "98101 1234" }));
    expect(locationAddressKey({ ...street, city: "Vancouver", postalCode: "V6C 0A1" })).toBe(locationAddressKey({ ...street, city: "Vancouver", postalCode: "V6C-0A1" }));
    expect(locationAddressKey(street)).not.toBe(locationAddressKey({ ...street, postalCode: "98101" }));
  });

  it("never match without a street: a city or a postal code alone is an area, not an address", () => {
    expect(locationAddressKey({ unitNumber: null, streetNumber: null, streetName: null, city: "Vancouver", postalCode: "V6C 0A1" })).toBeNull();
    expect(locationAddressKey({ unitNumber: null, streetNumber: null, streetName: "   ", city: "Vancouver", postalCode: null })).toBeNull();
  });

  it("keep each part apart, so parts that run together don't match", () => {
    expect(locationAddressKey({ ...street, unitNumber: "1", streetNumber: "504" })).not.toBe(locationAddressKey({ ...street, unitNumber: "15", streetNumber: "04" }));
  });
});

describe("the address typed at sign-up, as the first listing's location", () => {
  it("splits the street number from the street name, and in Canada a unit written before it with a dash", () => {
    expect(streetLineParts("100 Sample Street", "CA")).toEqual({ unitNumber: null, streetNumber: "100", streetName: "Sample Street" });
    expect(streetLineParts("1504-100 Sample Street", "CA")).toEqual({ unitNumber: "1504", streetNumber: "100", streetName: "Sample Street" });
    expect(streetLineParts(" 22A Other Road ", "CA")).toEqual({ unitNumber: null, streetNumber: "22A", streetName: "Other Road" });
    expect(streetLineParts("100, rue Sample", "CA")).toEqual({ unitNumber: null, streetNumber: "100", streetName: "rue Sample" });
    // A line without a number in front, or a number alone, is all street.
    expect(streetLineParts("Sample Street", "CA")).toEqual({ unitNumber: null, streetNumber: null, streetName: "Sample Street" });
    expect(streetLineParts("100", "CA")).toEqual({ unitNumber: null, streetNumber: null, streetName: "100" });
  });

  it("keeps two numbers joined by a dash as one street number outside Canada, as Queens writes its addresses", () => {
    expect(streetLineParts("123-45 Main Street", "US")).toEqual({ unitNumber: null, streetNumber: "123-45", streetName: "Main Street" });
    expect(streetLineParts("123-45 Main Street", null)).toEqual({ unitNumber: null, streetNumber: "123-45", streetName: "Main Street" });
    expect(streetLineParts("1504-100 Sample Street", "ca")).toEqual({ unitNumber: "1504", streetNumber: "100", streetName: "Sample Street" });
    expect(streetLineParts("22 Other Road", "US")).toEqual({ unitNumber: null, streetNumber: "22", streetName: "Other Road" });
    expect(locationFromSignUpAddress({ line1: "123-45 Main Street", postalCode: "11415", countryCode: "us" })).toEqual({ ...blank, streetNumber: "123-45", streetName: "Main Street", postalCode: "11415", countryCode: "US" });
  });

  it("takes the street line, the postal code and the country, cleaned as the dashboard saves them", () => {
    expect(locationFromSignUpAddress({ line1: "1504-100 Sample Street", postalCode: "v6c0a1", countryCode: "ca" })).toEqual({ ...blank, unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", postalCode: "V6C 0A1" });
    expect(locationFromSignUpAddress({ line1: null, postalCode: "V6C 0A1", countryCode: "CA" })).toEqual({ ...blank, postalCode: "V6C 0A1" });
    expect(locationFromSignUpAddress({ line1: "22 Other Road", postalCode: null, countryCode: "US" })).toEqual({ ...blank, streetNumber: "22", streetName: "Other Road", countryCode: "US" });
  });

  it("leaves out a part the rules refuse, and gives nothing without a place or a country", () => {
    // A postal code that isn't in the country's form goes; the street stays.
    expect(locationFromSignUpAddress({ line1: "100 Sample Street", postalCode: "12345", countryCode: "CA" })).toEqual({ ...blank, streetNumber: "100", streetName: "Sample Street" });
    // A street past its length goes, with the number that was on it.
    expect(locationFromSignUpAddress({ line1: `100 ${"Long ".repeat(50)}Street`, postalCode: "V6C 0A1", countryCode: "CA" })).toEqual({ ...blank, postalCode: "V6C 0A1" });
    expect(locationFromSignUpAddress({ line1: null, postalCode: "12345", countryCode: "CA" })).toBeNull();
    expect(locationFromSignUpAddress({ line1: "  ", postalCode: "", countryCode: "CA" })).toBeNull();
    expect(locationFromSignUpAddress({ line1: "100 Sample Street", postalCode: null, countryCode: null })).toBeNull();
    expect(locationFromSignUpAddress({ line1: "100 Sample Street", postalCode: null, countryCode: "ZZ" })).toBeNull();
  });
});
