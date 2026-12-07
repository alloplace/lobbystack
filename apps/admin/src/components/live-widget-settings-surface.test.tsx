// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { widgetEmbedSnippet, widgetTalkSnippet } from "@lobbystack/shared";

import agentEn from "../../public/locales/en/agent.json";
import receptionistsEn from "../../public/locales/en/receptionists.json";
import settingsEn from "../../public/locales/en/settings.json";
import widgetEn from "../../public/locales/en/widget.json";
import widgetFr from "../../public/locales/fr/widget.json";
import { LiveWidgetSettingsSurface } from "./live-widget-settings-surface";
import { receptionistChoicesQueryKey, type ReceptionistOption } from "./receptionists/receptionist-choices";
import type { WidgetKeyRecord } from "./widget-settings/widget-model";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("./live-notification-settings-surface", () => ({ LiveNotificationSettingsSurface: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// Settings > Website widget, Option B: the widgets as a table, a New widget
// dialog that ends with the code, and a dialog per widget with tabs. Who
// answers each widget has its own tests in live-widget-settings-receptionists.

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: "en", defaultNS: "settings", interpolation: { escapeValue: false }, resources: { en: { settings: settingsEn, receptionists: receptionistsEn, agent: agentEn, widget: widgetEn }, fr: { widget: widgetFr } } });
});

const FRONT_DESK: ReceptionistOption = { id: "00000000-0000-4000-8000-0000000000a1", name: "Front desk", description: "", handle: null, isDefault: true, status: "active", listed: true, sortOrder: 0, locale: null, knowledgeScope: "all" };

function widget(id: string, values: Partial<WidgetKeyRecord> = {}): WidgetKeyRecord {
  return { id, key: `wk_live_${id}`, label: "Main website", status: "active", allowedOrigins: ["https://shop.example"], config: {}, lastUsedAt: null, createdAt: "2026-10-01T00:00:00.000Z", receptionistId: null, ...values };
}

/** A refused request; `id` refuses only that widget's changes. */
type Refusal = { status: number; body: Record<string, unknown>; id?: string };
/** `holdPatches` keeps every change waiting until the test calls `release`; `listStaleTime` is how long a read of the widgets stays fresh. */
type Options = { issuance?: boolean; role?: string; keys?: WidgetKeyRecord[]; defaultOrigin?: string; refuseCreate?: Refusal; refusePatch?: Refusal; listFailsFirst?: boolean; holdPatches?: boolean; listStaleTime?: number };
const clients: QueryClient[] = [];
const writeText = vi.fn(async (_text: string) => undefined);

/** The page over a stand-in API that keeps the widgets it's given and the changes it's sent. */
function setup({ issuance = true, role = "business_owner", keys = [], defaultOrigin = "", refuseCreate, refusePatch, listFailsFirst = false, holdPatches = false, listStaleTime }: Options = {}) {
  let stored = keys.map((key) => ({ ...key }));
  let created = 0;
  let listFailed = false;
  let release = () => {};
  const held = holdPatches ? new Promise<void>((resolve) => { release = resolve; }) : null;
  // Not read again when the window gets focus, as in the dashboard's own client (base-providers.tsx).
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false } } });
  if (listStaleTime !== undefined) client.setQueryDefaults(["widget-keys", "business"], { staleTime: listStaleTime });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", name: "Maple Shop", slug: "maple-shop", active: true, role }] });
  client.setQueryData(["billing", "business"], { widgetIssuanceEnabled: issuance });
  if (!listFailsFirst) client.setQueryData(["widget-keys", "business"], { keys: stored });
  client.setQueryData(receptionistChoicesQueryKey("business"), { receptionists: [FRONT_DESK] });
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://dashboard.test");
    if (url.pathname !== "/api/widget-keys") throw new Error(`Unexpected request: ${input}`);
    if (init?.method === "POST") {
      if (refuseCreate) return Response.json(refuseCreate.body, { status: refuseCreate.status });
      const body = JSON.parse(String(init.body)) as { label?: string; allowedOrigins: string[]; config: WidgetKeyRecord["config"]; receptionistId?: string };
      created += 1;
      const record = widget(`created-${created}`, { key: `wk_live_created${created}`, label: body.label ?? null, allowedOrigins: body.allowedOrigins, config: body.config, createdAt: "2026-12-06T12:00:00.000Z", receptionistId: body.receptionistId ?? null });
      stored = [record, ...stored];
      const { key, ...rest } = record;
      return Response.json({ ok: true, key: { id: record.id, key }, record: rest });
    }
    if (init?.method === "PATCH") {
      if (held) await held;
      if (refusePatch && (!refusePatch.id || refusePatch.id === url.searchParams.get("id"))) return Response.json(refusePatch.body, { status: refusePatch.status });
      const body = JSON.parse(String(init.body)) as Partial<WidgetKeyRecord>;
      stored = stored.map((key) => key.id === url.searchParams.get("id") ? { ...key, ...body, key: body.status === "revoked" ? null : key.key } : key);
      return Response.json({ ok: true });
    }
    if (listFailsFirst && !listFailed) {
      listFailed = true;
      return Response.json({ error: "The service is unavailable." }, { status: 503 });
    }
    return Response.json({ keys: stored });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LiveWidgetSettingsSurface defaultOrigin={defaultOrigin} /></QueryClientProvider></I18nextProvider>);
  const bodies = (method: string) => fetchMock.mock.calls.filter(([, init]) => init?.method === method).map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
  /** Someone puts the widget on a website: the API now says when it was last used. */
  const used = (id: string, lastUsedAt: string) => { stored = stored.map((key) => key.id === id ? { ...key, lastUsedAt } : key); };
  return { bodies, release: () => release(), used };
}

