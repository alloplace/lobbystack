export const billingPlanSlugs = [
  "self_host",
  "free_cloud",
  "starter",
  "pro",
  "enterprise",
  // In force while a prepaid minute pack has time left (migration 0148). It is
  // never a billing account's own plan and never on sale as a plan: the
  // business's live packs make it, and their own limits apply.
  "prepaid",
] as const;
export type BillingPlanSlug = (typeof billingPlanSlugs)[number];

export function isBillingPlanSlug(value: string | null | undefined): value is BillingPlanSlug {
  return (billingPlanSlugs as readonly (string | null | undefined)[]).includes(value);
}

export const cloudBillingPlanSlugs = [
  "free_cloud",
  "starter",
  "pro",
  "enterprise",
] as const;
export type CloudBillingPlanSlug = (typeof cloudBillingPlanSlugs)[number];

export const hostedCheckoutPlanSlugs = ["starter", "pro"] as const;
export type HostedCheckoutPlanSlug = (typeof hostedCheckoutPlanSlugs)[number];

export const billingIntervals = ["monthly", "annual"] as const;
export type BillingInterval = (typeof billingIntervals)[number];
export type HostedCheckoutPlanIntervals = Record<
  HostedCheckoutPlanSlug,
  Array<BillingInterval>
>;

export const billingAddonSlugs = ["ai_sms"] as const;
export type BillingAddonSlug = (typeof billingAddonSlugs)[number];

export const billingUsageKinds = [
  "voice_seconds",
  "alert_sms_segments",
  "outbound_call_attempts",
  "ai_sms_segments",
  "chat_ai_tokens",
] as const;
export type BillingUsageKind = (typeof billingUsageKinds)[number];

/** The usage kinds overage bills, which a money meter prices (Stripe). */
export type PricedUsageKind = Extract<BillingUsageKind, "voice_seconds" | "alert_sms_segments" | "outbound_call_attempts">;

/**
 * A usage amount's price in cents, to four decimals: a call's seconds by its
 * minute's rate, alert text segments and call transfers by their own.
 */
export function priceUsage(kind: PricedUsageKind, units: number, rateCents: number): number {
  const cents = kind === "voice_seconds" ? (units / 60) * rateCents : units * rateCents;
  return Math.round(cents * 10_000) / 10_000;
}

/** Stripe takes a meter event dated up to 35 days back. */
export const METER_EVENT_MAX_AGE_MS = 35 * 24 * 60 * 60_000;

/**
 * When a money meter's event says the usage happened: its own time while
 * the invoice that takes it can still do so, until that invoice's date plus
 * billing.json's usageGraceHours less 30 minutes, else now, so a late
 * correction lands on the next invoice instead of being counted and never
 * billed. Usage past Stripe's 35 days goes out with now too. The invoice is
 * the month's, on the 1st, or with the plan's period given, as when overage
 * bills on the plan subscription, the one at the renewal that ends the
 * period the usage happened in. Only the period now open is known, so
 * usage from before the one it followed, whose invoice is final, goes out
 * with now as well, and usage it can't place for sure does too.
 */
export function meterEventTime(occurredAt: Date, now: Date, graceHours: number, period: { start: Date; end: Date } | null = null): Date {
  const invoiced = period ? periodInvoice(occurredAt, period) : Date.UTC(occurredAt.getUTCFullYear(), occurredAt.getUTCMonth() + 1, 1);
  const lastChance = invoiced + graceHours * 3_600_000 - 30 * 60_000;
  return now.getTime() < lastChance && now.getTime() - occurredAt.getTime() < METER_EVENT_MAX_AGE_MS ? occurredAt : now;
}

/** When the invoice that takes the usage is made, with the plan's period now open; minus infinity for one long final. */
function periodInvoice(occurredAt: Date, period: { start: Date; end: Date }): number {
  // Usage after the period's end, before its renewal is recorded, belongs to the next period, which is still open.
  if (occurredAt >= period.end) return Number.POSITIVE_INFINITY;
  if (occurredAt >= period.start) return period.end.getTime();
  // The period before, which the start's renewal invoiced, is at least this one's length less three days (a month
  // beside February). Usage before that could be from the one before it: dated now, it's billed a period late,
  // where with its own time it would be counted and never billed.
  const previousSurelySince = period.start.getTime() - (period.end.getTime() - period.start.getTime()) + 3 * 86_400_000;
  return occurredAt.getTime() >= previousSurelySince ? period.start.getTime() : Number.NEGATIVE_INFINITY;
}

/**
 * States in which a subscription is paying. `past_due` counts, so a failed charge
 * does not strip the number or the voice allowance while the provider retries.
 */
export const liveSubscriptionStates = ["active", "trialing", "past_due"] as const;

/** A billable plan on a live subscription: the gate for paid prompts. Numbers follow the plan's own count. */
export function isPaidSubscription(plan: string | null | undefined, state: string | null | undefined): boolean {
  return ["starter", "pro", "enterprise"].includes(plan ?? "") && (liveSubscriptionStates as readonly string[]).includes(state ?? "");
}

/**
 * Whether the account's subscription is the one a prepaid pack replaced,
 * which LobbyStack treats as ended while the provider confirms its end. False
 * for every business that never switched to a pack.
 */
