import { sql } from "drizzle-orm";

import { withBusinessTransaction, type Database } from "@lobbystack/db";
import { packCapacity, packCapacitySeconds, type BillingPlanLimitTable, type BillingPlanSlug } from "@lobbystack/shared";

import { readBillingPlanLimits } from "./billingPlans";
import { periodKeyFor, planInForce } from "./usage";

// The All businesses page (docs/features/all-businesses.md): every business
// an account belongs to, with its numbers, for an account that has hundreds.
// app.list_account_business_stats (migration 0157) reads all of them in one
// statement; everything here works on those rows in memory, so the totals,
// the search, the filters, the order and the page all come from one read,
// and no query runs for a business.

export const accountBusinessFilters = ["all", "attention", "minutes", "setup", "live"] as const;
export type AccountBusinessFilter = (typeof accountBusinessFilters)[number];

export const accountBusinessSorts = ["attention", "name", "calls", "minutes", "activity"] as const;
export type AccountBusinessSort = (typeof accountBusinessSorts)[number];

export const accountBusinessPageSizes = [25, 50, 100] as const;
export const ACCOUNT_BUSINESS_PAGE_SIZE = 50;

/** The share of a plan's minutes from which a business is near its limit. */
export const NEAR_MINUTES_LIMIT_SHARE = 0.8;

/** The longest search text the list takes; a business name is shorter. */
export const ACCOUNT_BUSINESS_SEARCH_MAX = 100;

/** A row of app.list_account_business_stats, as PostgreSQL returns it. */
export type AccountBusinessStatsRow = {
  business_id: string;
  name: string;
  slug: string;
  role: string;
  timezone: string;
  onboarding_stage: string;
  deployment_mode: string;
  phone_numbers: string[] | null;
  calls_30d: number;
  calls_prev_30d: number;
  chat_messages_30d: number;
  chat_messages_prev_30d: number;
  last_activity_at: Date | string | null;
  activity_counted_at: Date | string | null;
  chats_waiting: number;
  follow_ups_open: number;
  questions_open: number | null;
  calls_live: number;
  voice_seconds_used: number;
  voice_blocked: boolean;
  usage_plan: string | null;
  plan: string | null;
  plan_code: string | null;
  subscription_state: string | null;
  subscription_id: string | null;
  replaced_subscription_id: string | null;
  own_plan: { tier: string; names: Record<string, string> | null; voiceSec: number | null; numbers: number | null } | null;
  packs: Array<{ secondsTotal: number; secondsUsed: number; amountCents: number; refundedCents: number; numbers: number }> | null;
  top_ups: Array<{ voiceSec: number; voiceUsed: number; amountCents: number; refundedCents: number }> | null;
};

/** The month's voice minutes against the plan, as the business's own Usage page shows them. */
export type AccountBusinessMinutes = {
  usedSeconds: number;
  /** What the plan in force includes for the month, or the live packs hold in all; null when the plan sets no number. */
  includedSeconds: number | null;
  /** What the business's live top-ups still hold on top of that. */
  extraSecondsLeft: number;
  /** Calls can't start: the minutes are used up and nothing pays for more. */
  blocked: boolean;
  /** Blocked, or at NEAR_MINUTES_LIMIT_SHARE of the included minutes or past it. */
  nearLimit: boolean;
};

export type AccountBusiness = {
  businessId: string;
  name: string;
  slug: string;
  role: string;
  timezone: string;
  /** The business's active numbers in E.164, the oldest first. */
  phoneNumbers: string[];
  /** Whether it answers: its onboarding is finished and, where its plan includes a number, it has one. */
  setup: "ready" | "onboarding" | "number";
  calls30d: number;
  callsPrevious30d: number;
  chatMessages30d: number;
  chatMessagesPrevious30d: number;
  /** What waits for a person now. questions is null for a role that doesn't see them, as on Home. */
  open: { chats: number; followUps: number; questions: number | null; total: number };
  liveCalls: number;
  lastActivityAt: string | null;
  /** False until the worker has counted the business's days once, so its 30-day numbers are still empty. */
  activityCounted: boolean;
  /** The plan in force, and the names of a plan of its own, such as a promo plan, by language. */
  plan: { slug: BillingPlanSlug; names: Record<string, string> | null };
  /** Null where nothing limits the minutes: a self-hosted business. */
  minutes: AccountBusinessMinutes | null;
};

export type AccountBusinessTotals = {
  businesses: number;
  ready: number;
  notSetUp: number;
  /** Businesses with something open, and the open items in all. */
  needsAttention: number;
  openItems: number;
  calls30d: number;
  callsPrevious30d: number;
  chatMessages30d: number;
  chatMessagesPrevious30d: number;
  liveCalls: number;
  liveBusinesses: number;
};

