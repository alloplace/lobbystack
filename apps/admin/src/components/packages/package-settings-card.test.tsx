// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../public/locales/en/packages.json";
import { PackageSettingsCard } from "./package-settings-card";
import type { PackageSettings } from "./package-queries";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; });

const saved: PackageSettings = { senderName: "Maple Strata", replyTo: "office@maple.example", mailingAddress: "100 Main St", contactLine: "", privacyUrl: null, pausedAt: null, pausedReason: null, saved: true, suggested: { senderName: "Maple Strata", mailingAddress: "" } };

async function setup(settings: Partial<PackageSettings>, canManage = true) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "packages", resources: { en: { packages: en } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["packages", "maple", "settings"], { settings: { ...saved, ...settings } });
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><PackageSettingsCard businessId="maple" canManage={canManage} /></QueryClientProvider></I18nextProvider>);
  await screen.findByTestId("package-settings");
}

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
});