export function isReplacedSubscription(account: { subscriptionId: string | null; replacedSubscriptionId?: string | null } | null | undefined): boolean {
  return Boolean(account?.replacedSubscriptionId) && account?.replacedSubscriptionId === account?.subscriptionId;
}

/** A yearly subscription, as the providers' events and read-backs name its interval. */
export function isYearlyBillingInterval(interval: string | null | undefined): boolean {
  return interval === "annual" || interval === "year";
}

const planTierRank: Record<HostedCheckoutPlanSlug, number> = { starter: 1, pro: 2 };

/**
 * What moving a paying business between Starter and Pro is: an upgrade to a
 * dearer tier, or to annual billing on the same tier; a downgrade the other
 * way; or none when the plan and interval stay the same.
 */
export function planChangeDirection(
  from: { plan: HostedCheckoutPlanSlug; interval: BillingInterval },
  to: { plan: HostedCheckoutPlanSlug; interval: BillingInterval },
): "upgrade" | "downgrade" | "none" {
  const tier = planTierRank[to.plan] - planTierRank[from.plan];
  if (tier !== 0) return tier > 0 ? "upgrade" : "downgrade";
  if (from.interval === to.interval) return "none";
  return to.interval === "annual" ? "upgrade" : "downgrade";
}

/**
 * Why the billing provider didn't move a paying business to the plan it
 * picked, or make the customer a new checkout is for, in each provider's
 * words. The worker stores its provider's sentence as the checkout request's
 * error, which API callers read; the dashboard turns it back into the code to
 * say it in the viewer's language. Polar's read word for word as they did
 * before other providers, so the requests stored then still match. The two
 * billing email ones ask for a billing email, which a new checkout request
 * carries: only Polar, which keeps one customer per email, refuses that way.
 */
export const planChangeRefusalSentences = {
  polar: {
    payment_failed: "Polar couldn't charge the saved payment method for the new plan. Update it in the billing portal, then try again.",
    subscription_ending: "The subscription is set to end, so its plan can't change. Resume it in the billing portal first.",
    change_pending: "Polar is still applying an earlier change to this subscription. Try again in a minute.",
    subscription_unavailable: "Polar can't change this subscription right now. Check it in the billing portal.",
    product_unavailable: "Polar refused the new plan's product. Run pnpm billing verify to check that the plan is linked to a live recurring product.",
    token_scope: "Polar refused the worker's token. Give the worker's POLAR_ACCESS_TOKEN the subscriptions:write scope.",
    billing_email_taken: "Polar already has a customer with this email for another business. Start the checkout again with a billing email for this business.",
    billing_email_invalid: "Polar didn't accept the billing email. Start the checkout again with another one.",
  },
  stripe: {
    payment_failed: "Stripe couldn't charge the saved payment method for the new plan. Update it in the billing portal, then try again.",
    subscription_ending: "The subscription is set to end, so its plan can't change. Resume the plan in Settings > Plan first.",
    change_pending: "Stripe is still applying an earlier change to this subscription. Try again in a minute.",
    subscription_unavailable: "Stripe can't change this subscription right now. Check it in the billing portal.",
    product_unavailable: "Stripe refused the new plan's price. Run pnpm billing verify to check that the plan is linked to a live recurring price.",
    token_scope: "Stripe refused the worker's key. Give the worker's STRIPE_API_KEY write access to subscriptions.",
    billing_email_taken: "Stripe already has a customer with this email for another business. Start the checkout again with a billing email for this business.",
    billing_email_invalid: "Stripe didn't accept the billing email. Start the checkout again with another one.",
  },
} as const satisfies Record<BillingProvider, Record<string, string>>;
export type PlanChangeRefusal = keyof typeof planChangeRefusalSentences.polar;
/** Polar's sentences: what a Polar deployment stores. */
export const planChangeRefusals = planChangeRefusalSentences.polar;

/** The sentence the worker stores for a refusal, in its provider's words. */
export function planChangeRefusalSentence(provider: BillingProvider, refusal: PlanChangeRefusal): string {
  return planChangeRefusalSentences[provider][refusal];
}

/** The refusal a checkout request's error states in any provider's words, or null for any other error. */
export function planChangeRefusalOf(error: string | null | undefined): PlanChangeRefusal | null {
  for (const sentences of Object.values(planChangeRefusalSentences)) {
    const code = (Object.keys(sentences) as PlanChangeRefusal[]).find((key) => sentences[key] === error);
    if (code) return code;
  }
  return null;
}

export const billingTransactionKinds = ["order", "refund"] as const;
export type BillingTransactionKind = (typeof billingTransactionKinds)[number];

export const billingErrorCodes = {
  voiceLimitReached: "voice_limit_reached",
  alertSmsLimitReached: "alert_sms_limit_reached",
  outboundCallAttemptLimitReached: "outbound_call_attempt_limit_reached",
  aiSmsNotEnabled: "ai_sms_not_enabled",
  /** The receptionist's replies to texts used up their allowance (migration 0187). */
  aiSmsLimitReached: "ai_sms_limit_reached",
  dedicatedNumberRequiresPaidPlan: "dedicated_number_requires_paid_plan",
  chatAiLimitReached: "chat_ai_limit_reached",
  /** The receptionist started as many website chats today as one day allows (AUDIT-004). */
  chatDailyLimitReached: "chat_daily_limit_reached",
} as const;

