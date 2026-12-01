import { describe, expect, it } from "vitest";

import { isTranslationLocale, normalizeSpokenLanguage } from "./conversationTranslations";

describe("isTranslationLocale", () => {
  it("takes a language calls open in, or null for Off", () => {
    expect(isTranslationLocale("en")).toBe(true);
    expect(isTranslationLocale("ar")).toBe(true);
    expect(isTranslationLocale(null)).toBe(true);
    for (const value of ["sr", "EN", "en-US", "", undefined, 1]) expect(isTranslationLocale(value), String(value)).toBe(false);
  });
});

describe("normalizeSpokenLanguage", () => {
  it("keeps the primary code of any language, in lower case", () => {
    expect(normalizeSpokenLanguage("es")).toBe("es");
    expect(normalizeSpokenLanguage(" PT-br ")).toBe("pt");
    expect(normalizeSpokenLanguage("zh_Hant")).toBe("zh");
    // Callers speak languages calls don't open in.
    expect(normalizeSpokenLanguage("tl")).toBe("tl");
    expect(normalizeSpokenLanguage("fil")).toBe("fil");
  });

  it("returns null for what names no single language", () => {
    for (const value of ["und", "zxx", "mul", "mis", "", "e", "spanish", "e5", null, undefined, 3]) expect(normalizeSpokenLanguage(value), String(value)).toBeNull();
  });
});
