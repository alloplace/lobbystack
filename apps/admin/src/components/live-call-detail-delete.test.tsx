// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../public/locales/en/calls.json";
import enReceptionists from "../../public/locales/en/receptionists.json";
import { LiveCallDetailSurface } from "./live-call-detail-surface";
import { receptionistChoicesQueryKey, type ReceptionistOption } from "./receptionists/receptionist-choices";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/calls/call-1" }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => createRecordedBrowserTelemetry().telemetry }));
vi.mock("@/lib/realtime-query", () => ({ subscribeRealtimeQuery: () => () => {} }));

const copy = en.detail.delete;
const clients: QueryClient[] = [];
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() }); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

const FRONT_DESK: ReceptionistOption = { id: "00000000-0000-4000-8000-0000000000a1", name: "Front desk", description: "", handle: null, isDefault: true, status: "active", listed: true, sortOrder: 0, locale: null, knowledgeScope: "all" };
type Caller = { id: string; name: string | null; phone: string | null; email: string | null; blockedAt: string | null; blockedBy: string | null };
/** A website caller: no number and no email, so the call is all their contact holds. */
const WEB_CALLER: Caller = { id: "contact-1", name: null, phone: null, email: null, blockedAt: null, blockedBy: null };
const PHONE_CALLER: Caller = { ...WEB_CALLER, phone: "+14155550100" };

const detail = (contact: Caller | null) => ({
  call: { id: "call-1", legacyConvexId: null, providerCallId: "rtc_1", provider: "openai_live", transport: contact?.phone ? "voice" : "web_voice", status: "completed", disposition: null, transferState: null, startedAt: "2026-12-01T23:09:00Z", endedAt: "2026-12-01T23:09:15Z", providerDurationSeconds: 15, gatewaySessionId: null, archivedAt: null, receptionist: null },
  contact,
  outcome: null,
  timeline: [],
  transcript: [{ id: "line-1", sequence: 1, speaker: "assistant", text: "Thank you for calling.", confidence: null, final: true, createdAt: "2026-12-01T23:09:01Z", translation: null, translationLocale: "en", sourceLocale: "en" }],
  translation: { locale: "en", pending: 0, requestable: false },
  recording: { state: "missing" },
  appointments: [],
  followUpTasks: [],
});

async function setup({ role = "business_owner", contact = WEB_CALLER as Caller | null, response = undefined as Response | undefined } = {}) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "calls", resources: { en: { calls: en, receptionists: enReceptionists } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", name: "Clinic", slug: "clinic", role, active: true }] });
  client.setQueryData(receptionistChoicesQueryKey("business"), { receptionists: [FRONT_DESK] });
  // The Calls list as it was cached before the operator opened the call.
  client.setQueryData(["calls", "business", "", 0, 10], { calls: [{ id: "call-1" }, { id: "call-2" }], pagination: { total: 2 } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return response ?? Response.json({ callId: "call-1", contactId: contact?.id ?? null, contactDeleted: Boolean(contact && !contact.phone) });
    return Response.json(detail(contact));
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LiveCallDetailSurface callId="call-1" /></QueryClientProvider></I18nextProvider>);
  await screen.findByText("Thank you for calling.");
  const deletes = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE");
  return { client, invalidate, deletes };
}

async function confirmDelete() {
  await userEvent.click(screen.getByRole("button", { name: copy.action }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: copy.confirm }));
}

describe("deleting a call", () => {
  it("asks first, saying a website caller's contact goes too when this is their only call, and keeps the call on Cancel", async () => {
    const { deletes } = await setup();
    await userEvent.click(screen.getByRole("button", { name: copy.action }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(copy.title)).toBeTruthy();
    expect(within(dialog).getByText(copy.descriptionCallerOnly)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: copy.cancel }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(deletes()).toHaveLength(0);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("says only what goes with the call when the caller left a number", async () => {
    await setup({ contact: PHONE_CALLER });
    await userEvent.click(screen.getByRole("button", { name: copy.action }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(copy.description)).toBeTruthy();
    expect(within(dialog).queryByText(copy.descriptionCallerOnly)).toBeNull();
  });

  it("deletes once confirmed, then goes back to the Calls list without the call", async () => {
    const { client, invalidate, deletes } = await setup();
    await confirmDelete();

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/calls"));
    expect(deletes()).toEqual([["/api/calls/call-1?businessId=business", expect.objectContaining({ method: "DELETE" })]]);
    expect(toast.success).toHaveBeenCalledWith(copy.done);
    expect(client.getQueryData<{ calls: Array<{ id: string }> }>(["calls", "business", "", 0, 10])?.calls.map((row) => row.id)).toEqual(["call-2"]);
    // The caller's contact may have gone with it, so the contact pages reload too.
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["contacts", "business"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["contact", "business"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["calls", "business"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["dashboard"] });
  });

  it("says a call still going on can be deleted once it ends, and stays on it", async () => {
    const { client, deletes } = await setup({ response: Response.json({ error: "This call is still going on. It can be deleted once it ends.", code: "call_in_progress" }, { status: 409 }) });
    await confirmDelete();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(copy.inProgress));
    expect(deletes()).toHaveLength(1);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(client.getQueryData<{ calls: Array<{ id: string }> }>(["calls", "business", "", 0, 10])?.calls).toHaveLength(2);
  });

  it("says so when deleting fails", async () => {
    await setup({ response: Response.json({ error: "Request failed." }, { status: 500 }) });
    await confirmDelete();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(copy.failed));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it.each(["scheduler", "viewer"])("isn't offered to a %s, since only owners and admins can delete", async (role) => {
    await setup({ role });
    expect(screen.queryByRole("button", { name: copy.action })).toBeNull();
  });

  it("is offered to an admin, and on a call with no contact", async () => {
    await setup({ role: "business_admin", contact: null });
    await userEvent.click(screen.getByRole("button", { name: copy.action }));
    expect(within(await screen.findByRole("alertdialog")).getByText(copy.description)).toBeTruthy();
  });
});
