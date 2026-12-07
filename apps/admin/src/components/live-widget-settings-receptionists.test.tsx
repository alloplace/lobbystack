// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import agentEn from "../../public/locales/en/agent.json";
import receptionistsEn from "../../public/locales/en/receptionists.json";
import settingsEn from "../../public/locales/en/settings.json";
import widgetEn from "../../public/locales/en/widget.json";
import widgetFr from "../../public/locales/fr/widget.json";
import { LiveWidgetSettingsSurface } from "./live-widget-settings-surface";
import { receptionistChoicesQueryKey, type ReceptionistOption } from "./receptionists/receptionist-choices";
import type { WidgetKeyRecord } from "./widget-settings/widget-model";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./live-notification-settings-surface", () => ({ LiveNotificationSettingsSurface: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// Who answers each widget: the "Receptionist" dropdown in the New widget
// dialog and on a widget's General tab, and the list's Receptionist column,
// all shown only while the business has several receptionists.

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: "en", defaultNS: "settings", interpolation: { escapeValue: false }, resources: { en: { settings: settingsEn, receptionists: receptionistsEn, agent: agentEn, widget: widgetEn }, fr: { widget: widgetFr } } });
});

function receptionist(id: string, name: string, values: Partial<ReceptionistOption> = {}): ReceptionistOption {
  return { id, name, description: "", handle: null, isDefault: false, status: "active", listed: true, sortOrder: 0, locale: null, knowledgeScope: "audience", ...values };
}

const FRONT_DESK = receptionist("00000000-0000-4000-8000-0000000000a1", "Front desk", { isDefault: true, knowledgeScope: "all" });
const KITSILANO = receptionist("00000000-0000-4000-8000-0000000000a2", "Kitsilano clinic", { sortOrder: 1 });
const BILLING = receptionist("00000000-0000-4000-8000-0000000000a3", "Billing", { status: "paused", sortOrder: 2 });
const ARCHIVED_ID = "00000000-0000-4000-8000-0000000000a9";

function widget(id: string, label: string, values: Partial<WidgetKeyRecord> = {}): WidgetKeyRecord {
  return { id, key: `wk_live_${id}`, label, status: "active", allowedOrigins: ["https://clinic.example"], config: {}, lastUsedAt: null, createdAt: "2026-10-01T00:00:00Z", receptionistId: null, ...values };
}

type Refusal = { status: number; body: Record<string, unknown> };
const clients: QueryClient[] = [];

function setup({ receptionists = [FRONT_DESK, KITSILANO, BILLING], keys = [] as WidgetKeyRecord[], refuseCreate, refusePatch }: { receptionists?: ReceptionistOption[]; keys?: WidgetKeyRecord[]; refuseCreate?: Refusal; refusePatch?: Refusal } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", name: "Kitsilano Physio", slug: "kitsilano-physio", active: true, role: "business_owner" }] });
  client.setQueryData(["billing", "business"], { account: { plan: "pro" }, widgetIssuanceEnabled: true });
  client.setQueryData(["widget-keys", "business"], { keys });
  client.setQueryData(receptionistChoicesQueryKey("business"), { receptionists });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/widget-keys") && init?.method === "POST") return refuseCreate ? Response.json(refuseCreate.body, { status: refuseCreate.status }) : Response.json({ ok: true, key: { id: "created", key: "wk_live_created" } });
    if (url.includes("/api/widget-keys") && init?.method === "PATCH") return refusePatch ? Response.json(refusePatch.body, { status: refusePatch.status }) : Response.json({ ok: true });
    if (url.includes("/api/widget-keys")) return Response.json({ keys });
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LiveWidgetSettingsSurface defaultOrigin="https://clinic.example" /></QueryClientProvider></I18nextProvider>);
  const bodies = (method: string) => fetchMock.mock.calls.filter(([, init]) => init?.method === method).map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
  return { bodies };
}

// The page keeps its open dialog in the address, so each test starts from the plain one.
beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

afterEach(async () => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  // A dialog that closed stepped back in the history: let that finish before the next test's address.
  await new Promise((resolve) => setTimeout(resolve, 0));
  window.history.replaceState(null, "", "/");
});

