// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nInstance } from "@/i18n";
import type { AccountBusiness, AccountBusinessList } from "@/lib/all-businesses";
import { resourcesForRoute } from "@/lib/i18n-resources";
import { DASHBOARD_NAMESPACES } from "@/lib/route-namespaces";

import { LiveAllBusinessesSurface } from "./live-all-businesses-surface";

const navigation = vi.hoisted(() => ({ search: "", push: vi.fn(), refresh: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(navigation.search), useRouter: () => ({ push: navigation.push, refresh: navigation.refresh }) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/workspace-analytics", () => ({ recordPendingWorkspaceSwitch: vi.fn() }));

const NOW = Date.parse("2026-11-28T19:00:00.000Z");

function business(overrides: Partial<AccountBusiness> = {}): AccountBusiness {
  return {
    businessId: "business-maple",
    name: "Maple Tower",
    slug: "maple-tower",
    role: "business_owner",
    timezone: "America/Vancouver",
    phoneNumbers: ["+16045550101"],
    setup: "ready",
    calls30d: 236,
    callsPrevious30d: 254,
    chatMessages30d: 216,
    chatMessagesPrevious30d: 200,
    open: { chats: 1, followUps: 14, questions: 4, total: 19 },
    liveCalls: 0,
    lastActivityAt: new Date(NOW - 3 * 60 * 60 * 1000).toISOString(),
    activityCounted: true,
    plan: { slug: "pro", names: null },
    minutes: { usedSeconds: 39_456, includedSeconds: 30_000, extraSecondsLeft: 0, blocked: false, nearLimit: true },
    ...overrides,
  };
}

const oak = () => business({ businessId: "business-oak", name: "Oak Court", phoneNumbers: [], calls30d: 12, callsPrevious30d: 0, open: { chats: 0, followUps: 0, questions: 0, total: 0 }, minutes: { usedSeconds: 600, includedSeconds: 1_800, extraSecondsLeft: 7_200, blocked: false, nearLimit: false }, plan: { slug: "free_cloud", names: null }, lastActivityAt: null });

function list(items: AccountBusiness[], overrides: Partial<AccountBusinessList> = {}): AccountBusinessList {
  return {
    totals: { businesses: 500, ready: 480, notSetUp: 20, needsAttention: 41, openItems: 4_845, calls30d: 72_557, callsPrevious30d: 74_341, chatMessages30d: 228_355, chatMessagesPrevious30d: 228_355, liveCalls: 5, liveBusinesses: 4 },
    counts: { all: 500, attention: 41, minutes: 12, setup: 20, live: 4 },
    activity: { pending: 0, countedAt: new Date(NOW - 10 * 60 * 1000).toISOString() },
    items,
    page: { size: 50, from: items.length ? 1 : 0, to: items.length, matched: items.length ? 500 : 0, nextCursor: items.length ? "cursor-next" : null, previousCursor: null },
    ...overrides,
  };
}

type Answer = (params: URLSearchParams) => AccountBusinessList | Response;

const clients: QueryClient[] = [];
beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  // Only the clock stands still, since a row says how long ago its business was last active. The timers the search and the menus wait on keep running.
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  window.history.replaceState(null, "", "/businesses");
});
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); navigation.search = ""; });

