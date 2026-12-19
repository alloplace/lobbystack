// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { builtInBillingPlanList } from "@lobbystack/shared";
import { DashboardShell } from "./dashboard-shell";
import { UpgradePlanDialogProvider } from "./upgrade-plan-dialog-context";
const route = vi.hoisted(() => ({ pathname: "/", router: { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() } }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => ({ track: vi.fn(), identify: vi.fn(), reset: vi.fn(), setOptOut: vi.fn(), setSensitiveRoute: vi.fn() }) }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname, useRouter: () => route.router }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string, values?: { commit?: string }) => values?.commit ? `${key} ${values.commit}` : key }) }));
vi.mock("./live-upgrade-plan-provider", () => ({ LiveUpgradePlanProvider: ({ children }: { children: ReactNode }) => <UpgradePlanDialogProvider onOpen={vi.fn()}>{children}</UpgradePlanDialogProvider> }));
vi.mock("./dashboard-utility-bar", () => ({ DashboardUtilityBar: () => null }));
const navUser = vi.hoisted(() => ({ showUpgradeToPro: undefined as boolean | undefined, upgradeLabel: undefined as string | undefined, businessCount: undefined as number | undefined }));
vi.mock("./nav-user", () => ({ NavUser: ({ showUpgradeToPro, upgradeLabel, businessCount }: { showUpgradeToPro?: boolean; upgradeLabel?: string; businessCount?: number }) => { navUser.showUpgradeToPro = showUpgradeToPro; navUser.upgradeLabel = upgradeLabel; navUser.businessCount = businessCount; return null; } }));
const clients: QueryClient[] = [];
beforeEach(() => {
  route.pathname = "/"; window.innerWidth = 1440;
  // useIsMobile caches its MediaQueryList, so `matches` follows innerWidth like a real one.
  vi.stubGlobal("matchMedia", vi.fn(query => ({ get matches() { return query === "(max-width: 767px)" && window.innerWidth < 768; }, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); });
function setup(role = "business_owner", billing: Record<string, unknown> = {}, { surveys = false, packages = false }: { surveys?: boolean; packages?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", name: "Tenant name", active: true, role }] });
  client.setQueryData(["billing", "business"], { plans: builtInBillingPlanList(), account: null, permissions: { hasCheckoutAccess: false }, availableCheckoutPlans: [], availableCheckoutIntervals: { starter: [], pro: [] }, ...billing });
  client.setQueryData(["phone-numbers", "business"], { phoneNumbers: [] });
  client.setQueryData(["setup", "business"], { steps: [] });
  const content = () => <QueryClientProvider client={client}><DashboardShell packages={packages} surveys={surveys} user={{ email: "operator@example.invalid", name: "Operator" }}><p>Page content</p></DashboardShell></QueryClientProvider>;
  const view = render(content());
  return { ...view, navigate(pathname: string) { route.pathname = pathname; view.rerender(content()); } };
}
describe("original shared navigation", () => {
  it("keeps the original group ordering and integrations link", () => {
    setup();
    // The sidebar header carries the workspace switcher alone; no brand mark.
    expect(screen.queryByRole("img", { name: "LobbyStack" })).toBeNull();
    expect(screen.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(["#dashboard-main-content", "/", "/analytics", "/calls", "/messages", "/contacts", "/agent", "/agent/receptionists", "/agent/knowledge", "/agent/questions", "/agent/services", "/agent/rules", "/settings/qrcode", "/settings/widget", "/integrations", "/settings/usage"]);
    expect(document.getElementById("dashboard-main-content")?.tabIndex).toBe(-1);
  });
  it("lists General as Home, Analytics, Calls, Messages and Contacts", () => {
    setup();
    const general = screen.getByText("nav:sidebar.general").closest('[data-slot="sidebar-group"]') as HTMLElement;
    expect(within(general).getAllByRole("link").map(link => [link.textContent, link.getAttribute("href")])).toEqual([
      ["nav:items.home", "/"],
      ["nav:items.analytics", "/analytics"],
      ["nav:items.calls", "/calls"],
      ["nav:items.messages", "/messages"],
      ["nav:items.contacts", "/contacts"],
    ]);
  });
  it("lists Manage as QR codes, Website widget, Integrations and Settings", () => {
    setup();
    const manage = screen.getByText("nav:sidebar.other").closest('[data-slot="sidebar-group"]') as HTMLElement;
    expect(within(manage).getAllByRole("link").map(link => [link.textContent, link.getAttribute("href")])).toEqual([
      ["nav:items.qrCodes", "/settings/qrcode"],
      ["settings:sections.widget", "/settings/widget"],
      ["settings:sections.integrations", "/integrations"],
      ["nav:items.settings", "/settings/usage"],
    ]);
  });
  it("lists Surveys right below Rules only where SURVEY_ENABLED is on, and marks it active on its pages", () => {
    setup();
    expect(screen.queryByRole("link", { name: "agent:sections.surveys.title" })).toBeNull();
    cleanup();
    const view = setup("viewer", {}, { surveys: true });
    const hrefs = screen.getAllByRole("link").map(link => link.getAttribute("href"));
    expect(hrefs.indexOf("/agent/surveys")).toBe(hrefs.indexOf("/agent/rules") + 1);
    view.navigate("/agent/surveys");
    expect(screen.getByRole("link", { name: "agent:sections.surveys.title" }).hasAttribute("data-active")).toBe(true);
    expect(screen.getByRole("link", { name: "agent:sections.rules.title" }).hasAttribute("data-active")).toBe(false);
  });
  it("lists Autoresponders last in the Agent group only where PACKAGES_ENABLED is on: right below Surveys, or below Rules without them", () => {
    setup();
    expect(screen.queryByRole("link", { name: "agent:sections.packages.title" })).toBeNull();
    cleanup();
    setup("viewer", {}, { packages: true, surveys: true });
    const hrefs = screen.getAllByRole("link").map(link => link.getAttribute("href"));
    expect(hrefs.slice(hrefs.indexOf("/agent/rules"), hrefs.indexOf("/settings/qrcode"))).toEqual(["/agent/rules", "/agent/surveys", "/agent/packages"]);
    cleanup();
    const view = setup("viewer", {}, { packages: true });
    const withoutSurveys = screen.getAllByRole("link").map(link => link.getAttribute("href"));
    expect(withoutSurveys.slice(withoutSurveys.indexOf("/agent/questions"), withoutSurveys.indexOf("/settings/qrcode"))).toEqual(["/agent/questions", "/agent/services", "/agent/rules", "/agent/packages"]);
    view.navigate("/agent/packages");
    expect(screen.getByRole("link", { name: "agent:sections.packages.title" }).hasAttribute("data-active")).toBe(true);
  });
  it("links the website widget and messages from every page", () => {
    setup();
    expect(screen.getByRole("link", { name: "settings:sections.widget" }).getAttribute("href")).toBe("/settings/widget");
    expect(screen.getByRole("link", { name: "nav:items.messages" }).getAttribute("href")).toBe("/messages");
  });
  it("marks only the widget item active on the widget settings page", () => {
    const view = setup();
    view.navigate("/settings/widget");
    expect(screen.getByRole("link", { name: "settings:sections.widget" }).hasAttribute("data-active")).toBe(true);
    expect(screen.getByRole("link", { name: "nav:items.settings" }).hasAttribute("data-active")).toBe(false);
    view.navigate("/settings/team");
    expect(screen.getByRole("link", { name: "nav:items.settings" }).hasAttribute("data-active")).toBe(true);
    expect(screen.getByRole("link", { name: "settings:sections.widget" }).hasAttribute("data-active")).toBe(false);
  });
  it("marks only the QR codes item active on the QR code page, as the widget's own", () => {
    const view = setup();
    const active = (name: string) => screen.getByRole("link", { name }).hasAttribute("data-active");
    view.navigate("/settings/qrcode");
    expect([active("nav:items.qrCodes"), active("nav:items.settings"), active("settings:sections.widget")]).toEqual([true, false, false]);
    view.navigate("/settings/qrcode/print");
    expect([active("nav:items.qrCodes"), active("nav:items.settings")]).toEqual([true, false]);
    view.navigate("/settings/profile");
    expect([active("nav:items.qrCodes"), active("nav:items.settings")]).toEqual([false, true]);
    view.navigate("/settings/widget");
    expect([active("nav:items.qrCodes"), active("settings:sections.widget"), active("nav:items.settings")]).toEqual([false, true, false]);
  });
  it("lists Questions right below Knowledge and marks only the open one active", () => {
    const view = setup();
    const receptionist = screen.getAllByRole("link").map(link => link.textContent);
    expect(receptionist.indexOf("agent:sections.questions.title")).toBe(receptionist.indexOf("agent:sections.knowledge.title") + 1);
    expect(screen.getByRole("link", { name: "agent:sections.questions.title" }).getAttribute("href")).toBe("/agent/questions");
    view.navigate("/agent/questions");
    expect(screen.getByRole("link", { name: "agent:sections.questions.title" }).hasAttribute("data-active")).toBe(true);
    expect(screen.getByRole("link", { name: "agent:sections.knowledge.title" }).hasAttribute("data-active")).toBe(false);
    view.navigate("/agent/knowledge");
    expect(screen.getByRole("link", { name: "agent:sections.knowledge.title" }).hasAttribute("data-active")).toBe(true);
    expect(screen.getByRole("link", { name: "agent:sections.questions.title" }).hasAttribute("data-active")).toBe(false);
  });
  it("keeps integrations visible for viewers", () => {
    setup("viewer"); expect(screen.getByRole("link", { name: "settings:sections.integrations" })).toBeTruthy();
  });
  it("resets the content scroll position after navigation", () => {
    const view = setup(); const main = view.container.querySelector('[data-slot="sidebar-inset"]') as HTMLElement;
    main.scrollTop = 240; main.scrollLeft = 30; view.navigate("/calls");
    expect(main.scrollTop).toBe(0); expect(main.scrollLeft).toBe(0);
  });
  it("supports repeated mobile navigation across every original group", async () => {
    window.innerWidth = 390;
    const view = setup();
    for (const [label, href] of [["nav:items.analytics", "/analytics"], ["nav:items.calls", "/calls"], ["agent:sections.knowledge.title", "/agent/knowledge"], ["agent:sections.questions.title", "/agent/questions"], ["nav:items.qrCodes", "/settings/qrcode"], ["settings:sections.integrations", "/integrations"]]) {
      await userEvent.click(screen.getByRole("button", { name: "accessibility.toggleSidebar" }));
      const dialog = await screen.findByRole("dialog");
      await userEvent.click(within(dialog).getByRole("button", { name: label! }));
      expect(route.router.push).toHaveBeenLastCalledWith(href);
      view.navigate(href!);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });
});
describe("build version", () => {
  it("shows the build's commit as the last line of the sidebar footer, under the account menu", () => {
    vi.stubEnv("NEXT_PUBLIC_DISPLAY_VERSION", "52bcf45");
    const view = setup();
    const line = view.container.querySelector('[data-slot="sidebar-footer"]')?.lastElementChild;
    expect(line?.textContent).toBe("sidebar.version 52bcf45");
    expect(line?.className).toContain("group-data-[collapsible=icon]:hidden");
  });
  it("leaves the line out when the build named no version", () => {
    vi.stubEnv("NEXT_PUBLIC_DISPLAY_VERSION", "");
    setup();
    expect(screen.queryByText(/sidebar\.version/)).toBeNull();
  });
});

describe("the user menu's upgrade", () => {
  const sellsPro = { permissions: { hasCheckoutAccess: true }, availableCheckoutPlans: ["pro"], availableCheckoutIntervals: { starter: [], pro: ["monthly"] } };

  it("is offered on a pack, even beside the subscription the pack replaced", () => {
    setup("business_owner", { ...sellsPro, effectivePlan: "prepaid", account: { plan: "pro" } });
    expect(navUser.showUpgradeToPro).toBe(true);
  });

  it("isn't offered on a live Pro plan, as before packs", () => {
    setup("business_owner", { ...sellsPro, effectivePlan: "pro", account: { plan: "pro" } });
    expect(navUser.showUpgradeToPro).toBe(false);
  });

  it("says Upgrade to Pro where a plan is on sale, and Upgrade plan where only packs are", () => {
    setup("business_owner", { ...sellsPro, effectivePlan: "free_cloud", account: null, packOffers: [{ checkoutAvailable: true }] });
    expect(navUser.showUpgradeToPro).toBe(true);
    expect(navUser.upgradeLabel).toBe("pro");
    cleanup();
    setup("business_owner", { permissions: { hasCheckoutAccess: true }, availableCheckoutPlans: [], availableCheckoutIntervals: { starter: [], pro: [] }, effectivePlan: "free_cloud", account: null, packOffers: [{ checkoutAvailable: true }] });
    expect(navUser.showUpgradeToPro).toBe(true);
    expect(navUser.upgradeLabel).toBe("plan");
    cleanup();
    setup("business_owner", { permissions: { hasCheckoutAccess: true }, availableCheckoutPlans: [], availableCheckoutIntervals: { starter: [], pro: [] }, effectivePlan: "free_cloud", account: null, packOffers: [{ checkoutAvailable: false }] });
    expect(navUser.showUpgradeToPro).toBe(false);
  });
});

describe("the user menu's way to the All businesses page", () => {
  it("is told how many businesses the account belongs to", () => {
    setup();
    expect(navUser.businessCount).toBe(1);
  });
});