const table = () => screen.getByRole("table");
const dialog = () => screen.getByRole("dialog");
const receptionistField = () => within(dialog()).queryByRole("combobox", { name: /^Receptionist/ });

async function pick(name: string) {
  await userEvent.click(within(dialog()).getByRole("combobox", { name: /^Receptionist/ }));
  // The open list is drawn over the page, outside the dialog.
  await userEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name: new RegExp(`^${name}`) }));
}

async function openNew() {
  await userEvent.click(screen.getByRole("button", { name: "New widget" }));
  await screen.findByRole("dialog", { name: "New widget" });
}

async function create() {
  await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
}

async function openWidget(name: string) {
  await userEvent.click(within(table()).getByRole("button", { name }));
  await screen.findByRole("dialog", { name });
}

async function duplicate(name: string) {
  await userEvent.click(within(table()).getByRole("button", { name: `More options for ${name}` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
  await screen.findByRole("dialog", { name: "New widget" });
}

describe("who answers a widget", () => {
  it("asks nothing, and shows no column for it, while the business has one receptionist", async () => {
    setup({ receptionists: [FRONT_DESK], keys: [widget("k1", "Clinic site")] });
    expect(within(table()).queryByRole("columnheader", { name: "Receptionist" })).toBeNull();
    await openNew();
    expect(receptionistField()).toBeNull();
    expect(within(dialog()).queryByText(/go to the receptionist you pick/)).toBeNull();
  });

  it("starts a new widget with the default receptionist and says what the choice does", async () => {
    setup();
    await openNew();
    expect(within(dialog()).getByRole("combobox", { name: "Receptionist Front desk" })).toBeTruthy();
    expect(within(dialog()).getByText("Chats and calls from this widget go to the receptionist you pick. While it's paused, Front desk answers them.")).toBeTruthy();
  });

  it("leaves a new widget with whoever is the default unless the owner picks another receptionist", async () => {
    const { bodies } = setup();
    await openNew();
    await create();
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]).not.toHaveProperty("receptionistId");
  });

  it("creates a widget for the receptionist picked", async () => {
    const { bodies } = setup();
    await openNew();
    await pick("Kitsilano clinic");
    await create();
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]).toMatchObject({ allowedOrigins: ["https://clinic.example"], receptionistId: KITSILANO.id });
  });

  it("doesn't name the default explicitly when the owner picks another receptionist and then the default again", async () => {
    const { bodies } = setup();
    await openNew();
    await pick("Kitsilano clinic");
    await pick("Front desk");
    await create();
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]).not.toHaveProperty("receptionistId");
  });

  it("explains a refused receptionist in the dashboard's language instead of the server's words", async () => {
    setup({ refuseCreate: { status: 409, body: { error: "An archived receptionist can't answer. Restore it first.", code: "receptionist_archived" } } });
    await openNew();
    await pick("Kitsilano clinic");
    await create();
    expect(await within(dialog()).findByText("That receptionist was archived. Refresh the page and pick another one.")).toBeTruthy();
    expect(screen.queryByText("An archived receptionist can't answer. Restore it first.")).toBeNull();
  });

  it("names who answers each widget in the list, the default for a widget that names nobody", () => {
    setup({ keys: [widget("k1", "Clinic site"), widget("k2", "Kitsilano page", { receptionistId: KITSILANO.id }), widget("k3", "Old store", { receptionistId: ARCHIVED_ID })] });
    const answering = (name: string) => within(table()).getByRole("button", { name }).closest("tr")!.querySelectorAll("td")[2]!.textContent;
    expect(within(table()).getByRole("columnheader", { name: "Receptionist" })).toBeTruthy();
    expect(answering("Clinic site")).toBe("Front desk");
    expect(answering("Kitsilano page")).toBe("Kitsilano clinic");
    expect(answering("Old store")).toBe("Front desk");
  });

  it("names who answers in a widget's dialog, and sends it with Save only when the owner picked another one", async () => {
    const { bodies } = setup({ keys: [widget("k1", "Clinic site")] });
    await openWidget("Clinic site");
    expect(within(dialog()).getByRole("combobox", { name: "Receptionist Front desk" })).toBeTruthy();
    expect((within(dialog()).getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
    await pick("Kitsilano clinic");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(bodies("PATCH")).toHaveLength(1));
    expect(bodies("PATCH")[0]).toMatchObject({ label: "Clinic site", receptionistId: KITSILANO.id });
  });

  it("sends no receptionist when only something else changed", async () => {
    const { bodies } = setup({ keys: [widget("k1", "Kitsilano page", { receptionistId: KITSILANO.id })] });
    await openWidget("Kitsilano page");
    await userEvent.type(within(dialog()).getByLabelText("Name"), " 2");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(bodies("PATCH")).toHaveLength(1));
    expect(bodies("PATCH")[0]).not.toHaveProperty("receptionistId");
  });

  it("says who answers for a paused receptionist, and for one that was archived", async () => {
    setup({ keys: [widget("k1", "Billing portal", { receptionistId: BILLING.id }), widget("k2", "Old store", { receptionistId: ARCHIVED_ID })] });
    await openWidget("Billing portal");
    expect(within(dialog()).getByRole("status").textContent).toBe("Billing is paused, so Front desk answers for now.");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openWidget("Old store");
    expect(within(dialog()).getByRole("combobox", { name: "Receptionist Choose a receptionist" })).toBeTruthy();
    expect(within(dialog()).getByRole("status").textContent).toBe("The receptionist chosen here was archived, so Front desk answers. Pick another one.");
  });

  it("moves a widget off an archived receptionist, even to the default", async () => {
    const { bodies } = setup({ keys: [widget("k1", "Old store", { receptionistId: ARCHIVED_ID })] });
    await openWidget("Old store");
    await pick("Front desk");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(bodies("PATCH")).toHaveLength(1));
    expect(bodies("PATCH")[0]).toMatchObject({ receptionistId: FRONT_DESK.id });
  });

  it("only says who answers a revoked widget", async () => {
    setup({ keys: [widget("k1", "Retired site", { status: "revoked", key: null, receptionistId: KITSILANO.id })] });
    await userEvent.click(screen.getByRole("button", { name: "Show revoked widgets (1)" }));
    await openWidget("Retired site");
    expect(receptionistField()).toBeNull();
    expect(within(dialog()).getByText("Kitsilano clinic")).toBeTruthy();
  });

  it("answers a duplicate with the receptionist of the widget it copies, or the default when that one was archived", async () => {
    const { bodies } = setup({ keys: [widget("k1", "Kitsilano page", { receptionistId: KITSILANO.id }), widget("k2", "Old store", { receptionistId: ARCHIVED_ID })] });
    await duplicate("Kitsilano page");
    expect(within(dialog()).getByRole("combobox", { name: "Receptionist Kitsilano clinic" })).toBeTruthy();
    await userEvent.selectOptions(within(dialog()).getByRole("combobox", { name: "Start from" }), "Copy of Old store");
    expect(within(dialog()).getByRole("combobox", { name: "Receptionist Front desk" })).toBeTruthy();
    await create();
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]).not.toHaveProperty("receptionistId");
  });

  it("keeps the receptionist the owner picked when they change where the widget starts from", async () => {
    const { bodies } = setup({ keys: [widget("k1", "Kitsilano page", { receptionistId: KITSILANO.id })] });
    await openNew();
    await pick("Billing");
    await userEvent.selectOptions(within(dialog()).getByRole("combobox", { name: "Start from" }), "Copy of Kitsilano page");
    await create();
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]).toMatchObject({ receptionistId: BILLING.id });
  });

  it("explains a refused change to who answers a widget", async () => {
    setup({ keys: [widget("k1", "Clinic site")], refusePatch: { status: 404, body: { error: "The widget key was not found.", code: "widget_key_not_found" } } });
    await openWidget("Clinic site");
    await pick("Kitsilano clinic");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog()).findByText("That isn't there any more. Refresh the page.")).toBeTruthy();
  });
});