export type BillingErrorCode =
  (typeof billingErrorCodes)[keyof typeof billingErrorCodes];

// The billing providers a deployment can bill through (ADR 0010), and their environments.
export const billingProviders = ["polar", "stripe"] as const;
export type BillingProvider = (typeof billingProviders)[number];

/**
 * What Settings > Plan and the API ask of a live subscription where the
 * provider lets the app do it (Stripe): end it at the renewal, undo that, or
 * drop a change waiting for the renewal. Polar does these in its billing portal.
 */
export const billingSubscriptionActions = ["cancel", "resume", "keep"] as const;
export type BillingSubscriptionAction = (typeof billingSubscriptionActions)[number];

/** Whether plans are cancelled, resumed and kept in the app on this provider, as the adapter's can.inAppCancel says. */
export const inAppPlanActions = (provider: BillingProvider): boolean => provider === "stripe";
export const billingProviderEnvs = ["sandbox", "live"] as const;
export type BillingProviderEnv = (typeof billingProviderEnvs)[number];
/** How screens, messages and the CLI name each provider. */
export const billingProviderNames: Record<BillingProvider, string> = { polar: "Polar", stripe: "Stripe" };

/** The deployment's billing provider, as BILLING_PROVIDER names it: Polar when it's unset. The services check the value when they start. */
export function billingProviderOf(env: Record<string, string | undefined>): BillingProvider {
  return env.BILLING_PROVIDER?.trim().toLowerCase() === "stripe" ? "stripe" : "polar";
}

/** The two Polar servers: sandbox for test payments, production for real ones. Each has its own organizations, ids and tokens. */
export const polarBaseUrls = { sandbox: "https://sandbox-api.polar.sh", production: "https://api.polar.sh" } as const;
export type PolarEnv = keyof typeof polarBaseUrls;

/**
 * The Polar API version every call asks for and the webhook's payloads use.
 * Without one, Polar answers in its current version, which moves when it
 * releases another; a version it no longer serves gets 404 for every call.
 * Change it on purpose, after reading Polar's changelog: pnpm billing apply
 * then moves the webhook to it.
 */
export const POLAR_API_VERSION = "2026-10";

/**
 * The Stripe API version every call asks for, the one the stripe package was
 * released with; pnpm billing makes the webhook endpoint with it too, so
 * event objects match the SDK's types. Change it with the package, on purpose.
 */
export const STRIPE_API_VERSION = "2026-10-28.endive";

/** A Stripe secret or restricted key's mode: sandbox for a test key (sk_test_, rk_test_), live for a live one, and null for anything else. */
export function stripeKeyMode(key: string): BillingProviderEnv | null {
  const match = /^(?:sk|rk)_(test|live)_[A-Za-z0-9]/.exec(key.trim());
  if (!match) return null;
  return match[1] === "test" ? "sandbox" : "live";
}

/**
 * The events LobbyStack's Stripe webhook endpoint subscribes to: pnpm billing
 * makes the endpoint with them, and the webhook route takes no others but the
 * prepaid packs' below.
 */
export const STRIPE_WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.expired",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "customer.subscription.pending_update_applied",
  "customer.subscription.pending_update_expired",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.finalized",
  // A declined upgrade's invoice is voided, and an operator can void or forgive one.
  "invoice.voided",
  "invoice.marked_uncollectible",
  "charge.refunded",
  "charge.dispute.created",
] as const;

/**
 * The events only prepaid packs need. pnpm billing adds them to the endpoint
 * for a billing.json with packs, so a file without packs keeps the endpoint it
 * had before packs, and the webhook route takes them as well.
 */
export const STRIPE_PACK_WEBHOOK_EVENTS = [
  // A prepaid pack paid by a method that settles later, such as a bank debit.
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  // A prepaid pack a dispute froze comes back when the dispute is won.
  "charge.dispute.closed",
] as const;

/** The thin events Stripe sends when it can't use a meter event, to a destination of their own. */
export const STRIPE_METER_ERROR_EVENTS = ["v1.billing.meter.error_report_triggered", "v1.billing.meter.no_meter_found"] as const;

/**
 * The event names of Stripe's three overage meters, by usage kind. Each meter
 * sums the dollars of overage its events carry, and a meter's event name
 * never changes.
 */
export const stripeOverageMeterEvents = { voice: "ls_overage_voice", alert_sms: "ls_overage_sms", transfer: "ls_overage_transfers" } as const;

/** The server a POLAR_API_BASE_URL names: sandbox for sandbox-api.polar.sh, else production, as an unset one means api.polar.sh. */
export function polarEnvForBaseUrl(baseUrl: string | null | undefined): PolarEnv {
  if (!baseUrl) return "production";
  try {
    return new URL(baseUrl).hostname === "sandbox-api.polar.sh" ? "sandbox" : "production";
  } catch {
    return "production";
  }
}