function setup({ answer = () => list([business(), oak()]), switchStatus = 200, businessLimit }: { answer?: Answer; switchStatus?: number; businessLimit?: { owned: number; max: number; upgrade?: boolean } } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const businesses = [{ businessId: "business-home", name: "Head Office", active: true, role: "business_owner", onboardingStage: "complete" }, { businessId: "business-maple", name: "Maple Tower", active: false, role: "business_owner", onboardingStage: "complete" }];
  const requests: URLSearchParams[] = [];
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://localhost");
    if (url.pathname === "/api/account/businesses") {
      requests.push(url.searchParams);
      const result = answer(url.searchParams);
      return result instanceof Response ? result : Response.json(result);
    }
    if (url.pathname === "/api/businesses/switch") return Response.json(switchStatus === 200 ? { ok: true } : { error: "Forbidden" }, { status: switchStatus });
    if (url.pathname === "/api/businesses") return Response.json({ businesses, ...(businessLimit ? { businessLimit } : {}) });
    throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${input}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  const assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, pathname: "/businesses", assign });
  // The address as the page last wrote it: the stand-in for the location above doesn't follow the history.
  const replaceState = vi.spyOn(window.history, "replaceState");
  const address = () => String(replaceState.mock.calls.at(-1)?.[2] ?? "/businesses");
  const i18n = createI18nInstance({ locale: "en", resources: resourcesForRoute("en", DASHBOARD_NAMESPACES) });
  const tree = () => <I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LiveAllBusinessesSurface /></QueryClientProvider></I18nextProvider>;
  const view = render(tree());
  const switched = () => fetchMock.mock.calls.filter(([url]) => url === "/api/businesses/switch").map(([, init]) => JSON.parse(String(init?.body)) as { businessId: string });
  return { address, assign, fetchMock, requests, switched, rerender: () => view.rerender(tree()), user: userEvent.setup() };
}

const table = async () => within(await screen.findByRole("table"));
const lastRequest = (requests: URLSearchParams[]) => Object.fromEntries(requests.at(-1) ?? []);
// A select opens on the animation frame after the press, so its options show a moment after the click, later on a busy machine.
const openSelect = async (user: ReturnType<typeof userEvent.setup>, name: string) => { await user.click(screen.getByRole("combobox", { name })); return screen.findAllByRole("option"); };

