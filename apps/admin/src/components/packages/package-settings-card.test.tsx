// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../public/locales/en/packages.json";
import { PackageSettingsCard } from "./package-settings-card";
import type { PackageSettings } from "./package-queries";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); window.location.hash = ""; });

const saved: PackageSettings = { senderName: "Maple Strata", replyTo: "office@maple.example", mailingAddress: "100 Main St", contactLine: "", privacyUrl: null, pausedAt: null, pausedReason: null, saved: true, suggested: { senderName: "Maple Strata", mailingAddress: "" } };

async function setup(settings: Partial<PackageSettings>, canManage = true, refusal?: string) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "packages", interpolation: { escapeValue: false }, resources: { en: { packages: en } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["packages", "maple", "settings"], { settings: { ...saved, ...settings } });
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (refusal) return Response.json({ error: "Refused.", code: refusal }, { status: 400 });
    const body = JSON.parse(String(init?.body ?? "{}")) as Partial<PackageSettings>;
    return Response.json({ settings: { ...saved, ...settings, ...body, saved: true } });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><PackageSettingsCard businessId="maple" canManage={canManage} /></QueryClientProvider></I18nextProvider>);
  await screen.findByTestId("package-settings");
  return { saves: () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT") };
}

// By the name a screen reader gives: the red asterisk after a required label is drawn only, not read.
const input = (label: string) => screen.getByRole("textbox", { name: label }) as HTMLInputElement;
const described = (element: Element) => document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;

