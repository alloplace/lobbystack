import { describe, expect, it } from "vitest";

import {
  annualFreeMonths,
  annualSavingPercent,
  billableVoiceSeconds,
  billingPlanCatalog,
  billingPlanPrice,
  builtInBillingPlanLimits,
  builtInBillingPlanList,
  billingMeterEventNames,
  billingUsageKinds,
  contentRetentionCategories,
  contentRetentionDaysForPlan,
  getPolarMeteredUsagePayload,
  planChangeDirection,
  billingProviderOf,
  planChangeRefusalOf,
  planChangeRefusalSentence,
  planChangeRefusalSentences,
  planChangeRefusals,
  perMonthCents,
  meterEventTime,
  priceUsage,
  cloudBillingPlanSlugs,
  isBillingPlanSlug,
  packCapacitySeconds,
  packEndsAt,
} from "./billing";

describe("usage as money (the Stripe plan's step 16)", () => {
  it("prices each kind to four decimals of a cent: a call by the minute, a text segment or transfer each", () => {
    expect(priceUsage("voice_seconds", 90, 20)).toBe(30);
    expect(priceUsage("voice_seconds", 7, 18)).toBe(2.1);
    expect(priceUsage("voice_seconds", 1, 13)).toBe(0.2167);
    expect(priceUsage("alert_sms_segments", 3, 4)).toBe(12);
    expect(priceUsage("outbound_call_attempts", -1, 25)).toBe(-25);
  });

  it("dates usage by its own time while its month's invoice can take it, else by now", () => {
    const occurred = new Date("2026-11-30T23:00:00Z");
    // The month ends 12-01 00:00; with an hour's grace the invoice takes usage sent before 00:30.
    expect(meterEventTime(occurred, new Date("2026-12-01T00:29:00Z"), 1)).toEqual(occurred);
    expect(meterEventTime(occurred, new Date("2026-12-01T00:31:00Z"), 1)).toEqual(new Date("2026-12-01T00:31:00Z"));
    // Three days' grace keeps it on November's invoice longer.
    expect(meterEventTime(occurred, new Date("2026-12-03T23:00:00Z"), 72)).toEqual(occurred);
    expect(meterEventTime(new Date("2026-11-08T10:00:00Z"), new Date("2026-11-08T10:05:00Z"), 1)).toEqual(new Date("2026-11-08T10:00:00Z"));
  });

  it("dates usage by the plan period's renewal instead of the month's end when overage bills on the plan subscription", () => {
    const period = { start: new Date("2026-11-08T11:00:00Z"), end: new Date("2026-12-08T11:00:00Z") };
    // Usage just before the renewal at 11:00 belongs to the period it ended, whose invoice takes it until 11:30 with an hour's grace.
    const late = new Date("2026-11-08T10:50:00Z");
    expect(meterEventTime(late, new Date("2026-11-08T11:29:00Z"), 1, period)).toEqual(late);
    expect(meterEventTime(late, new Date("2026-11-08T11:31:00Z"), 1, period)).toEqual(new Date("2026-11-08T11:31:00Z"));
    // The month's end means nothing then.
    const monthEnd = new Date("2026-11-30T23:00:00Z");
    expect(meterEventTime(monthEnd, new Date("2026-12-01T00:31:00Z"), 1, period)).toEqual(monthEnd);
    // Usage past the period's end, before the renewal is recorded, keeps its time on the next period.
    const next = new Date("2026-12-08T11:10:00Z");
    expect(meterEventTime(next, new Date("2026-12-08T11:45:00Z"), 1, period)).toEqual(next);
  });

  it("dates usage from before the period the renewal ended by now, since its invoice is final", () => {
    // The period before this one ran from 10-08 11:00; the one before that was invoiced on 10-08.
    const period = { start: new Date("2026-11-08T11:00:00Z"), end: new Date("2026-12-08T11:00:00Z") };
    const justRenewed = new Date("2026-11-08T11:10:00Z");
    // Within Stripe's 35 days and the renewal's grace, but from two periods back.
    expect(meterEventTime(new Date("2026-10-06T12:00:00Z"), justRenewed, 1, period)).toEqual(justRenewed);
    // Usage surely in the period the renewal ended keeps its time.
    const previous = new Date("2026-10-20T12:00:00Z");
    expect(meterEventTime(previous, justRenewed, 1, period)).toEqual(previous);
    // Its first days could be the period before's when that one is shorter, so they go out with now, a period late.
    expect(meterEventTime(new Date("2026-10-10T12:00:00Z"), justRenewed, 1, period)).toEqual(justRenewed);
  });
});