export const billingMeterEventNames = {
  voiceMinutes: "billing.voice_minutes",
  alertSmsSegments: "billing.alert_sms_segments",
  outboundCallAttempts: "billing.outbound_call_attempts",
  aiSmsSegments: "billing.ai_sms_segments",
  chatAiTokens: "billing.chat_ai_tokens",
} as const;

/**
 * The plans this code ships with, for a brand without a billing.json, such as
 * LobbyStack. They are only the seed: such a deployment shows and enforces
 * them until its first billing.json apply, while one whose brand has a file
 * uses the file's plans as its build carries them (brandBillingPlans), and
 * after the apply the billing catalog's rows decide prices, allowances, limits
 * and numbers. The app reads them only through builtInBillingPlanList and
 * builtInBillingPlanLimits, which billingPlans.ts falls back to; the landing
 * site's plan facts (product-capabilities.ts) and the number claims' fallback
 * in app.business_included_numbers (migration 0112) repeat them, whatever the
 * brand.
 */
export const billingPlanCatalog = {
  self_host: {
    hostedBilling: false,
    monthlyChargeCents: 0,
    annualChargeCents: null,
    knowledgeStorageBytes: null,
    voiceSecondsIncluded: null,
    alertSmsSegmentsIncluded: null,
    outboundCallAttemptsIncluded: null,
    chatAiTokensIncluded: null,
    aiSmsSegmentsIncluded: null,
    includedBusinessNumbers: null,
    includedReceptionists: null,
    overagesBillable: false,
    voiceOverageRatePerMinuteCents: null,
    alertSmsOverageRatePerSegmentCents: null,
    outboundCallAttemptOverageRateCents: null,
    aiSmsOverageRatePerSegmentCents: null,
  },
  free_cloud: {
    hostedBilling: true,
    monthlyChargeCents: 0,
    annualChargeCents: null,
    knowledgeStorageBytes: 1 * 1024 * 1024,
    voiceSecondsIncluded: 1_800,
    alertSmsSegmentsIncluded: 10,
    outboundCallAttemptsIncluded: 2,
    chatAiTokensIncluded: 5,
    aiSmsSegmentsIncluded: 0,
    includedBusinessNumbers: 0,
    includedReceptionists: 1,
    overagesBillable: false,
    voiceOverageRatePerMinuteCents: null,
    alertSmsOverageRatePerSegmentCents: null,
    outboundCallAttemptOverageRateCents: null,
    aiSmsOverageRatePerSegmentCents: null,
  },
  starter: {
    hostedBilling: true,
    monthlyChargeCents: 3_000,
    annualChargeCents: 28_800,
    knowledgeStorageBytes: 5 * 1024 * 1024,
    voiceSecondsIncluded: 9_000,
    alertSmsSegmentsIncluded: 50,
    outboundCallAttemptsIncluded: 20,
    chatAiTokensIncluded: 50,
    aiSmsSegmentsIncluded: 150,
    includedBusinessNumbers: 1,
    includedReceptionists: 1,
    overagesBillable: true,
    voiceOverageRatePerMinuteCents: 20,
    alertSmsOverageRatePerSegmentCents: 2,
    outboundCallAttemptOverageRateCents: 2,
    aiSmsOverageRatePerSegmentCents: 5,
  },
  pro: {
    hostedBilling: true,
    monthlyChargeCents: 10_000,
    annualChargeCents: 96_000,
    knowledgeStorageBytes: 20 * 1024 * 1024,
    voiceSecondsIncluded: 30_000,
    alertSmsSegmentsIncluded: 200,
    outboundCallAttemptsIncluded: 100,
    chatAiTokensIncluded: 200,
    aiSmsSegmentsIncluded: 500,
    includedBusinessNumbers: 1,
    includedReceptionists: 5,
    overagesBillable: true,
    voiceOverageRatePerMinuteCents: 18,
    alertSmsOverageRatePerSegmentCents: 2,
    outboundCallAttemptOverageRateCents: 2,
    aiSmsOverageRatePerSegmentCents: 5,
  },
  enterprise: {
    hostedBilling: true,
    monthlyChargeCents: null,
    annualChargeCents: null,
    knowledgeStorageBytes: null,
    voiceSecondsIncluded: null,
    alertSmsSegmentsIncluded: null,
    outboundCallAttemptsIncluded: null,
    chatAiTokensIncluded: null,
    aiSmsSegmentsIncluded: null,
    includedBusinessNumbers: null,
    includedReceptionists: null,
    overagesBillable: true,
    voiceOverageRatePerMinuteCents: null,
    alertSmsOverageRatePerSegmentCents: null,
    outboundCallAttemptOverageRateCents: null,
    aiSmsOverageRatePerSegmentCents: null,
  },
  // Only a fallback: a business on a pack gets the limits copied onto its live
  // packs, and every allowance is the packs' balance for their whole length,
  // never a monthly one, so none has a monthly number here. Nothing past an
  // allowance is billed: it stops, as on Free. Starter's limits, with 20 MB of
  // knowledge, as both brands' packs give.
  prepaid: {
    hostedBilling: true,
    monthlyChargeCents: null,
    annualChargeCents: null,
    knowledgeStorageBytes: 20 * 1024 * 1024,
    voiceSecondsIncluded: null,
    alertSmsSegmentsIncluded: null,
    outboundCallAttemptsIncluded: null,
    chatAiTokensIncluded: null,
    aiSmsSegmentsIncluded: null,
    includedBusinessNumbers: 1,
    includedReceptionists: 1,
    overagesBillable: false,
    voiceOverageRatePerMinuteCents: null,
    alertSmsOverageRatePerSegmentCents: null,
    outboundCallAttemptOverageRateCents: null,
    aiSmsOverageRatePerSegmentCents: null,
  },
} as const satisfies Record<BillingPlanSlug, BillingPlanLimits & { hostedBilling: boolean; monthlyChargeCents: number | null; annualChargeCents: number | null }>;

