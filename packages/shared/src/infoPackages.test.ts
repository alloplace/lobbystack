import { describe, expect, it } from "vitest";

import { cleanInfoPackageFirstName, fillInfoPackageText, infoPackageItemKind, infoPackageLimitsForPlan, infoPackagePauseReason, infoPackageRetentionDays, infoPackageTextFor, maskEmailAddress, packageEmailSender, packageEmailsPerHour, unknownInfoPackageVariables } from "./infoPackages";

describe("info package words", () => {
  const values = { first_name: "Jane", business_name: "Maple Strata", package_name: "Move-in package" };

  it("fills the three variables and leaves no gap where an empty first name was", () => {
    expect(fillInfoPackageText("Hi {{first_name}}, your {{ package_name }} from {{business_name}}.", values)).toBe("Hi Jane, your Move-in package from Maple Strata.");
    expect(fillInfoPackageText("Hi {{first_name}},", { ...values, first_name: "" })).toBe("Hi,");
    expect(fillInfoPackageText("Hi {{first_name}} and welcome", { ...values, first_name: "" })).toBe("Hi and welcome");
  });

  it("changes nothing in the business's own text but the variables", () => {
    // French puts a space before ! ? : ; and the business's spacing is its own.
    expect(fillInfoPackageText("Bonjour {{first_name}} ! Prix : 5 €.  Merci ?", values)).toBe("Bonjour Jane ! Prix : 5 €.  Merci ?");
    expect(fillInfoPackageText("Bonjour {{first_name}} !", { ...values, first_name: "" })).toBe("Bonjour !");
    expect(fillInfoPackageText("Table:\n  a , b", values)).toBe("Table:\n  a , b");
  });

  it("fills only its own variables, never what every object has", () => {
    expect(fillInfoPackageText("{{constructor}} {{toString}} {{__proto__}}", values)).toBe("{{constructor}} {{toString}} {{__proto__}}");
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

  it("takes one or two short words, so a stranger can't write a sentence into the greeting", () => {
    expect(cleanInfoPackageFirstName("Mary Kate")).toBe("Mary Kate");
    expect(cleanInfoPackageFirstName("Buy cheap pills")).toBeNull();
    expect(cleanInfoPackageFirstName("Mary-Kate Ann")).toBeNull();
    expect(cleanInfoPackageFirstName("a".repeat(20))).toBe("a".repeat(20));
    expect(cleanInfoPackageFirstName("a".repeat(21))).toBeNull();
    // Names written with marks, and names typed as a letter and a separate accent.
    expect(cleanInfoPackageFirstName("प्रिया")).toBe("प्रिया");
    expect(cleanInfoPackageFirstName("Jose\u0301")).toBe("José");
  });

  it("names a file's kind by its content type", () => {
    expect(infoPackageItemKind("application/pdf")).toBe("pdf");
    expect(infoPackageItemKind("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe("word");
    expect(infoPackageItemKind("image/png")).toBe("image");
    expect(infoPackageItemKind("application/octet-stream")).toBe("file");
    expect(infoPackageItemKind(null, true)).toBe("link");
  });

  it("gives an email its language's own text, else the main one", () => {
    const main = { subject: "Your move-in package", body: "Hi {{first_name}}," };
    const translations = { fr: { subject: "Votre trousse", body: "Bonjour {{first_name}}," }, es: { subject: " ", body: "Hola" } };
    expect(infoPackageTextFor(main, translations, "fr")).toEqual(translations.fr);
    expect(infoPackageTextFor(main, translations, "fr-CA")).toEqual(translations.fr);
    // A language whose text has no subject, one with no text and one the email can't speak get the main text.
    expect(infoPackageTextFor(main, translations, "es")).toEqual(main);
    expect(infoPackageTextFor(main, translations, "sr")).toEqual(main);
    expect(infoPackageTextFor(main, translations, "de")).toEqual(main);
    expect(infoPackageTextFor(main, null, "fr")).toEqual(main);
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

describe("infoPackagePauseReason", () => {
  it("pauses once more than 5% of 20 or more emails bounced for good", () => {
    expect(infoPackagePauseReason({ sent: 20, hardBounces: 1, complaints: 0 })).toBeNull();
    expect(infoPackagePauseReason({ sent: 20, hardBounces: 2, complaints: 0 })).toBe("bounces");
    expect(infoPackagePauseReason({ sent: 40, hardBounces: 2, complaints: 0 })).toBeNull();
    expect(infoPackagePauseReason({ sent: 40, hardBounces: 3, complaints: 0 })).toBe("bounces");
    expect(infoPackagePauseReason({ sent: 19, hardBounces: 19, complaints: 0 })).toBeNull();
  });

  it("pauses at the second complaint, whatever was sent, and names complaints before bounces", () => {
    expect(infoPackagePauseReason({ sent: 1, hardBounces: 0, complaints: 1 })).toBeNull();
    expect(infoPackagePauseReason({ sent: 2, hardBounces: 0, complaints: 2 })).toBe("complaints");
    expect(infoPackagePauseReason({ sent: 20, hardBounces: 5, complaints: 2 })).toBe("complaints");
  });
});

describe("packageEmailsPerHour", () => {
  it("reads a whole number from 1 to 100,000 and otherwise keeps 500", () => {
    expect(packageEmailsPerHour({})).toBe(500);
    expect(packageEmailsPerHour({ PACKAGE_EMAILS_PER_HOUR: " 40 " })).toBe(40);
    for (const value of ["0", "-5", "1.5", "lots", "100001", ""]) expect(packageEmailsPerHour({ PACKAGE_EMAILS_PER_HOUR: value })).toBe(500);
  });
});

describe("packageEmailSender", () => {
  it("sends as the business via the deployment, from the package address, else the deployment's", () => {
    expect(packageEmailSender({ senderName: "Maple Strata", appName: "Brand" }, { PACKAGE_EMAIL_FROM: "packages@send.example.test", EMAIL_FROM: "Brand <hello@example.test>" })).toEqual({ name: "Maple Strata via Brand", address: "packages@send.example.test" });
    expect(packageEmailSender({ senderName: "Maple Strata", appName: "Brand" }, { EMAIL_FROM: "\"Brand\" <hello@example.test>" })).toEqual({ name: "Maple Strata via Brand", address: "hello@example.test" });
    expect(packageEmailSender({ senderName: "Brand", appName: "brand" }, {})).toEqual({ name: "Brand", address: "no-reply@localhost" });
  });
});