describe("knowledge storage limits", () => {
  it("seed each plan's limit until a catalog apply", () => {
    expect(builtInBillingPlanLimits.self_host.knowledgeStorageBytes).toBeNull();
    expect(builtInBillingPlanLimits.free_cloud.knowledgeStorageBytes).toBe(1 * 1024 * 1024);
    expect(builtInBillingPlanLimits.starter.knowledgeStorageBytes).toBe(5 * 1024 * 1024);
    expect(builtInBillingPlanLimits.pro.knowledgeStorageBytes).toBe(20 * 1024 * 1024);
    expect(builtInBillingPlanLimits.enterprise.knowledgeStorageBytes).toBeNull();
  });
});

describe("AI text reply allowances", () => {
  it("seed each plan's AI reply segments and their overage until a catalog apply", () => {
    const ai = (slug: keyof typeof builtInBillingPlanLimits) => [builtInBillingPlanLimits[slug].aiSmsSegmentsIncluded, builtInBillingPlanLimits[slug].aiSmsOverageRatePerSegmentCents];
    // Free has no number of its own, so it gets none; a pack gives its own; custom plans and self-hosting have no limit.
    expect(ai("free_cloud")).toEqual([0, null]);
    expect(ai("starter")).toEqual([150, 5]);
    expect(ai("pro")).toEqual([500, 5]);
    expect(ai("enterprise")).toEqual([null, null]);
    expect(ai("self_host")).toEqual([null, null]);
    expect(ai("prepaid")).toEqual([null, null]);
  });
});

describe("content retention by plan", () => {
  it("keeps free content at 30 days across every category", () => {
    for (const category of contentRetentionCategories) {
      expect(contentRetentionDaysForPlan("free_cloud", category)).toBe(30);
    }
  });

  it("uses the longer paid and self-host defaults", () => {
    expect(contentRetentionDaysForPlan("starter", "messages")).toBe(365);
    expect(contentRetentionDaysForPlan("starter", "transcripts")).toBe(90);
    expect(contentRetentionDaysForPlan("starter", "recordings")).toBe(90);
    expect(contentRetentionDaysForPlan("starter", "follow_ups")).toBe(365);
    expect(contentRetentionDaysForPlan("starter", "ai_traces")).toBe(30);
    expect(contentRetentionDaysForPlan("pro", "messages")).toBe(365);
    expect(contentRetentionDaysForPlan("enterprise", "transcripts")).toBe(90);
    expect(contentRetentionDaysForPlan("self_host", "messages")).toBe(365);
    expect(contentRetentionDaysForPlan("self_host", "recordings")).toBe(90);
  });

  it("never raises free content above the 30 day hard cap", () => {
    expect(contentRetentionDaysForPlan("free_cloud", "messages", { messages: 999 })).toBe(30);
    expect(contentRetentionDaysForPlan("free_cloud", "recordings", { recordings: 5 })).toBe(30);
    expect(contentRetentionDaysForPlan("free_cloud", "follow_ups", { messages: 365, follow_ups: 365 })).toBe(30);
  });

  it("applies paid overrides per category and keeps paid defaults for absent categories", () => {
    expect(contentRetentionDaysForPlan("starter", "messages", { messages: 10 })).toBe(10);
    expect(contentRetentionDaysForPlan("starter", "transcripts", { messages: 10 })).toBe(90);
    expect(contentRetentionDaysForPlan("self_host", "recordings", { recordings: 45 })).toBe(45);
  });
});

