import { describe, expect, it } from "vitest";

import { builtInBillingPlanLimits } from "@lobbystack/shared";

import { accountBusiness, accountBusinessList, decodeAccountBusinessCursor, encodeAccountBusinessCursor, searchKey, type AccountBusinessListOptions, type AccountBusinessStatsRow } from "./accountOverview";

const tiers = builtInBillingPlanLimits;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A business on Pro that finished onboarding, has a number and nothing open. */
function row(n: number, overrides: Partial<AccountBusinessStatsRow> = {}): AccountBusinessStatsRow {
  return {
    business_id: id(n), name: `Building ${n}`, slug: `building-${n}`, role: "business_owner", timezone: "America/Vancouver", onboarding_stage: "complete",
    deployment_mode: "cloud", phone_numbers: [`+1604555${String(n).padStart(4, "0")}`],
    calls_30d: 0, calls_prev_30d: 0, chat_messages_30d: 0, chat_messages_prev_30d: 0,
    last_activity_at: null, activity_counted_at: "2026-11-28T12:00:00.000Z",
    chats_waiting: 0, follow_ups_open: 0, questions_open: 0, calls_live: 0,
    voice_seconds_used: 0, voice_blocked: false, usage_plan: "pro",
    plan: "pro", plan_code: null, subscription_state: "active", subscription_id: "sub_1", replaced_subscription_id: null,
    own_plan: null, packs: null, top_ups: null,
    ...overrides,
  };
}

const list = (rows: AccountBusinessStatsRow[], options: AccountBusinessListOptions = {}) => accountBusinessList(rows, tiers, options);
const names = (rows: AccountBusinessStatsRow[], options: AccountBusinessListOptions = {}) => list(rows, options).items.map((item) => item.name);