/** What a plan includes each month and what usage past that costs: the terms usage limits enforce. Null means no limit. */
export type BillingPlanLimits = {
  knowledgeStorageBytes: number | null;
  voiceSecondsIncluded: number | null;
  alertSmsSegmentsIncluded: number | null;
  outboundCallAttemptsIncluded: number | null;
  chatAiTokensIncluded: number | null;
  /**
   * Segments of AI replies to texts a month (docs/features/sms.md). 0 means
   * none, as on Free, which has no number to text from; null means no limit.
   * A pack gives its own for its whole length instead.
   */
  aiSmsSegmentsIncluded: number | null;
  includedBusinessNumbers: number | null;
  /**
   * Receptionists a business may have active at once. Null means the
   * deployment's cap, MAX_RECEPTIONISTS_PER_BUSINESS (receptionistAllowance),
   * as custom plans and self-hosting have.
   */
  includedReceptionists: number | null;
  /** Usage past the allowance is billed rather than blocked. */
  overagesBillable: boolean;
  voiceOverageRatePerMinuteCents: number | null;
  alertSmsOverageRatePerSegmentCents: number | null;
  outboundCallAttemptOverageRateCents: number | null;
  /** Cents for each AI reply segment past the allowance, where the billing provider bills them; else replies stop there. */
  aiSmsOverageRatePerSegmentCents: number | null;
};

export type BillingPlanLimitTable = Record<BillingPlanSlug, BillingPlanLimits>;

const limitsOf = (plan: BillingPlanLimits): BillingPlanLimits => ({
  knowledgeStorageBytes: plan.knowledgeStorageBytes,
  voiceSecondsIncluded: plan.voiceSecondsIncluded,
  alertSmsSegmentsIncluded: plan.alertSmsSegmentsIncluded,
  outboundCallAttemptsIncluded: plan.outboundCallAttemptsIncluded,
  chatAiTokensIncluded: plan.chatAiTokensIncluded,
  aiSmsSegmentsIncluded: plan.aiSmsSegmentsIncluded,
  includedBusinessNumbers: plan.includedBusinessNumbers,
  includedReceptionists: plan.includedReceptionists,
  overagesBillable: plan.overagesBillable,
  voiceOverageRatePerMinuteCents: plan.voiceOverageRatePerMinuteCents,
  alertSmsOverageRatePerSegmentCents: plan.alertSmsOverageRatePerSegmentCents,
  outboundCallAttemptOverageRateCents: plan.outboundCallAttemptOverageRateCents,
  aiSmsOverageRatePerSegmentCents: plan.aiSmsOverageRatePerSegmentCents,
});

/** The limits this code ships with, which a deployment whose brand has no billing.json enforces until its first catalog apply. */
export const builtInBillingPlanLimits = Object.fromEntries(billingPlanSlugs.map((slug) => [slug, limitsOf(billingPlanCatalog[slug])])) as BillingPlanLimitTable;

/** One price of a plan as the screens show it. */
export type BillingPlanPrice = {
  interval: BillingInterval;
  /** Three lowercase letters, such as cad. */
  currency: string;
  /** The price for one period. */
  amountCents: number;
  /** What it comes to a month (perMonthCents): amountCents, or for annual a twelfth of it rounded to a whole unit. */
  monthlyAmountCents: number;
  /** A Polar product sells it here, so a plan button can start a checkout or a plan change. */
  checkoutAvailable: boolean;
};

/** A standard plan as the screens show it: what it includes, what usage past that costs, and its prices. Null means custom. */
export type BillingPlanOffer = {
  slug: CloudBillingPlanSlug;
  /** Priced by hand, with no fixed allowances. */
  custom: boolean;
  /** Usage past the allowance is billed rather than blocked. */
  overagesBillable: boolean;
  included: {
    voiceSeconds: number | null;
    alertSmsSegments: number | null;
    outboundCallAttempts: number | null;
    chatAiUnits: number | null;
    /** Segments of AI replies to texts. */
    aiSmsSegments: number | null;
    knowledgeStorageBytes: number | null;
    businessNumbers: number | null;
    /** Receptionists active at once; null means the deployment's cap. */
    receptionists: number | null;
  };
  /** Cents for each unit past the allowance. */
  overageRates: {
    voiceMinuteCents: number | null;
    alertSmsSegmentCents: number | null;
    outboundCallAttemptCents: number | null;
    aiSmsSegmentCents: number | null;
  };
  sortOrder: number;
  /** None for a plan Polar doesn't sell, such as Free. */
  prices: BillingPlanPrice[];
};