describe("website chat AI sessions", () => {
  it("declares chat_ai_tokens as a billing usage kind", () => {
    expect(billingUsageKinds).toContain("chat_ai_tokens");
    expect(billingMeterEventNames.chatAiTokens).toBe("billing.chat_ai_tokens");
    expect(getPolarMeteredUsagePayload("chat_ai_tokens", 3)).toEqual({ eventName: "billing.chat_ai_tokens", quantity: 3 });
  });

  it("configures chat session allowances per plan", () => {
    expect(billingPlanCatalog.free_cloud.chatAiTokensIncluded).toBe(5);
    expect(billingPlanCatalog.starter.chatAiTokensIncluded).toBe(50);
    expect(billingPlanCatalog.pro.chatAiTokensIncluded).toBe(200);
    expect(billingPlanCatalog.self_host.chatAiTokensIncluded).toBeNull();
    expect(billingPlanCatalog.enterprise.chatAiTokensIncluded).toBeNull();
  });
});

describe("hosted plan pricing", () => {
  it("configures the free cloud plan with 30 included minutes", () => {
    expect(billingPlanCatalog.free_cloud.voiceSecondsIncluded).toBe(1_800);
    expect(billingPlanCatalog.free_cloud.overagesBillable).toBe(false);
  });

  it("configures starter pricing and usage", () => {
    expect(billingPlanCatalog.starter.voiceSecondsIncluded).toBe(9_000);
    expect(billingPlanCatalog.starter.voiceOverageRatePerMinuteCents).toBe(20);
    expect(billingPlanCatalog.starter.monthlyChargeCents).toBe(3_000);
    expect(billingPlanCatalog.starter.annualChargeCents).toBe(28_800);
  });

  it("configures pro pricing and usage", () => {
    expect(billingPlanCatalog.pro.voiceSecondsIncluded).toBe(30_000);
    expect(billingPlanCatalog.pro.voiceOverageRatePerMinuteCents).toBe(18);
    expect(billingPlanCatalog.pro.monthlyChargeCents).toBe(10_000);
    expect(billingPlanCatalog.pro.annualChargeCents).toBe(96_000);
  });
});

describe("billableVoiceSeconds", () => {
  it("bills calls of 10 seconds or longer in full", () => {
    expect(billableVoiceSeconds(10)).toBe(10);
    expect(billableVoiceSeconds(184.5)).toBe(184.5);
  });

  it("exempts wrong numbers and instant hang-ups under 10 seconds", () => {
    expect(billableVoiceSeconds(9.99)).toBe(0);
    expect(billableVoiceSeconds(0)).toBe(0);
  });

  it("exempts a call that ran under 10 seconds even when the provider bills a minimum", () => {
    expect(billableVoiceSeconds(15, "caller_finished", 0.8)).toBe(0);
    expect(billableVoiceSeconds(15, "caller_finished", 12)).toBe(15);
  });

  it("exempts calls the receptionist ended as spam", () => {
    expect(billableVoiceSeconds(240, "spam_ended")).toBe(0);
  });

  it("bills other dispositions normally", () => {
    expect(billableVoiceSeconds(240, "caller_finished")).toBe(240);
    expect(billableVoiceSeconds(240, "abuse_ended")).toBe(240);
    expect(billableVoiceSeconds(240, null)).toBe(240);
  });

  it("treats negative durations as zero", () => {
    expect(billableVoiceSeconds(-30)).toBe(0);
  });
});

describe("billableVoiceSeconds with provider rounding", () => {
  it("exempts a 9.2 second call the provider reported as 10 seconds", () => {
    expect(billableVoiceSeconds(10, null, 9.2)).toBe(0);
  });

  it("bills a call both sources agree ran past the cutoff", () => {
    expect(billableVoiceSeconds(11, null, 10.4)).toBe(11);
  });

  it("keeps the provider duration when it is the longer measure", () => {
    expect(billableVoiceSeconds(65, null, 64.2)).toBe(65);
  });

  it("still exempts spam regardless of the measured time", () => {
    expect(billableVoiceSeconds(300, "spam_ended", 299.5)).toBe(0);
  });
});