describe("the All businesses page", () => {
  it("asks for the first page of every business, those that need attention first", async () => {
    const { requests } = setup();
    await table();
    expect(requests).toHaveLength(1);
    expect(lastRequest(requests)).toEqual({ filter: "all", sort: "attention", limit: "50" });
    expect(screen.getByRole("heading", { name: "All businesses" })).toBeTruthy();
    expect(screen.getByText("The 500 businesses you can open. Activity updates every 5 minutes; open items are live.")).toBeTruthy();
  });

  it("adds up every business in the totals", async () => {
    setup();
    const totals = within(await screen.findByRole("region", { name: "Totals for all your businesses" }));
    expect(totals.getByText("480 answering · 20 not set up")).toBeTruthy();
    expect(totals.getByText("41")).toBeTruthy();
    expect(totals.getByText("4,845 open items in all")).toBeTruthy();
    expect(totals.getByText("72,557")).toBeTruthy();
    expect(totals.getByText("Down 2.4% from the 30 days before")).toBeTruthy();
    expect(totals.getByText("228,355")).toBeTruthy();
    expect(totals.getByText("Same as the 30 days before")).toBeTruthy();
    expect(totals.getByText("calls in progress in 4 businesses")).toBeTruthy();
  });

  it("shows each business with what waits in it, its numbers and its minutes", async () => {
    setup();
    const rows = (await table()).getAllByRole("row");
    expect(rows).toHaveLength(3);
    const maple = within(rows[1]!);
    expect(maple.getByRole("button", { name: "Maple Tower" }).className).toContain("ph-mask");
    expect(maple.getByText("(604) 555-0101")).toBeTruthy();
    expect(maple.getByRole("button", { name: "1 chat waiting" })).toBeTruthy();
    expect(maple.getByRole("button", { name: "14 follow-ups" })).toBeTruthy();
    // A row shows two items and counts the rest, which a screen reader hears by name.
    expect(maple.queryByRole("button", { name: "4 questions" })).toBeNull();
    expect(maple.getByText("+1")).toBeTruthy();
    expect(maple.getByText("4 questions")).toBeTruthy();
    expect(maple.getByText("236")).toBeTruthy();
    expect(maple.getByText("Down 7% from the 30 days before")).toBeTruthy();
    expect(maple.getByText("216")).toBeTruthy();
    expect(maple.getByText("657.6 of 500")).toBeTruthy();
    expect(maple.getByText("· Pro")).toBeTruthy();
    expect(maple.getByText("3 hours ago")).toBeTruthy();

    const oakRow = within(rows[2]!);
    expect(oakRow.getByText("no number yet")).toBeTruthy();
    expect(oakRow.getByText("None")).toBeTruthy();
    expect(oakRow.getByText("10 of 30")).toBeTruthy();
    expect(oakRow.getByText("· Free")).toBeTruthy();
    expect(oakRow.getByText("+120 min in top-ups")).toBeTruthy();
    expect(oakRow.getByText("No activity yet")).toBeTruthy();
  });

  it("shows the same businesses as cards for a narrow screen", async () => {
    setup();
    await table();
    const cards = screen.getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    const maple = within(cards[0]!);
    expect(maple.getByRole("button", { name: "Open Maple Tower" })).toBeTruthy();
    // A card has the room for every item.
    expect(maple.getByRole("button", { name: "4 questions" })).toBeTruthy();
    expect(maple.getByText("Calls · 30 days")).toBeTruthy();
    expect(maple.getByText("Chats · 30 days")).toBeTruthy();
  });

  it("marks a business that hasn't been counted, one with a call in progress and one out of minutes", async () => {
    setup({ answer: () => list([
      business({ activityCounted: false, lastActivityAt: null, open: { chats: 0, followUps: 0, questions: null, total: 0 } }),
      business({ businessId: "business-live", name: "Live Lofts", liveCalls: 2 }),
      business({ businessId: "business-out", name: "Outpost", minutes: { usedSeconds: 30_000, includedSeconds: 30_000, extraSecondsLeft: 0, blocked: true, nearLimit: true }, plan: { slug: "pro", names: { en: "Founders", fr: "Fondateurs" } } }),
      business({ businessId: "business-own", name: "Own Server", minutes: null, plan: { slug: "self_host", names: null } }),
    ]) });
    const rows = (await table()).getAllByRole("row");
    expect(within(rows[1]!).getAllByText("Still being counted").length).toBeGreaterThanOrEqual(2);
    expect(within(rows[2]!).getByText("2 live calls")).toBeTruthy();
    expect(within(rows[3]!).getByText("Limit reached")).toBeTruthy();
    // A plan of the business's own goes by its own name.
    expect(within(rows[3]!).getByText("· Founders")).toBeTruthy();
    expect(within(rows[4]!).getByText(/^No limit · /)).toBeTruthy();
  });

  it("opens the view its address names", async () => {
    navigation.search = "q=oak&filter=setup&sort=name&limit=25";
    const { requests } = setup();
    await table();
    expect(lastRequest(requests)).toEqual({ q: "oak", filter: "setup", sort: "name", limit: "25" });
    expect((screen.getByRole("searchbox", { name: "Search businesses" }) as HTMLInputElement).value).toBe("oak");
    expect(screen.getByRole("button", { name: /^Not set up/, pressed: true })).toBeTruthy();
  });

  it("takes up an address changed from outside, such as the menu's link to the plain page", async () => {
    navigation.search = "filter=live";
    const { requests, rerender } = setup();
    await table();
    expect(lastRequest(requests)).toEqual({ filter: "live", sort: "attention", limit: "50" });

    navigation.search = "";
    rerender();
    await waitFor(() => expect(lastRequest(requests)).toEqual({ filter: "all", sort: "attention", limit: "50" }));
    expect(screen.getByRole("button", { name: /^All/, pressed: true })).toBeTruthy();
  });
});

