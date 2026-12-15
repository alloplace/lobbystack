import { describe, expect, it } from "vitest";

import { readHttpsUrl, readInfoPackageCreateInput, readInfoPackageHandSendInput, readInfoPackagePatch, readInfoPackageSettingsInput } from "./input";

const refusal = (run: () => unknown) => { try { run(); return null; } catch (error) { return (error as { code?: string }).code; } };

describe("reading package changes", () => {
  it("cleans a name and refuses an empty one", () => {
    expect(readInfoPackageCreateInput({ name: "  Move-in   package " })).toEqual({ name: "Move-in package" });
    expect(refusal(() => readInfoPackageCreateInput({ name: "   " }))).toBe("invalid_name");
  });

  it("asks for the revision the editor read", () => {
    expect(refusal(() => readInfoPackagePatch({ name: "x" }))).toBe("invalid_revision");
    expect(readInfoPackagePatch({ revision: 3, linkDays: 14, attachFiles: true })).toEqual({ revision: 3, linkDays: 14, attachFiles: true });
  });

  it("refuses a variable the email can't fill, and link days out of range", () => {
    expect(refusal(() => readInfoPackagePatch({ revision: 1, emailSubject: "Hi {{name}}" }))).toBe("invalid_emailSubject");
    expect(refusal(() => readInfoPackagePatch({ revision: 1, linkDays: 91 }))).toBe("invalid_linkDays");
    expect(readInfoPackagePatch({ revision: 1, emailBody: "Hi {{first_name}},\r\n\r\nHere it is.  " }).emailBody).toBe("Hi {{first_name}},\n\nHere it is.");
    expect(readInfoPackagePatch({ revision: 1, emailBody: "a \t\r\nb\t  \n c" }).emailBody).toBe("a\nb\t  \n c");
  });

  it("reads a long text in one pass before anything checks who sent it, so no request holds the server up", () => {
    // The route reads the body before the session: a run of tabs once took seconds here, more with each character.
    const started = performance.now();
    expect(readInfoPackagePatch({ revision: 1, emailBody: `${"\t".repeat(40_000)}x` }).emailBody).toBe("x");
    expect(refusal(() => readInfoPackagePatch({ revision: 1, emailBody: `x${" \t".repeat(40_000)}x` }))).toBe("invalid_emailBody");
    expect(performance.now() - started).toBeLessThan(250);
  });

  it("takes each item as a file or an https link, never both", () => {
    const file = "0b9f3c8e-2f1a-4d5b-9c7e-1a2b3c4d5e6f";
    expect(readInfoPackagePatch({ revision: 1, items: [{ storageObjectId: file, displayName: "Bylaws" }, { url: "https://maple.example/form", displayName: "Form" }] }).items).toEqual([
      { storageObjectId: file, displayName: "Bylaws" },
      { url: "https://maple.example/form", displayName: "Form" },
    ]);
    expect(refusal(() => readInfoPackagePatch({ revision: 1, items: [{ storageObjectId: file, url: "https://maple.example", displayName: "Both" }] }))).toBe("invalid_items");
    expect(refusal(() => readInfoPackagePatch({ revision: 1, items: [{ url: "http://maple.example", displayName: "Plain" }] }))).toBe("invalid_url");
    expect(refusal(() => readInfoPackagePatch({ revision: 1, items: Array.from({ length: 11 }, () => ({ url: "https://maple.example", displayName: "x" })) }))).toBe("invalid_items");
  });

  it("takes a file or link the package already has by its id alone, as the editor sends it, and still wants a file or a link for a new one", () => {
    const kept = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
    const file = "0b9f3c8e-2f1a-4d5b-9c7e-1a2b3c4d5e6f";
    expect(readInfoPackagePatch({ revision: 2, items: [{ id: kept, displayName: " Bylaws " }, { storageObjectId: file, displayName: "Form" }] }).items).toEqual([
      { id: kept, displayName: "Bylaws" },
      { storageObjectId: file, displayName: "Form" },
    ]);
    expect(refusal(() => readInfoPackagePatch({ revision: 2, items: [{ displayName: "Neither" }] }))).toBe("invalid_items");
    expect(refusal(() => readInfoPackagePatch({ revision: 2, items: [{ id: kept, storageObjectId: file, url: "https://maple.example", displayName: "Both" }] }))).toBe("invalid_items");
  });

  it("reads the sending settings and refuses a reply-to that isn't an address", () => {
    expect(readInfoPackageSettingsInput({ senderName: "Maple", replyTo: "office@maple.example", mailingAddress: "100 Main St", privacyUrl: "" })).toEqual({ senderName: "Maple", replyTo: "office@maple.example", mailingAddress: "100 Main St", contactLine: "", privacyUrl: null });
    expect(refusal(() => readInfoPackageSettingsInput({ replyTo: "office at maple" }))).toBe("invalid_replyTo");
    expect(refusal(() => readHttpsUrl("https://user:pass@maple.example", "privacyUrl"))).toBe("invalid_privacyUrl");
  });

  it("reads the email's text in other languages, drops a language left empty, and wants a subject for one with words", () => {
    expect(readInfoPackagePatch({ revision: 1, emailTranslations: { fr: { subject: " Votre trousse ", body: "Bonjour {{first_name}},\r\n" }, es: { subject: "", body: "  " } } }).emailTranslations)
      .toEqual({ fr: { subject: "Votre trousse", body: "Bonjour {{first_name}}," } });
    expect(refusal(() => readInfoPackagePatch({ revision: 1, emailTranslations: { de: { subject: "Ihr Paket", body: "" } } }))).toBe("invalid_emailTranslations");
    expect(refusal(() => readInfoPackagePatch({ revision: 1, emailTranslations: { fr: { subject: "", body: "Bonjour" } } }))).toBe("invalid_emailTranslations");
    expect(refusal(() => readInfoPackagePatch({ revision: 1, emailTranslations: { fr: { subject: "Votre {{nom}}", body: "" } } }))).toBe("invalid_emailSubject");
    expect(refusal(() => readInfoPackagePatch({ revision: 1, emailTranslations: ["fr"] }))).toBe("invalid_emailTranslations");
  });

  it("reads a send by hand: an address, a first name or none, and a package or a request", () => {
    const pkg = "0b9f3c8e-2f1a-4d5b-9c7e-1a2b3c4d5e6f";
    expect(readInfoPackageHandSendInput({ email: " jo@maple.example ", firstName: " Jo ", packageId: pkg, callId: "" })).toEqual({ email: "jo@maple.example", firstName: "Jo", packageId: pkg });
    expect(readInfoPackageHandSendInput({ email: "jo@maple.example", firstName: "", requestId: pkg })).toEqual({ email: "jo@maple.example", firstName: null, requestId: pkg });
    expect(refusal(() => readInfoPackageHandSendInput({ email: "jo at maple", packageId: pkg }))).toBe("invalid_email");
    expect(refusal(() => readInfoPackageHandSendInput({ email: "jo@maple.example" }))).toBe("invalid_package");
    expect(refusal(() => readInfoPackageHandSendInput({ email: "jo@maple.example", packageId: "1" }))).toBe("invalid_packageId");
    expect(refusal(() => readInfoPackageHandSendInput({ email: "jo@maple.example", packageId: pkg, firstName: "Jo https://x.example" }))).toBe("invalid_firstName");
  });
});
