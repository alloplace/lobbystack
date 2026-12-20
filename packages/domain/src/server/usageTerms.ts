import { billingErrorCodes, type BillingPlanLimits, type BillingUsageKind } from "@lobbystack/shared";

import { isTopUpUsageKind } from "./billingTopUps";

// What each usage kind counts against under a plan's limits, for the usage
// ledger (usage.ts): the allowance, the refusal past it, its overage rate,
// whether usage past it is billed, whether a top-up pays for it, and whether
// its rows go to the billing provider. The receptionist's replies to texts
// (ai_sms_segments, migration 0187) stop at their allowance on every plan,
// no top-up pays for them and no billing provider has them yet: part 4b of
// docs/roadmap/sms-ai-replies.md bills them past it.

/** What a month counts of each usage kind. */
export type UsageCounts = Record<BillingUsageKind, number>;

export const emptyUsage: Readonly<UsageCounts> = {
  voice_seconds: 0,
  alert_sms_segments: 0,
  outbound_call_attempts: 0,
  ai_sms_segments: 0,
  chat_ai_tokens: 0,
};

/** What the plan includes of a kind a month; null for no limit. */
export function includedQuantity(config: BillingPlanLimits, kind: BillingUsageKind): number | null {
  switch (kind) {
    case "voice_seconds": return config.voiceSecondsIncluded;
    case "alert_sms_segments": return config.alertSmsSegmentsIncluded;
    case "chat_ai_tokens": return config.chatAiTokensIncluded;
    case "ai_sms_segments": return config.aiSmsSegmentsIncluded;
    case "outbound_call_attempts": return config.outboundCallAttemptsIncluded;
  }
}

/** The refusal a use of a kind gets once nothing is left of it. */
export function limitReachedCode(kind: BillingUsageKind): string {
  switch (kind) {
    case "voice_seconds": return billingErrorCodes.voiceLimitReached;
    case "alert_sms_segments": return billingErrorCodes.alertSmsLimitReached;
    case "chat_ai_tokens": return billingErrorCodes.chatAiLimitReached;
    case "ai_sms_segments": return billingErrorCodes.aiSmsLimitReached;
    case "outbound_call_attempts": return billingErrorCodes.outboundCallAttemptLimitReached;
  }
}

/** Whether a use of a kind past the plan's allowance is billed rather than refused: on a plan that bills overage, for every kind the billing provider bills. */
export function billsPastAllowance(config: BillingPlanLimits, kind: BillingUsageKind): boolean {
  return config.overagesBillable && kind !== "ai_sms_segments";
}

/** What one unit of a kind costs past the allowance, in cents: a second of a call by its minute's rate. */
export function rateCents(config: BillingPlanLimits, kind: BillingUsageKind): number {
  switch (kind) {
    case "voice_seconds": return (config.voiceOverageRatePerMinuteCents ?? 0) / 60;
    case "alert_sms_segments": return config.alertSmsOverageRatePerSegmentCents ?? 0;
    // Polar never bills website chats, so they never use the overage cap; nothing bills replies to texts past their allowance yet.
    case "chat_ai_tokens":
    case "ai_sms_segments": return 0;
    case "outbound_call_attempts": return config.outboundCallAttemptOverageRateCents ?? 0;
  }
}

/** What a month's `quantity` of a kind costs past the allowance, in cents. */
export function overageSpendFor(config: BillingPlanLimits, kind: BillingUsageKind, quantity: number): number {
  const included = includedQuantity(config, kind);
  if (!billsPastAllowance(config, kind) || included === null) return 0;
  return Math.max(0, quantity - included) * rateCents(config, kind);
}

/**
 * Whether a use of `kind` past the plan's allowance draws on top-ups under
 * these limits: past an allowance that stops there, as Free's does, or whose
 * overage costs money. Past one whose overage costs nothing, as a paid plan's
 * website chats, a top-up would pay for what is free, and an unlimited
 * allowance never runs out. No top-up gives replies to texts.
 */
export function topUpPays(config: BillingPlanLimits, kind: BillingUsageKind): boolean {
  if (!isTopUpUsageKind(kind) || includedQuantity(config, kind) === null) return false;
  return !billsPastAllowance(config, kind) || rateCents(config, kind) > 0;
}

/**
 * Whether a usage row recorded under `plan` goes to the billing provider:
 * Starter's and Pro's, which bill overage, but never a reply to a text's,
 * which no provider meters yet.
 */
export function syncsUsage(plan: string | null, kind: string): boolean {
  return (plan === "starter" || plan === "pro") && kind !== "ai_sms_segments";
}