describe("plan changes", () => {
  it("counts a dearer tier, or annual billing on the same tier, as an upgrade", () => {
    expect(planChangeDirection({ plan: "starter", interval: "annual" }, { plan: "pro", interval: "monthly" })).toBe("upgrade");
    expect(planChangeDirection({ plan: "starter", interval: "monthly" }, { plan: "starter", interval: "annual" })).toBe("upgrade");
    expect(planChangeDirection({ plan: "pro", interval: "monthly" }, { plan: "starter", interval: "annual" })).toBe("downgrade");
    expect(planChangeDirection({ plan: "pro", interval: "annual" }, { plan: "pro", interval: "monthly" })).toBe("downgrade");
    expect(planChangeDirection({ plan: "pro", interval: "annual" }, { plan: "pro", interval: "annual" })).toBe("none");
  });

  it("reads a refusal back from the sentence the worker stored, and nothing else", () => {
    expect(planChangeRefusalOf(planChangeRefusals.payment_failed)).toBe("payment_failed");
    expect(planChangeRefusalOf("Polar checkout creation failed.")).toBeNull();
    expect(planChangeRefusalOf(null)).toBeNull();
  });

  it("reads back each provider's sentences, and one a Polar deployment stored before other providers", () => {
    for (const provider of ["polar", "stripe"] as const) {
      for (const refusal of Object.keys(planChangeRefusals) as Array<keyof typeof planChangeRefusals>) expect(planChangeRefusalOf(planChangeRefusalSentence(provider, refusal))).toBe(refusal);
    }
    expect(planChangeRefusalOf("Polar couldn't charge the saved payment method for the new plan. Update it in the billing portal, then try again.")).toBe("payment_failed");
    // Polar's read as before; Stripe's never name Polar, and send a resumed plan to Settings > Plan.
    expect(planChangeRefusalSentences.polar).toBe(planChangeRefusals);
    expect(Object.values(planChangeRefusalSentences.stripe).some((sentence) => sentence.includes("Polar"))).toBe(false);
    expect(planChangeRefusalSentence("stripe", "subscription_ending")).toContain("Settings > Plan");
    expect(planChangeRefusalSentence("stripe", "token_scope")).toContain("STRIPE_API_KEY");
  });

  it("reads the deployment's billing provider, Polar when BILLING_PROVIDER is unset", () => {
    expect(billingProviderOf({})).toBe("polar");
    expect(billingProviderOf({ BILLING_PROVIDER: " Stripe " })).toBe("stripe");
    expect(billingProviderOf({ BILLING_PROVIDER: "polar" })).toBe("polar");
  });
});

