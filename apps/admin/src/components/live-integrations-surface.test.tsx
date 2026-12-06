// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveIntegrationsSurface } from "./live-integrations-surface";
import type { IntegrationsViewModel } from "@/lib/page-view-models";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("sonner", () => ({ toast: notify }));
const route = vi.hoisted(() => ({ router: { replace: vi.fn() }, search: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useRouter: () => route.router, useSearchParams: () => route.search, usePathname: () => "/integrations" }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string) => key }) }));
const clients: QueryClient[] = [];
beforeEach(() => { route.search = new URLSearchParams(); telemetryRef.current = createRecordedBrowserTelemetry(); });
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });
function setup(role: string, data: Partial<IntegrationsViewModel> = {}, props: { googleCalendar?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", active: true, role }] });
  const fetchMock = vi.fn(async () => Response.json({ calendarConnections: [], calendarOptions: [], staff: [], discoveryError: null, ...data })); vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><LiveIntegrationsSurface {...props} /></QueryClientProvider>);
  return fetchMock;
}
describe("original integration permissions and setup navigation", () => {
  it("shows errored connections and discovery failures instead of hiding them", async () => {
    setup("business_admin", { calendarConnections: [{ id: "connection", provider: "google", externalAccountId: "account", status: "error", staffId: null, selectedCalendarId: "calendar", lastSyncError: "provider failure" }], discoveryError: "discovery unavailable" });
    expect((await screen.findByRole("alert")).textContent).toContain("integrations.google.discoveryFailed");
    fireEvent.click(screen.getByRole("button", { name: "integrations.google.reconnect" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("integrations.status.reconnectRequired")).toBeTruthy();
  });
  it("uses localized callback feedback, never arbitrary URL message text", async () => {
    route.search = new URLSearchParams("calendar=google&status=success&message=untrusted-text");
    setup("business_admin");
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith("integrations.google.connectedSuccess"));
    expect(notify.success).not.toHaveBeenCalledWith("untrusted-text");
    telemetryRef.current!.expectEvent("web.integration.calendar_connect_completed", { businessId: "business", provider: "google" });
  });
  it("records calendar_connect_failed when the callback reports a failure", async () => {
    route.search = new URLSearchParams("calendar=google&status=error");
    setup("business_admin");
    await waitFor(() => expect(notify.error).toHaveBeenCalledWith("integrations.google.connectFailed"));
    telemetryRef.current!.expectEvent("web.integration.calendar_connect_failed", { businessId: "business", provider: "google" });
  });
  it("records calendar_disconnect_completed with provider and connection scope", async () => {
    setup("business_admin", { calendarConnections: [{ id: "connection", provider: "google", externalAccountId: "account", status: "connected", staffId: null, selectedCalendarId: "calendar", lastSyncError: null }], calendarOptions: [{ id: "calendar", summary: "Primary", primary: true, accessRole: "owner", selected: true }] });
    fireEvent.click(await screen.findByRole("button", { name: "integrations.actions.connected" }));
    fireEvent.click(await screen.findByRole("button", { name: "integrations.google.disconnect" }));
    await waitFor(() => telemetryRef.current!.expectEvent("web.integration.calendar_disconnect_completed", { businessId: "business", provider: "google", scope: "business" }));
  });
  it("keeps a healthy connection's dialog to the calendar choice, reconnect and disconnect", async () => {
    setup("business_admin", { calendarConnections: [{ id: "connection", provider: "google", externalAccountId: "111898516623292004922", status: "connected", staffId: null, selectedCalendarId: "calendar", lastSyncError: null, lastSyncedAt: "2026-10-02T14:31:00.000Z" }], calendarOptions: [{ id: "calendar", summary: "Primary", primary: true, accessRole: "owner", selected: true }] });
    fireEvent.click(await screen.findByRole("button", { name: "integrations.actions.connected" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).not.toContain("111898516623292004922");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "integrations.google.reconnect" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "integrations.google.disconnect" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "integrations.google.refreshCalendars" })).toBeNull();
  });
  it("offers a sync retry when a connected calendar reports a sync error", async () => {
    const fetchMock = setup("business_admin", { calendarConnections: [{ id: "connection", provider: "google", externalAccountId: "account", status: "connected", staffId: null, selectedCalendarId: "calendar", lastSyncError: "provider failure" }], calendarOptions: [{ id: "calendar", summary: "Primary", primary: true, accessRole: "owner", selected: true }] });
    fireEvent.click(await screen.findByRole("button", { name: "integrations.actions.connected" }));
    fireEvent.click(await screen.findByRole("button", { name: "integrations.google.refreshCalendars" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/integrations?businessId=business"), expect.objectContaining({ method: "POST" })));
  });
  it("does not request administrator calendar connections for viewers", () => {
    const fetchMock = setup("viewer");
    expect(fetchMock).not.toHaveBeenCalled();
    // Every card's Connect button, Zapier's too when the brand has its own Zapier integration.
    const connect = screen.getAllByRole("button", { name: "integrations.actions.connect" });
    expect(connect.length).toBeGreaterThan(0);
    expect(connect.every((button) => button.hasAttribute("disabled"))).toBe(true);
  });
  it("opens the calendar dialog and consumes only the setup parameter", async () => {
    route.search = new URLSearchParams("setup=calendar&keep=value");
    setup("business_admin");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/integrations?keep=value", { scroll: false }));
  });
});
describe("Google Calendar without its variables on the admin", () => {
  const unset = { googleCalendar: false };
  const earlier = { id: "connection", provider: "google", externalAccountId: "account", status: "connected", staffId: null, selectedCalendarId: "calendar", lastSyncError: null };
  it("shows no Google Calendar card, and so no Connect, to a business without a connection", async () => {
    const fetchMock = setup("business_admin", {}, unset);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(await screen.findByText("integrations.cards.webhooks.title")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("integrations.cards.google.title")).toBeNull());
    expect(screen.queryByRole("button", { name: "integrations.google.connect" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("shows a viewer no Google Calendar card either", () => {
    setup("viewer", {}, unset);
    expect(screen.queryByText("integrations.cards.google.title")).toBeNull();
  });
  it("shows a connection made before as not set up, with Disconnect only and no red warning", async () => {
    const fetchMock = setup("business_admin", { calendarConnections: [earlier] }, unset);
    fireEvent.click(await screen.findByRole("button", { name: "integrations.google.unavailable" }));
    expect(screen.getAllByText("integrations.google.unavailableDescription").length).toBeGreaterThan(0);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("integrations.google.unavailableBookings");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "integrations.google.reconnect" })).toBeNull();
    expect(screen.queryByRole("button", { name: "integrations.google.refreshCalendars" })).toBeNull();
    expect(screen.queryByLabelText("integrations.google.calendarLabel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "integrations.google.disconnect" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/integrations?businessId=business&connectionId=connection"), expect.objectContaining({ method: "DELETE" })));
  });
  it("leaves out what a chosen calendar would change when none was chosen", async () => {
    setup("business_admin", { calendarConnections: [{ ...earlier, selectedCalendarId: null, status: "error", lastSyncError: "provider failure" }] }, unset);
    fireEvent.click(await screen.findByRole("button", { name: "integrations.google.unavailable" }));
    expect((await screen.findByRole("dialog")).textContent).not.toContain("integrations.google.unavailableBookings");
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("doesn't open the calendar dialog from a setup link", async () => {
    route.search = new URLSearchParams("setup=calendar&keep=value");
    const fetchMock = setup("business_admin", {}, unset);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(route.router.replace).not.toHaveBeenCalled();
  });
  it("says why a connect link was turned away", async () => {
    route.search = new URLSearchParams("calendar=google&status=unavailable");
    setup("business_admin", {}, unset);
    await waitFor(() => expect(notify.error).toHaveBeenCalledWith("integrations.google.unavailableConnect"));
    telemetryRef.current!.expectEvent("web.integration.calendar_connect_failed", { businessId: "business", provider: "google" });
  });
});