describe("searching, filtering and ordering", () => {
  it("searches once the typing pauses, and keeps the text in the address", async () => {
    const { address, requests, user } = setup();
    await table();
    await user.type(screen.getByRole("searchbox", { name: "Search businesses" }), "sea");
    await waitFor(() => expect(lastRequest(requests)).toEqual({ q: "sea", filter: "all", sort: "attention", limit: "50" }));
    // One request for the text, none for each letter on the way.
    expect(requests.map((params) => params.get("q"))).toEqual([null, "sea"]);
    expect(address()).toBe("/businesses?q=sea");
  });

  it("shows every business again at once when the search is cleared", async () => {
    navigation.search = "q=sea";
    const { address, requests, user } = setup();
    await table();
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(lastRequest(requests)).toEqual({ filter: "all", sort: "attention", limit: "50" }));
    expect((screen.getByRole("searchbox", { name: "Search businesses" }) as HTMLInputElement).value).toBe("");
    expect(address()).toBe("/businesses");
  });

  it("filters with one click, and shows how many businesses each filter holds", async () => {
    const { address, requests, user } = setup();
    await table();
    const filters = within(screen.getByRole("group", { name: "Show" }));
    expect(filters.getAllByRole("button").map((button) => button.textContent)).toEqual(["All500", "Needs attention41", "Near minutes limit12", "Not set up20", "Live now4"]);
    await user.click(filters.getByRole("button", { name: /^Near minutes limit/ }));
    await waitFor(() => expect(lastRequest(requests)).toEqual({ filter: "minutes", sort: "attention", limit: "50" }));
    expect(filters.getByRole("button", { name: /^Near minutes limit/ }).getAttribute("aria-pressed")).toBe("true");
    expect(filters.getByRole("button", { name: /^All/ }).getAttribute("aria-pressed")).toBe("false");
    expect(address()).toBe("/businesses?filter=minutes");
  });

  it("orders the list by the choice made", async () => {
    const { address, requests, user } = setup();
    await table();
    expect((await openSelect(user, "Sort by")).map((option) => option.textContent)).toEqual(["Needs attention", "Name", "Most calls", "Most minutes used", "Latest activity"]);
    await user.click(screen.getByRole("option", { name: "Most calls" }));
    await waitFor(() => expect(lastRequest(requests)).toEqual({ filter: "all", sort: "calls", limit: "50" }));
    expect(address()).toBe("/businesses?sort=calls");
  });
});

describe("pages of the list", () => {
  it("moves with the cursor the server gave, and starts over when the view changes", async () => {
    const { address, requests, user } = setup({ answer: (params) => (params.get("cursor") === "cursor-next"
      ? list([oak()], { page: { size: 50, from: 51, to: 100, matched: 500, nextCursor: "cursor-third", previousCursor: "cursor-back" } })
      : list([business()])) });
    await table();
    expect(screen.getByText("Showing 1–1 of 500 businesses")).toBeTruthy();
    const pages = within(screen.getByRole("navigation", { name: "Pages" }));
    expect((pages.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);

    await user.click(pages.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Showing 51–100 of 500 businesses")).toBeTruthy();
    expect(lastRequest(requests)).toEqual({ filter: "all", sort: "attention", limit: "50", cursor: "cursor-next" });
    // The page is the list's own: the address keeps the view and not the place in it.
    expect(address()).toBe("/businesses");

    await user.click(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: /^Live now/ }));
    await waitFor(() => expect(lastRequest(requests)).toEqual({ filter: "live", sort: "attention", limit: "50" }));
  });

  it("keeps the page before on screen, marked as busy, while the next one loads", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    const { fetchMock, user } = setup();
    await table();
    const first = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      if (input.includes("cursor=cursor-next")) await held;
      return first(input, init);
    });
    await user.click(within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: "Next" }));
    const rows = await table();
    await waitFor(() => expect(screen.getByRole("table").closest("[aria-busy]")?.getAttribute("aria-busy")).toBe("true"));
    expect(rows.getByRole("button", { name: "Open Maple Tower" })).toBeTruthy();
    // Nothing moves to another page while one is on its way.
    expect((within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    release();
    await waitFor(() => expect(screen.getByRole("table").closest("[aria-busy]")?.getAttribute("aria-busy")).toBe("false"));
  });

  it("holds as many rows as chosen", async () => {
    const { address, requests, user } = setup();
    await table();
    await openSelect(user, "Rows per page");
    await user.click(screen.getByRole("option", { name: "100" }));
    await waitFor(() => expect(lastRequest(requests)).toEqual({ filter: "all", sort: "attention", limit: "100" }));
    expect(address()).toBe("/businesses?limit=100");
  });

  it("offers no pages for a list that fits the smallest page", async () => {
    setup({ answer: () => list([business()], { page: { size: 50, from: 1, to: 1, matched: 1, nextCursor: null, previousCursor: null } }) });
    await table();
    expect(screen.getByText("Showing 1–1 of 1 business")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });
});

