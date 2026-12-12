// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveIntegrationsSurface } from "./live-integrations-surface";
import type { SchedulerConnectionViewModel, SchedulerLinkOptionsViewModel } from "@/lib/page-view-models";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("sonner", () => ({ toast: notify }));
const route = vi.hoisted(() => ({ router: { replace: vi.fn() }, search: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useRouter: () => route.router, useSearchParams: () => route.search, usePathname: () => "/integrations" }));
// Keys stand in for the words; an event type's name rides along so each option can be told apart.
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string, values?: { eventType?: string }) => values?.eventType ? `${key}:${values.eventType}` : key }) }));

const CONNECTION = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
const CONSULTATION = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const CLEANING = "5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9";
const calcom: SchedulerConnectionViewModel = { id: CONNECTION, provider: "calcom", accountName: "Studio", accountEmail: "owner@example.invalid", status: "connected", lastError: null, webhook: true, createdAt: "2026-12-08T12:00:00.000Z", links: [] };
const options: SchedulerLinkOptionsViewModel = {
  eventTypes: [
    { id: "event-consult", name: "Consult", durationMinutes: 45, needsEmail: false },
    { id: "event-clean", name: "Clean", durationMinutes: 30, needsEmail: false },
    { id: "event-paid", name: "Paid session", durationMinutes: 60, needsEmail: false, unsupported: "paid" },
  ],
  services: [
    { id: CONSULTATION, name: "Consultation", durationMinutes: 45, active: true, link: null },
    { id: CLEANING, name: "Cleaning", durationMinutes: 30, active: true, link: { connectionId: CONNECTION, eventTypeId: "event-clean" } },
  ],
};

const clients: QueryClient[] = [];
beforeEach(() => { route.search = new URLSearchParams(); telemetryRef.current = createRecordedBrowserTelemetry(); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

/** The Integrations page with the scheduler routes answering from these connections. */
function setup(props: { calcom?: boolean; calendly?: boolean }, connections: SchedulerConnectionViewModel[] = [], role = "business_admin") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", active: true, role }] });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/schedulers?")) return Response.json({ connections });
    if (url.includes("/links?")) return Response.json(init?.method === "PUT" ? { ok: true } : options);
    if (url.startsWith("/api/schedulers/")) return Response.json({ ok: true });
    if (url.startsWith("/api/calendar/")) return Response.json({ url: "https://scheduler.example/authorize" });
    return Response.json({ calendarConnections: [], calendarOptions: [], staff: [], discoveryError: null });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><LiveIntegrationsSurface googleCalendar={false} {...props} /></QueryClientProvider>);
  return fetchMock;
}

const card = (provider: "calcom" | "calendly") => screen.getByText(`integrations.cards.${provider}.title`).closest("li")!;
const calls = (fetchMock: ReturnType<typeof setup>, path: string, method = "GET") => fetchMock.mock.calls.filter(([url, init]) => url.startsWith(path) && (init?.method ?? "GET") === method);

