import { ACCOUNT_BUSINESS_PAGE_SIZE, ACCOUNT_BUSINESS_SEARCH_MAX, accountBusinessFilters, accountBusinessPageSizes, accountBusinessSorts, searchKey } from "@lobbystack/domain";
import { billingPlanSlugs } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { localeResources } from "@/lib/i18n-resources";

import {
  ALL_BUSINESSES_PAGE_SIZE,
  ALL_BUSINESSES_SEARCH_MAX,
  activityTrend,
  allBusinessesFilters,
  allBusinessesPageSizes,
  allBusinessesRequest,
  allBusinessesSearch,
  allBusinessesSorts,
  allBusinessesViewFromSearch,
  businessSearchKey,
  defaultAllBusinessesView,
  minutesFromSeconds,
  minutesMeter,
  openItemChips,
  planLabelKey,
} from "./all-businesses";

const lookup = (bundle: unknown, path: string): unknown => path.split(".").reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined), bundle);

describe("what the All businesses page offers", () => {
  it("is what the API accepts", () => {
    expect([...allBusinessesFilters].sort()).toEqual([...accountBusinessFilters].sort());
    expect([...allBusinessesSorts].sort()).toEqual([...accountBusinessSorts].sort());
    expect(allBusinessesPageSizes).toEqual(accountBusinessPageSizes);
    expect(ALL_BUSINESSES_PAGE_SIZE).toBe(ACCOUNT_BUSINESS_PAGE_SIZE);
    expect(ALL_BUSINESSES_SEARCH_MAX).toBe(ACCOUNT_BUSINESS_SEARCH_MAX);
  });

  it("starts on every business, with those that need attention first", () => {
    expect(allBusinessesFilters[0]).toBe("all");
    expect(allBusinessesSorts[0]).toBe("attention");
    expect(defaultAllBusinessesView).toEqual({ q: "", filter: "all", sort: "attention", size: 50 });
  });

  it("has words for every filter and order, in every language", () => {
    for (const [locale, bundles] of Object.entries(localeResources)) {
      for (const filter of allBusinessesFilters) expect(lookup(bundles.dashboard, `allBusinesses.filters.${filter}`), `${locale} filter ${filter}`).toEqual(expect.any(String));
      for (const sort of allBusinessesSorts) expect(lookup(bundles.dashboard, `allBusinesses.sort.${sort}`), `${locale} order ${sort}`).toEqual(expect.any(String));
    }
  });
});

describe("the view an address asks for", () => {
  it("reads the search, the filter, the order and the rows a page", () => {
    expect(allBusinessesViewFromSearch(new URLSearchParams("q=seaside&filter=minutes&sort=calls&limit=100"))).toEqual({ q: "seaside", filter: "minutes", sort: "calls", size: 100 });
  });

  it("falls back to the default for what the address leaves out or gets wrong", () => {
    expect(allBusinessesViewFromSearch(new URLSearchParams(""))).toEqual(defaultAllBusinessesView);
    expect(allBusinessesViewFromSearch(new URLSearchParams("filter=everything&sort=random&limit=7"))).toEqual(defaultAllBusinessesView);
    expect(allBusinessesViewFromSearch(new URLSearchParams("limit=abc&cursor=x"))).toEqual(defaultAllBusinessesView);
  });

  it("cuts a search text longer than the API takes", () => {
    expect(allBusinessesViewFromSearch(new URLSearchParams({ q: "a".repeat(140) })).q).toHaveLength(ALL_BUSINESSES_SEARCH_MAX);
  });
});

describe("the address for a view", () => {
  it("is the plain address for the plain page", () => {
    expect(allBusinessesSearch(defaultAllBusinessesView)).toBe("");
    expect(allBusinessesSearch({ ...defaultAllBusinessesView, q: "   " })).toBe("");
  });

  it("names only what differs from the default", () => {
    expect(allBusinessesSearch({ ...defaultAllBusinessesView, filter: "live" })).toBe("filter=live");
    expect(allBusinessesSearch({ q: " Château ", filter: "setup", sort: "name", size: 25 })).toBe("q=Ch%C3%A2teau&filter=setup&sort=name&limit=25");
  });

  it("reads back as the view it was made from", () => {
    const view = { q: "604 555", filter: "attention", sort: "activity", size: 100 } as const;
    expect(allBusinessesViewFromSearch(new URLSearchParams(allBusinessesSearch(view)))).toEqual(view);
  });
});

describe("the request for a page", () => {
  it("always names the filter, the order and the size, so the API never guesses", () => {
    expect(allBusinessesRequest(defaultAllBusinessesView, null)).toBe("/api/account/businesses?filter=all&sort=attention&limit=50");
  });

  it("adds the search text without the spaces around it, and the cursor of the page asked for", () => {
    expect(allBusinessesRequest({ q: " oak ", filter: "minutes", sort: "minutes", size: 25 }, "abc")).toBe("/api/account/businesses?filter=minutes&sort=minutes&limit=25&q=oak&cursor=abc");
  });
});