beforeEach(() => {
  Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText } });
  window.history.replaceState(null, "", "/");
});

afterEach(async () => {
  focusManager.setFocused(undefined);
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  // A dialog that closed stepped back in the history: let that finish before the next test's address.
  await new Promise((resolve) => setTimeout(resolve, 0));
  window.history.replaceState(null, "", "/");
});

const table = () => screen.getByRole("table", { name: "Your widgets" });
const rowOf = (name: string) => within(table()).getByRole("button", { name }).closest("tr") as HTMLElement;
const rowNames = () => within(table()).getAllByRole("row").slice(1).map((row) => row.querySelector("button")?.textContent);
const dialog = (name?: string) => screen.getByRole("dialog", name ? { name } : {});
const websiteInput = () => within(dialog()).getByLabelText("Allowed websites", { selector: "input" });
const chips = () => within(within(dialog()).getByRole("list", { name: "Allowed websites" })).getAllByRole("listitem").map((item) => item.textContent);

async function choose(name: string, item: string) {
  await userEvent.click(within(table()).getByRole("button", { name: `More options for ${name}` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
}

async function openWidget(name: string, tab?: string) {
  await userEvent.click(within(table()).getByRole("button", { name }));
  await screen.findByRole("dialog", { name });
  if (tab) await userEvent.click(within(dialog()).getByRole("tab", { name: tab }));
}

async function saveChanges() {
  await userEvent.click(within(dialog()).getByRole("button", { name: "Save changes" }));
}

async function dialogClosed() {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

describe("the list of widgets", () => {
  it("is read again when the person comes back to the page, so a widget just put on a website shows its first use", async () => {
    const { used } = setup({ keys: [widget("k1")], listStaleTime: 0 });
    expect(within(rowOf("Main website")).getByText("Never")).toBeTruthy();
    // The first read, which the page makes as it opens, is over before the widget is used.
    await waitFor(() => expect(clients[0]!.isFetching()).toBe(0));
    used("k1", "2026-12-06T18:00:00.000Z");
    act(() => { focusManager.setFocused(false); focusManager.setFocused(true); });
    expect(await within(rowOf("Main website")).findByText(new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date("2026-12-06T18:00:00.000Z")))).toBeTruthy();
  });

  it("shows each widget's name, websites, status and last use, a widget without a name by its first website", () => {
    setup({ keys: [
      widget("k1", { allowedOrigins: ["https://shop.example", "https://www.shop.example"], lastUsedAt: "2026-11-20T15:00:00.000Z" }),
      widget("k2", { label: null, allowedOrigins: ["https://blog.example"], status: "disabled" }),
    ] });
    const main = rowOf("Main website");
    expect(within(main).getByText("shop.example")).toBeTruthy();
    expect(within(main).getByText("+1")).toBeTruthy();
    expect(within(main).getByText("Active")).toBeTruthy();
    expect(within(main).getByText(new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date("2026-11-20T15:00:00.000Z")))).toBeTruthy();
    const blog = rowOf("blog.example");
    expect(within(blog).getByText("Paused")).toBeTruthy();
    expect(within(blog).getByText("Never")).toBeTruthy();
    // With one receptionist, it answers every widget, so there's no column for it.
    expect(within(table()).queryByRole("columnheader", { name: "Receptionist" })).toBeNull();
  });

  it("shows each widget by its own website rather than the dashboard's address it starts with", async () => {
    setup({ defaultOrigin: "https://dev2.shop.example", keys: [
      widget("k1", { label: "Shop", allowedOrigins: ["https://dev2.shop.example", "https://shop.example"] }),
      widget("k2", { label: null, allowedOrigins: ["https://dev2.shop.example", "https://blog.example"] }),
    ] });
    const shop = rowOf("Shop");
    expect(within(shop).getByText("shop.example")).toBeTruthy();
    expect(within(shop).queryByText("dev2.shop.example")).toBeNull();
    expect(within(shop).getByText("+1")).toBeTruthy();
    expect(rowNames()).toEqual(["Shop", "blog.example"]);
    await openWidget("blog.example");
    expect(within(dialog()).getByText("blog.example, dev2.shop.example")).toBeTruthy();
  });

  it("says when the widgets can't load, and loads them again on request", async () => {
    setup({ keys: [widget("k1")], listFailsFirst: true });
    expect(await screen.findByText("Widgets are unavailable.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await within(await screen.findByRole("table")).findByRole("button", { name: "Main website" })).toBeTruthy();
  });

  it("says there are no widgets yet, and how to start", () => {
    setup();
    expect(screen.getByText("No widgets yet.")).toBeTruthy();
    expect(screen.getByText("Create one to put a chat or a Talk button on your website.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New widget" })).toBeTruthy();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("finds a widget by its name or a website, accents aside", async () => {
    setup({ keys: [widget("k1", { label: "Café Montréal" }), widget("k2", { label: "Blog", allowedOrigins: ["https://blog.example"] }), widget("k3", { label: "Shop" })] });
    const search = screen.getByRole("searchbox", { name: "Search by name or website" });
    await userEvent.type(search, "cafe");
    expect(rowNames()).toEqual(["Café Montréal"]);
    await userEvent.clear(search);
    await userEvent.type(search, "blog.ex");
    expect(rowNames()).toEqual(["Blog"]);
    await userEvent.type(search, "zz");
    expect(screen.getByText("No widgets match your search.")).toBeTruthy();
  });

  it("filters by status, with the number in each", async () => {
    setup({ keys: [widget("k1", { label: "Shop" }), widget("k2", { label: "Blog", status: "disabled" })] });
    const filter = screen.getByRole("combobox", { name: "Status" });
    expect(within(filter).getAllByRole("option").map((option) => option.textContent)).toEqual(["All (2)", "Active (1)", "Paused (1)"]);
    await userEvent.selectOptions(filter, "disabled");
    expect(rowNames()).toEqual(["Blog"]);
  });

  it("keeps revoked widgets out of the list until asked for", async () => {
    setup({ keys: [widget("k1", { label: "Shop" }), widget("k2", { label: "Old shop", status: "revoked", key: null })] });
    expect(rowNames()).toEqual(["Shop"]);
    await userEvent.click(screen.getByRole("button", { name: "Show revoked widgets (1)" }));
    expect(rowNames()).toEqual(["Old shop"]);
    expect((screen.getByRole("combobox", { name: "Status" }) as HTMLSelectElement).value).toBe("revoked");
    // A revoked widget has no code to copy.
    expect(within(rowOf("Old shop")).queryByRole("button", { name: /^Copy code/ })).toBeNull();
  });

  it("says no widget is in use when every one was revoked, and how to start again", async () => {
    setup({ keys: [widget("k1", { label: "Old shop", status: "revoked", key: null })] });
    expect(screen.getByText("No active or paused widgets.")).toBeTruthy();
    expect(screen.getByText("Create one to put a chat or a Talk button on your website.")).toBeTruthy();
    expect(screen.queryByText("No widgets match your search.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show revoked widgets (1)" }));
    expect(rowNames()).toEqual(["Old shop"]);
  });

  it("says when no widget has the status the filter picks", async () => {
    setup({ keys: [widget("k1", { label: "Shop" }), widget("k2", { label: "Blog" })] });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Status" }), "disabled");
    expect(screen.getByText("No paused widgets.")).toBeTruthy();
    expect(screen.queryByText("No widgets match your search.")).toBeNull();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search by name or website" }), "shop");
    expect(screen.getByText("No widgets match your search.")).toBeTruthy();
  });

  it("shows a long list 20 widgets at a time", async () => {
    setup({ keys: Array.from({ length: 25 }, (_, index) => widget(`k${index}`, { label: `Site ${String(index + 1).padStart(2, "0")}` })) });
    expect(rowNames()).toHaveLength(20);
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(rowNames()).toEqual(["Site 21", "Site 22", "Site 23", "Site 24", "Site 25"]);
  });
});

describe("who can make and change widgets", () => {
  it("says new widgets aren't available yet, and still lets the owner change the ones there are", async () => {
    setup({ issuance: false, keys: [widget("k1")] });
    expect(screen.getByText("New website widgets are not available yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New widget" })).toBeNull();
    await userEvent.click(within(table()).getByRole("button", { name: "More options for Main website" }));
    const items = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
    expect(items).toEqual(["Edit", "Pause", "Revoke…"]);
  });

  it("tells members only that they can't change widgets, not that new ones aren't available", () => {
    setup({ issuance: false, role: "business_member", keys: [widget("k1")] });
    expect(screen.getByText("Only owners and admins can change widgets. You can open one to see its settings and copy its code.")).toBeTruthy();
    expect(screen.queryByText("New website widgets are not available yet")).toBeNull();
  });

  it("lets members look at a widget and copy its code, but change nothing", async () => {
    setup({ role: "business_member", keys: [widget("k1")] });
    expect(screen.getByText("Only owners and admins can change widgets. You can open one to see its settings and copy its code.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New widget" })).toBeNull();
    await userEvent.click(within(table()).getByRole("button", { name: "More options for Main website" }));
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["View"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "View" }));
    const view = await screen.findByRole("dialog", { name: "Main website" });
    expect(within(view).getByText("Only owners and admins can change widgets.")).toBeTruthy();
    expect((within(view).getByLabelText("Name") as HTMLInputElement).disabled).toBe(true);
    expect(within(view).queryByRole("button", { name: "Save changes" })).toBeNull();
    await userEvent.click(within(view).getByRole("tab", { name: "Install" }));
    expect(within(view).getByRole("figure", { name: "Chat widget code" }).textContent).toBe(widgetEmbedSnippet(window.location.origin, "wk_live_k1"));
  });
});

