import type { AccountBusiness, AccountBusinessFilter, AccountBusinessList, AccountBusinessMinutes, AccountBusinessSort } from "@lobbystack/domain";
import type { BillingPlanSlug } from "@lobbystack/shared";

export type { AccountBusiness, AccountBusinessFilter, AccountBusinessList, AccountBusinessMinutes, AccountBusinessSort };

// The All businesses page's choices, in the order it shows them. Each is a
// Record over the server's own type, so a filter or an order the API gains
// fails the build here until the page names it.
const filterOrder: Record<AccountBusinessFilter, number> = { all: 0, attention: 1, minutes: 2, setup: 3, live: 4 };
const sortOrder: Record<AccountBusinessSort, number> = { attention: 0, name: 1, calls: 2, minutes: 3, activity: 4 };
const inOrder = <T extends string>(order: Record<T, number>) => (Object.keys(order) as T[]).sort((left, right) => order[left] - order[right]);

export const allBusinessesFilters = inOrder(filterOrder);
export const allBusinessesSorts = inOrder(sortOrder);
/** The rows a page may hold, as the API accepts them (accountBusinessPageSizes). */
export const allBusinessesPageSizes = [25, 50, 100] as const;
export const ALL_BUSINESSES_PAGE_SIZE = 50;
/** The longest search text the API takes (ACCOUNT_BUSINESS_SEARCH_MAX). */
export const ALL_BUSINESSES_SEARCH_MAX = 100;
/** How long the page waits after the last keystroke before it searches. */
export const ALL_BUSINESSES_SEARCH_DELAY_MS = 250;
/** The query every part of the dashboard keeps the list under, so a business switch leaves it alone: it belongs to the account. */
export const ALL_BUSINESSES_QUERY_KEY = "account-businesses";

/** What the page shows: the search text, the filter, the order and the rows a page. The address keeps all four. */
export type AllBusinessesView = { q: string; filter: AccountBusinessFilter; sort: AccountBusinessSort; size: number };

export const defaultAllBusinessesView: AllBusinessesView = { q: "", filter: "all", sort: "attention", size: ALL_BUSINESSES_PAGE_SIZE };

/** The view an address asks for. Anything it doesn't name, or names wrongly, is the default. */
export function allBusinessesViewFromSearch(params: Pick<URLSearchParams, "get">): AllBusinessesView {
  const filter = params.get("filter");
  const sort = params.get("sort");
  const size = Number(params.get("limit"));
  return {
    q: (params.get("q") ?? "").slice(0, ALL_BUSINESSES_SEARCH_MAX),
    filter: (allBusinessesFilters as string[]).includes(filter ?? "") ? (filter as AccountBusinessFilter) : defaultAllBusinessesView.filter,
    sort: (allBusinessesSorts as string[]).includes(sort ?? "") ? (sort as AccountBusinessSort) : defaultAllBusinessesView.sort,
    size: (allBusinessesPageSizes as readonly number[]).includes(size) ? size : defaultAllBusinessesView.size,
  };
}

/** The address's query for a view, leaving out what is at its default, so the plain address is the plain page. */
export function allBusinessesSearch(view: AllBusinessesView): string {
  const params = new URLSearchParams();
  if (view.q.trim()) params.set("q", view.q.trim());
  if (view.filter !== defaultAllBusinessesView.filter) params.set("filter", view.filter);
  if (view.sort !== defaultAllBusinessesView.sort) params.set("sort", view.sort);
  if (view.size !== defaultAllBusinessesView.size) params.set("limit", String(view.size));
  return params.toString();
}

/** The request for one page of a view: the first, or the one a cursor from the page before names. */
export function allBusinessesRequest(view: AllBusinessesView, cursor: string | null): string {
  const params = new URLSearchParams({ filter: view.filter, sort: view.sort, limit: String(view.size) });
  if (view.q.trim()) params.set("q", view.q.trim());
  if (cursor) params.set("cursor", cursor);
  return `/api/account/businesses?${params.toString()}`;
}

export type ActivityTrend = { direction: "up" | "down" | "flat"; ratio: number };

/**
 * How the last 30 days compare with the 30 before, as a share of those, or
 * null where there is nothing to compare with. `digits` is how many decimals
 * of a percent the screen shows: a change that rounds to none is flat.
 */
export function activityTrend(current: number, previous: number, digits = 0): ActivityTrend | null {
  if (previous <= 0) return null;
  const scale = 10 ** (digits + 2);
  const ratio = Math.round(((current - previous) / previous) * scale) / scale;
  return { direction: ratio === 0 ? "flat" : ratio > 0 ? "up" : "down", ratio: Math.abs(ratio) };
}

/** Seconds as the minutes the Usage page shows: to one decimal. */
export function minutesFromSeconds(seconds: number): number {
  return Math.round((seconds / 60) * 10) / 10;
}

export type MinutesMeter = {
  used: number;
  /** Null where the plan sets no number. */
  included: number | null;
  /** How full the bar is, from 0 to 1. */
  share: number;
  tone: "blocked" | "near" | "ok";
  /** Minutes the business's top-ups still hold, rounded down as the Usage page does. */
  extra: number;
};

/** A business's minutes as its row draws them. */
export function minutesMeter(minutes: AccountBusinessMinutes): MinutesMeter {
  const included = minutes.includedSeconds;
  return {
    used: minutesFromSeconds(minutes.usedSeconds),
    included: included === null ? null : minutesFromSeconds(included),
    share: included !== null && included > 0 ? Math.min(1, Math.max(0, minutes.usedSeconds / included)) : 0,
    tone: minutes.blocked ? "blocked" : minutes.nearLimit ? "near" : "ok",
    extra: Math.floor((minutes.extraSecondsLeft / 60) * 10) / 10,
  };
}

// The plan's short name. A business on packs has no one name: each pack has
// its own, on its Plan screen.
const planLabelKeys: Record<BillingPlanSlug, string> = {
  self_host: "settings:billing.planLabels.selfHost",
  free_cloud: "settings:billing.planLabels.freeCloud",
  starter: "settings:billing.planLabels.starter",
  pro: "settings:billing.planLabels.pro",
  enterprise: "settings:billing.planLabels.enterprise",
  prepaid: "dashboard:allBusinesses.plan.prepaid",
};

export function planLabelKey(plan: BillingPlanSlug): string {
  return planLabelKeys[plan];
}

/** The open items of a business as its chips, the most urgent first. */
export type OpenItemChip = { kind: "setup" | "chats" | "followUps" | "questions"; count: number };

/** How many chips a row shows before it folds the rest into "+N". */
export const OPEN_ITEM_CHIPS_SHOWN = 2;

export function openItemChips(business: Pick<AccountBusiness, "open" | "setup">): OpenItemChip[] {
  const chips: OpenItemChip[] = [];
  if (business.setup !== "ready") chips.push({ kind: "setup", count: 1 });
  if (business.open.chats > 0) chips.push({ kind: "chats", count: business.open.chats });
  if (business.open.followUps > 0) chips.push({ kind: "followUps", count: business.open.followUps });
  if ((business.open.questions ?? 0) > 0) chips.push({ kind: "questions", count: business.open.questions ?? 0 });
  return chips;
}

/** A name or a search text as the lists compare them: without accents or case, so "chateau" finds "Château". */
export function businessSearchKey(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}