describe("the sending settings card", () => {
  it("says why sending paused on its own, in words, with Resume sending for owners and admins", async () => {
    await setup({ pausedAt: "2026-12-06T18:30:00.000Z", pausedReason: "bounces" });
    expect(screen.getByText("Package emails are paused")).toBeTruthy();
    expect(screen.getByText(/more than 5% of the emails from the last 30 days bounced/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resume sending" })).toBeTruthy();
    cleanup();
    await setup({ pausedAt: "2026-12-06T18:30:00.000Z", pausedReason: "complaints" }, false);
    expect(screen.getByText(/2 emails from the last 7 days were marked as spam/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resume sending" })).toBeNull();
  });

  it("shows any other reason as it was given, and nothing while sending isn't paused", async () => {
    await setup({ pausedAt: "2026-12-06T18:30:00.000Z", pausedReason: "operator review" });
    expect(screen.getByText("Nothing is sent until you resume: operator review")).toBeTruthy();
    cleanup();
    await setup({});
    expect(screen.queryByText("Package emails are paused")).toBeNull();
  });

  it("puts a red asterisk after the three no package email goes without, which a screen reader hears as required", async () => {
    await setup({});
    expect(screen.getByTestId("required-note").textContent).toBe(en.fields.requiredNote);
    for (const name of ["senderName", "replyTo", "mailingAddress"] as const) {
      expect(input(en.settings[name]).getAttribute("aria-required")).toBe("true");
      expect(input(en.settings[name]).labels?.[0]?.textContent).toBe(`${en.settings[name]}*`);
    }
    for (const name of ["contactLine", "privacyUrl"] as const) {
      expect(input(en.settings[name]).getAttribute("aria-required")).toBeNull();
      expect(input(en.settings[name]).labels?.[0]?.textContent).toBe(en.settings[name]);
    }
  });

  it("marks nothing in red when it opens, though required fields are empty", async () => {
    await setup({ replyTo: "", mailingAddress: "" });
    expect(document.querySelector("[aria-invalid=true]")).toBeNull();
    expect(document.querySelector("[role=alert]")).toBeNull();
    expect(screen.queryByText(en.settings.required)).toBeNull();
  });

  it("marks each required field left empty once Save is clicked, takes the cursor to the first and saves nothing", async () => {
    const { saves } = await setup({ replyTo: "", mailingAddress: "" });
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    expect(toast.error).toHaveBeenCalledWith(en.settings.fixToSave);
    expect(saves()).toHaveLength(0);
    expect(input(en.settings.replyTo).getAttribute("aria-invalid")).toBe("true");
    expect(described(input(en.settings.replyTo))).toBe(en.settings.required);
    expect(input(en.settings.mailingAddress).getAttribute("aria-invalid")).toBe("true");
    expect(input(en.settings.senderName).getAttribute("aria-invalid")).toBeNull();
    // Optional ones stay as they are.
    expect(input(en.settings.contactLine).getAttribute("aria-invalid")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(input(en.settings.replyTo)));
  });

  it("starts settings that were never saved from the suggestions, with nothing in red, and saves them once the reply-to address is in", async () => {
    const { saves } = await setup({ saved: false, senderName: "", replyTo: "", mailingAddress: "", suggested: { senderName: "Maple Strata", mailingAddress: "100 Main St" } });
    expect(input(en.settings.senderName).value).toBe("Maple Strata");
    expect(document.querySelector("[aria-invalid=true]")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    expect(saves()).toHaveLength(0);
    expect(input(en.settings.senderName).getAttribute("aria-invalid")).toBeNull();
    expect(input(en.settings.replyTo).getAttribute("aria-invalid")).toBe("true");
    await userEvent.type(input(en.settings.replyTo), "office@maple.example");
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(JSON.parse(String(saves()[0]![1]!.body))).toMatchObject({ senderName: "Maple Strata", replyTo: "office@maple.example", mailingAddress: "100 Main St" });
  });

  it("takes a mark away as the field is filled in, and says when changes wait to be saved", async () => {
    await setup({ replyTo: "" });
    expect(screen.queryByText(en.editor.unsaved)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    expect(input(en.settings.replyTo).getAttribute("aria-invalid")).toBe("true");
    await userEvent.type(input(en.settings.replyTo), "office@maple.example");
    expect(input(en.settings.replyTo).getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByText(en.editor.unsaved)).toBeTruthy();
  });

  it("waits for the next Save to mark a field emptied after a save went through", async () => {
    const { saves } = await setup({ replyTo: "" });
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    await userEvent.type(input(en.settings.replyTo), "office@maple.example");
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(en.toast.settingsSaved));
    expect(saves()).toHaveLength(1);
    await userEvent.clear(input(en.settings.mailingAddress));
    expect(input(en.settings.mailingAddress).getAttribute("aria-invalid")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    expect(input(en.settings.mailingAddress).getAttribute("aria-invalid")).toBe("true");
    expect(saves()).toHaveLength(1);
  });

  it("checks the reply-to address before saving, marks it and keeps the cursor there", async () => {
    const { saves } = await setup({});
    await userEvent.clear(input(en.settings.replyTo));
    await userEvent.type(input(en.settings.replyTo), "office@maple");
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    expect(toast.error).toHaveBeenCalledWith(en.errors.replyTo);
    expect(saves()).toHaveLength(0);
    expect(described(input(en.settings.replyTo))).toBe(en.errors.replyTo);
    await waitFor(() => expect(document.activeElement).toBe(input(en.settings.replyTo)));
  });

  it("marks the field a refused save names, with the server's words", async () => {
    await setup({}, true, "invalid_privacyUrl");
    await userEvent.type(input(en.settings.privacyUrl), "https://name:secret@maple.example/privacy");
    await userEvent.click(screen.getByRole("button", { name: en.settings.save }));
    await waitFor(() => expect(input(en.settings.privacyUrl).getAttribute("aria-invalid")).toBe("true"));
    expect(described(input(en.settings.privacyUrl))).toBe(en.errors.privacyUrl);
    expect(toast.error).toHaveBeenCalledWith(en.errors.privacyUrl);
  });

  it("comes into view with the cursor in the first field to fill in when a link points at it, still with nothing in red", async () => {
    window.location.hash = "#sending-settings";
    await setup({ replyTo: "" });
    expect(screen.getByTestId("package-settings").id).toBe("sending-settings");
    await waitFor(() => expect(document.activeElement).toBe(input(en.settings.replyTo)));
    expect(input(en.settings.replyTo).getAttribute("aria-invalid")).toBeNull();
  });
});