describe("a new widget", () => {
  it("starts at the deployment's own address, names itself after it, and shows its code at once", async () => {
    const { bodies } = setup({ defaultOrigin: "https://dev2.shop.example" });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    expect(chips()).toEqual(["dev2.shop.example"]);
    expect((within(dialog("New widget")).getByLabelText("Name") as HTMLInputElement).placeholder).toBe("dev2.shop.example");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));

    expect(await screen.findByRole("dialog", { name: "Your widget is ready" })).toBeTruthy();
    expect(bodies("POST")[0]).toEqual({ label: "dev2.shop.example", allowedOrigins: ["https://dev2.shop.example"], config: { color: "#0f766e", position: "bottom-right", leadForm: { enabled: false, requireEmail: false, requirePhone: false, showBeforeChat: false }, liveChat: { enabled: false } } });
    // A named figure, which screen readers announce by its name: a name on a bare pre isn't allowed (ARIA 1.2).
    // Both codes at once, one under the other, each with its own Copy code: no switch between them.
    expect(within(dialog()).getByRole("figure", { name: "Chat widget code" }).textContent).toBe(widgetEmbedSnippet(window.location.origin, "wk_live_created1"));
    expect(within(dialog()).getByRole("figure", { name: "Talk button code" }).textContent).toBe(widgetTalkSnippet(window.location.origin, "wk_live_created1"));
    expect(within(dialog()).queryByRole("button", { name: "Talk button only" })).toBeNull();
    expect(within(dialog()).getByText("Paste the code you copy into every page of dev2.shop.example, just before the closing body tag. Use one code or the other on a page, not both.")).toBeTruthy();
    await userEvent.click(within(dialog()).getByRole("button", { name: "Copy code Talk button only" }));
    expect(writeText).toHaveBeenCalledWith(widgetTalkSnippet(window.location.origin, "wk_live_created1"));
    expect(within(dialog()).getByRole("button", { name: "Copied Talk button only" })).toBeTruthy();
    expect(within(dialog()).getByRole("button", { name: "Copy code Chat widget" })).toBeTruthy();

    await userEvent.click(within(dialog()).getByRole("button", { name: "Done" }));
    await dialogClosed();
    expect(await within(table()).findByRole("button", { name: "dev2.shop.example" })).toBeTruthy();
  });

  it("names the widget after the business's website, not the dashboard's address it starts with", async () => {
    const { bodies } = setup({ defaultOrigin: "https://dev2.shop.example" });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.type(websiteInput(), "maple.example{Enter}");
    expect((within(dialog()).getByLabelText("Name") as HTMLInputElement).placeholder).toBe("maple.example");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]).toMatchObject({ label: "maple.example", allowedOrigins: ["https://dev2.shop.example", "https://maple.example"] });
    expect(within(dialog()).getByText("Copy one of its codes to put it on maple.example. You can copy them again any time from the widget list.")).toBeTruthy();
  });

  it("asks for a website, and takes only website addresses, each once", async () => {
    const { bodies } = setup();
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
    expect(within(dialog()).getByRole("alert").textContent).toBe("No website is listed, so this widget can't show on any website.");
    await userEvent.type(websiteInput(), "shop{Enter}");
    expect(within(dialog()).getByRole("alert").textContent).toBe("“shop” isn't a website address. Try one like example.com.");
    await userEvent.clear(websiteInput());
    await userEvent.type(websiteInput(), "https://shop.example/contact{Enter}");
    await userEvent.type(websiteInput(), "shop.example,");
    expect(within(dialog()).getByRole("alert").textContent).toBe("shop.example is already in the list.");
    await userEvent.click(websiteInput());
    await userEvent.paste("www.shop.example, blog.example");
    expect(chips()).toEqual(["shop.example", "www.shop.example", "blog.example"]);
    await userEvent.click(within(dialog()).getByRole("button", { name: "Remove blog.example" }));
    await userEvent.type(within(dialog()).getByLabelText("Name"), "Shop");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]).toMatchObject({ label: "Shop", allowedOrigins: ["https://shop.example", "https://www.shop.example"] });
  });

  it("starts from another widget's look and chat options", async () => {
    const config = { color: "#db2777", position: "bottom-left" as const, title: "Ask us", leadForm: { enabled: true, requireEmail: true }, liveChat: { enabled: true } };
    const { bodies } = setup({ keys: [widget("k1", { config })] });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.type(websiteInput(), "blog.example{Enter}");
    await userEvent.selectOptions(within(dialog()).getByRole("combobox", { name: "Start from" }), "Copy of Main website");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]!.config).toEqual({ color: "#db2777", position: "bottom-left", title: "Ask us", leadForm: { enabled: true, requireEmail: true, requirePhone: false, showBeforeChat: false }, liveChat: { enabled: true } });
  });

  it("offers revoked widgets to start from last, marked, so one isn't mistaken for a working widget of the same name", async () => {
    setup({ keys: [widget("k1", { label: "Shop", status: "revoked" }), widget("k2", { label: "Blog" }), widget("k3", { label: "Shop", status: "disabled" })] });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    const options = within(within(dialog()).getByRole("combobox", { name: "Start from" })).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Default look and options", "Copy of Blog", "Copy of Shop", "Copy of Shop (revoked)"]);
    expect(options.map((option) => (option as HTMLOptionElement).value)).toEqual(["", "k2", "k3", "k1"]);
  });

  it("duplicates a widget from its menu, without its websites", async () => {
    const { bodies } = setup({ keys: [widget("k1", { config: { color: "#7c3aed" } })] });
    await choose("Main website", "Duplicate");
    const form = await screen.findByRole("dialog", { name: "New widget" });
    expect((within(form).getByRole("combobox", { name: "Start from" }) as HTMLSelectElement).value).toBe("k1");
    expect(within(form).queryByRole("list", { name: "Allowed websites" })).toBeNull();
    await userEvent.type(websiteInput(), "blog.example{Enter}");
    await userEvent.click(within(form).getByRole("button", { name: "Create widget" }));
    await screen.findByRole("dialog", { name: "Your widget is ready" });
    expect(bodies("POST")[0]).toMatchObject({ label: "blog.example", allowedOrigins: ["https://blog.example"], config: { color: "#7c3aed" } });
  });

  it("keeps the keyboard in the dialog once the widget is created, on its title", async () => {
    setup({ defaultOrigin: "https://shop.example" });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
    const ready = await screen.findByRole("dialog", { name: "Your widget is ready" });
    await waitFor(() => expect(document.activeElement).toBe(within(ready).getByRole("heading", { name: "Your widget is ready" })));
  });

  it("goes on to the new widget's look", async () => {
    setup({ defaultOrigin: "https://shop.example" });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
    await userEvent.click(await screen.findByRole("button", { name: "Change look and options" }));
    const edit = await screen.findByRole("dialog", { name: "shop.example" });
    const look = within(edit).getByRole("tab", { name: "Look" });
    expect(look.getAttribute("aria-selected")).toBe("true");
    expect((within(edit).getByLabelText("Accent color") as HTMLInputElement).value).toBe("#0f766e");
    await waitFor(() => expect(document.activeElement).toBe(look));
  });

  it("won't create a widget while a website typed into the field isn't one", async () => {
    const { bodies } = setup({ defaultOrigin: "https://shop.example" });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.type(websiteInput(), "shop");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
    expect(within(dialog("New widget")).getByRole("alert").textContent).toBe("“shop” isn't a website address. Try one like example.com.");
    expect(document.activeElement).toBe(websiteInput());
    expect(bodies("POST")).toEqual([]);
  });

  it("stays open after a click beside it, so what was typed isn't lost", async () => {
    setup({ defaultOrigin: "https://shop.example" });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.type(within(dialog("New widget")).getByLabelText("Name"), "Shop");
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((within(dialog("New widget")).getByLabelText("Name") as HTMLInputElement).value).toBe("Shop");
  });

  it("explains a refusal in the dialog and keeps what was typed", async () => {
    setup({ defaultOrigin: "https://shop.example", refuseCreate: { status: 403, body: { error: "New website chat widgets are not available yet.", code: "widget_issuance_disabled" } } });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.type(within(dialog()).getByLabelText("Name"), "Shop");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Create widget" }));
    expect((await within(dialog("New widget")).findByRole("alert")).textContent).toBe("New website widgets are not available yet");
    expect((within(dialog()).getByLabelText("Name") as HTMLInputElement).value).toBe("Shop");
  });
});