describe("a business's minutes on the All businesses page", () => {
  it("measures the month against the plan in force, and is near the limit from four fifths of it", () => {
    expect(accountBusiness(row(1, { voice_seconds_used: 23_940 }), tiers)).toMatchObject({ plan: { slug: "pro", names: null }, minutes: { usedSeconds: 23_940, includedSeconds: 30_000, extraSecondsLeft: 0, blocked: false, nearLimit: false } });
    expect(accountBusiness(row(1, { voice_seconds_used: 24_000 }), tiers).minutes).toMatchObject({ nearLimit: true, blocked: false });
    // Past the allowance a paid plan bills the rest, so it is near its limit, not blocked.
    expect(accountBusiness(row(1, { voice_seconds_used: 31_000 }), tiers).minutes).toMatchObject({ nearLimit: true, blocked: false });
  });

  it("counts a business without a live subscription as Free, whatever plan its account names", () => {
    const lapsed = accountBusiness(row(1, { subscription_state: "canceled", usage_plan: "free_cloud", voice_seconds_used: 1_800, voice_blocked: true }), tiers);
    expect(lapsed).toMatchObject({ plan: { slug: "free_cloud" }, minutes: { includedSeconds: 1_800, blocked: true, nearLimit: true } });
    expect(accountBusiness(row(1, { plan: null, subscription_state: null, subscription_id: null, usage_plan: null }), tiers).plan.slug).toBe("free_cloud");
  });

  it("does not take a block saved under another plan for one under this plan", () => {
    // Blocked on Free last week, on Pro since: usage has not counted again yet.
    expect(accountBusiness(row(1, { voice_seconds_used: 1_800, voice_blocked: true, usage_plan: "free_cloud" }), tiers).minutes).toMatchObject({ includedSeconds: 30_000, blocked: false, nearLimit: false });
  });

  it("shows what top-ups still hold beside the plan's minutes, and a top-up lifts a block", () => {
    const free = { plan: "free_cloud", subscription_state: null, subscription_id: null, usage_plan: "free_cloud", voice_seconds_used: 1_800, voice_blocked: true };
    const topUps = [{ voiceSec: 6_000, voiceUsed: 1_500, amountCents: 2_000, refundedCents: 0 }, { voiceSec: 6_000, voiceUsed: 3_000, amountCents: 2_000, refundedCents: 1_000 }];
    // The second top-up was half refunded, so it gives 3,000 seconds, all used.
    expect(accountBusiness(row(1, { ...free, top_ups: topUps }), tiers).minutes).toEqual({ usedSeconds: 1_800, includedSeconds: 1_800, extraSecondsLeft: 4_500, blocked: false, nearLimit: true });
    expect(accountBusiness(row(1, { ...free, top_ups: [{ voiceSec: 600, voiceUsed: 600, amountCents: 0, refundedCents: 0 }] }), tiers).minutes).toMatchObject({ extraSecondsLeft: 0, blocked: true });
  });

  it("uses a promo plan's own minutes while that plan is in force", () => {
    const promo = { plan: "starter", plan_code: "strata-2026", own_plan: { tier: "starter", names: { en: "Strata launch", fr: "Lancement Strata" }, voiceSec: 60_000, numbers: 2 } };
    expect(accountBusiness(row(1, { ...promo, usage_plan: "starter", voice_seconds_used: 12_000 }), tiers)).toMatchObject({ plan: { slug: "starter", names: { en: "Strata launch", fr: "Lancement Strata" } }, minutes: { includedSeconds: 60_000, nearLimit: false } });
    // Once its subscription ended, the business is on Free and the promo plan's terms are gone.
    expect(accountBusiness(row(1, { ...promo, subscription_state: "canceled" }), tiers)).toMatchObject({ plan: { slug: "free_cloud", names: null }, minutes: { includedSeconds: 1_800 } });
  });

  it("measures a business on prepaid packs against what its live packs hold", () => {
    const packs = [{ secondsTotal: 30_000, secondsUsed: 30_000, amountCents: 9_900, refundedCents: 0, numbers: 1 }, { secondsTotal: 30_000, secondsUsed: 6_000, amountCents: 9_900, refundedCents: 4_950, numbers: 1 }];
    const prepaid = { plan: "free_cloud", subscription_state: null, subscription_id: null, usage_plan: "prepaid", voice_seconds_used: 99_999, packs };
    // The second pack was half refunded: it holds 15,000 seconds.
    expect(accountBusiness(row(1, prepaid), tiers)).toMatchObject({ plan: { slug: "prepaid" }, minutes: { usedSeconds: 36_000, includedSeconds: 45_000, blocked: false, nearLimit: true } });
    const empty = [{ ...packs[0]! }];
    expect(accountBusiness(row(1, { ...prepaid, packs: empty }), tiers).minutes).toMatchObject({ usedSeconds: 30_000, includedSeconds: 30_000, blocked: true });
    expect(accountBusiness(row(1, { ...prepaid, packs: empty, top_ups: [{ voiceSec: 600, voiceUsed: 0, amountCents: 0, refundedCents: 0 }] }), tiers).minutes).toMatchObject({ extraSecondsLeft: 600, blocked: false });
    // A paid plan's subscription comes before a pack.
    expect(accountBusiness(row(1, { packs }), tiers).plan.slug).toBe("pro");
  });

  it("has no meter for a self-hosted business, and no limit to be near on a custom plan", () => {
    expect(accountBusiness(row(1, { deployment_mode: "self_hosted_standard", voice_seconds_used: 500_000 }), tiers)).toMatchObject({ plan: { slug: "self_host" }, minutes: null, setup: "ready" });
    expect(accountBusiness(row(1, { plan: "enterprise", usage_plan: "enterprise", voice_seconds_used: 500_000, top_ups: [{ voiceSec: 600, voiceUsed: 0, amountCents: 0, refundedCents: 0 }] }), tiers).minutes).toEqual({ usedSeconds: 500_000, includedSeconds: null, extraSecondsLeft: 0, blocked: false, nearLimit: false });
  });
});

describe("whether a business is set up", () => {
  it("is not set up until onboarding is finished, or while its plan's number is not claimed", () => {
    expect(accountBusiness(row(1, { onboarding_stage: "greeting" }), tiers).setup).toBe("onboarding");
    expect(accountBusiness(row(1, { phone_numbers: null }), tiers)).toMatchObject({ setup: "number", phoneNumbers: [] });
    expect(accountBusiness(row(1), tiers).setup).toBe("ready");
  });

  it("is set up without a number on a plan that includes none, such as Free", () => {
    expect(accountBusiness(row(1, { plan: "free_cloud", subscription_state: null, phone_numbers: null }), tiers).setup).toBe("ready");
    expect(accountBusiness(row(1, { plan: "enterprise", phone_numbers: null }), tiers).setup).toBe("ready");
    // A promo plan with numbers of its own asks for one.
    expect(accountBusiness(row(1, { plan: "starter", plan_code: "promo", own_plan: { tier: "starter", names: null, voiceSec: 9_000, numbers: 0 }, phone_numbers: null }), tiers).setup).toBe("ready");
  });
});

