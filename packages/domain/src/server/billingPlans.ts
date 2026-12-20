import { sql } from "drizzle-orm";

import { withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import {
  billingIntervals,
  billingProviderOf,
  brandBillingPlans,
  brandPlanDisplay,
  builtInBillingPlanLimits,
  builtInBillingPlanList,
  cloudBillingPlanSlugs,
  currentBrand,
  hostedCheckoutPlanSlugs,
  isTextRepliesEnabled,
  perMonthCents,
  type ApiBillingPlans,
  type BillingDisplay,
  type BillingInterval,
  type BillingPlanLimits,
  type BillingPlanLimitTable,
  type BillingPlanList,
  type BillingPlanOffer,
  type BillingPlanSlug,
  type CloudBillingPlanSlug,
  type HostedCheckoutPlanSlug,
} from "@lobbystack/shared";

import type { DomainContext } from "./context";

// The billing catalog as checkout, plan changes, Polar's webhook, the plan
// screens and usage limits read it at run time. Standard plans are the rows
// whose code is their tier. A deployment that hasn't applied a billing.json has
// no rows, so it shows and enforces the plans its build carries, its brand's
// billing.json or else the built-in ones, and sells through the four optional
// POLAR_<PLAN>_<INTERVAL>_PRODUCT_ID variables if it has them. Once a link makes
// a plan active, only its linked products sell it, and the variables never again.

type Row = Record<string, unknown>;

/** A standard plan's row: the columns the screens read. */
export type CatalogStandardPlan = {
  code: CloudBillingPlanSlug;
  status: "draft" | "active" | "retired";
  sold: boolean;
  custom: boolean;
  overage: boolean;
  voice_sec: number | null;
  sms_seg: number | null;
  calls_out: number | null;
  chat_units: number | null;
  kb_bytes: number | null;
  numbers: number | null;
  /** Receptionists active at once; null on a custom plan. */
  receptionists: number | null;
  voice_rate: number | null;
  sms_rate: number | null;
  call_rate: number | null;
  /** AI reply segments a month and cents for each past them; null on a custom plan, and on a row from before migration 0187, which reads its tier's built-in numbers. */
  ai_sms_seg: number | null;
  ai_sms_rate: number | null;
  sort: number;
};

/** A price of any plan the caller may read, with its plan's tier and status, retired prices too. */
export type CatalogPrice = {
  plan: string;
  tier: string;
  status: string;
  period: BillingInterval;
  currency: string;
  cents: number;
  per_month: number;
  /** The provider's object that sells it: a Polar product, or a Stripe price. */
  provider_ref: string | null;
  retired: boolean;
};

/** A plan other than the four standard ones, such as a promo plan: what selling it needs. */
export type CatalogOtherPlan = { code: string; tier: string; status: "draft" | "active" | "retired"; provider_disc: string | null };

export type BillingCatalogSnapshot = { plans: CatalogStandardPlan[]; prices: CatalogPrice[]; others?: CatalogOtherPlan[] };

const numberOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

/** The standard plans as the role running the transaction may read them. */
async function readStandardPlans(tx: DatabaseTransaction): Promise<CatalogStandardPlan[]> {
  const rows = (await tx.execute<Row>(sql`select code, status, sold, custom, overage, voice_sec, sms_seg, calls_out, chat_units, kb_bytes, numbers, receptionists, voice_rate, sms_rate, call_rate, ai_sms_seg, ai_sms_rate, sort from public.billing_plans where code = tier order by sort, code`)).rows;
  return rows.map(planRow);
}

function planRow(row: Row): CatalogStandardPlan {
  return {
    code: row.code as CloudBillingPlanSlug,
    status: row.status as CatalogStandardPlan["status"],
    sold: Boolean(row.sold),
    custom: Boolean(row.custom),
    overage: Boolean(row.overage),
    voice_sec: numberOrNull(row.voice_sec),
    sms_seg: numberOrNull(row.sms_seg),
    calls_out: numberOrNull(row.calls_out),
    chat_units: numberOrNull(row.chat_units),
    // bigint arrives as text.
    kb_bytes: numberOrNull(row.kb_bytes),
    numbers: numberOrNull(row.numbers),
    receptionists: numberOrNull(row.receptionists),
    voice_rate: numberOrNull(row.voice_rate),
    sms_rate: numberOrNull(row.sms_rate),
    call_rate: numberOrNull(row.call_rate),
    ai_sms_seg: numberOrNull(row.ai_sms_seg),
    ai_sms_rate: numberOrNull(row.ai_sms_rate),
    sort: Number(row.sort),
  };
}

/**
 * The standard plans and every price, as the role running the transaction may
 * read them: the app reads public plans only, the worker every plan.
 */
export async function readBillingCatalogSnapshot(tx: DatabaseTransaction): Promise<BillingCatalogSnapshot> {
  const plans = await readStandardPlans(tx);
  const prices = (await tx.execute<Row>(sql`select r.plan, p.tier, p.status, r.period, r.currency, r.cents, r.per_month, r.provider_ref, r.retired_at from public.billing_prices r join public.billing_plans p on p.code = r.plan order by r.plan, r.period, r.retired_at nulls first`)).rows;
  const others = (await tx.execute<Row>(sql`select code, tier, status, provider_disc from public.billing_plans where code <> tier order by code`)).rows;
  return {
    plans,
    others: others.map((row) => ({ code: String(row.code), tier: String(row.tier), status: row.status as CatalogOtherPlan["status"], provider_disc: (row.provider_disc ?? null) as string | null })),
    prices: prices.map((row) => ({
      plan: String(row.plan),
      tier: String(row.tier),
      status: String(row.status),
      period: row.period as BillingInterval,
      currency: String(row.currency),
      cents: Number(row.cents),
      per_month: Number(row.per_month),
      provider_ref: (row.provider_ref ?? null) as string | null,
      retired: row.retired_at !== null && row.retired_at !== undefined,
    })),
  };
}

/**
 * Whether a link ever recorded the provider's object for a prepaid pack's
 * price, a retired price's too. A pack sells only through a linked price, so
 * a deployment without one has sold no pack, and Stripe's webhook ignores the
 * events only packs need and asks Stripe nothing about a dispute there. The
 * app, the worker and the read-only role may read it; the dispatcher may not.
 */
export async function hasLinkedPackPrice(tx: DatabaseTransaction): Promise<boolean> {
  const rows = (await tx.execute<Row>(sql`select exists (select 1 from public.billing_pack_prices where provider_ref is not null) as linked`)).rows;
  return rows[0]?.linked === true;
}

/** Which Polar product sells a plan and interval, and which plan and interval a product sells. */
export type PolarProductLinks = {
  productFor(plan: HostedCheckoutPlanSlug, interval: BillingInterval): string | null;
  /** The product and discount that sell a plan other than the standard ones, such as a promo plan: null unless it is active and the price is linked. */
  saleFor(plan: string, interval: BillingInterval): { productId: string; discountId: string | null } | null;
  /** plan is the tier the product's plan behaves as; code is that plan's own code, the tier itself for a standard plan. */
  planFor(productId: string | null | undefined): { plan: HostedCheckoutPlanSlug; interval: BillingInterval; code: string } | null;
};

/** The name of the optional variable that sells a plan's price before the catalog links a product, such as POLAR_STARTER_MONTHLY_PRODUCT_ID. */
export function polarProductVariableName(plan: string, interval: string): string {
  return `POLAR_${plan.toUpperCase()}_${interval.toUpperCase()}_PRODUCT_ID`;
}

function productVariable(env: Record<string, string | undefined>, plan: HostedCheckoutPlanSlug, interval: BillingInterval): string | null {
  return env[polarProductVariableName(plan, interval)]?.trim() || null;
}

const isCheckoutPlan = (value: string): value is HostedCheckoutPlanSlug => (hostedCheckoutPlanSlugs as readonly string[]).includes(value);

// The catalog takes over once the caller can read a Starter or Pro row; an
// apply writes every tier at once.
const catalogApplies = (plans: CatalogStandardPlan[]) => plans.some((plan) => isCheckoutPlan(plan.code));

/**
 * The catalog's Polar links, with the product variables behind them. A
 * standard plan the link made active sells only through the products linked
 * to its live prices, so a price nobody linked yet sells nothing. Before its
 * first link, a plan sells through its variable; a linked plan an apply sent
 * back to draft sells nothing until the next link, rather than a product with
 * other terms. A product names the tier of the plan whose price it sells, a
 * retired price too, so a subscriber on an old product keeps their plan; one
 * the catalog doesn't know falls back to the variables.
 */
export function polarProductLinks(catalog: BillingCatalogSnapshot, env: Record<string, string | undefined>): PolarProductLinks {
  return {
    productFor(plan, interval) {
      const row = catalog.plans.find((entry) => entry.code === plan);
      const prices = catalog.prices.filter((price) => price.plan === plan);
      if (row?.status === "active") return prices.find((price) => price.period === interval && !price.retired)?.provider_ref ?? null;
      return prices.some((price) => price.provider_ref !== null) ? null : productVariable(env, plan, interval);
    },
    saleFor(plan, interval) {
      const row = catalog.others?.find((entry) => entry.code === plan);
      if (row?.status !== "active") return null;
      const productId = catalog.prices.find((price) => price.plan === plan && price.period === interval && !price.retired)?.provider_ref;
      return productId ? { productId, discountId: row.provider_disc } : null;
    },
    planFor(productId) {
      if (!productId) return null;
      const linked = catalog.prices.find((price) => price.provider_ref === productId);
      if (linked) return isCheckoutPlan(linked.tier) ? { plan: linked.tier, interval: linked.period, code: linked.plan } : null;
      for (const plan of hostedCheckoutPlanSlugs) {
        for (const interval of billingIntervals) {
          if (productVariable(env, plan, interval) === productId) return { plan, interval, code: plan };
        }
      }
      return null;
    },
  };
}

/**
 * The catalog a brand's billing.json would apply, as this build carries it:
 * its four standard plans, a sold one in draft as an apply first writes it,
 * and their prices, none linked to a Polar product. Null for a brand without
 * a billing.json, such as LobbyStack.
 */
export function brandBillingCatalog(brandId: string): BillingCatalogSnapshot | null {
  const plans = brandBillingPlans(brandId);
  if (!plans) return null;
  const status = (plan: { sold: boolean }): CatalogStandardPlan["status"] => (plan.sold ? "draft" : "active");
  return {
    plans: plans.map(({ prices: _prices, ...plan }) => ({ ...plan, status: status(plan) })),
    prices: plans.flatMap((plan) => plan.prices.map((price) => ({
      plan: plan.code,
      tier: plan.code,
      status: status(plan),
      period: price.period,
      currency: price.currency,
      cents: price.cents,
      // As billing_prices computes per_month.
      per_month: perMonthCents(price.period, price.cents),
      provider_ref: null,
      retired: false,
    }))),
  };
}

/** The catalog this deployment's brand file would apply: the plans it shows and enforces until its first apply. */
export function deploymentBrandCatalog(): BillingCatalogSnapshot | null {
  return brandBillingCatalog(currentBrand().id);
}

/**
 * The plan screens' words and layout from this deployment's brand file, as
 * the build carries them: its display section, which never reaches the
 * catalog, so it holds before and after an apply alike. Null for a brand
 * whose file has none, whose screens keep their built-in words.
 */
export function deploymentPlanDisplay(): BillingDisplay | null {
  return brandPlanDisplay(currentBrand().id);
}

/**
 * The plan list the screens and the API show. From the catalog once it holds
 * a Starter or Pro row, in its currency; before that, from brandCatalog, the
 * catalog the deployment's brand file would apply, in the file's currency, or
 * for a brand without a file, the built-in plans in US dollars. A price can
 * start a checkout when checkout is set up for the caller and a Polar product
 * sells it, which before an apply only the variables do.
 */
export function billingPlanList(catalog: BillingCatalogSnapshot, options: { checkout: boolean; links: PolarProductLinks; brandCatalog?: BillingCatalogSnapshot | null }): BillingPlanList {
  const available = (plan: HostedCheckoutPlanSlug, interval: BillingInterval) => options.checkout && options.links.productFor(plan, interval) !== null;
  const builtIn = builtInBillingPlanList(available);
  const shown = catalogApplies(catalog.plans) ? catalog : options.brandCatalog;
  if (!shown) return builtIn;
  const live = shown.prices.filter((price) => !price.retired && price.plan === price.tier);
  const currency = live[0]?.currency ?? builtIn.currency;
  const plans = cloudBillingPlanSlugs.map((slug): BillingPlanOffer => {
    const row = shown.plans.find((plan) => plan.code === slug);
    // A tier the caller can't read, such as hidden Enterprise for the app: its built-in terms, unpriced.
    if (!row) return { ...builtIn.plans.find((plan) => plan.slug === slug)!, prices: [] };
    return {
      slug,
      custom: row.custom,
      overagesBillable: row.overage,
      included: { voiceSeconds: row.voice_sec, alertSmsSegments: row.sms_seg, outboundCallAttempts: row.calls_out, chatAiUnits: row.chat_units, aiSmsSegments: planAiSms(row, slug).segments, knowledgeStorageBytes: row.kb_bytes, businessNumbers: row.numbers, receptionists: planReceptionists(row, slug) },
      overageRates: { voiceMinuteCents: row.voice_rate, alertSmsSegmentCents: row.sms_rate, outboundCallAttemptCents: row.call_rate, aiSmsSegmentCents: planAiSms(row, slug).rateCents },
      sortOrder: row.sort,
      prices: !row.sold ? [] : billingIntervals.flatMap((interval) => {
        const price = live.find((entry) => entry.plan === slug && entry.period === interval);
        return price ? [{ interval, currency: price.currency, amountCents: price.cents, monthlyAmountCents: price.per_month, checkoutAvailable: isCheckoutPlan(slug) && available(slug, interval) }] : [];
      }),
    };
  });
  return { currency, source: shown === catalog ? "catalog" : "built_in", plans: plans.sort((a, b) => a.sortOrder - b.sortOrder) };
}

/**
 * The receptionists a plan row includes: null on a custom plan, which gets the
 * deployment's cap, and its tier's built-in number on a row from before
 * migration 0134 filled the column.
 */
function planReceptionists(row: Pick<CatalogStandardPlan, "custom" | "receptionists">, tier: string): number | null {
  if (row.custom) return null;
  if (row.receptionists !== null) return row.receptionists;
  return Object.hasOwn(builtInBillingPlanLimits, tier) ? builtInBillingPlanLimits[tier as BillingPlanSlug].includedReceptionists : null;
}

/**
 * The AI reply segments a plan row includes and their rate: none on a custom
 * plan, which has no limit, and its tier's built-in numbers on a row from
 * before migration 0187, which has neither until the next apply.
 */
function planAiSms(row: Pick<CatalogStandardPlan, "custom" | "ai_sms_seg" | "ai_sms_rate">, tier: string): { segments: number | null; rateCents: number | null } {
  if (row.custom) return { segments: null, rateCents: null };
  if (row.ai_sms_seg !== null) return { segments: row.ai_sms_seg, rateCents: row.ai_sms_rate };
  const builtIn = Object.hasOwn(builtInBillingPlanLimits, tier) ? builtInBillingPlanLimits[tier as BillingPlanSlug] : null;
  return { segments: builtIn?.aiSmsSegmentsIncluded ?? null, rateCents: builtIn?.aiSmsOverageRatePerSegmentCents ?? null };
}

/** A plan row's terms, as limits enforce them. */
function planLimits(row: Omit<CatalogStandardPlan, "code">, tier: string): BillingPlanLimits {
  const ai = planAiSms(row, tier);
  return {
    knowledgeStorageBytes: row.kb_bytes,
    voiceSecondsIncluded: row.voice_sec,
    alertSmsSegmentsIncluded: row.sms_seg,
    outboundCallAttemptsIncluded: row.calls_out,
    chatAiTokensIncluded: row.chat_units,
    aiSmsSegmentsIncluded: ai.segments,
    includedBusinessNumbers: row.numbers,
    includedReceptionists: planReceptionists(row, tier),
    overagesBillable: row.overage,
    voiceOverageRatePerMinuteCents: row.voice_rate,
    alertSmsOverageRatePerSegmentCents: row.sms_rate,
    outboundCallAttemptOverageRateCents: row.call_rate,
    aiSmsOverageRatePerSegmentCents: ai.rateCents,
  };
}

/**
 * The limits each plan enforces, by the same rule as the plan list: the
 * catalog's terms once it holds a Starter or Pro row, else those of brandPlans,
 * the standard plans the deployment's brand file would apply, else this
 * build's. A tier the caller can't read, such as hidden Enterprise for the
 * app, keeps this build's terms, which a custom plan's row matches.
 * Self-hosting has no row and no limits.
 */
export function billingPlanLimits(plans: CatalogStandardPlan[], brandPlans: CatalogStandardPlan[] | null = null): BillingPlanLimitTable {
  const rows = catalogApplies(plans) ? plans : brandPlans;
  if (!rows) return builtInBillingPlanLimits;
  const table = { ...builtInBillingPlanLimits };
  for (const row of rows) table[row.code] = planLimits(row, row.code);
  return table;
}

/** The limits each plan enforces, read in the caller's transaction. */
export async function readBillingPlanLimits(tx: DatabaseTransaction, brandCatalog: BillingCatalogSnapshot | null = deploymentBrandCatalog()): Promise<BillingPlanLimitTable> {
  return billingPlanLimits(await readStandardPlans(tx), brandCatalog?.plans ?? null);
}

/**
 * Every plan's limits: each tier's, and those of every other plan the caller
 * can read, such as a promo plan, by code. A promo plan's row holds its own
 * terms, its tier's filling whatever billing.json left out.
 */
export type BillingPlanLimitBook = {
  tiers: BillingPlanLimitTable;
  plans: Readonly<Record<string, { tier: string; limits: BillingPlanLimits }>>;
};

/**
 * The limits of the plan a business uses: its plan's own, when that plan is
 * of the tier it has, else the tier's. A plan nobody can read here, or one of
 * another tier, keeps the tier's limits rather than block anything.
 */
export function limitsFor(book: BillingPlanLimitBook, tier: BillingPlanSlug, planCode: string | null | undefined): BillingPlanLimits {
  const own = planCode && Object.hasOwn(book.plans, planCode) ? book.plans[planCode] : undefined;
  return own?.tier === tier ? own.limits : book.tiers[tier];
}

/** The limit book from the standard rows and the others, by the same rule as the tier table. */
export function billingPlanLimitBook(standard: CatalogStandardPlan[], others: Array<Omit<CatalogStandardPlan, "code"> & { code: string; tier: string }>, brandPlans: CatalogStandardPlan[] | null = null): BillingPlanLimitBook {
  const tiers = billingPlanLimits(standard, brandPlans);
  // Before the first apply, no other plan has a row.
  if (!catalogApplies(standard)) return { tiers, plans: {} };
  return { tiers, plans: Object.fromEntries(others.filter((row) => !row.custom).map((row) => [row.code, { tier: row.tier, limits: planLimits(row, row.tier) }])) };
}

/**
 * Every plan's limits as the role running the transaction may read them: the
 * worker reads every plan; the app reads the public ones, the one its
 * business is on and any its usage counted under.
 */
export async function readBillingPlanLimitBook(tx: DatabaseTransaction, brandCatalog: BillingCatalogSnapshot | null = deploymentBrandCatalog()): Promise<BillingPlanLimitBook> {
  const others = (await tx.execute<Row>(sql`select code, tier, status, sold, custom, overage, voice_sec, sms_seg, calls_out, chat_units, kb_bytes, numbers, receptionists, voice_rate, sms_rate, call_rate, ai_sms_seg, ai_sms_rate, sort from public.billing_plans where code <> tier`)).rows;
  return billingPlanLimitBook(await readStandardPlans(tx), others.map((row) => ({ ...planRow(row), code: String(row.code), tier: String(row.tier) })), brandCatalog?.plans ?? null);
}

/** Whether this deployment has Polar's token and organization, which every checkout needs. */
export function polarCheckoutConfigured(env: Record<string, string | undefined>): boolean {
  return Boolean(env.POLAR_ACCESS_TOKEN && env.POLAR_ORGANIZATION_ID);
}

/**
 * Whether the deployment's billing provider has what a checkout needs: Polar's
 * token and organization, or Stripe's key and account. Unlike
 * polarCheckoutConfigured, it reads the provider the deployment uses, so it
 * says whether the deployment takes payments at all: a pack's checkout asks
 * it, and so does onboarding, which has a plan step only where it does.
 */
export function billingProviderConfigured(env: Record<string, string | undefined>): boolean {
  if (billingProviderOf(env) === "stripe") return Boolean(env.STRIPE_API_KEY?.trim() && env.STRIPE_ACCOUNT_ID?.trim());
  return polarCheckoutConfigured(env);
}

/** The catalog and its Polar links, read once in the caller's transaction. */
export async function loadBillingCatalog(tx: DatabaseTransaction, env: Record<string, string | undefined>): Promise<{ catalog: BillingCatalogSnapshot; links: PolarProductLinks }> {
  const catalog = await readBillingCatalogSnapshot(tx);
  return { catalog, links: polarProductLinks(catalog, env) };
}

/** The Polar links as the worker reads them, every plan included. */
export async function readPolarProductLinks(context: DomainContext, env: Record<string, string | undefined> = process.env): Promise<PolarProductLinks> {
  const catalog = await withBusinessTransaction(context.db, { actorType: "worker" }, readBillingCatalogSnapshot, { accessMode: "read only" });
  return polarProductLinks(catalog, env);
}

/** GET /billing/plans: the plans this deployment sells, as any key may see them. */
export async function listBillingPlansForApi(context: DomainContext, env: Record<string, string | undefined> = process.env, brandCatalog: BillingCatalogSnapshot | null = deploymentBrandCatalog()): Promise<ApiBillingPlans> {
  const { catalog, links } = await withBusinessTransaction(context.db, { actorType: "worker" }, (tx) => loadBillingCatalog(tx, env), { accessMode: "read only" });
  const list = billingPlanList(catalog, { checkout: polarCheckoutConfigured(env), links, brandCatalog });
  return {
    currency: list.currency,
    source: list.source,
    plans: list.plans.map((plan) => ({
      slug: plan.slug,
      custom: plan.custom,
      overage_billable: plan.overagesBillable,
      included: {
        voice_seconds: plan.included.voiceSeconds,
        alert_sms_segments: plan.included.alertSmsSegments,
        outbound_call_attempts: plan.included.outboundCallAttempts,
        chat_ai_units: plan.included.chatAiUnits,
        knowledge_storage_bytes: plan.included.knowledgeStorageBytes,
        business_numbers: plan.included.businessNumbers,
        receptionists: plan.included.receptionists,
        ai_sms_segments: plan.included.aiSmsSegments,
      },
      overage_rates: {
        voice_minute_cents: plan.overageRates.voiceMinuteCents,
        alert_sms_segment_cents: plan.overageRates.alertSmsSegmentCents,
        outbound_call_attempt_cents: plan.overageRates.outboundCallAttemptCents,
      },
      sort: plan.sortOrder,
      prices: plan.prices.map((price) => ({ interval: price.interval, currency: price.currency, amount_cents: price.amountCents, monthly_amount_cents: price.monthlyAmountCents, checkout_available: price.checkoutAvailable })),
    })),
    text_replies_enabled: isTextRepliesEnabled(env),
  };
}