/** What a plan's limits include each month, as the plan screens list it. Null means no limit. */
export function billingPlanIncluded(limits: BillingPlanLimits): BillingPlanOffer["included"] {
  return {
    voiceSeconds: limits.voiceSecondsIncluded,
    alertSmsSegments: limits.alertSmsSegmentsIncluded,
    outboundCallAttempts: limits.outboundCallAttemptsIncluded,
    chatAiUnits: limits.chatAiTokensIncluded,
    aiSmsSegments: limits.aiSmsSegmentsIncluded,
    knowledgeStorageBytes: limits.knowledgeStorageBytes,
    businessNumbers: limits.includedBusinessNumbers,
    receptionists: limits.includedReceptionists,
  };
}

/**
 * The standard plans a deployment shows: from its billing catalog once a
 * billing.json is applied (catalog), else the ones its build carries
 * (built_in): its brand's billing.json, or for a brand without one, the
 * built-in plans in US dollars.
 */
export type BillingPlanList = {
  currency: string;
  source: "catalog" | "built_in";
  plans: BillingPlanOffer[];
};

/** The plans this code ships with, which a deployment whose brand has no billing.json shows until its first catalog apply. */
export function builtInBillingPlanList(checkoutAvailable: (plan: HostedCheckoutPlanSlug, interval: BillingInterval) => boolean = () => false): BillingPlanList {
  const currency = "usd";
  return {
    currency,
    source: "built_in",
    plans: cloudBillingPlanSlugs.map((slug, index) => {
      const plan = billingPlanCatalog[slug];
      const prices: BillingPlanPrice[] = [];
      if (slug === "starter" || slug === "pro") {
        const starterOrPro = billingPlanCatalog[slug];
        prices.push({ interval: "monthly", currency, amountCents: starterOrPro.monthlyChargeCents, monthlyAmountCents: starterOrPro.monthlyChargeCents, checkoutAvailable: checkoutAvailable(slug, "monthly") });
        prices.push({ interval: "annual", currency, amountCents: starterOrPro.annualChargeCents, monthlyAmountCents: perMonthCents("annual", starterOrPro.annualChargeCents), checkoutAvailable: checkoutAvailable(slug, "annual") });
      }
      return {
        slug,
        custom: slug === "enterprise",
        overagesBillable: plan.overagesBillable,
        included: billingPlanIncluded(plan),
        overageRates: {
          voiceMinuteCents: plan.voiceOverageRatePerMinuteCents,
          alertSmsSegmentCents: plan.alertSmsOverageRatePerSegmentCents,
          outboundCallAttemptCents: plan.outboundCallAttemptOverageRateCents,
          aiSmsSegmentCents: plan.aiSmsOverageRatePerSegmentCents,
        },
        sortOrder: index * 10,
        prices,
      };
    }),
  };
}

/** A plan's price for an interval, if it has one. */
export function billingPlanPrice(plan: Pick<BillingPlanOffer, "prices"> | undefined, interval: BillingInterval): BillingPlanPrice | undefined {
  return plan?.prices.find((price) => price.interval === interval);
}

/**
 * What a price comes to a month: a monthly price as it is, an annual one over
 * twelve months rounded to the nearest whole unit of its currency, so CA$370
 * a year is CA$31 a month and CA$870 is CA$73. billing_prices.per_month
 * computes the same (migration 0119). It is only shown: Polar charges the
 * annual price itself.
 */
export function perMonthCents(interval: BillingInterval, cents: number): number {
  return interval === "annual" ? Math.round(cents / 1200) * 100 : cents;
}

/**
 * The months of monthly payments a year of annual billing leaves free, as
 * every plan with both prices gets at least: 2 where a year costs ten months.
 * Null when that isn't a whole number of months, at least one, so the plan
 * screens say the saving as a percent instead.
 */
export function annualFreeMonths(list: Pick<BillingPlanList, "plans">): number | null {
  const months = list.plans.flatMap((plan) => {
    const monthly = billingPlanPrice(plan, "monthly")?.amountCents ?? 0;
    const annual = billingPlanPrice(plan, "annual");
    return annual && monthly > 0 ? [(monthly * 12 - annual.amountCents) / monthly] : [];
  });
  const least = months.length ? Math.min(...months) : 0;
  return least >= 1 && Number.isInteger(least) ? least : null;
}

/**
 * The whole percent annual billing saves over twelve monthly payments, as
 * every plan with both prices saves at least: null when none has both or
 * annual saves nothing.
 */
export function annualSavingPercent(list: Pick<BillingPlanList, "plans">): number | null {
  const savings = list.plans.flatMap((plan) => {
    const monthly = billingPlanPrice(plan, "monthly");
    const annual = billingPlanPrice(plan, "annual");
    const year = (monthly?.amountCents ?? 0) * 12;
    // Whole cents keep the percent exact: 1 - 0.8 in floating point floors to 19.
    return annual && year > 0 ? [Math.floor(((year - annual.amountCents) * 100) / year)] : [];
  });
  const least = savings.length ? Math.min(...savings) : 0;
  return least > 0 ? least : null;
}