describe("opening a business", () => {
  it("makes it the active business and shows its home", async () => {
    const { switched, user } = setup();
    await user.click((await table()).getByRole("button", { name: "Open Maple Tower" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/"));
    expect(switched()).toEqual([{ businessId: "business-maple" }]);
  });

  it("opens it by its name too", async () => {
    const { switched, user } = setup();
    await user.click((await table()).getByRole("button", { name: "Maple Tower" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/"));
    expect(switched()).toEqual([{ businessId: "business-maple" }]);
  });

  it.each([
    ["1 chat waiting", "/messages"],
    ["14 follow-ups", "/"],
  ])("opens it where %s is dealt with", async (chip, path) => {
    const { switched, user } = setup();
    await user.click((await table()).getByRole("button", { name: chip }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith(path));
    expect(switched()).toEqual([{ businessId: "business-maple" }]);
  });

  it("opens it on the questions and on its phone number from their chips", async () => {
    const { user } = setup({ answer: () => list([business({ setup: "number", phoneNumbers: [], open: { chats: 0, followUps: 0, questions: 3, total: 3 } })]) });
    const rows = await table();
    expect(rows.getByRole("button", { name: "Not set up" }).getAttribute("title")).toBe("It has no phone number yet.");
    await user.click(rows.getByRole("button", { name: "3 questions" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/agent/questions"));
  });

  it("opens it on a page from the menu beside Open", async () => {
    const { switched, user } = setup();
    await user.click((await table()).getByRole("button", { name: "Open a page of Maple Tower" }));
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["Calls", "Messages", "Agent", "Settings"]);
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/settings/usage"));
    expect(switched()).toEqual([{ businessId: "business-maple" }]);
  });

  it("sends a business still in its setup to the setup, by a fresh load", async () => {
    const { assign, switched, user } = setup({ answer: () => list([business({ setup: "onboarding", phoneNumbers: [] })]) });
    const rows = await table();
    expect(rows.queryByRole("button", { name: "Open a page of Maple Tower" })).toBeNull();
    expect(rows.getByRole("button", { name: "Not set up" }).getAttribute("title")).toBe("Its setup isn't finished.");
    expect(rows.getByRole("button", { name: "Finish setup for Maple Tower" }).textContent).toBe("Finish setup");
    // Whatever is asked for, a business without a dashboard opens on its setup.
    await user.click(rows.getByRole("button", { name: "1 chat waiting" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
    expect(switched()).toEqual([{ businessId: "business-maple" }]);
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("says so when the business can't be opened", async () => {
    const { user } = setup({ switchStatus: 403 });
    await user.click((await table()).getByRole("button", { name: "Open Maple Tower" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That business couldn't be opened. Try again."));
    expect(navigation.push).not.toHaveBeenCalled();
    expect(((await table()).getByRole("button", { name: "Open Maple Tower" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("when there is nothing to list", () => {
  it("says the search found nothing, and clears it", async () => {
    navigation.search = "q=zzz";
    const { requests, user } = setup({ answer: (params) => (params.get("q") ? list([], { counts: { all: 0, attention: 0, minutes: 0, setup: 0, live: 0 } }) : list([business()])) });
    expect(await screen.findByText("No businesses match")).toBeTruthy();
    expect(screen.getByText("Nothing matches “zzz”. Check the spelling, or search by part of a name or phone number.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    await user.click(screen.getAllByRole("button", { name: "Clear search" }).at(-1)!);
    await table();
    expect(lastRequest(requests)).toEqual({ filter: "all", sort: "attention", limit: "50" });
  });

  it("says the filter holds none, and shows all again", async () => {
    navigation.search = "filter=live";
    const { requests, user } = setup({ answer: (params) => (params.get("filter") === "live" ? list([], { counts: { all: 500, attention: 41, minutes: 12, setup: 20, live: 0 } }) : list([business()])) });
    expect(await screen.findByText("None of your businesses are in this group right now.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show all businesses" }));
    await table();
    expect(lastRequest(requests)).toEqual({ filter: "all", sort: "attention", limit: "50" });
  });

  it("invites an account without a business to create one", async () => {
    setup({ answer: () => list([], { totals: { businesses: 0, ready: 0, notSetUp: 0, needsAttention: 0, openItems: 0, calls30d: 0, callsPrevious30d: 0, chatMessages30d: 0, chatMessagesPrevious30d: 0, liveCalls: 0, liveBusinesses: 0 }, counts: { all: 0, attention: 0, minutes: 0, setup: 0, live: 0 }, activity: { pending: 0, countedAt: null } }) });
    expect(await screen.findByText("No businesses yet")).toBeTruthy();
    expect(screen.getByText("Create your first business to see it here.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show all businesses" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Totals for all your businesses" })).getByText("No calls in progress")).toBeTruthy();
  });

  it("says the list couldn't load, and tries again", async () => {
    let fail = true;
    const { user } = setup({ answer: () => (fail ? Response.json({ error: "Unavailable" }, { status: 503 }) : list([business()])) });
    expect((await screen.findByRole("alert")).textContent).toBe("Your businesses couldn't be loaded.");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect((await table()).getByRole("button", { name: "Open Maple Tower" })).toBeTruthy();
  });
});

describe("how current the 30-day numbers are", () => {
  it("says nothing while they are counted on time", async () => {
    setup();
    await table();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says how many businesses are still being counted", async () => {
    setup({ answer: () => list([business()], { activity: { pending: 3, countedAt: null } }) });
    expect((await screen.findByRole("status")).textContent).toBe("3 businesses are still being counted. Their 30-day numbers show within a few minutes.");
  });

  it("says when the count has stopped", async () => {
    setup({ answer: () => list([business()], { activity: { pending: 0, countedAt: new Date(NOW - 5 * 60 * 60 * 1000).toISOString() } }) });
    expect((await screen.findByRole("status")).textContent).toBe("The 30-day numbers were last counted 5 hours ago, so they may be behind.");
  });
});

describe("creating a business from the page", () => {
  it("links to the setup of a new business", async () => {
    setup({ businessLimit: { owned: 2, max: 10 } });
    await table();
    expect((await screen.findByRole("link", { name: "Create business" })).getAttribute("href")).toBe("/onboarding/business?create=true");
  });

  it("turns the button off and says why once the account owns as many as it may", async () => {
    setup({ businessLimit: { owned: 10, max: 10 } });
    await table();
    expect(await screen.findByText("That's the most businesses one account can own.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create business" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("link", { name: "Create business" })).toBeNull();
  });

  it("points to a higher plan where one would allow more", async () => {
    setup({ businessLimit: { owned: 1, max: 1, upgrade: true } });
    await table();
    expect(await screen.findByText("Upgrade one of your businesses to a higher plan to add more.")).toBeTruthy();
  });
});