describe("the open items of a business", () => {
  it("adds up what waits, and leaves questions out for a role that doesn't see them", () => {
    expect(accountBusiness(row(1, { chats_waiting: 1, follow_ups_open: 4, questions_open: 2 }), tiers).open).toEqual({ chats: 1, followUps: 4, questions: 2, total: 7 });
    expect(accountBusiness(row(1, { role: "viewer", chats_waiting: 1, follow_ups_open: 4, questions_open: null }), tiers).open).toEqual({ chats: 1, followUps: 4, questions: null, total: 5 });
  });
});

describe("the totals of an account's businesses", () => {
  const rows = [
    row(1, { calls_30d: 200, calls_prev_30d: 150, chat_messages_30d: 70, chat_messages_prev_30d: 80, chats_waiting: 1, follow_ups_open: 2, calls_live: 2 }),
    row(2, { calls_30d: 50, calls_prev_30d: 60, chat_messages_30d: 5, questions_open: 3 }),
    row(3, { onboarding_stage: "website", phone_numbers: null, activity_counted_at: null }),
    row(4, { phone_numbers: null, calls_live: 1, activity_counted_at: "2026-11-28T11:30:00.000Z" }),
  ];

  it("counts every business, whatever the search, the filter and the page", () => {
    const totals = { businesses: 4, ready: 2, notSetUp: 2, needsAttention: 2, openItems: 6, calls30d: 250, callsPrevious30d: 210, chatMessages30d: 75, chatMessagesPrevious30d: 80, liveCalls: 3, liveBusinesses: 2 };
    expect(list(rows).totals).toEqual(totals);
    expect(list(rows, { q: "building 2", filter: "live", limit: 25 }).totals).toEqual(totals);
  });

  it("says how current the 30-day numbers are: who is not counted yet, and the oldest count", () => {
    expect(list(rows).activity).toEqual({ pending: 1, countedAt: "2026-11-28T11:30:00.000Z" });
    expect(list([row(3, { activity_counted_at: null })]).activity).toEqual({ pending: 1, countedAt: null });
    expect(list([])).toMatchObject({ totals: { businesses: 0, openItems: 0 }, activity: { pending: 0, countedAt: null }, items: [], page: { from: 0, to: 0, matched: 0, nextCursor: null, previousCursor: null } });
  });

  it("counts each filter within the search", () => {
    expect(list(rows).counts).toEqual({ all: 4, attention: 2, minutes: 0, setup: 2, live: 2 });
    expect(list(rows, { q: "Building 4" }).counts).toEqual({ all: 1, attention: 0, minutes: 0, setup: 1, live: 1 });
    expect(names(rows, { filter: "attention" })).toEqual(["Building 1", "Building 2"]);
    expect(names(rows, { filter: "setup", sort: "name" })).toEqual(["Building 3", "Building 4"]);
    expect(names(rows, { filter: "live", sort: "name" })).toEqual(["Building 1", "Building 4"]);
    expect(names([...rows, row(5, { voice_seconds_used: 29_000 })], { filter: "minutes" })).toEqual(["Building 5"]);
  });
});

