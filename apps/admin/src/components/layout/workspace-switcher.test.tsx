// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SWITCHER_LIST_MAX, SWITCHER_SHOWN, switcherBusinesses, WorkspaceSwitcher } from "./workspace-switcher";
import { SidebarProvider } from "@/components/ui/sidebar";
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const pendingAnalytics = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock("@/lib/workspace-analytics", () => ({ recordPendingWorkspaceSwitch: pendingAnalytics.record }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en-US" }, t: (key: string, options?: Record<string, unknown>) => options ? `${key} ${JSON.stringify(options)}` : key }) }));
const clients: QueryClient[] = [];
beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(query => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });
function setup(name = "Tim Hortons", loading = false, businessLimit?: { owned: number; max: number; upgrade?: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
  const businesses = [{ businessId: "business-1", name, active: true }, { businessId: "business-2", name: "Acme Clinic", active: false }];
  if (!loading) client.setQueryData(["businesses"], { businesses, ...(businessLimit ? { businessLimit } : {}) });
  client.setQueryData(["phone-numbers", "business-1"], { phoneNumbers: [{ e164: "+14155550100", status: "active" }] });
  const fetchMock = vi.fn(async (url: string) => {
    if (loading) return new Promise<Response>(() => {});
    if (url === "/api/businesses/switch") { businesses[0]!.active = false; businesses[1]!.active = true; return Response.json({ ok: true }); }
    if (url === "/api/businesses") return Response.json({ businesses });
    return Response.json({ phoneNumbers: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
  const view = render(<QueryClientProvider client={client}><SidebarProvider><WorkspaceSwitcher /></SidebarProvider></QueryClientProvider>);
  return { ...view, client, fetchMock };
}
describe("original workspace switcher behavior", () => {
  it("masks business names in analytics replay", async () => {
    setup();
    expect(screen.getByText("Tim Hortons").className).toContain("ph-mask");
    await userEvent.click(screen.getByRole("button", { name: /Tim Hortons/ }));
    expect((await screen.findByRole("menuitem", { name: /Acme Clinic/ })).querySelector("span.truncate")?.className).toContain("ph-mask");
  });
  it("keeps the workspace phone number out of the switcher", () => {
    const { fetchMock } = setup();
    expect(screen.queryByText("(415) 555-0100")).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/api/phone-numbers"))).toBe(false);
  });
  it("shows the workspace initial beside its name", () => {
    setup("Plomberie Urgence Montréal (PUM)");
    expect(screen.getByText("P")).toBeTruthy();
  });
  it("keeps a long workspace name on one line, left aligned", () => {
    setup("Plomberie Urgence Montréal (PUM)");
    const name = screen.getByText("Plomberie Urgence Montréal (PUM)");
    for (const token of ["w-full", "text-left", "truncate"]) expect(name.className).toContain(token);
  });
  it("shows the original skeleton while workspaces load", () => {
    const { container } = setup("Tim Hortons", true);
    expect(container.querySelector('[data-slot="skeleton"]')).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("switches the workspace and discards the previous tenant's cached data", async () => {
    const { client, fetchMock } = setup();
    client.setQueryData(["contacts", "business-1"], { private: true });
    await userEvent.click(screen.getByRole("button", { name: /Tim Hortons/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Acme Clinic/ }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/api/businesses/switch", expect.objectContaining({ method: "POST", body: JSON.stringify({ businessId: "business-2" }) }));
    expect(client.getQueryData(["contacts", "business-1"])).toBeUndefined();
    expect(pendingAnalytics.record).toHaveBeenCalledWith("business-2", "business-1");
  });
});
describe("business limit", () => {
  it("shows how many businesses the account owns beside Create business", async () => {
    setup("Tim Hortons", false, { owned: 2, max: 10 });
    await userEvent.click(screen.getByRole("button", { name: /Tim Hortons/ }));
    const create = await screen.findByRole("menuitem", { name: /sidebar\.createBusiness/ });
    expect(create.getAttribute("href")).toBe("/onboarding/business?create=true");
    expect(create.textContent).toContain('sidebar.businessCount {"owned":2,"max":10}');
    expect(screen.queryByText("sidebar.businessLimitReached")).toBeNull();
  });
  it("turns Create business off and says why once the account owns as many as it may", async () => {
    setup("Tim Hortons", false, { owned: 3, max: 3 });
    await userEvent.click(screen.getByRole("button", { name: /Tim Hortons/ }));
    const create = await screen.findByRole("menuitem", { name: /sidebar\.createBusiness/ });
    expect(create.getAttribute("href")).toBeNull();
    expect(create.getAttribute("aria-disabled")).toBe("true");
    expect(create.textContent).toContain('sidebar.businessCount {"owned":3,"max":3}');
    expect(screen.getByText("sidebar.businessLimitReached")).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /sidebar\.seePlans/ })).toBeNull();
  });
  it("points to the plans when a higher plan on one of the account's businesses would allow more", async () => {
    setup("Tim Hortons", false, { owned: 1, max: 1, upgrade: true });
    await userEvent.click(screen.getByRole("button", { name: /Tim Hortons/ }));
    const create = await screen.findByRole("menuitem", { name: /sidebar\.createBusiness/ });
    expect(create.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("sidebar.businessLimitUpgrade")).toBeTruthy();
    expect(screen.queryByText("sidebar.businessLimitReached")).toBeNull();
    expect(screen.getByRole("menuitem", { name: /sidebar\.seePlans/ }).getAttribute("href")).toBe("/settings/plan");
  });
  it("keeps Create business as it was when the server sends no limit", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Tim Hortons/ }));
    const create = await screen.findByRole("menuitem", { name: /sidebar\.createBusiness/ });
    expect(create.getAttribute("href")).toBe("/onboarding/business?create=true");
    expect(create.textContent).not.toContain("sidebar.businessCount");
  });
});

// An account with many businesses, such as a company with one for each building it manages.
const BUILDINGS = ["Maple Tower", "Bayview Court", "Château Résidences", "Cedar Gardens", "Harbourview", "Laurel Place", "Lonsdale Gardens", "Oakridge Commons", "Parkside Tower", "Riverside Court", "Seaside Place", "Sunset Place"];
function setupMany(count: number) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
  const businesses = BUILDINGS.slice(0, count).map((name, index) => ({ businessId: `business-${index + 1}`, name, active: index === 0 }));
  client.setQueryData(["businesses"], { businesses });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/businesses/switch") { const { businessId } = JSON.parse(String(init?.body)) as { businessId: string }; for (const business of businesses) business.active = business.businessId === businessId; return Response.json({ ok: true }); }
    return Response.json({ businesses });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><SidebarProvider><WorkspaceSwitcher /></SidebarProvider></QueryClientProvider>);
  return { fetchMock, user: userEvent.setup() };
}
const open = async (user: ReturnType<typeof userEvent.setup>) => { await user.click(screen.getByRole("button", { name: /Maple Tower/ })); await screen.findByRole("menu"); };
// The names in the menu, without the items under them.
const names = () => screen.getAllByRole("menuitem").map((item) => item.textContent ?? "").filter((text) => !text.startsWith("sidebar."));
describe("the way to the All businesses page", () => {
  it("is in the menu of an account with two businesses or more, with how many it has", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Tim Hortons/ }));
    const all = await screen.findByRole("menuitem", { name: /sidebar\.allBusinesses/ });
    expect(all.getAttribute("href")).toBe("/businesses");
    expect(all.textContent).toBe("sidebar.allBusinesses2");
  });
  it("is left out for an account with one business", async () => {
    const { user } = setupMany(1);
    await open(user);
    expect(screen.queryByRole("menuitem", { name: /sidebar\.allBusinesses/ })).toBeNull();
    expect(names()).toEqual(["Maple Tower"]);
  });
});
describe("a long list of businesses", () => {
  it("still lists every business of an account with a few, without a search box", async () => {
    const { user } = setupMany(SWITCHER_LIST_MAX);
    await open(user);
    expect(names()).toEqual(BUILDINGS.slice(0, SWITCHER_LIST_MAX));
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("shows a search box and the first few past that, the active business first and the others by name", async () => {
    const { user } = setupMany(12);
    await open(user);
    expect(screen.getByRole("textbox", { name: "sidebar.searchBusinesses" })).toBeTruthy();
    expect(names()).toEqual(["Maple Tower", "Bayview Court", "Cedar Gardens", "Château Résidences", "Harbourview", "Laurel Place", "Lonsdale Gardens", "Oakridge Commons"]);
    expect(names()).toHaveLength(SWITCHER_SHOWN);
    expect(screen.getByRole("menuitem", { name: /sidebar\.allBusinesses/ }).textContent).toBe("sidebar.allBusinesses12");
  });
  it("finds a business by part of its name, whatever the accents and capitals", async () => {
    const { user } = setupMany(12);
    await open(user);
    await user.type(screen.getByRole("textbox", { name: "sidebar.searchBusinesses" }), "CHATEAU");
    expect(names()).toEqual(["Château Résidences"]);
    await user.clear(screen.getByRole("textbox", { name: "sidebar.searchBusinesses" }));
    // Letters and a space are the search text, not the menu's jump to a name.
    await user.type(screen.getByRole("textbox", { name: "sidebar.searchBusinesses" }), "e p");
    expect((screen.getByRole("textbox", { name: "sidebar.searchBusinesses" }) as HTMLInputElement).value).toBe("e p");
    expect(names()).toEqual(["Seaside Place"]);
  });
  it("says so when no business matches, and keeps the way to the page that lists them all", async () => {
    const { user } = setupMany(12);
    await open(user);
    await user.type(screen.getByRole("textbox", { name: "sidebar.searchBusinesses" }), "zzz");
    expect(names()).toEqual([]);
    expect(screen.getByText("sidebar.noBusinessesFound")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /sidebar\.allBusinesses/ })).toBeTruthy();
  });
  it("goes from the search box to the first name with the down arrow, and back with the up arrow", async () => {
    const { user } = setupMany(12);
    await open(user);
    const search = screen.getByRole("textbox", { name: "sidebar.searchBusinesses" });
    await user.type(search, "sea");
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Seaside Place");
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(search);
    expect((search as HTMLInputElement).value).toBe("sea");
  });
  it("switches to the business found, from the keyboard", async () => {
    const { fetchMock, user } = setupMany(12);
    await open(user);
    await user.type(screen.getByRole("textbox", { name: "sidebar.searchBusinesses" }), "sunset");
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/api/businesses/switch", expect.objectContaining({ body: JSON.stringify({ businessId: "business-12" }) }));
  });
  it("starts the search over each time the menu opens", async () => {
    const { user } = setupMany(12);
    await open(user);
    await user.type(screen.getByRole("textbox", { name: "sidebar.searchBusinesses" }), "sea");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await open(user);
    expect((screen.getByRole("textbox", { name: "sidebar.searchBusinesses" }) as HTMLInputElement).value).toBe("");
    expect(names()).toHaveLength(SWITCHER_SHOWN);
  });
});
describe("the businesses a long list's menu shows", () => {
  const businesses = BUILDINGS.map((name, index) => ({ businessId: `business-${index + 1}`, name }));
  it("puts the active business first, then the others in the language's order", () => {
    expect(switcherBusinesses(businesses, "business-11", "", "en").map((business) => business.name)).toEqual(["Seaside Place", "Bayview Court", "Cedar Gardens", "Château Résidences", "Harbourview", "Laurel Place", "Lonsdale Gardens", "Maple Tower"]);
  });
  it("orders what a search finds by name alone", () => {
    expect(switcherBusinesses(businesses, "business-11", "PLACE", "en").map((business) => business.name)).toEqual(["Laurel Place", "Seaside Place", "Sunset Place"]);
  });
  it("orders numbers in names as numbers", () => {
    const towers = ["Tower 10", "Tower 2", "tower 1"].map((name) => ({ businessId: name, name }));
    expect(switcherBusinesses(towers, undefined, "", "en").map((business) => business.name)).toEqual(["tower 1", "Tower 2", "Tower 10"]);
  });
  it("leaves the list it was given as it was", () => {
    const before = businesses.map((business) => business.name);
    switcherBusinesses(businesses, "business-11", "", "en");
    expect(businesses.map((business) => business.name)).toEqual(before);
  });
});
