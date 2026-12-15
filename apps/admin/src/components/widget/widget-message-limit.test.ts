import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import en from "../../../public/locales/en/widget.json";
import es from "../../../public/locales/es/widget.json";
import fr from "../../../public/locales/fr/widget.json";
import sr from "../../../public/locales/sr/widget.json";
import { messageLimitLabel, withinMessageLimit } from "./widget-message-limit";

describe("withinMessageLimit", () => {
  it("leaves a message up to a thousand characters as it is", () => {
    expect(withinMessageLimit("Are you open on Sunday?")).toBe("Are you open on Sunday?");
    expect(withinMessageLimit("a".repeat(1_000))).toBe("a".repeat(1_000));
  });

  it("cuts a longer one at a thousand", () => {
    expect(withinMessageLimit("a".repeat(4_000))).toBe("a".repeat(1_000));
  });

  it("never cuts a character that takes two in half", () => {
    const emoji = String.fromCodePoint(0x1f600);
    expect(withinMessageLimit(`${"a".repeat(999)}${emoji}`)).toBe("a".repeat(999));
    expect(withinMessageLimit(`${"a".repeat(998)}${emoji}b`)).toBe(`${"a".repeat(998)}${emoji}`);
  });
});

describe("the words for the limit", () => {
  const i18n = i18next.createInstance();
  beforeAll(async () => {
    await i18n.init({ lng: "en", ns: ["widget"], defaultNS: "widget", interpolation: { escapeValue: false }, resources: { en: { widget: en }, fr: { widget: fr }, es: { widget: es }, sr: { widget: sr } } });
  });

  it.each([
    ["en", "1,000-character limit reached", "Your message is too long. Messages can be up to 1,000 characters."],
    ["es", "Se alcanzó el límite de 1000 caracteres", "Su mensaje es demasiado largo. Los mensajes pueden tener hasta 1000 caracteres."],
    // Serbian writes numbers in Latin script, with a dot between thousands.
    ["sr", "Dostignut je limit od 1.000 znakova", "Vaša poruka je preduga. Poruka može imati najviše 1.000 znakova."],
  ])("say how many characters a message holds, as %s writes the number", (language, note, refusal) => {
    const max = messageLimitLabel(language);
    expect(i18n.t("chat.characterLimitReached", { lng: language, max })).toBe(note);
    expect(i18n.t("chat.messageTooLong", { lng: language, max })).toBe(refusal);
  });

  it("put French's space between thousands", () => {
    const max = messageLimitLabel("fr");
    expect(max).toMatch(/^1\s000$/);
    expect(i18n.t("chat.characterLimitReached", { lng: "fr", max })).toBe(`Limite de ${max} caractères atteinte`);
  });
});