describe("built-in plan list", () => {
  it("lists the four cloud plans in US dollars with this build's numbers, Free and Enterprise unpriced", () => {
    const list = builtInBillingPlanList((plan, interval) => plan === "pro" && interval === "annual");
    expect(list).toMatchObject({ currency: "usd", source: "built_in" });
    expect(list.plans.map((plan) => [plan.slug, plan.custom, plan.prices.length])).toEqual([["free_cloud", false, 0], ["starter", false, 2], ["pro", false, 2], ["enterprise", true, 0]]);
    const starter = list.plans[1]!;
    expect(starter.included).toEqual({ voiceSeconds: 9_000, alertSmsSegments: 50, outboundCallAttempts: 20, chatAiUnits: 50, aiSmsSegments: 150, knowledgeStorageBytes: 5 * 1024 * 1024, businessNumbers: 1, receptionists: 1 });
    expect(starter.overageRates).toEqual({ voiceMinuteCents: 20, alertSmsSegmentCents: 2, outboundCallAttemptCents: 2, aiSmsSegmentCents: 5 });
    expect(list.plans[0]!.included.aiSmsSegments).toBe(0);
    expect(billingPlanPrice(starter, "annual")).toEqual({ interval: "annual", currency: "usd", amountCents: 28_800, monthlyAmountCents: 2_400, checkoutAvailable: false });
    expect(billingPlanPrice(list.plans[2], "annual")?.checkoutAvailable).toBe(true);
    expect(list.plans[3]!.included.voiceSeconds).toBeNull();
    expect(list.plans.map((plan) => plan.sortOrder)).toEqual([0, 10, 20, 30]);
  });

  it("spreads an annual price over twelve months in whole units of its currency", () => {
    expect(perMonthCents("annual", 37_000)).toBe(3_100);
    expect(perMonthCents("annual", 87_000)).toBe(7_300);
    expect(perMonthCents("annual", 28_800)).toBe(2_400);
    expect(perMonthCents("annual", 36_588)).toBe(3_000);
    expect(perMonthCents("monthly", 3_750)).toBe(3_750);
    expect(billingPlanPrice(builtInBillingPlanList().plans[2], "annual")?.monthlyAmountCents).toBe(8_000);
  });

  it("finds the whole months free every plan with both prices gets from paying yearly", () => {
    const price = (interval: "monthly" | "annual", amountCents: number) => ({ interval, currency: "cad", amountCents, monthlyAmountCents: amountCents, checkoutAvailable: true });
    expect(annualFreeMonths({ plans: [{ prices: [price("monthly", 3700), price("annual", 37_000)] }, { prices: [price("monthly", 8700), price("annual", 87_000)] }] as never })).toBe(2);
    expect(annualFreeMonths({ plans: [{ prices: [price("monthly", 3000), price("annual", 33_000)] }, { prices: [price("monthly", 10_000), price("annual", 100_000)] }] as never })).toBe(1);
    // The built-in plans save 20%, 2.4 months, which the screens say as a percent.
    expect(annualFreeMonths(builtInBillingPlanList())).toBeNull();
    expect(annualFreeMonths({ plans: [{ prices: [price("monthly", 3000), price("annual", 34_500)] }] as never })).toBeNull();
    expect(annualFreeMonths({ plans: [{ prices: [price("monthly", 3000)] }] as never })).toBeNull();
  });

  it("finds the saving every plan with both prices gets from paying yearly", () => {
    expect(annualSavingPercent(builtInBillingPlanList())).toBe(20);
    const price = (interval: "monthly" | "annual", amountCents: number) => ({ interval, currency: "cad", amountCents, monthlyAmountCents: amountCents, checkoutAvailable: true });
    expect(annualSavingPercent({ plans: [{ prices: [price("monthly", 3000), price("annual", 30_000)] }, { prices: [price("monthly", 10_000), price("annual", 96_000)] }] as never })).toBe(16);
    expect(annualSavingPercent({ plans: [{ prices: [price("monthly", 3000), price("annual", 36_000)] }] as never })).toBeNull();
    expect(annualSavingPercent({ plans: [{ prices: [price("monthly", 3000)] }] as never })).toBeNull();
  });
});

describe("prepaid packs", () => {
  it("takes a partial refund's share of the seconds off a pack, and all of them for a full one", () => {
    expect(packCapacitySeconds({ secondsTotal: 30_000, amountCents: 9900, refundedCents: 0 })).toBe(30_000);
    expect(packCapacitySeconds({ secondsTotal: 30_000, amountCents: 9900, refundedCents: 4950 })).toBe(15_000);
    expect(packCapacitySeconds({ secondsTotal: 30_000, amountCents: 9900, refundedCents: 1 })).toBe(29_996);
    expect(packCapacitySeconds({ secondsTotal: 30_000, amountCents: 9900, refundedCents: 9900 })).toBe(0);
    expect(packCapacitySeconds({ secondsTotal: 30_000, amountCents: 9900, refundedCents: 12_000 })).toBe(0);
  });

  it("ends a pack its days of 24 hours after the payment, whatever the month or the clock change", () => {
    expect(packEndsAt(new Date("2026-11-09T06:00:00Z"), 180)?.toISOString()).toBe("2027-05-08T06:00:00.000Z");
    expect(packEndsAt(new Date("2027-01-31T23:30:00Z"), 1)?.toISOString()).toBe("2027-02-01T23:30:00.000Z");
    expect(packEndsAt(new Date("2026-11-09T06:00:00Z"), null)).toBeNull();
  });

  it("is a plan in force but never one on sale", () => {
    expect(isBillingPlanSlug("prepaid")).toBe(true);
    expect((cloudBillingPlanSlugs as readonly string[]).includes("prepaid")).toBe(false);
    expect(builtInBillingPlanLimits.prepaid).toMatchObject({ voiceSecondsIncluded: null, overagesBillable: false, includedBusinessNumbers: 1, includedReceptionists: 1, knowledgeStorageBytes: 20 * 1024 * 1024 });
    expect(contentRetentionDaysForPlan("prepaid", "transcripts")).toBe(contentRetentionDaysForPlan("starter", "transcripts"));
  });
});