export type AccountBusinessList = {
  /** Over every business of the account, whatever the search and filter. */
  totals: AccountBusinessTotals;
  /** How many businesses each filter holds within the search. */
  counts: Record<AccountBusinessFilter, number>;
  /** How current the 30-day numbers are: businesses not counted yet, and the oldest count among the others. */
  activity: { pending: number; countedAt: string | null };
  items: AccountBusiness[];
  page: { size: number; from: number; to: number; matched: number; nextCursor: string | null; previousCursor: string | null };
};

export type AccountBusinessListOptions = {
  q?: string | undefined;
  filter?: AccountBusinessFilter | undefined;
  sort?: AccountBusinessSort | undefined;
  limit?: number | undefined;
  cursor?: string | null | undefined;
};

const iso = (value: Date | string | null): string | null => (value === null ? null : new Date(value).toISOString());

/**
 * The plan in force and the month's minutes, by the rules usage follows
 * (usage.ts) and with the numbers the business's own Usage page shows: the
 * plan's month, or on the prepaid tier what the live packs hold for their
 * whole length. Top-ups stay beside the meter, as they do there.
 */
function planAndMinutes(row: AccountBusinessStatsRow, tiers: BillingPlanLimitTable): Pick<AccountBusiness, "plan" | "minutes"> & { numbersIncluded: number | null } {
  const packs = row.packs ?? [];
  const inForce = planInForce(row.deployment_mode, { plan: row.plan, planCode: row.plan_code, subscriptionState: row.subscription_state, subscriptionId: row.subscription_id, replacedSubscriptionId: row.replaced_subscription_id }, packs.length > 0);
  // A plan of its own counts while it is the plan in force and of the tier in force, as limitsFor decides.
  const own = inForce.planCode !== null && row.own_plan?.tier === inForce.plan ? row.own_plan : null;
  const plan = { slug: inForce.plan, names: own?.names ?? null };
  if (inForce.plan === "self_host") return { plan, minutes: null, numbersIncluded: null };

  const extraSecondsLeft = inForce.plan === "enterprise" ? 0
    : (row.top_ups ?? []).reduce((sum, topUp) => sum + Math.max(0, packCapacity(topUp.voiceSec, topUp) - topUp.voiceUsed), 0);
  if (inForce.plan === "prepaid") {
    const includedSeconds = packs.reduce((sum, pack) => sum + packCapacitySeconds(pack), 0);
    const usedSeconds = packs.reduce((sum, pack) => sum + Math.min(pack.secondsUsed, packCapacitySeconds(pack)), 0);
    const blocked = usedSeconds >= includedSeconds && extraSecondsLeft <= 0;
    return { plan, minutes: { usedSeconds, includedSeconds, extraSecondsLeft, blocked, nearLimit: blocked || usedSeconds >= NEAR_MINUTES_LIMIT_SHARE * includedSeconds }, numbersIncluded: Math.max(...packs.map((pack) => pack.numbers)) };
  }

  const includedSeconds = own ? own.voiceSec : tiers[inForce.plan].voiceSecondsIncluded;
  const usedSeconds = Number(row.voice_seconds_used);
  // Usage saved the block under the plan it counted then, and a top-up bought since lifts it.
  const blocked = row.voice_blocked && row.usage_plan === inForce.plan && extraSecondsLeft <= 0;
  const nearLimit = blocked || (includedSeconds !== null && includedSeconds > 0 && usedSeconds >= NEAR_MINUTES_LIMIT_SHARE * includedSeconds);
  return { plan, minutes: { usedSeconds, includedSeconds, extraSecondsLeft, blocked, nearLimit }, numbersIncluded: own ? own.numbers : tiers[inForce.plan].includedBusinessNumbers };
}

