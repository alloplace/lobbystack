import { describe, expect, it } from "vitest";

import { getSafeOnboardingErrorMessage, refusedBusinessDetail } from "./onboarding-errors";

const t = (key: string, options?: Record<string, unknown>): string => options ? `${key} ${JSON.stringify(options)}` : key;

describe("getSafeOnboardingErrorMessage", () => {
  const limitReached = Object.assign(new Error("This account already owns 3 businesses, the most one account can own."), { code: "business_limit" });

  it("says the account's business limit, with the number the page has", () => {
    expect(getSafeOnboardingErrorMessage(limitReached, t, "businessName.submitFailed", { max: 3 })).toBe('errors.tooManyBusinesses {"count":3}');
    expect(getSafeOnboardingErrorMessage(limitReached, t, "businessName.submitFailed", { max: 3, upgrade: false })).toBe('errors.tooManyBusinesses {"count":3}');
  });

  it("says a higher plan on one of the account's businesses allows more, when one does", () => {
    expect(getSafeOnboardingErrorMessage(limitReached, t, "businessName.submitFailed", { max: 1, upgrade: true })).toBe('errors.tooManyBusinessesUpgrade {"count":1}');
  });

  it.each([
    ["ownerName: Use plain text.", "businessName.ownerNameInvalid"],
    ["address.line1: Use plain text.", "businessName.streetInvalid"],
    ["address.postalCode: Use plain text.", "businessName.postalCodeInvalid"],
    ["address.countryCode: Use a two-letter country code, such as CA.", "businessName.detailsInvalid"],
    ["The business details aren't valid.", "businessName.detailsInvalid"],
  ])("names the first step's detail the server refused (%s)", (message, key) => {
    const refused = Object.assign(new Error(message), { code: "invalid_business_details" });
    expect(getSafeOnboardingErrorMessage(refused, t, "businessName.submitFailed")).toBe(key);
  });

  it("says the business limit without a number when the page doesn't have it", () => {
    expect(getSafeOnboardingErrorMessage(limitReached, t, "businessName.submitFailed")).toBe("errors.businessLimit");
  });

  it("maps number search rate limits", () => {
    expect(
      getSafeOnboardingErrorMessage(
        new Error("Too many number searches. Please wait."),
        t,
        "number.searchFailed",
      ),
    ).toBe("number.tooManySearches");
  });

  it("preserves actionable Twilio trial-account guidance", () => {
    expect(
      getSafeOnboardingErrorMessage(
        "This Twilio account can't buy that number. Trial accounts can only buy eligible trial numbers and may need an existing number released or the account upgraded.",
        t,
        "number.claimFailed",
      ),
    ).toBe("number.trialAccountPurchaseLimit");
  });

  it("falls back for retired phone-verification errors instead of returning stale copy", () => {
    expect(
      getSafeOnboardingErrorMessage(
        Object.assign(new Error("A valid mobile phone number is required."), { code: "phone_number_invalid" }),
        t,
        "number.searchFailed",
      ),
    ).toBe("number.searchFailed");
  });
});

// docs/features/onboarding.md#name-the-business: the first step marks the field the server refused.
describe("refusedBusinessDetail", () => {
  const refusal = (message: string, code = "invalid_business_details") => Object.assign(new Error(message), { status: 400, code });

  it("names the owner's name, the street or the postal code the server refused", () => {
    expect(refusedBusinessDetail(refusal("ownerName: Use the owner's real name."))).toBe("ownerName");
    expect(refusedBusinessDetail(refusal("address.line1: Use a street address."))).toBe("line1");
    expect(refusedBusinessDetail(refusal("address.postalCode: Use a postal code."))).toBe("postalCode");
  });

  it("names none for another field, a refusal without one, or another error", () => {
    expect(refusedBusinessDetail(refusal("address.city: Use a city."))).toBeUndefined();
    expect(refusedBusinessDetail(refusal("The business details aren't valid."))).toBeUndefined();
    expect(refusedBusinessDetail(refusal("ownerName: Use the owner's real name.", "forbidden"))).toBeUndefined();
    expect(refusedBusinessDetail(new Error("ownerName: Use the owner's real name."))).toBeUndefined();
    expect(refusedBusinessDetail("ownerName: Use the owner's real name.")).toBeUndefined();
  });
});
