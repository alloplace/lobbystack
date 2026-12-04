// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contactDeleteMode } from "./contact-delete-dialog";
import { LiveContactDetailSurface } from "./live-contact-detail-surface";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string, options?: { count?: number }) => options?.count === undefined ? key : `${key}:${options.count}` }) }));

const clients: QueryClient[] = [];
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() }); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("what deleting a contact does", () => {
  const target = { id: "contact", phone: null, email: null, calls: 0, conversations: 0, appointments: 0 };
  it("deletes a contact nothing points at", () => {
    expect(contactDeleteMode(target)).toBe("plain");
    expect(contactDeleteMode({ ...target, phone: "+14155550100" })).toBe("plain");
  });
  it("takes a website caller's calls with it", () => {
    expect(contactDeleteMode({ ...target, calls: 1, conversations: 1 })).toBe("withCalls");
    expect(contactDeleteMode({ ...target, calls: 3, conversations: 3 })).toBe("withCalls");
  });
  it("keeps a contact with a number or an email, or with an appointment, while it has history", () => {
    expect(contactDeleteMode({ ...target, phone: "+14155550100", calls: 1, conversations: 1 })).toBe("refused");
    expect(contactDeleteMode({ ...target, email: "ana@example.com", conversations: 1 })).toBe("refused");
    expect(contactDeleteMode({ ...target, calls: 1, conversations: 1, appointments: 1 })).toBe("refused");
    // A chat with no call is a website visitor's, which the server keeps.
    expect(contactDeleteMode({ ...target, conversations: 1 })).toBe("refused");
  });
});

/** The web caller from the report: blocked, one call and its conversation. */
const WEB_CALLER: Record<string, string | null> = { id: "contact", legacyConvexId: null, name: null, phone: null, email: null, timezone: null, preferredLocale: null, smsConsentStatus: null, smsConsentUpdatedAt: null, smsConsentSource: null, operatorBlockedAt: "2026-12-01T20:00:00Z", createdAt: "2026-12-01T19:00:00Z" };
const CALL = { id: "call-1", status: "completed", disposition: null, transport: "web_voice", startedAt: "2026-12-01T19:00:00Z", endedAt: "2026-12-01T19:01:00Z", providerDurationSeconds: 60, archivedAt: null };

function renderDetail({ contact = WEB_CALLER, calls = [CALL], appointments = 0, response = undefined as Response | undefined } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", name: "Business", active: true, role: "business_owner" }] });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return response ?? Response.json({ ok: true });
    return Response.json({ contact, calls, messages: [], appointments: [], activityCounts: { calls: calls.length, messages: 0, appointments, conversations: calls.length } });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><LiveContactDetailSurface contactId="contact" /></QueryClientProvider>);
  const deletes = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE");
  return { invalidate, deletes };
}

async function openDelete() {
  await userEvent.click(await screen.findByRole("button", { name: "table.actions.moreOptions" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "table.actions.deleteContact" }));
  return await screen.findByRole("alertdialog");
}

describe("deleting a contact from its page", () => {
  it("deletes a website caller with its call, then goes back to Contacts", async () => {
    const { invalidate, deletes } = renderDetail();
    const dialog = await openDelete();
    expect(within(dialog).getByText("table.actions.deleteWithCallsDescription:1")).toBeTruthy();
    expect(deletes()).toHaveLength(0);

    await userEvent.click(within(dialog).getByRole("button", { name: "table.actions.deleteConfirm" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/contacts"));
    expect(deletes()).toEqual([["/api/contacts/contact?businessId=business", expect.objectContaining({ method: "DELETE" })]]);
    expect(toast.success).toHaveBeenCalledWith("table.actions.deleteSuccess");
    expect(toast.error).not.toHaveBeenCalled();
    // Its calls went with it, so the Calls pages reload too.
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["calls", "business"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["contacts", "business"] });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("explains why a contact with a number and calls stays, without asking the server", async () => {
    const { deletes } = renderDetail({ contact: { ...WEB_CALLER, phone: "+14155550100" } });
    const dialog = await openDelete();
    expect(within(dialog).getByText("table.actions.deleteRefusedTitle")).toBeTruthy();
    expect(within(dialog).getByText("table.actions.deleteRefusedDescription")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "table.actions.deleteConfirm" })).toBeNull();

    await userEvent.click(within(dialog).getByRole("button", { name: "table.actions.deleteClose" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(deletes()).toHaveLength(0);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("asks plainly when nothing points at the contact", async () => {
    renderDetail({ calls: [] });
    expect(within(await openDelete()).getByText("table.actions.deleteDescription")).toBeTruthy();
  });

  it.each([
    ["call_in_progress", "table.actions.deleteInProgress"],
    ["contact_has_history", "table.actions.deleteRefused"],
    [undefined, "table.actions.deleteFailed"],
  ])("says why the server refused (%s) instead of a generic error, and stays open", async (code, message) => {
    const { deletes } = renderDetail({ response: Response.json({ error: "Refused.", ...(code ? { code } : {}) }, { status: code ? 409 : 500 }) });
    const dialog = await openDelete();
    await userEvent.click(within(dialog).getByRole("button", { name: "table.actions.deleteConfirm" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(deletes()).toHaveLength(1);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });
});
