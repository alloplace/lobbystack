import { describe, expect, it } from "vitest";
import { billingErrorCodes, builtInBillingPlanLimits } from "@lobbystack/shared";

import { billsPastAllowance, emptyUsage, includedQuantity, limitReachedCode, overageSpendFor, rateCents, syncsUsage, topUpPays } from "./usageTerms";

// The terms each usage kind counts under. The ledger's use of them, against
// PostgreSQL, is in usageTextReplies.integration.test.ts and the billing tests.

const { free_cloud: free, starter, pro, enterprise } = builtInBillingPlanLimits;

describe("the receptionist's replies to texts", () => {
  it("count against an allowance of their own, apart from the alert texts", () => {
    expect(includedQuantity(starter, "ai_sms_segments")).toBe(150);
    expect(includedQuantity(pro, "ai_sms_segments")).toBe(500);
    expect(includedQuantity(free, "ai_sms_segments")).toBe(0);
    expect(includedQuantity(enterprise, "ai_sms_segments")).toBeNull();
    expect(includedQuantity(starter, "alert_sms_segments")).toBe(50);
    expect(emptyUsage.ai_sms_segments).toBe(0);
  });

  it("stop at their allowance even where overage is billed, so they never spend against the cap", () => {
    expect(billsPastAllowance(starter, "ai_sms_segments")).toBe(false);
    expect(rateCents(starter, "ai_sms_segments")).toBe(0);
    expect(overageSpendFor(starter, "ai_sms_segments", 1_000)).toBe(0);
    expect(limitReachedCode("ai_sms_segments")).toBe(billingErrorCodes.aiSmsLimitReached);
  });

  it("never draw on a top-up, which gives none", () => {
    expect(topUpPays(free, "ai_sms_segments")).toBe(false);
    expect(topUpPays(starter, "ai_sms_segments")).toBe(false);
  });

  it("never go to the billing provider, which has no meter for them", () => {
    expect(syncsUsage("starter", "ai_sms_segments")).toBe(false);
    expect(syncsUsage("pro", "ai_sms_segments")).toBe(false);
  });
});

describe("the other usage kinds' terms", () => {
  it("bill past the allowance where the plan bills overage, at each kind's rate", () => {
    expect(billsPastAllowance(starter, "alert_sms_segments")).toBe(true);
    expect(billsPastAllowance(free, "voice_seconds")).toBe(false);
    expect(overageSpendFor(starter, "alert_sms_segments", 52)).toBe(4);
    expect(overageSpendFor(starter, "voice_seconds", 9_060)).toBeCloseTo(20);
    expect(overageSpendFor(free, "voice_seconds", 1_000_000)).toBe(0);
    expect(overageSpendFor(enterprise, "voice_seconds", 1_000_000)).toBe(0);
  });

  it("never count website chats as spend", () => {
    expect(rateCents(starter, "chat_ai_tokens")).toBe(0);
    expect(overageSpendFor(starter, "chat_ai_tokens", 10_000)).toBe(0);
  });

  it("let a top-up pay past an allowance that stops or costs money, never past a free or unlimited one", () => {
    expect(topUpPays(free, "voice_seconds")).toBe(true);
    expect(topUpPays(starter, "alert_sms_segments")).toBe(true);
    expect(topUpPays(starter, "chat_ai_tokens")).toBe(false);
    expect(topUpPays(enterprise, "voice_seconds")).toBe(false);
  });

  it("go to the billing provider only from Starter and Pro", () => {
    expect(syncsUsage("starter", "alert_sms_segments")).toBe(true);
    expect(syncsUsage("pro", "voice_seconds")).toBe(true);
    expect(syncsUsage("free_cloud", "voice_seconds")).toBe(false);
    expect(syncsUsage("prepaid", "outbound_call_attempts")).toBe(false);
    expect(syncsUsage(null, "voice_seconds")).toBe(false);
  });

  it("refuse each kind with its own code", () => {
    expect(limitReachedCode("voice_seconds")).toBe(billingErrorCodes.voiceLimitReached);
    expect(limitReachedCode("alert_sms_segments")).toBe(billingErrorCodes.alertSmsLimitReached);
    expect(limitReachedCode("outbound_call_attempts")).toBe(billingErrorCodes.outboundCallAttemptLimitReached);
    expect(limitReachedCode("chat_ai_tokens")).toBe(billingErrorCodes.chatAiLimitReached);
  });
});
