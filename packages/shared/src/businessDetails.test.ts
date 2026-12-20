import { describe, expect, it } from "vitest";

import { businessDetailsSchema, DEFAULT_BUSINESS_COUNTRY, OWNER_NAME_MAX_LENGTH } from "./businessDetails";

describe("business details from the first onboarding step", () => {
  it("tidies the owner's name and the address, and reads the country in capitals", () => {
    expect(businessDetailsSchema.parse({ ownerName: "  Jordan   Lee ", address: { line1: " 418  Larkspur Street ", postalCode: " V5T 1A1 ", countryCode: "ca" } })).toEqual({
      ownerName: "Jordan Lee",
      address: { line1: "418 Larkspur Street", postalCode: "V5T 1A1", countryCode: "CA" },
    });
  });

  it("keeps an empty or missing part as null, so the step clears what the owner cleared", () => {
    expect(businessDetailsSchema.parse({ ownerName: "  ", address: { line1: "", postalCode: null } })).toEqual({
      ownerName: null,
      address: { line1: null, postalCode: null, countryCode: null },
    });
    expect(businessDetailsSchema.parse({ ownerName: null, address: {} })).toEqual({ ownerName: null, address: { line1: null, postalCode: null, countryCode: null } });
  });

  it("leaves out a detail that wasn't sent, so the save keeps it as it is", () => {
    expect(businessDetailsSchema.parse({})).toEqual({});
    expect(businessDetailsSchema.parse({ ownerName: "Jordan Lee" })).toEqual({ ownerName: "Jordan Lee" });
    expect(businessDetailsSchema.parse({ address: { countryCode: "us" } })).toEqual({ address: { line1: null, postalCode: null, countryCode: "US" } });
  });

  it("refuses a country that isn't a two-letter code", () => {
    const result = businessDetailsSchema.safeParse({ address: { countryCode: "Canada" } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: ["address", "countryCode"], message: "Use a two-letter country code, such as CA." });
  });

  it("refuses a name past the limit, or one that isn't plain text", () => {
    expect(businessDetailsSchema.safeParse({ ownerName: "a".repeat(OWNER_NAME_MAX_LENGTH) }).success).toBe(true);
    expect(businessDetailsSchema.safeParse({ ownerName: "a".repeat(OWNER_NAME_MAX_LENGTH + 1) }).success).toBe(false);
    const unsafe = businessDetailsSchema.safeParse({ ownerName: "Jordan\u0007Lee" });
    expect(unsafe.error?.issues[0]).toMatchObject({ path: ["ownerName"], message: "Use plain text." });
    expect(businessDetailsSchema.safeParse({ ownerName: 42 }).success).toBe(false);
  });

  it("takes only the parts of the address the step asks for, and nothing else", () => {
    expect(businessDetailsSchema.safeParse({ address: { city: "Vancouver" } }).success).toBe(false);
    expect(businessDetailsSchema.safeParse({ ownerName: "Jordan Lee", website: "example.com" }).success).toBe(false);
    expect(businessDetailsSchema.safeParse({ address: "418 Larkspur Street" }).success).toBe(false);
  });

  it("offers Canada when the browser names no country", () => {
    expect(DEFAULT_BUSINESS_COUNTRY).toBe("CA");
  });
});
