// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import settingsEn from "../../../public/locales/en/settings.json";
import widgetEn from "../../../public/locales/en/widget.json";
import widgetFr from "../../../public/locales/fr/widget.json";
import widgetSr from "../../../public/locales/sr/widget.json";
import { draftFromConfig, type WidgetDraft } from "./widget-model";
import { WidgetPreview } from "./widget-preview";

// The drawing of the chat beside a widget's Look and Chat options tabs.

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: "en", fallbackLng: "en", defaultNS: "settings", interpolation: { escapeValue: false }, resources: { en: { settings: settingsEn, widget: widgetEn }, fr: { widget: widgetFr } } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const draft = (values: Partial<WidgetDraft> = {}): WidgetDraft => ({ name: "Main website", websites: [], receptionistId: null, ...draftFromConfig({}), ...values });
const preview = () => screen.getByTestId("widget-preview");
const part = (name: string) => preview().querySelector(`[data-preview="${name}"]`) as HTMLElement | null;

function show(values: Partial<WidgetDraft> = {}, businessName = "Maple Physio") {
  return render(<I18nextProvider i18n={i18n}><WidgetPreview businessName={businessName} draft={draft(values)} /></I18nextProvider>);
}

describe("the chat's preview", () => {
  it("draws the chat with the business's name, the default colour in the right corner, and the chat's own words", () => {
    show();
    expect(part("title")!.textContent).toBe("Maple Physio");
    expect(part("subtitle")).toBeNull();
    expect(part("greeting")).toBeNull();
    expect(preview().textContent).toContain("Hi there! How can we help today?");
    expect(preview().textContent).toContain("Type your message...");
    expect(part("visitor")!.style.backgroundColor).toBe("rgb(15, 118, 110)");
    expect(part("visitor")!.style.color).toBe("rgb(255, 255, 255)");
    expect(part("bubble")!.dataset.position).toBe("bottom-right");
    expect(screen.getByText("Shown in your language. Each visitor sees the chat in theirs.")).toBeTruthy();
  });

  it("shows the title, subtitle, greeting, colour and corner as they're typed", () => {
    show({ title: "Ask us", subtitle: "We reply fast", greeting: "Hello from the clinic.", color: "#fde047", position: "bottom-left" });
    expect(part("title")!.textContent).toBe("Ask us");
    expect(part("subtitle")!.textContent).toBe("We reply fast");
    expect(part("greeting")!.textContent).toBe("Hello from the clinic.");
    // A yellow gets dark text, as in the chat.
    expect(part("visitor")!.style.backgroundColor).toBe("rgb(253, 224, 71)");
    expect(part("visitor")!.style.color).toBe("rgb(24, 24, 27)");
    expect(part("bubble")!.dataset.position).toBe("bottom-left");
  });

  it("draws the default colour while a code is half typed, as Save would keep it", () => {
    show({ color: "#12" });
    expect(part("visitor")!.style.backgroundColor).toBe("rgb(15, 118, 110)");
  });

  it("draws the contact form's button, or the form itself when it's asked for first", () => {
    const { unmount } = show({ lead: { enabled: true, requireEmail: false, requirePhone: false, showBeforeChat: false } });
    expect(part("leave-details")!.textContent).toBe("Leave your details");
    expect(part("lead")).toBeNull();
    unmount();
    show({ lead: { enabled: false, requireEmail: false, requirePhone: false, showBeforeChat: true } });
    expect(part("lead")!.textContent).toContain("Before we start");
    expect(part("leave-details")).toBeNull();
  });

  it("speaks the widget's language when the settings choose one", () => {
    show({ language: "fr" }, "");
    expect(part("title")!.textContent).toBe("Discutez avec nous");
    expect(preview().textContent).toContain("Bonjour ! Comment pouvons-nous vous aider ?");
    expect(preview().getAttribute("lang")).toBe("fr");
    expect(screen.getByText("Your changes show here before you save them.")).toBeTruthy();
  });

  it("stays light in the dashboard's dark mode, as the chat itself does", () => {
    // globals.css repaints some colour classes with the dashboard's theme, so a
    // white card there turns dark in dark mode while its text stays dark.
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const repainted = [...css.matchAll(/([^{};]+)\{[^}]*!important[^}]*\}/g)].flatMap((rule) => rule[1]!.split(",").map((selector) => selector.trim()));
    expect(repainted).toContain(".bg-white");
    for (const showBeforeChat of [false, true]) {
      const { unmount } = show({ subtitle: "We reply fast", greeting: "Hello", lead: { enabled: true, requireEmail: false, requirePhone: false, showBeforeChat } });
      expect(repainted.filter((selector) => preview().querySelector(selector))).toEqual([]);
      unmount();
    }
  });

  it("fetches a language's words the first time it's shown", async () => {
    const fetchMock = vi.fn(async () => Response.json(widgetSr));
    vi.stubGlobal("fetch", fetchMock);
    show({ language: "sr" });
    await waitFor(() => expect(preview().textContent).toContain("Dobar dan! Kako možemo da Vam pomognemo?"));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/locales/sr/widget.json"));
  });
});
