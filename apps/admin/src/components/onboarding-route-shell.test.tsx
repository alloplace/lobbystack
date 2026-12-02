// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Business } from "@/hooks/use-active-business";

import { businessForAllBusinesses, OnboardingRouteShell } from "./onboarding-route-shell";

const route = vi.hoisted(() => ({ pathname: "/onboarding/website", router: { push: vi.fn(), refresh: vi.fn() } }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname, useRouter: () => route.router }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en", resolvedLanguage: "en" }, t: (key: string, options?: Record<string, unknown>) => options ? `${key} ${JSON.stringify(options)}` : key }) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/use-sign-out", () => ({ useSignOut: () => vi.fn() }));
vi.mock("@/lib/workspace-analytics", () => ({ recordPendingWorkspaceSwitch: vi.fn() }));

const business = (businessId: string, onboardingStage: string, more: Partial<Business> = {}): Business => ({ businessId, name: businessId, slug: businessId, role: "business_owner", active: false, onboardingStage, ...more });

describe("the business the All businesses page opens under, from a step of the setup", () => {
  it("is none for an account with one business, or with none", () => {
    expect(businessForAllBusinesses(undefined, undefined)).toBeUndefined();
    expect(businessForAllBusinesses([], undefined)).toBeUndefined();
    const only = business("only", "complete", { active: true });
    expect(businessForAllBusinesses([only], only)).toBeUndefined();
  });

  it("is the active one while a new business is only being added", () => {
    const active = business("active", "complete", { active: true });
    expect(businessForAllBusinesses([business("root", "complete", { isAccountRoot: true }), active], active)).toBe(active);
  });

  it("is the account's own first business when the active one is still in its setup", () => {
    const root = business("root", "complete", { isAccountRoot: true });
    const unfinished = business("new", "phone_number", { active: true });
    expect(businessForAllBusinesses([business("other", "complete"), root, unfinished], unfinished)).toBe(root);
  });

  it("is another finished business when that first one isn't finished or isn't the account's", () => {
    const other = business("other", "complete");
    const unfinished = business("new", "website", { active: true });
    expect(businessForAllBusinesses([business("root", "greeting", { isAccountRoot: true }), other, unfinished], unfinished)).toBe(other);
    expect(businessForAllBusinesses([unfinished, other], unfinished)).toBe(other);
  });

  it("is none while no business of the account has finished its setup", () => {
    const unfinished = business("new", "website", { active: true });
    expect(businessForAllBusinesses([unfinished, business("older", "knowledge")], unfinished)).toBeUndefined();
  });
});

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

function setup(businesses: Business[], switchStatus = 200) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses });
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => (url === "/api/businesses/switch" ? Response.json(switchStatus === 200 ? { ok: true } : { error: "Forbidden" }, { status: switchStatus }) : Response.json({ businesses })));
  vi.stubGlobal("fetch", fetchMock);
  const assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, assign });
  render(<QueryClientProvider client={client}><OnboardingRouteShell planStep><p>Step</p></OnboardingRouteShell></QueryClientProvider>);
  const switched = () => fetchMock.mock.calls.filter(([url]) => url === "/api/businesses/switch").map(([, init]) => JSON.parse(String(init?.body)) as { businessId: string });
  return { assign, switched };
}

describe("the way out of an unfinished business's setup", () => {
  it("opens the All businesses page under a finished business, by a fresh load", async () => {
    const { assign, switched } = setup([business("root", "complete", { isAccountRoot: true }), business("new", "website", { active: true })]);
    await userEvent.click(screen.getByRole("button", { name: "shell.allBusinesses" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/businesses"));
    expect(switched()).toEqual([{ businessId: "root" }]);
    expect(route.router.push).not.toHaveBeenCalled();
  });

  it("only opens the page while a new business is being added to a finished one", async () => {
    const { assign, switched } = setup([business("root", "complete", { isAccountRoot: true, active: true }), business("other", "complete")]);
    await userEvent.click(screen.getByRole("button", { name: "shell.allBusinesses" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/businesses"));
    expect(switched()).toEqual([]);
  });

  it("isn't offered to an account with nowhere else to go", () => {
    setup([business("new", "website", { active: true })]);
    expect(screen.queryByRole("button", { name: "shell.allBusinesses" })).toBeNull();
    expect(screen.getByRole("button", { name: "shell.signOut" })).toBeTruthy();
  });

  it("says so and stays on the step when the other business can't be opened", async () => {
    const { assign } = setup([business("root", "complete", { isAccountRoot: true }), business("new", "website", { active: true })], 403);
    await userEvent.click(screen.getByRole("button", { name: "shell.allBusinesses" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("common:errors.unexpected"));
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("the industry step's frame", () => {
  afterEach(() => { route.pathname = "/onboarding/website"; });

  it("asks what kind of business the business is, on the last dot, with the words under the title", async () => {
    route.pathname = "/onboarding/industry";
    setup([business("Harbour Strata", "attribution", { active: true })]);
    expect(await screen.findByText(`industry.title ${JSON.stringify({ name: "Harbour Strata" })}`)).toBeTruthy();
    expect(screen.getByText("industry.description")).toBeTruthy();
  });
});