describe("a widget's dialog", () => {
  it("opens with the keyboard on its open tab", async () => {
    setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    await waitFor(() => expect(document.activeElement).toBe(within(dialog()).getByRole("tab", { name: "General" })));
  });

  it("saves only after a change, says what was saved and closes", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    expect((within(dialog()).getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
    const name = within(dialog()).getByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "Front page");
    expect(within(dialog()).getByText("Unsaved changes")).toBeTruthy();
    await saveChanges();
    await dialogClosed();
    expect(bodies("PATCH")[0]).toEqual({ label: "Front page", allowedOrigins: ["https://shop.example"], config: { color: "#0f766e", position: "bottom-right", leadForm: { enabled: false, requireEmail: false, requirePhone: false, showBeforeChat: false }, liveChat: { enabled: false } } });
    expect(toast.success).toHaveBeenCalledWith("Front page saved.");
    expect(await within(table()).findByRole("button", { name: "Front page" })).toBeTruthy();
  });

  it("asks before dropping changes that aren't saved", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website", "Look");
    await userEvent.type(within(dialog()).getByLabelText("Title"), "Ask the shop");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    const ask = await screen.findByRole("alertdialog", { name: "Discard your changes?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect((within(dialog("Main website")).getByLabelText("Title") as HTMLInputElement).value).toBe("Ask the shop");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Discard changes" }));
    await dialogClosed();
    expect(bodies("PATCH")).toEqual([]);
  });

  it("warns before the page is left with changes that aren't saved", async () => {
    setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    const leave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(leave()).toBe(true);
    await userEvent.type(within(dialog()).getByLabelText("Name"), " 2");
    expect(leave()).toBe(false);
  });

  it("changes the look: a colour to pick or type, the position and the chat's words", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website", "Look");
    // Named, so a screen reader says "Violet" rather than reading out its code.
    await userEvent.click(within(dialog()).getByRole("button", { name: "Violet" }));
    expect((within(dialog()).getByLabelText("Accent color") as HTMLInputElement).value).toBe("#7c3aed");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Left" }));
    await userEvent.type(within(dialog()).getByLabelText("Title"), "Ask the shop");
    await userEvent.type(within(dialog()).getByLabelText("Greeting"), "Hi! How can we help?");
    await userEvent.selectOptions(within(dialog()).getByLabelText("Language"), "French");
    await saveChanges();
    await dialogClosed();
    expect(bodies("PATCH")[0]!.config).toEqual({ color: "#7c3aed", position: "bottom-left", title: "Ask the shop", greeting: "Hi! How can we help?", localeOverride: "fr", leadForm: { enabled: false, requireEmail: false, requirePhone: false, showBeforeChat: false }, liveChat: { enabled: false } });
  });

  it("won't save a colour code that isn't one, and shows where it is", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website", "Look");
    const color = within(dialog()).getByLabelText("Accent color");
    await userEvent.clear(color);
    await userEvent.type(color, "#12");
    await userEvent.click(within(dialog()).getByRole("tab", { name: "General" }));
    await saveChanges();
    expect(within(dialog()).getByRole("tab", { name: "Look" }).getAttribute("aria-selected")).toBe("true");
    expect(within(dialog()).getByText("Enter a color code such as #0f766e.")).toBeTruthy();
    expect(bodies("PATCH")).toEqual([]);
    await userEvent.type(within(dialog()).getByLabelText("Accent color"), "3");
    await saveChanges();
    await dialogClosed();
    expect(bodies("PATCH")[0]!.config).toMatchObject({ color: "#112233" });
  });

  it("adds and removes websites, and warns when none is left", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Remove shop.example" }));
    expect(within(dialog()).getByRole("alert").textContent).toBe("No website is listed, so this widget can't show on any website.");
    await userEvent.type(websiteInput(), "www.shop.example{Enter}");
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    await saveChanges();
    await dialogClosed();
    expect(bodies("PATCH")[0]).toMatchObject({ allowedOrigins: ["https://www.shop.example"] });
  });

  it("saves a website still being typed into the field, with the rest", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    await userEvent.type(websiteInput(), "blog.example");
    expect(within(dialog()).getByText("Unsaved changes")).toBeTruthy();
    await saveChanges();
    await dialogClosed();
    expect(bodies("PATCH")[0]).toMatchObject({ allowedOrigins: ["https://shop.example", "https://blog.example"] });
  });

  it("won't save while a website typed into the field isn't one, and asks before dropping it", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    await userEvent.type(websiteInput(), "shop");
    await saveChanges();
    expect(within(dialog()).getByRole("alert").textContent).toBe("“shop” isn't a website address. Try one like example.com.");
    expect(document.activeElement).toBe(websiteInput());
    expect(bodies("PATCH")).toEqual([]);
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByRole("alertdialog", { name: "Discard your changes?" })).toBeTruthy();
  });

  it("keeps the keyboard in the websites field after one is removed", async () => {
    setup({ keys: [widget("k1", { allowedOrigins: ["https://shop.example", "https://blog.example"] })] });
    await openWidget("Main website");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Remove blog.example" }));
    expect(chips()).toEqual(["shop.example"]);
    expect(document.activeElement).toBe(websiteInput());
  });

  it("turns on asking for contact details and chatting with the team", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website", "Chat options");
    expect(within(dialog()).queryByText("Require email")).toBeNull();
    await userEvent.click(within(dialog()).getByRole("switch", { name: "Ask visitors for their contact details" }));
    await userEvent.click(within(dialog()).getByText("Require email"));
    await userEvent.click(within(dialog()).getByRole("switch", { name: "Let visitors chat with your team" }));
    await saveChanges();
    await dialogClosed();
    expect(bodies("PATCH")[0]!.config).toMatchObject({ leadForm: { enabled: true, requireEmail: true, requirePhone: false, showBeforeChat: false }, liveChat: { enabled: true } });
  });

  it("turns off asking before the chat with the contact form", async () => {
    const { bodies } = setup({ keys: [widget("k1", { config: { leadForm: { enabled: false, showBeforeChat: true } } })] });
    await openWidget("Main website", "Chat options");
    const lead = within(dialog()).getByRole("switch", { name: "Ask visitors for their contact details" });
    expect(lead.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(lead);
    await saveChanges();
    await dialogClosed();
    expect(bodies("PATCH")[0]!.config).toMatchObject({ leadForm: { enabled: false, requireEmail: false, requirePhone: false, showBeforeChat: false } });
  });

  it("explains a refused save and keeps the changes", async () => {
    setup({ keys: [widget("k1")], refusePatch: { status: 404, body: { error: "The widget key was not found.", code: "not_found" } } });
    await openWidget("Main website");
    await userEvent.type(within(dialog()).getByLabelText("Name"), " 2");
    await saveChanges();
    expect((await within(dialog()).findByRole("alert")).textContent).toBe("That isn't there any more. Refresh the page.");
    expect((within(dialog()).getByLabelText("Name") as HTMLInputElement).value).toBe("Main website 2");
  });

  it("shows a revoked widget to read, and offers to duplicate it", async () => {
    setup({ keys: [widget("k1", { status: "revoked", key: null })] });
    await userEvent.click(screen.getByRole("button", { name: "Show revoked widgets (1)" }));
    await openWidget("Main website");
    expect(within(dialog()).getByText("This widget was revoked. Its code no longer works, and its settings can't be changed. Duplicate it to start a new widget from its settings.")).toBeTruthy();
    expect((within(dialog()).getByLabelText("Name") as HTMLInputElement).disabled).toBe(true);
    expect(within(dialog()).queryByRole("tab", { name: "Install" })).toBeNull();
    await userEvent.click(within(dialog()).getByRole("button", { name: "More options for Main website" }));
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["Duplicate"]);
  });
});