/** The longest a prepaid pack may last, in days: about three years (billing_pack_plans.days). */
export const MAX_PACK_DAYS = 1_095;

/**
 * A prepaid pack's state: active while it has time left, expired at its end
 * date, replaced when a subscription started, refunded when the provider
 * refunded all of it, and frozen while a dispute holds its payment.
 */
export const billingPackStatuses = ["active", "expired", "replaced", "refunded", "frozen"] as const;
export type BillingPackStatus = (typeof billingPackStatuses)[number];

/** Whether a stored status is one of a pack's. */
export function isBillingPackStatus(value: string | null | undefined): value is BillingPackStatus {
  return (billingPackStatuses as readonly (string | null | undefined)[]).includes(value);
}

/**
 * The error of a pack checkout that a plan's start closed, since a pack paid
 * after the plan started would end at once. The API answers it as the
 * checkout's error, which the CLI tells apart from a provider's failure.
 */
export const PACK_CHECKOUT_CLOSED_FOR_PLAN = "A plan started for this business, so this pack's checkout closed.";

/** What a pack gives a business for its whole length, as its minutes are, and its limits while it lasts. */
export type BillingPackIncluded = {
  alertSmsSegments: number;
  outboundCallAttempts: number;
  chatAiUnits: number;
  knowledgeStorageBytes: number;
  businessNumbers: number;
  receptionists: number;
};

/** A prepaid pack on sale, as the screens and the API show it. */
export type BillingPackOffer = {
  code: string;
  /** Display names by language: en, fr, es and sr. */
  names: Record<string, string>;
  /** Voice seconds the pack holds for its whole length. */
  voiceSeconds: number;
  /** How long it lasts from the payment, in days; null when it never ends. */
  days: number | null;
  included: BillingPackIncluded;
  currency: string;
  amountCents: number;
  /** The provider sells it here, so a button can start its checkout. */
  checkoutAvailable: boolean;
  sortOrder: number;
};

/** A pack a business bought, as Settings > Plan and the API show it. */
export type BillingPackHolding = {
  id: string;
  code: string;
  names: Record<string, string> | null;
  status: BillingPackStatus;
  /** The seconds it holds after refunds. */
  secondsTotal: number;
  secondsUsed: number;
  secondsLeft: number;
  days: number | null;
  /** ISO 8601. */
  paidAt: string;
  endsAt: string | null;
  endedAt: string | null;
  currency: string;
  amountCents: number;
  refundedCents: number;
};

/**
 * What a pack holds of one allowance after refunds: a partial refund takes its
 * share of every allowance off the pack, rounded down, and a full one all of it.
 */
export function packCapacity(total: number, pack: { amountCents: number; refundedCents: number }): number {
  if (pack.refundedCents <= 0) return total;
  if (pack.amountCents <= 0 || pack.refundedCents >= pack.amountCents) return 0;
  return Math.floor((total * (pack.amountCents - pack.refundedCents)) / pack.amountCents);
}

/** The voice seconds a pack holds after refunds (packCapacity). */
export function packCapacitySeconds(pack: { secondsTotal: number; amountCents: number; refundedCents: number }): number {
  return packCapacity(pack.secondsTotal, pack);
}

/** When a pack paid for at paidAt ends: its days counted as 24-hour days, so no month length or clock change moves it; null when it never ends. */
export function packEndsAt(paidAt: Date, days: number | null): Date | null {
  return days === null ? null : new Date(paidAt.getTime() + days * 86_400_000);
}

export const contentRetentionCategories = [
  "messages",
  "transcripts",
  "recordings",
  "follow_ups",
  // Debug traces of AI turns (ADR 0009), kept only for businesses that turn them on.
  "ai_traces",
] as const;
export type ContentRetentionCategory = (typeof contentRetentionCategories)[number];

export type ContentRetentionOverrides = Partial<
  Record<ContentRetentionCategory, number | undefined>
>;

/** Free content is a hard maximum: an override can never extend it past 30 days. */
export const FREE_CONTENT_RETENTION_MAX_DAYS = 30;

export const contentRetentionDaysByPlan = {
  self_host: { messages: 365, transcripts: 90, recordings: 90, follow_ups: 365, ai_traces: 30 },
  free_cloud: { messages: 30, transcripts: 30, recordings: 30, follow_ups: 30, ai_traces: 30 },
  starter: { messages: 365, transcripts: 90, recordings: 90, follow_ups: 365, ai_traces: 30 },
  pro: { messages: 365, transcripts: 90, recordings: 90, follow_ups: 365, ai_traces: 30 },
  enterprise: { messages: 365, transcripts: 90, recordings: 90, follow_ups: 365, ai_traces: 30 },
  // A business on a prepaid pack keeps its content as a paying plan does.
  prepaid: { messages: 365, transcripts: 90, recordings: 90, follow_ups: 365, ai_traces: 30 },
} as const satisfies Record<
  BillingPlanSlug,
  Record<ContentRetentionCategory, number>
>;

