import { describe, expect, it } from "vitest";

import { cleanInfoPackageFirstName, fillInfoPackageText, infoPackageLimitsForPlan, infoPackageRetentionDays, maskEmailAddress, unknownInfoPackageVariables } from "./infoPackages";

describe("info package words", () => {
  const values = { first_name: "Jane", business_name: "Maple Strata", package_name: "Move-in package" };

  it("fills the three variables and leaves no gap where an empty first name was", () => {
    expect(fillInfoPackageText("Hi {{first_name}}, your {{ package_name }} from {{business_name}}.", values)).toBe("Hi Jane, your Move-in package from Maple Strata.");
    expect(fillInfoPackageText("Hi {{first_name}},", { ...values, first_name: "" })).toBe("Hi,");
  });

  it("leaves a variable it doesn't know as written, and names it", () => {
    expect(fillInfoPackageText("Dear {{name}}", values)).toBe("Dear {{name}}");
    expect(unknownInfoPackageVariables("{{first_name}} {{name}} {{ price }}")).toEqual(["name", "price"]);
  });

  it("takes a first name of letters only, so nothing a stranger types reaches an email as a link or a sentence", () => {
    expect(cleanInfoPackageFirstName("  Jean-Luc ")).toBe("Jean-Luc");
    expect(cleanInfoPackageFirstName("O'Brien")).toBe("O'Brien");
    expect(cleanInfoPackageFirstName("Ana María")).toBe("Ana María");
    expect(cleanInfoPackageFirstName("visit https://spam.example")).toBeNull();
    expect(cleanInfoPackageFirstName("Bob. Click here")).toBeNull();
    expect(cleanInfoPackageFirstName("a".repeat(41))).toBeNull();
    expect(cleanInfoPackageFirstName(42)).toBeNull();
  });

  it("masks an address to its first letter and domain", () => {
    expect(maskEmailAddress("jane@example.com")).toBe("j•••@example.com");
    expect(maskEmailAddress("broken")).toBe("•••");
  });
});

describe("info package plan limits", () => {
  it("allows none on Free, and the design's numbers on Starter and Pro", () => {
    expect(infoPackageLimitsForPlan("free_cloud")).toEqual({ packages: 0, storageBytes: 0, emailsPerMonth: 0 });
    expect(infoPackageLimitsForPlan("starter")).toEqual({ packages: 5, storageBytes: 100 * 1024 * 1024, emailsPerMonth: 200 });
    expect(infoPackageLimitsForPlan("pro")).toEqual({ packages: 25, storageBytes: 500 * 1024 * 1024, emailsPerMonth: 1000 });
    expect(infoPackageLimitsForPlan("enterprise").packages).toBeNull();
    expect(infoPackageLimitsForPlan("self_host").emailsPerMonth).toBeNull();
    expect(infoPackageLimitsForPlan("unknown_plan")).toEqual(infoPackageLimitsForPlan("free_cloud"));
  });

  it("keeps sends 30 days on Free and a year elsewhere", () => {
    expect(infoPackageRetentionDays("free_cloud")).toBe(30);
    expect(infoPackageRetentionDays("pro")).toBe(365);
  });
});