describe("searching an account's businesses", () => {
  const rows = [
    row(1, { name: "Château Laurel", phone_numbers: ["+16045550147"] }),
    row(2, { name: "Harbourview Tower", phone_numbers: ["+16045550007", "+17785550100"] }),
    row(3, { name: "CHATEAU   Royal 778", phone_numbers: null }),
  ];

  it("finds a name whatever its case, accents and spacing", () => {
    expect(searchKey("  Château  LAUREL ")).toBe("chateau laurel");
    expect(names(rows, { q: "chateau", sort: "name" })).toEqual(["Château Laurel", "CHATEAU   Royal 778"]);
    expect(names(rows, { q: "  CHÂTEAU royal " })).toEqual(["CHATEAU   Royal 778"]);
    expect(names(rows, { q: "tower" })).toEqual(["Harbourview Tower"]);
    expect(list(rows, { q: "nothing here" })).toMatchObject({ items: [], page: { matched: 0, from: 0, to: 0 }, totals: { businesses: 3 } });
  });

  it("finds any of a business's numbers by its digits, however they are typed", () => {
    expect(names(rows, { q: "+1 (604) 555-0147" })).toEqual(["Château Laurel"]);
    expect(names(rows, { q: "778 555" })).toEqual(["Harbourview Tower"]);
    // Three digits also match a name that holds them.
    expect(names(rows, { q: "778", sort: "name" })).toEqual(["CHATEAU   Royal 778", "Harbourview Tower"]);
    // One or two digits are a name search only.
    expect(names(rows, { q: "60" })).toEqual([]);
  });

  it("reads no more than a name's length of the text", () => {
    expect(names(rows, { q: `tower${" ".repeat(95)}zzz` })).toEqual(["Harbourview Tower"]);
  });
});

describe("the order of an account's businesses", () => {
  const rows = [
    row(1, { name: "Oakridge", calls_30d: 165, last_activity_at: "2026-11-28T10:00:00Z", voice_seconds_used: 15_000 }),
    row(2, { name: "Harbourview", calls_30d: 214, chats_waiting: 1, follow_ups_open: 4, last_activity_at: "2026-11-28T09:00:00Z", voice_seconds_used: 24_360 }),
    row(3, { name: "Kingsway", calls_30d: 188, chats_waiting: 2, follow_ups_open: 3, last_activity_at: "2026-11-28T11:00:00Z", voice_seconds_used: 30_000 }),
    row(4, { name: "Cedar", calls_30d: 97, follow_ups_open: 5, last_activity_at: "2026-11-28T08:00:00Z", calls_live: 1, voice_seconds_used: 900 }),
    row(5, { name: "Westgate", last_activity_at: null, plan: "enterprise", voice_seconds_used: 90_000 }),
    row(6, { name: "Élan", plan: "free_cloud", subscription_state: null, usage_plan: "free_cloud", voice_seconds_used: 1_710, last_activity_at: "2026-11-27T10:00:00Z" }),
  ];

  it("puts the business with the most open items first by default, then the one last heard from", () => {
    expect(names(rows)).toEqual(["Kingsway", "Harbourview", "Cedar", "Oakridge", "Élan", "Westgate"]);
    expect(names(rows, { sort: "attention" })).toEqual(names(rows));
  });

  it("sorts by name without accents or case", () => {
    expect(names(rows, { sort: "name" })).toEqual(["Cedar", "Élan", "Harbourview", "Kingsway", "Oakridge", "Westgate"]);
  });

  it("sorts by calls, by the share of the plan's minutes used, and by last activity", () => {
    expect(names(rows, { sort: "calls" })).toEqual(["Harbourview", "Kingsway", "Oakridge", "Cedar", "Élan", "Westgate"]);
    // Kingsway used all of Pro's minutes, Élan 95% of Free's; a plan without a number to measure against comes last.
    expect(names(rows, { sort: "minutes" })).toEqual(["Kingsway", "Élan", "Harbourview", "Oakridge", "Cedar", "Westgate"]);
    // A call in progress comes before any last activity, and a business never heard from comes last.
    expect(names(rows, { sort: "activity" })).toEqual(["Cedar", "Kingsway", "Oakridge", "Harbourview", "Élan", "Westgate"]);
  });

  it("orders businesses that compare equal by their id, so the order is always the same", () => {
    const same = [row(3, { name: "Same" }), row(1, { name: "Same" }), row(2, { name: "Same" })];
    for (const sort of ["attention", "name", "calls", "minutes", "activity"] as const) {
      expect(list(same, { sort }).items.map((item) => item.businessId)).toEqual([id(1), id(2), id(3)]);
    }
  });
});