/** One business as the page shows it, from its row and the limits each plan enforces. */
export function accountBusiness(row: AccountBusinessStatsRow, tiers: BillingPlanLimitTable): AccountBusiness {
  const { plan, minutes, numbersIncluded } = planAndMinutes(row, tiers);
  const phoneNumbers = row.phone_numbers ?? [];
  const questions = row.questions_open === null ? null : Number(row.questions_open);
  const open = { chats: Number(row.chats_waiting), followUps: Number(row.follow_ups_open), questions };
  return {
    businessId: row.business_id,
    name: row.name,
    slug: row.slug,
    role: row.role,
    timezone: row.timezone,
    phoneNumbers,
    // A plan without a number to pick, such as Free, finishes onboarding without one (onboarding.ts).
    setup: row.onboarding_stage !== "complete" ? "onboarding" : phoneNumbers.length === 0 && numbersIncluded !== null && numbersIncluded > 0 ? "number" : "ready",
    calls30d: Number(row.calls_30d),
    callsPrevious30d: Number(row.calls_prev_30d),
    chatMessages30d: Number(row.chat_messages_30d),
    chatMessagesPrevious30d: Number(row.chat_messages_prev_30d),
    open: { ...open, total: open.chats + open.followUps + (questions ?? 0) },
    liveCalls: Number(row.calls_live),
    lastActivityAt: iso(row.last_activity_at),
    activityCounted: row.activity_counted_at !== null,
    plan,
    minutes,
  };
}

/** A name or a search text as the search compares them: without accents or case, so "chateau" finds "Château". */
export function searchKey(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Whether a business matches the search: its name holds the text, or one of
 * its numbers holds the digits when the text is a number, however it is
 * spaced or punctuated.
 */
function matchesSearch(business: AccountBusiness, text: string, digits: string | null): boolean {
  if (searchKey(business.name).includes(text)) return true;
  return digits !== null && business.phoneNumbers.some((number) => number.replace(/\D/g, "").includes(digits));
}

const filters: Record<AccountBusinessFilter, (business: AccountBusiness) => boolean> = {
  all: () => true,
  attention: (business) => business.open.total > 0,
  minutes: (business) => business.minutes?.nearLimit === true,
  setup: (business) => business.setup !== "ready",
  live: (business) => business.liveCalls > 0,
};

type SortKey = Array<number | string>;

// Each order as a list of values that sort ascending, so one comparison serves
// every order and a cursor is just the list of the last row shown. A number
// that should come largest first is negated. Every list ends with the
// business's id, so no two businesses compare equal and a page never repeats
// or skips one.
const latestFirst = (business: AccountBusiness): number => (business.lastActivityAt ? -Date.parse(business.lastActivityAt) : 1);
const sortKeys: Record<AccountBusinessSort, (business: AccountBusiness) => SortKey> = {
  // Most open items first, then the business last heard from.
  attention: (business) => [-business.open.total, latestFirst(business), searchKey(business.name), business.businessId],
  name: (business) => [searchKey(business.name), business.businessId],
  calls: (business) => [-business.calls30d, searchKey(business.name), business.businessId],
  // The largest share of the plan's minutes first; a business without a number to measure against comes after.
  minutes: (business) => {
    const included = business.minutes?.includedSeconds ?? null;
    const used = business.minutes?.usedSeconds ?? 0;
    return [included !== null && included > 0 ? -(used / included) : 1, -used, searchKey(business.name), business.businessId];
  },
  // A call in progress is the latest activity there is.
  activity: (business) => [business.liveCalls > 0 ? 0 : 1, latestFirst(business), searchKey(business.name), business.businessId],
};

function compareKeys(left: SortKey, right: SortKey): number {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    if (a === b) continue;
    // A number sorts before a text, which only a cursor made for another order could mix.
    if (typeof a !== typeof b) return typeof a === "number" ? -1 : 1;
    return a < b ? -1 : 1;
  }
  return left.length - right.length;
}

type Cursor = { sort: AccountBusinessSort; key: SortKey; before: boolean };

/** A cursor names the row a page continues after, or before, in one order. It is opaque to the browser. */
export function encodeAccountBusinessCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify({ s: cursor.sort, k: cursor.key, b: cursor.before ? 1 : 0 }), "utf8").toString("base64url");
}

/** The cursor a page was asked with, or null for one that isn't a cursor, so a stale link opens the first page. */
export function decodeAccountBusinessCursor(value: string | null | undefined): Cursor | null {
  if (!value || value.length > 1_024) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { s, k, b } = parsed as { s?: unknown; k?: unknown; b?: unknown };
    if (!(accountBusinessSorts as readonly unknown[]).includes(s)) return null;
    if (!Array.isArray(k) || k.length === 0 || k.length > 8 || !k.every((part) => typeof part === "string" || (typeof part === "number" && Number.isFinite(part)))) return null;
    return { sort: s as AccountBusinessSort, key: k as SortKey, before: b === 1 };
  } catch {
    return null;
  }
}

/** The index of the first entry whose key is past `key` (or at it, with `inclusive`), by binary search. */
function firstIndexPast(sorted: ReadonlyArray<{ key: SortKey }>, key: SortKey, inclusive: boolean): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const order = compareKeys(sorted[middle]!.key, key);
    if (order < 0 || (order === 0 && !inclusive)) low = middle + 1;
    else high = middle;
  }
  return low;
}