export function contentRetentionDaysForPlan(
  plan: BillingPlanSlug,
  category: ContentRetentionCategory,
  overrides?: ContentRetentionOverrides | null,
): number {
  const base = contentRetentionDaysByPlan[plan][category];
  if (plan === "free_cloud") {
    return Math.min(base, FREE_CONTENT_RETENTION_MAX_DAYS);
  }
  return overrides?.[category] ?? base;
}

export type PolarMeteredUsagePayload = {
  eventName:
    (typeof billingMeterEventNames)[keyof typeof billingMeterEventNames];
  quantity: number;
};

export function getPolarMeteredUsagePayload(
  usageKind: BillingUsageKind,
  quantity: number,
): PolarMeteredUsagePayload {
  switch (usageKind) {
    case "voice_seconds":
      return {
        eventName: billingMeterEventNames.voiceMinutes,
        quantity: quantity / 60,
      };
    case "alert_sms_segments":
      return {
        eventName: billingMeterEventNames.alertSmsSegments,
        quantity,
      };
    case "outbound_call_attempts":
      return {
        eventName: billingMeterEventNames.outboundCallAttempts,
        quantity,
      };
    case "ai_sms_segments":
      return {
        eventName: billingMeterEventNames.aiSmsSegments,
        quantity,
      };
    case "chat_ai_tokens":
      return {
        eventName: billingMeterEventNames.chatAiTokens,
        quantity,
      };
  }
}

export type BillingUsageSnapshot = {
  periodKey: string;
  resetAt: string;
  knowledgeStorageBytesUsed: number;
  knowledgeStorageBytesIncluded: number | null;
  voiceSecondsUsed: number;
  alertSmsSegmentsUsed: number;
  outboundCallAttemptsUsed: number;
  aiSmsSegmentsUsed: number;
  chatAiTokensUsed: number;
  voiceSecondsIncluded: number | null;
  alertSmsSegmentsIncluded: number | null;
  outboundCallAttemptsIncluded: number | null;
  chatAiTokensIncluded: number | null;
  voiceSecondsRemaining: number | null;
  alertSmsSegmentsRemaining: number | null;
  outboundCallAttemptsRemaining: number | null;
  voiceBlocked: boolean;
  alertSmsBlocked: boolean;
  outboundCallAttemptsBlocked: boolean;
  chatAiBlocked: boolean;
  knowledgeStorageBlocked: boolean;
};

export type BillingTransactionSummary = {
  kind: BillingTransactionKind;
  sourceId: string;
  status: string;
  amountCents: number;
  currency: string;
  description: string | null;
  occurredAt: string;
  invoiceUrl: string | null;
};

export type BillingStatus = {
  plan: BillingPlanSlug;
  billingKey: string;
  subscriptionState: string;
  billingInterval: BillingInterval | null;
  activeAddons: Array<BillingAddonSlug>;
  aiSmsEnabled: boolean;
  aiSmsReady: boolean;
  overagesBillable: boolean;
  overageSpendingCapCents: number | null;
  overageSpendCents: number;
  overageSpendCentsComplete: boolean;
  overageSpendingCapReached: boolean;
  monthlyChargeCents: number | null;
  billingPeriodChargeCents: number | null;
  billingContactEmail: string | null;
  billingContactName: string | null;
  includedBusinessNumbers: number | null;
  phoneNumberReclaimScheduledAt: number | null;
  hasBillingManagementAccess: boolean;
  hasCustomerPortalAccess: boolean;
  hasCheckoutAccess: boolean;
  availableCheckoutPlans: Array<HostedCheckoutPlanSlug>;
  availableCheckoutIntervals: HostedCheckoutPlanIntervals;
  canPurchaseAiSmsAddon: boolean;
  usage: BillingUsageSnapshot;
  recentTransactions: Array<BillingTransactionSummary>;
};

// Voice usage exemptions. Restored from the pre-PostgreSQL billing rules, which the
// plan comparison and the public pricing pages still advertise.
export const MIN_BILLABLE_VOICE_DURATION_SECONDS = 10;

export const nonBillableCallDispositions = ["spam_ended"] as const;
export type NonBillableCallDisposition = (typeof nonBillableCallDispositions)[number];

export function isNonBillableCallDisposition(disposition: string | null | undefined): boolean {
  return typeof disposition === "string" && (nonBillableCallDispositions as readonly string[]).includes(disposition);
}

/**
 * Voice seconds a call adds to usage: wrong numbers, instant hang-ups, and spam cost the caller nothing.
 *
 * Providers report whole seconds and round up, so a 9.2 second call arrives as 10. `measuredSeconds`
 * carries the unrounded elapsed time from the call record and decides the exemption when it is shorter.
 */
export function billableVoiceSeconds(durationSeconds: number, disposition?: string | null, measuredSeconds?: number): number {
  const normalizedDurationSeconds = Math.max(0, durationSeconds);
  if (isNonBillableCallDisposition(disposition)) return 0;
  const shortestObservedSeconds = measuredSeconds === undefined ? normalizedDurationSeconds : Math.min(normalizedDurationSeconds, Math.max(0, measuredSeconds));
  return shortestObservedSeconds < MIN_BILLABLE_VOICE_DURATION_SECONDS ? 0 : normalizedDurationSeconds;
}