describe("paging through an account's businesses", () => {
  const rows = Array.from({ length: 120 }, (_, index) => row(index + 1, { name: `Building ${String(index + 1).padStart(3, "0")}`, calls_30d: (index * 37) % 11, follow_ups_open: index % 4 }));

  it("shows 50 a page unless 25 or 100 is asked for", () => {
    expect(list(rows).page).toMatchObject({ size: 50, from: 1, to: 50, matched: 120, previousCursor: null });
    expect(list(rows, { limit: 25 }).page).toMatchObject({ size: 25, from: 1, to: 25 });
    expect(list(rows, { limit: 100 }).page).toMatchObject({ size: 100, from: 1, to: 100 });
    expect(list(rows, { limit: 7 }).page.size).toBe(50);
    expect(list(rows, { limit: 100_000 }).page.size).toBe(50);
  });

  it("walks every order forward and back without repeating or skipping a business", () => {
    for (const sort of ["attention", "name", "calls", "minutes", "activity"] as const) {
      const whole = list(rows, { sort, limit: 100 }).items.map((item) => item.businessId).concat(list(rows, { sort, limit: 100, cursor: list(rows, { sort, limit: 100 }).page.nextCursor }).items.map((item) => item.businessId));
      expect(new Set(whole).size).toBe(120);

      const forward: string[] = [];
      let page = list(rows, { sort, limit: 25 });
      const positions = [[page.page.from, page.page.to]];
      forward.push(...page.items.map((item) => item.businessId));
      while (page.page.nextCursor) {
        page = list(rows, { sort, limit: 25, cursor: page.page.nextCursor });
        positions.push([page.page.from, page.page.to]);
        forward.push(...page.items.map((item) => item.businessId));
      }
      expect(forward).toEqual(whole);
      expect(positions).toEqual([[1, 25], [26, 50], [51, 75], [76, 100], [101, 120]]);

      const backward: string[] = [];
      while (page.page.previousCursor) {
        page = list(rows, { sort, limit: 25, cursor: page.page.previousCursor });
        backward.unshift(...page.items.map((item) => item.businessId));
      }
      expect(page.page).toMatchObject({ from: 1, to: 25, previousCursor: null });
      expect(backward).toEqual(whole.slice(0, 100));
    }
  });

  it("continues after the last business seen when the order changed between two pages", () => {
    const first = list(rows, { sort: "name", limit: 25 });
    // Building 010 is renamed and now sorts last; Building 030, not yet shown, leaves the account.
    const later = rows.filter((entry) => entry.name !== "Building 030").map((entry) => (entry.name === "Building 010" ? { ...entry, name: "Zenith" } : entry));
    const second = list(later, { sort: "name", limit: 25, cursor: first.page.nextCursor });
    expect(second.items[0]!.name).toBe("Building 026");
    expect(second.items.map((item) => item.name)).not.toContain("Building 030");
    expect(second.page).toMatchObject({ from: 25, to: 49, matched: 119 });
  });

  it("opens the first page for a cursor of another order or one it cannot read, and the last page past the end", () => {
    const next = list(rows, { sort: "name", limit: 25 }).page.nextCursor!;
    expect(list(rows, { sort: "calls", limit: 25, cursor: next }).page).toMatchObject({ from: 1, to: 25 });
    for (const cursor of ["", "not a cursor", Buffer.from("[1,2]").toString("base64url"), Buffer.from(JSON.stringify({ s: "name", k: [{}], b: 0 })).toString("base64url"), Buffer.from(JSON.stringify({ s: "nope", k: ["a"], b: 0 })).toString("base64url"), "x".repeat(2_000)]) {
      expect(list(rows, { sort: "name", limit: 25, cursor }).page).toMatchObject({ from: 1, to: 25 });
    }
    const past = encodeAccountBusinessCursor({ sort: "name", key: ["zzzz", id(999)], before: false });
    expect(list(rows, { sort: "name", limit: 25, cursor: past }).page).toMatchObject({ from: 96, to: 120, nextCursor: null });
  });

  it("round-trips a cursor, which says nothing a browser needs to read", () => {
    const cursor = { sort: "minutes" as const, key: [-0.812, -24_360, "harbourview tower", id(7)], before: true };
    const encoded = encodeAccountBusinessCursor(cursor);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeAccountBusinessCursor(encoded)).toEqual(cursor);
    expect(decodeAccountBusinessCursor(null)).toBeNull();
  });
});
