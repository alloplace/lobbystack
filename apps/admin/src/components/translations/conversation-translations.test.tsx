// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canRequestTranslation, languageName, summarizeTranslations, TranslationBar, TranslationBubble, useShowTranslations } from "./conversation-translations";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string, options?: Record<string, unknown>) => options ? `${key} ${JSON.stringify(options)}` : key }) }));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("summarizeTranslations", () => {
  it("names the language the translations are in and the languages the turns were in, once each", () => {
    expect(summarizeTranslations([
      { translation: "Hello", translationLocale: "en", sourceLocale: "es" },
      // Already in English: no translation, and no source to name.
      { translation: null, translationLocale: "en", sourceLocale: "en" },
      { translation: "Thanks", translationLocale: "en", sourceLocale: "fr" },
      { translation: "Bye", translationLocale: "en", sourceLocale: "es" },
      // Translated, but the language couldn't be told.
      { translation: "OK", translationLocale: "en", sourceLocale: null },
    ], "en")).toEqual({ target: "en", sources: ["es", "fr"] });
  });

  it("has no target for a conversation without translations, as one already in the business's language", () => {
    expect(summarizeTranslations([{ translation: null, translationLocale: "en", sourceLocale: "en" }, {}], "en")).toEqual({ target: null, sources: [] });
  });

  it("names the language a conversation was translated into before the business changed it", () => {
    expect(summarizeTranslations([{ translation: "Hello", translationLocale: "en", sourceLocale: "es" }], "fr")).toEqual({ target: "en", sources: ["es"] });
    // Translation off: what was translated still says what it's in.
    expect(summarizeTranslations([{ translation: "Bonjour", translationLocale: "fr", sourceLocale: "es" }], null)).toEqual({ target: "fr", sources: ["es"] });
  });
});

describe("languageName", () => {
  it("names a language in the dashboard's language, Serbian in Latin script, and keeps a code no browser knows", () => {
    expect(languageName("es", "en")).toBe("Spanish");
    expect(languageName("es", "fr")).toBe("espagnol");
    expect(languageName("es", "sr")).toBe("španski");
    expect(languageName("qqq", "en")).toBe("qqq");
  });
});

describe("canRequestTranslation", () => {
  it("lets the people who can reply to customers ask for a translation", () => {
    expect(["business_owner", "business_admin", "scheduler"].every(canRequestTranslation)).toBe(true);
    expect([undefined, null, "", "viewer", "anything"].some(canRequestTranslation)).toBe(false);
  });
});

function Bubbles() {
  const [shown] = useShowTranslations();
  return shown ? <TranslationBubble language="en" text="Hello" tone="muted" /> : null;
}

describe("TranslationBar", () => {
  const noop = () => {};

  it("shows nothing for a conversation without translations or anything to translate", () => {
    const { container } = render(<TranslationBar canTranslate={false} locale="en" onTranslate={noop} summary={{ target: null, sources: [] }} translating={false} />);
    expect(container.innerHTML).toBe("");
    // Translate is offered only while the business translates.
    render(<TranslationBar canTranslate locale={null} onTranslate={noop} summary={{ target: null, sources: [] }} translating={false} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says what was spoken and what it's translated into, and remembers Show translations in this browser", async () => {
    const user = userEvent.setup();
    render(<><TranslationBar canTranslate={false} locale="en" onTranslate={noop} summary={{ target: "en", sources: ["es", "fr"] }} translating={false} /><Bubbles /></>);
    expect(screen.getByText(`translations.translatedFrom ${JSON.stringify({ sources: "Spanish and French", target: "English" })}`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "translations.translate" })).toBeNull();
    const toggle = screen.getByRole("switch", { name: "translations.show" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Hello").getAttribute("dir")).toBe("auto");
    expect(screen.getByText("Hello").className).toContain("ph-mask");

    await user.click(toggle);
    expect(screen.queryByText("Hello")).toBeNull();
    expect(window.localStorage.getItem("lobbystack:show-translations")).toBe("false");

    // The next page, or a page opened later, starts with them hidden.
    cleanup();
    render(<Bubbles />);
    expect(screen.queryByText("Hello")).toBeNull();
  });

  it("offers Translate for a conversation not translated yet, and says Translating… once pressed", async () => {
    const user = userEvent.setup();
    const onTranslate = vi.fn();
    const { rerender } = render(<TranslationBar canTranslate locale="en" onTranslate={onTranslate} summary={{ target: null, sources: [] }} translating={false} />);
    expect(screen.getByText(`translations.notTranslated ${JSON.stringify({ target: "English" })}`)).toBeTruthy();
    // Nothing translated yet: nothing to show or hide.
    expect(screen.queryByRole("switch")).toBeNull();
    await user.click(screen.getByRole("button", { name: "translations.translate" }));
    expect(onTranslate).toHaveBeenCalledTimes(1);

    rerender(<TranslationBar canTranslate locale="en" onTranslate={onTranslate} summary={{ target: null, sources: [] }} translating />);
    expect((screen.getByRole("button", { name: "translations.translating" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says when part of a translated conversation still waits, as after the business changed its language", () => {
    render(<TranslationBar canTranslate locale="fr" onTranslate={noop} summary={{ target: "en", sources: ["es"] }} translating={false} />);
    expect(screen.getByText(`translations.translatedFrom ${JSON.stringify({ sources: "Spanish", target: "English" })}`)).toBeTruthy();
    expect(screen.getByText(`translations.partly ${JSON.stringify({ target: "French" })}`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "translations.translate" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "translations.show" })).toBeTruthy();
  });
});