describe("a widget's code", () => {
  it("copies the chat's code or the Talk button's from the list", async () => {
    setup({ keys: [widget("k1")] });
    await userEvent.click(within(table()).getByRole("button", { name: "Copy code for Main website" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Talk button code" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(widgetTalkSnippet(window.location.origin, "wk_live_k1")));
    expect(toast.success).toHaveBeenCalledWith("Talk button code copied.");
  });

  it("says so when the code can't be copied", async () => {
    writeText.mockRejectedValueOnce(new Error("Not allowed"));
    setup({ keys: [widget("k1")] });
    await userEvent.click(within(table()).getByRole("button", { name: "Copy code for Main website" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Chat widget code" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The code couldn't be copied. Select it and copy it yourself."));
  });

  it("shows both codes on Install, one under the other, each with its own Copy code", async () => {
    setup({ keys: [widget("k1")] });
    await openWidget("Main website", "Install");
    const chat = within(dialog()).getByRole("group", { name: "Chat widget" });
    const talk = within(dialog()).getByRole("group", { name: "Talk button only" });
    expect(chat.compareDocumentPosition(talk) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(chat).getByRole("figure", { name: "Chat widget code" }).textContent).toBe(widgetEmbedSnippet(window.location.origin, "wk_live_k1"));
    expect(within(talk).getByRole("figure", { name: "Talk button code" }).textContent).toBe(widgetTalkSnippet(window.location.origin, "wk_live_k1"));

    await userEvent.click(within(chat).getByRole("button", { name: "Copy code Chat widget" }));
    expect(writeText).toHaveBeenLastCalledWith(widgetEmbedSnippet(window.location.origin, "wk_live_k1"));
    expect(within(chat).getByRole("button", { name: "Copied Chat widget" })).toBeTruthy();
    await userEvent.click(within(talk).getByRole("button", { name: "Copy code Talk button only" }));
    expect(writeText).toHaveBeenLastCalledWith(widgetTalkSnippet(window.location.origin, "wk_live_k1"));
    // Only the code copied last says so.
    expect(within(talk).getByRole("button", { name: "Copied Talk button only" })).toBeTruthy();
    expect(within(chat).getByRole("button", { name: "Copy code Chat widget" })).toBeTruthy();
  });

  it("says under a code when it couldn't be copied", async () => {
    writeText.mockRejectedValueOnce(new Error("Not allowed"));
    setup({ keys: [widget("k1")] });
    await openWidget("Main website", "Install");
    const talk = within(dialog()).getByRole("group", { name: "Talk button only" });
    await userEvent.click(within(talk).getByRole("button", { name: "Copy code Talk button only" }));
    expect(within(talk).getByRole("alert").textContent).toBe("The code couldn't be copied. Select it and copy it yourself.");
    expect(within(dialog()).getAllByRole("alert")).toHaveLength(1);
  });

  it("explains why an older widget has no code", async () => {
    setup({ keys: [widget("k1", { key: null })] });
    expect(within(rowOf("Main website")).queryByRole("button", { name: /^Copy code/ })).toBeNull();
    await openWidget("Main website", "Install");
    expect(within(dialog()).getByText("This widget was created before codes were saved, so its code can't be shown. Create a new widget to get one you can copy any time.")).toBeTruthy();
  });
});

describe("pausing and revoking", () => {
  it("pauses a widget and turns it back on from its menu", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await choose("Main website", "Pause");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Main website is paused."));
    expect(bodies("PATCH")[0]).toEqual({ status: "disabled" });
    expect(await within(rowOf("Main website")).findByText("Paused")).toBeTruthy();
    await choose("Main website", "Resume");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Main website is back on."));
    expect(bodies("PATCH")[1]).toEqual({ status: "active" });
  });

  it("revokes a widget only once the owner confirms, and takes it off the list", async () => {
    const { bodies } = setup({ keys: [widget("k1"), widget("k2", { label: "Blog" })] });
    await choose("Main website", "Revoke…");
    const ask = await screen.findByRole("alertdialog", { name: "Revoke Main website?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(bodies("PATCH")).toEqual([]);
    await choose("Main website", "Revoke…");
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke widget" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Main website is revoked."));
    expect(bodies("PATCH")[0]).toEqual({ status: "revoked" });
    await waitFor(() => expect(rowNames()).toEqual(["Blog"]));
    expect(screen.getByRole("button", { name: "Show revoked widgets (1)" })).toBeTruthy();
  });

  it("says how each status change went, however quickly they follow each other", async () => {
    const { release } = setup({ keys: [widget("k1", { label: "Shop" }), widget("k2", { label: "Blog" })], holdPatches: true, refusePatch: { id: "k1", status: 404, body: { error: "The widget key was not found.", code: "not_found" } } });
    await choose("Shop", "Pause");
    await choose("Blog", "Pause");
    release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Blog is paused."));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That isn't there any more. Refresh the page."));
  });

  it("keeps a widget's menu off until its own change is done", async () => {
    const { release } = setup({ keys: [widget("k1", { label: "Shop" }), widget("k2", { label: "Blog" })], holdPatches: true });
    const menu = (name: string) => within(table()).getByRole("button", { name: `More options for ${name}` }) as HTMLButtonElement;
    await choose("Shop", "Pause");
    await waitFor(() => expect(menu("Shop").disabled).toBe(true));
    await choose("Blog", "Pause");
    await waitFor(() => expect(menu("Blog").disabled).toBe(true));
    expect(menu("Shop").disabled).toBe(true);
    release();
    await waitFor(() => expect(menu("Shop").disabled).toBe(false));
    expect(menu("Blog").disabled).toBe(false);
  });

  it("sends a revoke once, however often it's confirmed", async () => {
    const { bodies, release } = setup({ keys: [widget("k1")], holdPatches: true });
    await choose("Main website", "Revoke…");
    const confirm = within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke widget" });
    await userEvent.click(confirm);
    await userEvent.click(confirm);
    release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Main website is revoked."));
    expect(bodies("PATCH")).toEqual([{ status: "revoked" }]);
  });

  it("pauses a widget from its dialog without a toast over the dialog", async () => {
    const { bodies } = setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    await userEvent.click(within(dialog()).getByRole("button", { name: "More options for Main website" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Pause" }));
    expect(await within(dialog()).findByText("Paused")).toBeTruthy();
    expect(bodies("PATCH")[0]).toEqual({ status: "disabled" });
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("the websites field", () => {
  it("adds what was typed when the field loses focus", () => {
    setup({ keys: [widget("k1")] });
    fireEvent.click(within(table()).getByRole("button", { name: "Main website" }));
    const input = websiteInput();
    fireEvent.change(input, { target: { value: "blog.example" } });
    fireEvent.blur(input);
    expect(chips()).toEqual(["shop.example", "blog.example"]);
  });
});

describe("the page's address", () => {
  const address = () => window.location.search;
  const back = () => act(() => window.history.back());

  it("names the open widget, so the browser's Back closes its dialog rather than leaving the page", async () => {
    setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    expect(address()).toBe("?widget=k1");
    back();
    await dialogClosed();
    expect(address()).toBe("");
  });

  it("asks before Back drops unsaved changes, and keeps the widget in the address while it asks", async () => {
    setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    await userEvent.type(within(dialog()).getByLabelText("Name"), " 2");
    back();
    await userEvent.click(within(await screen.findByRole("alertdialog", { name: "Discard your changes?" })).getByRole("button", { name: "Keep editing" }));
    expect((within(dialog("Main website")).getByLabelText("Name") as HTMLInputElement).value).toBe("Main website 2");
    await waitFor(() => expect(address()).toBe("?widget=k1"));
    back();
    await userEvent.click(within(await screen.findByRole("alertdialog", { name: "Discard your changes?" })).getByRole("button", { name: "Discard changes" }));
    await dialogClosed();
    await waitFor(() => expect(address()).toBe(""));
  });

  it("steps back when the dialog closes, so the next Back leaves the page and Forward opens the widget again", async () => {
    setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    await dialogClosed();
    await waitFor(() => expect(address()).toBe(""));
    act(() => window.history.forward());
    expect(await screen.findByRole("dialog", { name: "Main website" })).toBeTruthy();
    expect(address()).toBe("?widget=k1");
  });

  it("closes a question on top first: Back from Revoke's question leaves the widget's dialog open", async () => {
    setup({ keys: [widget("k1")] });
    await openWidget("Main website");
    await userEvent.click(within(dialog()).getByRole("button", { name: "More options for Main website" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Revoke…" }));
    await screen.findByRole("alertdialog", { name: "Revoke Main website?" });
    back();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(dialog("Main website")).toBeTruthy();
    await waitFor(() => expect(address()).toBe("?widget=k1"));
  });

  it("opens the widget a link names, and Back then closes it on this page rather than going to the one before", async () => {
    window.history.replaceState(null, "", "/elsewhere");
    window.history.pushState(null, "", "/?widget=k1");
    setup({ keys: [widget("k1")] });
    expect(await screen.findByRole("dialog", { name: "Main website" })).toBeTruthy();
    back();
    await dialogClosed();
    expect(window.location.pathname + address()).toBe("/");
  });

  it("shows the list for a link to a widget that isn't there, and takes it out of the address", async () => {
    window.history.replaceState(null, "", "/?widget=gone");
    setup({ keys: [widget("k1")] });
    await waitFor(() => expect(address()).toBe(""));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the list for a link to New widget to someone who can't make widgets", async () => {
    window.history.replaceState(null, "", "/?widget=new");
    setup({ role: "business_member", keys: [widget("k1")] });
    await waitFor(() => expect(address()).toBe(""));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names New widget too, and swaps it for the new widget when its look opens, so one Back closes that", async () => {
    setup({ defaultOrigin: "https://shop.example" });
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    expect(address()).toBe("?widget=new");
    back();
    await dialogClosed();
    expect(address()).toBe("");
    await userEvent.click(screen.getByRole("button", { name: "New widget" }));
    await userEvent.click(within(dialog("New widget")).getByRole("button", { name: "Create widget" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Your widget is ready" })).getByRole("button", { name: "Change look and options" }));
    expect(await screen.findByRole("dialog", { name: "shop.example" })).toBeTruthy();
    await waitFor(() => expect(address()).toBe("?widget=created-1"));
    back();
    await dialogClosed();
    expect(address()).toBe("");
  });

  it("opens New widget from a link for an owner", async () => {
    window.history.replaceState(null, "", "/?widget=new");
    setup({ keys: [widget("k1")] });
    expect(await screen.findByRole("dialog", { name: "New widget" })).toBeTruthy();
    expect(address()).toBe("?widget=new");
  });
});
