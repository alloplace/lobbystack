import { describe, expect, it } from "vitest";

import { blocksTest, draftIssues, draftProblems, isNotReady, missingSettings, packageFieldOfError, settingsFieldOfError, settingsProblems, translationProblems, validLinkDays } from "./package-issues";

const settings = { senderName: "Maple Strata", replyTo: "office@maple.example", mailingAddress: "100 Main St", saved: true };
const draft = { name: "Move-in package", linkDays: "30", emailSubject: "Your move-in package", emailBody: "Hi {{first_name}}", audience: "all" as const, receptionistIds: [], items: [{ displayName: "Building rules" }], translations: [] };

describe("what keeps a package from being sent", () => {
  it("counts the settings only once saved, whatever their fields suggest", () => {
    expect(missingSettings(settings)).toEqual([]);
    expect(missingSettings({ ...settings, replyTo: " " })).toEqual(["replyTo"]);
    expect(missingSettings({ ...settings, saved: false })).toEqual(["senderName", "replyTo", "mailingAddress"]);
  });

  it("works it out from the draft, in the order of the page, and keeps what only the server knows", () => {
    expect(draftIssues(draft, settings, [])).toEqual([]);
    expect(draftIssues({ ...draft, emailSubject: " ", items: [], audience: "selected" }, { ...settings, mailingAddress: "" }, [])).toEqual(["no_items", "no_subject", "no_receptionists", "settings_incomplete"]);
    // The draft has what the saved copy lacked: the draft counts.
    expect(draftIssues(draft, settings, ["no_subject", "no_items"])).toEqual([]);
    // Until the settings have loaded, the saved copy's word on them stands.
    expect(draftIssues(draft, undefined, ["settings_incomplete"])).toEqual(["settings_incomplete"]);
    expect(draftIssues(draft, settings, ["something_new" as never])).toEqual(["something_new"]);
  });

  it("lets a test go without receptionists, but not without the rest", () => {
    expect(blocksTest("no_receptionists")).toBe(false);
    expect(["no_items", "no_subject", "settings_incomplete"].every((issue) => blocksTest(issue as never))).toBe(true);
  });
});

describe("what a save would be refused for", () => {
  it("takes link days as a whole number from 1 to 90", () => {
    expect(["1", "30", "90", " 7 "].every(validLinkDays)).toBe(true);
    expect(["", "0", "91", "1.5", "-3", "abc"].some(validLinkDays)).toBe(false);
  });

  it("names the field of each problem with the words to show", () => {
    expect(draftProblems(draft)).toEqual({});
    expect(draftProblems({ ...draft, name: " ", linkDays: "0", items: [{ displayName: "" }], emailSubject: "Hi {{name}}", emailBody: "{{ first_name }} {{city}}" })).toEqual({
      name: "fields.nameMissing",
      items: "fields.itemName",
      subject: "errors.variables",
      body: "errors.variables",
      linkDays: "fields.linkDays",
    });
  });

  it("refuses a language's text without a subject, or with a variable the email doesn't know", () => {
    expect(translationProblems({ subject: "", body: "Hola" })).toEqual({ subject: true, body: false });
    expect(translationProblems({ subject: "", body: "" })).toEqual({ subject: false, body: false });
    expect(translationProblems({ subject: "Asunto", body: "{{nombre}}" })).toEqual({ subject: false, body: true });
    expect(draftProblems({ ...draft, translations: [{ subject: "", body: "Hola" }] })).toEqual({ translations: "errors.translations" });
    expect(draftProblems({ ...draft, translations: [{ subject: "{{x}}", body: "" }] })).toEqual({ translations: "errors.variables" });
  });

  it("asks for the three required settings and checks the reply-to address and privacy link as the server does", () => {
    const filled = { senderName: "Maple Strata", replyTo: "office@maple.example", mailingAddress: "100 Main St", contactLine: "", privacyUrl: "" };
    expect(settingsProblems(filled)).toEqual({});
    expect(settingsProblems({ ...filled, privacyUrl: "https://maple.example/privacy" })).toEqual({});
    // Spaces alone count as empty; the optional contact line may stay empty.
    expect(settingsProblems({ ...filled, senderName: " ", replyTo: "", mailingAddress: "" })).toEqual({ senderName: "settings.required", replyTo: "settings.required", mailingAddress: "settings.required" });
    expect(settingsProblems({ ...filled, replyTo: "office@maple", privacyUrl: "http://maple.example" })).toEqual({ replyTo: "errors.replyTo", privacyUrl: "errors.privacyUrl" });
  });

  it("finds the field a refusal names by its code", () => {
    expect(packageFieldOfError({ code: "info_package_name_taken" })).toBe("name");
    expect(packageFieldOfError({ code: "invalid_displayName" })).toBe("items");
    expect(packageFieldOfError({ code: "invalid_linkDays" })).toBe("linkDays");
    expect(packageFieldOfError({ code: "toString" })).toBeUndefined();
    expect(packageFieldOfError(new Error("no code"))).toBeUndefined();
    expect(settingsFieldOfError({ code: "invalid_replyTo" })).toBe("replyTo");
    expect(isNotReady({ code: "info_package_not_ready" })).toBe(true);
    expect(isNotReady({ code: "info_package_incomplete" })).toBe(true);
    expect(isNotReady({ code: "info_package_paused" })).toBe(false);
  });
});