describe("how the last 30 days compare with the 30 before", () => {
  it("is a share of the 30 before", () => {
    expect(activityTrend(120, 100)).toEqual({ direction: "up", ratio: 0.2 });
    expect(activityTrend(75, 100)).toEqual({ direction: "down", ratio: 0.25 });
    expect(activityTrend(0, 40)).toEqual({ direction: "down", ratio: 1 });
  });

  it("has nothing to compare with when the 30 days before had none", () => {
    expect(activityTrend(12, 0)).toBeNull();
    expect(activityTrend(0, 0)).toBeNull();
  });

  it("is flat when the change rounds to nothing at the decimals shown", () => {
    expect(activityTrend(1001, 1000)).toEqual({ direction: "flat", ratio: 0 });
    expect(activityTrend(1001, 1000, 1)).toEqual({ direction: "up", ratio: 0.001 });
    expect(activityTrend(100, 100, 1)).toEqual({ direction: "flat", ratio: 0 });
  });
});

describe("a business's minutes", () => {
  const minutes = { usedSeconds: 48_720, includedSeconds: 60_000, extraSecondsLeft: 0, blocked: false, nearLimit: true };

  it("shows seconds as minutes to one decimal, as the Usage page does", () => {
    expect(minutesFromSeconds(48_720)).toBe(812);
    expect(minutesFromSeconds(39_456)).toBe(657.6);
    expect(minutesFromSeconds(0)).toBe(0);
  });

  it("draws the bar as the share used, never past full", () => {
    expect(minutesMeter(minutes)).toEqual({ used: 812, included: 1000, share: 0.812, tone: "near", extra: 0 });
    expect(minutesMeter({ ...minutes, usedSeconds: 90_000, blocked: true }).share).toBe(1);
    expect(minutesMeter({ ...minutes, usedSeconds: 90_000, blocked: true }).tone).toBe("blocked");
  });

  it("draws no bar where the plan sets no number or includes none", () => {
    expect(minutesMeter({ ...minutes, includedSeconds: null, nearLimit: false })).toEqual({ used: 812, included: null, share: 0, tone: "ok", extra: 0 });
    expect(minutesMeter({ ...minutes, includedSeconds: 0, nearLimit: false }).share).toBe(0);
  });

  it("rounds the top-ups' minutes down, so it never promises more than is left", () => {
    expect(minutesMeter({ ...minutes, extraSecondsLeft: 7_199 }).extra).toBe(119.9);
    expect(minutesMeter({ ...minutes, extraSecondsLeft: 59 }).extra).toBe(0.9);
  });
});

describe("a plan's short name", () => {
  it("has words for every plan, in every language", () => {
    for (const plan of billingPlanSlugs) {
      const [namespace, key] = planLabelKey(plan).split(":") as [string, string];
      for (const [locale, bundles] of Object.entries(localeResources)) expect(lookup(bundles[namespace], key), `${locale} ${plan}`).toEqual(expect.any(String));
    }
  });
});

describe("what waits in a business, as chips", () => {
  const open = { chats: 0, followUps: 0, questions: 0, total: 0 };

  it("is nothing for a business that is set up and has nothing open", () => {
    expect(openItemChips({ setup: "ready", open })).toEqual([]);
  });

  it("puts the missing setup first, then the chats, the follow-ups and the questions", () => {
    expect(openItemChips({ setup: "number", open: { chats: 2, followUps: 5, questions: 1, total: 8 } })).toEqual([
      { kind: "setup", count: 1 },
      { kind: "chats", count: 2 },
      { kind: "followUps", count: 5 },
      { kind: "questions", count: 1 },
    ]);
    expect(openItemChips({ setup: "onboarding", open })).toEqual([{ kind: "setup", count: 1 }]);
  });

  it("leaves the questions out for a role that doesn't see them", () => {
    expect(openItemChips({ setup: "ready", open: { chats: 0, followUps: 3, questions: null, total: 3 } })).toEqual([{ kind: "followUps", count: 3 }]);
  });
});

describe("a name as the lists compare it", () => {
  it("has no accents, capitals or spare spaces", () => {
    expect(businessSearchKey("  Château   Résidences ")).toBe("chateau residences");
    expect(businessSearchKey("ÎLE-DES-SŒURS")).toBe("ile-des-sœurs");
  });

  it("is the server's own, so the switcher and the page find the same businesses", () => {
    for (const name of ["Château Résidences", "  Oak  Ridge\tTower ", "Šumadija Dom", "Niño's 24/7", "東京タワー", "ÅNGSTRÖM & Söner", ""]) expect(businessSearchKey(name)).toBe(searchKey(name));
  });
});
