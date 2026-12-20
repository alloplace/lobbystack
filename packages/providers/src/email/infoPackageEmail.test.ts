import { describe, expect, it } from "vitest";

import { renderInfoPackageEmail, type InfoPackageEmailInput } from "./infoPackageEmail";

const input: InfoPackageEmailInput = {
  locale: "en",
  senderName: "Maple Strata",
  packageName: "Move-in guide",
  subject: "Your move-in guide",
  body: "Hi Jane,\n\nHere is the guide you asked for.\nCall us with any question.",
  downloadUrl: "https://app.example.test/d/token",
  unsubscribeUrl: "https://app.example.test/u/token",
  linkExpiresAt: new Date("2027-01-05T12:00:00Z"),
  timeZone: "America/Vancouver",
  items: [{ name: "Price list", kind: "pdf" }, { name: "Our website", kind: "link" }],
  channel: "call",
  test: false,
  requestedAt: new Date("2026-12-06T20:00:00Z"),
  mailingAddress: "100 Main Street, Vancouver, BC",
  contactLine: "604-555-0100",
  privacyUrl: "https://example.test/privacy",
  attached: false,
};

describe("the info package email", () => {
  it("carries the business's words, the button, what the package holds, the link's end, why it came and how to stop more", () => {
    const email = renderInfoPackageEmail(input);
    expect(email.subject).toBe("Your move-in guide");
    expect(email.text).toContain("Move-in guide\n\nHi Jane,\n\nHere is the guide you asked for.\nCall us with any question.");
    expect(email.text).toContain("Open the documents:\nhttps://app.example.test/d/token");
    expect(email.text).toContain("Price list: PDF\nOur website: Link");
    expect(email.text).toContain("The link works until January 5, 2027.");
    expect(email.text).toContain("Read Maple Strata's privacy policy:\nhttps://example.test/privacy");
    expect(email.text).toContain("Maple Strata sent you Move-in guide because you asked for it on a call on December 6, 2026. Maple Strata, 100 Main Street, Vancouver, BC. 604-555-0100 To get no more of these emails from Maple Strata, unsubscribe:\nhttps://app.example.test/u/token");
    expect(email.html).toContain('href="https://app.example.test/d/token"');
    expect(email.html).toContain(">Maple Strata</p>");
    expect(email.html).not.toContain("<img");
  });

  it("escapes the business's text in the HTML, so it can't add a link or a tag of its own", () => {
    const email = renderInfoPackageEmail({ ...input, body: 'Hello <a href="https://evil.test">click</a>' });
    expect(email.html).toContain("Hello &lt;a href=&quot;https://evil.test&quot;&gt;click&lt;/a&gt;");
    expect(email.html).not.toContain('href="https://evil.test"');
  });

  it("marks a test in its subject and at its top, and says where it was sent from", () => {
    const email = renderInfoPackageEmail({ ...input, test: true, channel: "dashboard" });
    expect(email.subject).toBe("[Test] Your move-in guide");
    expect(email.text).toMatch(/^Test email\nMove-in guide\n\nThis is a test of Move-in guide\./);
    expect(email.text).toContain("This test was sent from Maple Strata's dashboard on December 6, 2026.");
  });

  it("says a package asked for by text came because the person asked in a text message, in each language", () => {
    expect(renderInfoPackageEmail({ ...input, channel: "text" }).text).toContain("Maple Strata sent you Move-in guide because you asked for it in a text message on December 6, 2026.");
    expect(renderInfoPackageEmail({ ...input, locale: "fr", channel: "text" }).text).toContain("Maple Strata vous a envoyé Move-in guide à la suite de votre demande par texto le 6 décembre 2026.");
    expect(renderInfoPackageEmail({ ...input, locale: "es", channel: "text" }).text).toContain("Maple Strata le envió Move-in guide en respuesta a su solicitud por mensaje de texto el 6 de diciembre de 2026.");
    expect(renderInfoPackageEmail({ ...input, locale: "sr", channel: "text" }).text).toContain("Ovaj imejl ste dobili jer ste zatražili Move-in guide u SMS poruci (6. decembar 2026.).");
  });

  it("writes the fixed words in French, Spanish and Serbian, with the dates in each language", () => {
    expect(renderInfoPackageEmail({ ...input, locale: "fr", channel: "chat" }).text).toContain("Maple Strata vous a envoyé Move-in guide à la suite de votre demande dans une discussion sur son site web le 6 décembre 2026.");
    expect(renderInfoPackageEmail({ ...input, locale: "es" }).text).toContain("Abrir los documentos:\nhttps://app.example.test/d/token");
    const serbian = renderInfoPackageEmail({ ...input, locale: "sr", test: true, channel: "dashboard" });
    expect(serbian.subject).toBe("[Proba] Your move-in guide");
    expect(serbian.text).toContain("Otvorite dokumente:");
    expect(serbian.text).not.toMatch(/[Ѐ-ӿ]/);
  });
});