function pageSize(limit: number | undefined): number {
  return (accountBusinessPageSizes as readonly number[]).includes(limit ?? Number.NaN) ? limit! : ACCOUNT_BUSINESS_PAGE_SIZE;
}

/** The page of an account's businesses asked for, with the totals over all of them, from the rows of one read. */
export function accountBusinessList(rows: readonly AccountBusinessStatsRow[], tiers: BillingPlanLimitTable, options: AccountBusinessListOptions = {}): AccountBusinessList {
  const businesses = rows.map((row) => accountBusiness(row, tiers));
  const sum = (pick: (business: AccountBusiness) => number) => businesses.reduce((total, business) => total + pick(business), 0);
  const totals: AccountBusinessTotals = {
    businesses: businesses.length,
    ready: businesses.filter((business) => business.setup === "ready").length,
    notSetUp: businesses.filter(filters.setup).length,
    needsAttention: businesses.filter(filters.attention).length,
    openItems: sum((business) => business.open.total),
    calls30d: sum((business) => business.calls30d),
    callsPrevious30d: sum((business) => business.callsPrevious30d),
    chatMessages30d: sum((business) => business.chatMessages30d),
    chatMessagesPrevious30d: sum((business) => business.chatMessagesPrevious30d),
    liveCalls: sum((business) => business.liveCalls),
    liveBusinesses: businesses.filter(filters.live).length,
  };
  const counted = rows.flatMap((row) => (row.activity_counted_at === null ? [] : [new Date(row.activity_counted_at).getTime()]));
  const activity = { pending: rows.length - counted.length, countedAt: counted.length ? new Date(Math.min(...counted)).toISOString() : null };

  const text = searchKey((options.q ?? "").slice(0, ACCOUNT_BUSINESS_SEARCH_MAX));
  const compact = text.replace(/[\s()+.-]/g, "");
  const digits = /^\d{3,}$/.test(compact) ? compact : null;
  const searched = text ? businesses.filter((business) => matchesSearch(business, text, digits)) : businesses;
  const counts = Object.fromEntries(accountBusinessFilters.map((filter) => [filter, searched.filter(filters[filter]).length])) as Record<AccountBusinessFilter, number>;

  const filter = options.filter ?? "all";
  const sort = options.sort ?? "attention";
  const size = pageSize(options.limit);
  const sorted = searched.filter(filters[filter]).map((business) => ({ business, key: sortKeys[sort](business) })).sort((left, right) => compareKeys(left.key, right.key));

  // A cursor made for another order says nothing about this one.
  const cursor = decodeAccountBusinessCursor(options.cursor);
  let start = 0;
  if (cursor && cursor.sort === sort) {
    start = cursor.before ? Math.max(0, firstIndexPast(sorted, cursor.key, true) - size) : firstIndexPast(sorted, cursor.key, false);
    // Past the end, as when businesses left the list since the page before: the last page.
    if (start >= sorted.length) start = Math.max(0, sorted.length - size);
  }
  const shown = sorted.slice(start, start + size);
  const first = shown[0];
  const last = shown.at(-1);
  return {
    totals,
    counts,
    activity,
    items: shown.map((entry) => entry.business),
    page: {
      size,
      from: shown.length ? start + 1 : 0,
      to: start + shown.length,
      matched: sorted.length,
      nextCursor: last && start + shown.length < sorted.length ? encodeAccountBusinessCursor({ sort, key: last.key, before: false }) : null,
      previousCursor: first && start > 0 ? encodeAccountBusinessCursor({ sort, key: first.key, before: true }) : null,
    },
  };
}

/**
 * The account's businesses with their numbers, a page at a time. One read
 * for all of them, in a read-only transaction that names the account and no
 * business: the function answers only that account, and only the dashboard.
 */
export async function listAccountBusinesses(db: Database, userId: string, options: AccountBusinessListOptions = {}): Promise<AccountBusinessList> {
  const { rows, tiers } = await withBusinessTransaction(db, { userId, actorType: "operator" }, async (tx) => ({
    rows: (await tx.execute<AccountBusinessStatsRow>(sql`select * from app.list_account_business_stats(${userId}::uuid, ${periodKeyFor()})`)).rows,
    // Each tier's limits, once for the deployment.
    tiers: await readBillingPlanLimits(tx),
  }), { accessMode: "read only" });
  return accountBusinessList(rows, tiers, options);
}
