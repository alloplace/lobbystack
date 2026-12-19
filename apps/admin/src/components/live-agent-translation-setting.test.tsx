// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { AgentBasicSettingsPage } from "./live-agent-basic-settings-surface";
import { testNavigation } from "@/lib/navigation-testing";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

// The business's translation language on the AI settings page (docs/features/translations.md).

const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string) => key }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
vi.mock("@/components/business-hours-section", () => ({
  HOURS_EDITOR_ANCHOR: "opening-hours",
  BusinessHoursSection: () => <section aria-label="hours" />,
  BookingWithoutHoursAlert: () => null,
  needsHoursForBooking: () => false,
  useBusinessHours: () => ({ data: undefined }),
}));

const clients: QueryClient[] = [];
beforeEach(() => { telemetryRef.current = createRecordedBrowserTelemetry(); testNavigation.reset("/agent"); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

const LABEL = "agent:fields.translationLocale.label";
const PROFILE = { greeting: "Thanks for calling.", summary: "Clinic", summarySource: "operator", transferNumber: null, transferMode: "on_request", appointmentChangePolicy: null, bookingMode: "instant" };

function setup({ locale = "en" as string | null, canManageTenant = true, failSave = false } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const puts: Array<{ url: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/translation-settings")) {
      if (init?.method === "PUT") {
        puts.push({ url, body: JSON.parse(String(init.body)) });
        if (failSave) return Response.json({ error: "Nope." }, { status: 500 });
        return Response.json({ locale: (JSON.parse(String(init.body)) as { locale: string | null }).locale, canEdit: true });
      }
      return Response.json({ locale, canEdit: canManageTenant });
    }
    if (url.startsWith("/api/receptionists/choices")) return Response.json({ receptionists: [] });
    return Response.json({ business: { defaultLocale: "es", timezone: "America/Toronto" }, profile: PROFILE });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><AgentBasicSettingsPage businessId="business" canManageTenant={canManageTenant} /></QueryClientProvider>);
  return { fetchMock, puts };
}

const select = async () => await screen.findByRole("combobox", { name: LABEL }) as HTMLSelectElement;

describe("the translation language", () => {
  it("comes right after the business's language, offers each call language by its own name and Off, and shows the saved one", async () => {
    setup({ locale: "fr" });
    const field = await select();
    await waitFor(() => expect(field.value).toBe("fr"));
    const options = within(field).getAllByRole("option") as HTMLOptionElement[];
    expect(options.map((option) => option.value)).toEqual(["en", "es", "fr", "de", "hi", "ja", "ko", "pt", "zh", "it", "uk", "ru", "ar", "off"]);
    expect(options.at(-1)?.textContent).toBe("agent:fields.translationLocale.off");
    expect(options.find((option) => option.value === "ja")?.textContent).toBe("日本語");
    const business = screen.getByRole("combobox", { name: "agent:fields.defaultLocale.label" });
    expect(business.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows Off for a business that turned translation off", async () => {
    setup({ locale: null });
    const field = await select();
    await waitFor(() => expect(field.value).toBe("off"));
  });

  it("saves another language, or Off, for the business, and records each save", async () => {
    const { puts } = setup();
    const user = userEvent.setup();
    const field = await select();
    await waitFor(() => expect(field.value).toBe("en"));
    await user.selectOptions(field, "es");
    await waitFor(() => expect(puts).toHaveLength(1));
    await waitFor(() => expect(field.disabled).toBe(false));
    await user.selectOptions(field, "off");
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts).toEqual([
      { url: "/api/translation-settings?businessId=business", body: { locale: "es" } },
      { url: "/api/translation-settings?businessId=business", body: { locale: null } },
    ]);
    await waitFor(() => expect(field.value).toBe("off"));
    telemetryRef.current!.expectEvent("web.agent.settings_saved", { businessId: "business", setting: "translation_locale" });
  });

  it("puts the saved language back when the save fails", async () => {
    setup({ failSave: true });
    const user = userEvent.setup();
    const field = await select();
    await waitFor(() => expect(field.value).toBe("en"));
    await user.selectOptions(field, "de");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("agent:actions.saveFailed"));
    await waitFor(() => expect(field.value).toBe("en"));
  });

  it("can't be changed by people who don't manage the business", async () => {
    setup({ canManageTenant: false });
    const field = await select();
    await waitFor(() => expect(field.value).toBe("en"));
    expect(field.disabled).toBe(true);
  });
});
