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
import { receptionistChoicesQueryKey } from "./receptionists/receptionist-choices";
import { formatPhoneNumberDisplay } from "@/lib/phone";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/calls/call-1" }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => createRecordedBrowserTelemetry().telemetry }));
vi.mock("@/lib/realtime-query", () => ({ subscribeRealtimeQuery: () => () => {} }));

const copy = en.detail.blocking;
const PHONE = "+16045550100";
const clients: QueryClient[] = [];
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() }); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

type Caller = { phone: string | null; blockedAt: string | null; blockedBy: "team" | "receptionist" | null };

const detail = (caller: Caller, { transport, disposition }: { transport: string; disposition: string | null }) => ({
  call: { id: "call-1", legacyConvexId: null, providerCallId: "rtc_1", provider: "openai_live", transport, status: disposition ? "blocked" : "completed", disposition, transferState: null, startedAt: "2026-10-29T23:09:00Z", endedAt: "2026-10-29T23:09:15Z", providerDurationSeconds: disposition ? 0 : 15, gatewaySessionId: null, archivedAt: null, receptionist: null },
  contact: { id: "contact-1", name: null, email: null, ...caller },
  outcome: null,
  timeline: [],
  transcript: [{ id: "line-1", sequence: 1, speaker: "assistant", text: "Thank you for calling.", confidence: null, final: true, createdAt: "2026-10-29T23:09:01Z", translation: null, translationLocale: "en", sourceLocale: "en" }],
  translation: { locale: "en", pending: 0, requestable: false },
  recording: { state: "missing" },
  appointments: [],
  followUpTasks: [],
});

async function setup({ role = "business_owner", transport = "voice", disposition = null as string | null, phone = PHONE as string | null, blockedAt = null as string | null, blockedBy = null as Caller["blockedBy"], response = undefined as Response | undefined } = {}) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "calls", interpolation: { escapeValue: false }, resources: { en: { calls: en, receptionists: enReceptionists } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", name: "Clinic", slug: "clinic", role, active: true }] });
  client.setQueryData(receptionistChoicesQueryKey("business"), { receptionists: [] });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  // The server's side: a block lands on the caller's contact, which the next read of the call shows.
  const caller: Caller = { phone, blockedAt, blockedBy };
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      if (response) return response;
      const blocked = JSON.parse(String(init.body)).action === "block_caller";
      Object.assign(caller, { blockedAt: blocked ? "2026-10-30T06:30:00Z" : null, blockedBy: blocked ? "team" : null });
      return Response.json({ contactId: "contact-1", blockedAt: caller.blockedAt });
    }
    return Response.json(detail(caller, { transport, disposition }));
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LiveCallDetailSurface callId="call-1" /></QueryClientProvider></I18nextProvider>);
  await screen.findByText("Thank you for calling.");
  const patches = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");
  return { invalidate, patches };
}

describe("blocking the number a call came from", () => {
  it("asks first, naming the number, and blocks nothing when the operator cancels", async () => {
    const { patches } = await setup();
    await userEvent.click(screen.getByRole("button", { name: copy.blockAction }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(copy.blockTitle)).toBeTruthy();
    const description = within(dialog).getByText(copy.blockDescription.replace("{{number}}", formatPhoneNumberDisplay(PHONE, "en")));
    // The number names a customer, so session replays mask it.
    expect(description.className).toContain("ph-mask");

    await userEvent.click(within(dialog).getByRole("button", { name: copy.cancel }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(patches()).toHaveLength(0);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("blocks once the operator confirms, then shows the block and offers to undo it", async () => {
    const { invalidate, patches } = await setup();
    await userEvent.click(screen.getByRole("button", { name: copy.blockAction }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: copy.blockConfirm }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(copy.blockSuccess));
    expect(patches()).toEqual([["/api/calls/call-1?businessId=business", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ action: "block_caller" }) })]]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["call", "business", "call-1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["calls", "business"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["contacts", "business"] });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(await screen.findByText(/^Blocked on Oct 30, 2026/)).toBeTruthy();
    expect(screen.getByText(copy.badge)).toBeTruthy();
    expect(screen.getByRole("button", { name: copy.unblockAction })).toBeTruthy();
    expect(screen.queryByRole("button", { name: copy.blockAction })).toBeNull();
  });

  it("keeps the dialog open and says why when the number is one of the business's own", async () => {
    const { patches } = await setup({ response: Response.json({ error: "This is one of the business's own numbers, so it can't be blocked.", code: "own_number" }, { status: 409 }) });
    await userEvent.click(screen.getByRole("button", { name: copy.blockAction }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: copy.blockConfirm }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(copy.ownNumber));
    expect(patches()).toHaveLength(1);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says so when the block couldn't be saved", async () => {
    await setup({ response: Response.json({ error: "Request failed." }, { status: 500 }) });
    await userEvent.click(screen.getByRole("button", { name: copy.blockAction }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: copy.blockConfirm }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(copy.updateFailed));
  });

  it.each(["scheduler", "viewer"])("isn't offered to a %s, since only owners and admins can block", async (role) => {
    await setup({ role });
    expect(screen.queryByRole("button", { name: copy.blockAction })).toBeNull();
  });

  it("is offered to an admin", async () => {
    await setup({ role: "business_admin" });
    expect(screen.getByRole("button", { name: copy.blockAction })).toBeTruthy();
  });

  it("isn't offered for a website call, which has no number", async () => {
    await setup({ transport: "web_voice", phone: null });
    expect(screen.queryByRole("button", { name: copy.blockAction })).toBeNull();
  });

  it("isn't offered when the caller hid their number", async () => {
    await setup({ phone: null });
    expect(screen.queryByRole("button", { name: copy.blockAction })).toBeNull();
  });
});

describe("a blocked number", () => {
  it("says when it was blocked, and unblocks after the operator confirms", async () => {
    const { patches } = await setup({ blockedAt: "2026-10-30T06:30:00Z", blockedBy: "team" });
    expect(screen.getByText(copy.badge)).toBeTruthy();
    expect(screen.getByText(/^Blocked on Oct 30, 2026/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: copy.unblockAction }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(copy.unblockTitle)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: copy.unblockConfirm }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(copy.unblockSuccess));
    expect(patches()).toEqual([["/api/calls/call-1?businessId=business", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ action: "unblock_caller" }) })]]);
    expect(await screen.findByRole("button", { name: copy.blockAction })).toBeTruthy();
    expect(screen.queryByText(copy.badge)).toBeNull();
  });

  it("says when the receptionist blocked it, so the owner knows why", async () => {
    await setup({ blockedAt: "2026-10-30T06:30:00Z", blockedBy: "receptionist" });
    expect(screen.getByText(/^Blocked by your receptionist on Oct 30, 2026/)).toBeTruthy();
    expect(screen.getByRole("button", { name: copy.unblockAction })).toBeTruthy();
  });
});

describe("a call that was declined", () => {
  it("stays marked as a blocked call after the number is unblocked", async () => {
    await setup({ disposition: "blocked_contact" });
    expect(screen.getByText(copy.callBadge)).toBeTruthy();
    expect(screen.getByText(copy.callBlockedInline)).toBeTruthy();
    // The button follows the number, which is no longer blocked.
    expect(screen.getByRole("button", { name: copy.blockAction })).toBeTruthy();
    expect(screen.queryByText(copy.badge)).toBeNull();
  });
});