describe("Cal.com and Calendly on the Integrations page", () => {
  it("shows neither card, and so no way to connect them, without their variables", async () => {
    const fetchMock = setup({});
    await waitFor(() => expect(calls(fetchMock, "/api/schedulers?")).toHaveLength(1));
    expect(await screen.findByText("integrations.cards.webhooks.title")).toBeTruthy();
    expect(screen.queryByText("integrations.cards.calcom.title")).toBeNull();
    expect(screen.queryByText("integrations.cards.calendly.title")).toBeNull();
  });

  it("shows only the scheduler whose variables the deployment has, and starts its sign-in", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const fetchMock = setup({ calendly: true });
    expect(await screen.findByText("integrations.cards.calendly.title")).toBeTruthy();
    expect(screen.queryByText("integrations.cards.calcom.title")).toBeNull();
    const button = await waitFor(() => { const found = card("calendly").querySelector("button"); expect(found?.textContent).toBe("integrations.actions.connect"); return found!; });
    fireEvent.click(button);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://scheduler.example/authorize"));
    expect(calls(fetchMock, "/api/calendar/calendly/start?businessId=business")).toHaveLength(1);
    telemetryRef.current!.expectEvent("web.integration.calendar_connect_started", { businessId: "business", provider: "calendly" });
  });

  it("asks nothing of a viewer, who can't manage integrations", async () => {
    const fetchMock = setup({ calcom: true, calendly: true }, [], "viewer");
    expect(await screen.findByText("integrations.cards.calcom.title")).toBeTruthy();
    expect(calls(fetchMock, "/api/schedulers")).toEqual([]);
  });

  it("links services to event types, sending only the choices that changed", async () => {
    const user = userEvent.setup();
    const fetchMock = setup({ calcom: true }, [{ ...calcom, links: [{ serviceId: CLEANING, serviceName: "Cleaning", eventTypeId: "event-clean", eventTypeName: "Clean", durationMinutes: 30, needsEmail: false, bookingUrl: null }] }]);
    expect(await screen.findByText("integrations.scheduler.linkedCount")).toBeTruthy();
    await user.click(within(card("calcom")).getByRole("button", { name: "integrations.actions.connected" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("integrations.scheduler.account");
    const pickers = await within(dialog).findAllByRole("combobox");
    expect(pickers.map((picker) => picker.textContent)).toEqual([expect.stringContaining("integrations.scheduler.bookInApp"), expect.stringContaining("integrations.scheduler.eventTypeOption:Clean")]);
    const save = within(dialog).getByRole("button", { name: "integrations.scheduler.save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    await user.click(pickers[0]!);
    // An event type LobbyStack can't book is listed, with why, but can't be chosen.
    expect(screen.getByRole("option", { name: "integrations.scheduler.eventTypeUnsupported:Paid session" }).getAttribute("aria-disabled")).toBe("true");
    await user.click(screen.getByRole("option", { name: "integrations.scheduler.eventTypeOption:Consult" }));
    await user.click(save);
    await waitFor(() => expect(calls(fetchMock, `/api/schedulers/${CONNECTION}/links?businessId=business`, "PUT")).toHaveLength(1));
    const [, init] = calls(fetchMock, `/api/schedulers/${CONNECTION}/links?businessId=business`, "PUT")[0]!;
    expect(JSON.parse(String(init!.body))).toEqual({ links: [{ serviceId: CONSULTATION, eventTypeId: "event-consult" }] });
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith("integrations.scheduler.saved"));
  });

  it("books a service in LobbyStack again when its link is taken away", async () => {
    const user = userEvent.setup();
    const fetchMock = setup({ calcom: true }, [calcom]);
    await screen.findByText("integrations.scheduler.linkedNone");
    await user.click(within(card("calcom")).getByRole("button", { name: "integrations.actions.connected" }));
    const pickers = await within(await screen.findByRole("dialog")).findAllByRole("combobox");
    await user.click(pickers[1]!);
    await user.click(screen.getByRole("option", { name: "integrations.scheduler.bookInApp" }));
    await user.click(screen.getByRole("button", { name: "integrations.scheduler.save" }));
    await waitFor(() => expect(calls(fetchMock, `/api/schedulers/${CONNECTION}/links?businessId=business`, "PUT")).toHaveLength(1));
    expect(JSON.parse(String(calls(fetchMock, `/api/schedulers/${CONNECTION}/links?businessId=business`, "PUT")[0]![1]!.body))).toEqual({ links: [{ serviceId: CLEANING, eventTypeId: null }] });
  });

  it("marks a scheduler that refused LobbyStack's access, and offers Reconnect", async () => {
    setup({ calcom: true }, [{ ...calcom, status: "error", lastError: "Cal.com needs to be connected again." }]);
    expect((await screen.findByRole("alert")).textContent).toContain("integrations.scheduler.needsAttention");
    expect(within(card("calcom")).getByRole("button", { name: "integrations.scheduler.reconnect" })).toBeTruthy();
  });

  it("shows a connection made before the variables went away as Unavailable, with only Disconnect", async () => {
    const fetchMock = setup({}, [calcom]);
    await screen.findByText("integrations.cards.calcom.title");
    await userEvent.setup().click(within(card("calcom")).getByRole("button", { name: "integrations.scheduler.unavailable" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("integrations.scheduler.unavailableDescription");
    expect(within(dialog).queryByRole("combobox")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "integrations.scheduler.reconnect" })).toBeNull();
    expect(calls(fetchMock, `/api/schedulers/${CONNECTION}/links`)).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "integrations.scheduler.disconnect" }));
    await waitFor(() => expect(calls(fetchMock, `/api/schedulers/${CONNECTION}?businessId=business`, "DELETE")).toHaveLength(1));
    await waitFor(() => telemetryRef.current!.expectEvent("web.integration.calendar_disconnect_completed", { businessId: "business", provider: "calcom", scope: "business" }));
    expect(notify.success).toHaveBeenCalledWith("integrations.scheduler.disconnectedSuccess");
  });

  it("answers the sign-in's return in the scheduler's words and opens its dialog", async () => {
    route.search = new URLSearchParams("calendar=calendly&status=success");
    setup({ calendly: true });
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith("integrations.calendly.connectedSuccess"));
    telemetryRef.current!.expectEvent("web.integration.calendar_connect_completed", { businessId: "business", provider: "calendly" });
    expect((await screen.findByRole("dialog")).textContent).toContain("Calendly");
  });

  it("says a scheduler isn't set up when its sign-in returns without the variables", async () => {
    route.search = new URLSearchParams("calendar=calcom&status=unavailable");
    setup({});
    await waitFor(() => expect(notify.error).toHaveBeenCalledWith("integrations.calcom.unavailableConnect"));
    telemetryRef.current!.expectEvent("web.integration.calendar_connect_failed", { businessId: "business", provider: "calcom" });
  });
});
