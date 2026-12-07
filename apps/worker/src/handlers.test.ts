import { randomUUID } from "node:crypto";

import { UnrecoverableError } from "bullmq";
import { afterEach, describe, expect, it } from "vitest";
import { vi } from "vitest";

import type { JobEnvelope } from "@lobbystack/contracts";
import { claimAppointmentChangeOtp, claimNotificationDelivery, countPublishableOutboxMessages, deleteCallRecording, deleteCallRecordingForRetention, deleteSentProductEventsBefore, expireProspectDemos, generateAffiliatePayoutRun, loadAppointmentChangeOtpTarget, loadPendingProductEvents, markAppointmentChangeOtpSent, markNotificationSent, loadLiveCallForPricing, recordCallProviderPricing, recordProductEvent, recordSmsProviderPricing, resolveNotificationDelivery, runPrivacyRetentionSweep, transitionProcessingNotification } from "@lobbystack/domain";
import { claimOperatorNotificationDelivery, loadCallTranscriptEmail, loadOperatorNotificationDelivery, markOperatorNotificationFailed, markOperatorNotificationSent, markOperatorNotificationSkipped, notificationLeaseEndsAt, operatorNotificationLeaseEndsAt, queueDailyOperatorSummaries, releaseOperatorNotificationDelivery } from "@lobbystack/domain";
import { cancelRetiredPhoneVerificationSend, queueOnboardingFollowupEmail } from "@lobbystack/domain";
import { correctAlertSmsUsage, enqueueBillingUsageSync, issueOperatorPhoneVerificationCode, markOperatorPhoneVerificationCodeSent, releaseOperatorPhoneVerificationCodeSend, reserveAlertSmsUsage } from "@lobbystack/domain";
import { claimNumberProvisioning, completeNumberProvisioning, failNumberProvisioning, numberProvisioningLeaseEndsAt } from "@lobbystack/domain";
import { PROVIDER_PRICE_RECHECKS, recheckProviderPrice } from "@lobbystack/domain";
import { enforceReceptionistAllowance } from "@lobbystack/domain";

// A test that names the deployment gives it the AlloPlace brand file. The
// others show LobbyStack, as BRAND_PRESET=lobbystack picks it.
const brand = vi.hoisted(() => ({ appBaseUrl: null as string | null }));
vi.mock("@lobbystack/shared", async (importOriginal) => {
  const shared = await importOriginal<typeof import("@lobbystack/shared")>();
  return { ...shared, currentBrand: () => shared.resolveBrand(brand.appBaseUrl ? { appBaseUrl: brand.appBaseUrl } : { preset: "lobbystack" }) };
});

vi.mock("@lobbystack/domain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lobbystack/domain")>();
  return {
    ...actual,
    claimAppointmentChangeOtp: vi.fn(),
    claimBillingCheckoutRequest: vi.fn(),
    // No other change holds the subscription unless a test says so.
    claimBillingSubscription: vi.fn(async () => ({ claimId: "subscription-claim" })),
    releaseBillingSubscription: vi.fn(),
    claimBillingUsageSync: vi.fn(),
    confirmBillingUsageSync: vi.fn(),
    expireProspectDemos: vi.fn(),
    enforceReceptionistAllowance: vi.fn(),
    generateAffiliatePayoutRun: vi.fn(),
    runDailyBillingVerify: vi.fn(),
    sweepBillingWork: vi.fn(),
    releaseBillingCheckoutRequest: vi.fn(),
    loadPromoEndWork: vi.fn(),
    loadPlanEndForPackWork: vi.fn(),
    recordPromoEnd: vi.fn(),
    expireBusinessPacks: vi.fn(),
    loadAppointmentChangeOtpTarget: vi.fn(),
    loadBillingCheckoutRequest: vi.fn(),
    loadBillingUsageEvent: vi.fn(),
    loadPendingProductEvents: vi.fn(),
    loadPlanChangeProration: vi.fn(),
    // No catalog rows: checkout sells through the product variables each test sets.
    readPolarProductLinks: vi.fn(async () => actual.polarProductLinks({ plans: [], prices: [] }, process.env)),
    markBillingPlanChanged: vi.fn(),
    markBillingCheckoutCreated: vi.fn(),
    markBillingCheckoutFailed: vi.fn(),
    claimPackCheckout: vi.fn(),
    loadPackCheckoutRequest: vi.fn(),
    markPackCheckoutReady: vi.fn(),
    markPackCheckoutFailed: vi.fn(),
    releasePackCheckout: vi.fn(),
    markAppointmentChangeOtpSent: vi.fn(),
    claimNotificationDelivery: vi.fn(),
    claimOperatorNotificationDelivery: vi.fn(),
    notificationLeaseEndsAt: vi.fn(),
    operatorNotificationLeaseEndsAt: vi.fn(),
    cancelRetiredPhoneVerificationSend: vi.fn(),
    issueOperatorPhoneVerificationCode: vi.fn(),
    markOperatorPhoneVerificationCodeSent: vi.fn(),
    releaseOperatorPhoneVerificationCodeSend: vi.fn(),
    reserveAlertSmsUsage: vi.fn(),
    correctAlertSmsUsage: vi.fn(),
    enqueueBillingUsageSync: vi.fn(),
    queueOnboardingFollowupEmail: vi.fn(),
    claimNumberProvisioning: vi.fn(),
    numberProvisioningLeaseEndsAt: vi.fn(),
    countPublishableOutboxMessages: vi.fn(),
    deleteCallRecording: vi.fn(),
    deleteCallRecordingForRetention: vi.fn(),
    deleteSentProductEventsBefore: vi.fn(),
    loadOperatorNotificationDelivery: vi.fn(),
    loadCallTranscriptEmail: vi.fn(),
    markOperatorNotificationSent: vi.fn(),
    markOperatorNotificationSkipped: vi.fn(),
    markOperatorNotificationFailed: vi.fn(),
    queueDailyOperatorSummaries: vi.fn(),
    completeNumberProvisioning: vi.fn(),
    failNumberProvisioning: vi.fn(),
    releaseOperatorNotificationDelivery: vi.fn(),
    markNotificationSent: vi.fn(),
    recordCallProviderPricing: vi.fn(),
    recheckProviderPrice: vi.fn(),
    loadLiveCallForPricing: vi.fn(),
    recordProductEvent: vi.fn(),
    recordSmsProviderPricing: vi.fn(),
    reconcileBillingProviderEvent: vi.fn(),
    transitionProcessingNotification: vi.fn(),
    resolveNotificationDelivery: vi.fn(),
    runPrivacyRetentionSweep: vi.fn(),
  };
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  brand.appBaseUrl = null;
});

import { handleJob, type WorkerDependencies } from "./handlers";

function notificationJob(payload: Record<string, unknown>): JobEnvelope {
  return {
    jobId: randomUUID(),
    type: "notification.dispatch",
    queue: "default",
    businessId: randomUUID(),
    payload,
    trace: {},
    idempotencyKey: `test:${randomUUID()}`,
    scheduled: false,
  };
}

function pricingJob(type: "sms.syncPrice" | "call.syncPrice", payload: Record<string, unknown>): JobEnvelope {
  return {
    jobId: randomUUID(),
    type,
    queue: "critical",
    businessId: randomUUID(),
    payload,
    trace: {},
    idempotencyKey: `test:${randomUUID()}`,
    scheduled: false,
  };
}

describe("worker handlers", () => {
  it.each(["verify_email", "password_reset", "existing_account"])("fails %s delivery when SMTP is missing", async template => {
    await expect(handleJob({ jobId: randomUUID(), businessId: null, type: "email.send", queue: "default", payload: { template }, trace: {}, idempotencyKey: randomUUID(), scheduled: false }, { domain: { db: undefined as never } })).rejects.toThrow("SMTP configuration");
  });
  it("skips the onboarding follow-up when no founder sender is configured", async () => {
    const businessId = randomUUID();
    const job = { jobId: randomUUID(), type: "onboarding.sendFollowup" as const, queue: "default" as const, businessId, payload: { completedAt: new Date().toISOString() }, trace: {}, idempotencyKey: `onboarding-followup:${businessId}`, scheduled: false };
    await expect(handleJob(job, { domain: { db: undefined as never }, email: { sendTemplate: vi.fn() } })).resolves.toEqual({ status: "skipped" });
    expect(queueOnboardingFollowupEmail).not.toHaveBeenCalled();
  });
  it("queues the onboarding follow-up through the domain with the configured sender", async () => {
    const businessId = randomUUID(); const domain = { db: undefined as never };
    const completedAt = "2026-09-24T10:00:00.000Z";
    const sender = { from: "Raphael from LobbyStack <raphael@lobbystack.com>", name: "Raphael" };
    vi.mocked(queueOnboardingFollowupEmail).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const job = { jobId: randomUUID(), type: "onboarding.sendFollowup" as const, queue: "default" as const, businessId, payload: { completedAt }, trace: {}, idempotencyKey: `onboarding-followup:${businessId}`, scheduled: false };
    await expect(handleJob(job, { domain, email: { sendTemplate: vi.fn() }, onboardingFollowupSender: sender })).resolves.toEqual({ status: "completed", entityId: businessId });
    expect(queueOnboardingFollowupEmail).toHaveBeenCalledWith(domain, { businessId, completedAt: new Date(completedAt), sender });
    await expect(handleJob(job, { domain, email: { sendTemplate: vi.fn() }, onboardingFollowupSender: sender })).resolves.toEqual({ status: "skipped", entityId: businessId });
    await expect(handleJob({ ...job, payload: {} }, { domain, email: { sendTemplate: vi.fn() }, onboardingFollowupSender: sender })).rejects.toThrow("Invalid onboarding follow-up payload.");
  });
  it("sends onboarding follow-up email from the founder sender", async () => {
    const sendTemplate = vi.fn().mockResolvedValue({ messageId: "provider-id" });
    const payload = { template: "onboarding_followup", to: "owner@example.test", from: "Raphael <raphael@lobbystack.com>", subject: "How'd you like LobbyStack?", variables: { businessName: "Acme" } };
    await handleJob({ jobId: randomUUID(), businessId: randomUUID(), type: "email.send", queue: "default", payload, trace: {}, idempotencyKey: "onboarding-followup:x:email", scheduled: false }, { domain: { db: undefined as never }, email: { sendTemplate } });
    expect(sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ template: "onboarding_followup", to: "owner@example.test", from: "Raphael <raphael@lobbystack.com>", appName: "LobbyStack" }));
  });
  it("names the deployment in emails and gives invitations their own subject", async () => {
    brand.appBaseUrl = "https://demo.alloplace.com";
    const sendTemplate = vi.fn().mockResolvedValue({ messageId: "provider-id" });
    const invitation = { invitationId: randomUUID(), email: "agent@example.test", token: "token", template: "invitation", url: "https://app.example.test/invite/token" };
    await handleJob({ jobId: randomUUID(), businessId: randomUUID(), type: "email.send", queue: "default", payload: invitation, trace: {}, idempotencyKey: "invitation:x:send", scheduled: false }, { domain: { db: undefined as never }, email: { sendTemplate } });
    expect(sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ template: "invitation", to: "agent@example.test", subject: "You're invited to join AlloPlace", appName: "AlloPlace" }));
    // An invitation that names its business says so, in the inviter's language.
    const named = { ...invitation, variables: { url: invitation.url, businessName: "Maple Dental", role: "viewer", transfersOwnership: "false", locale: "fr" } };
    await handleJob({ jobId: randomUUID(), businessId: randomUUID(), type: "email.send", queue: "default", payload: named, trace: {}, idempotencyKey: "invitation:y:send", scheduled: false }, { domain: { db: undefined as never }, email: { sendTemplate } });
    expect(sendTemplate).toHaveBeenLastCalledWith(expect.objectContaining({ template: "invitation", subject: "Invitation à rejoindre Maple Dental sur AlloPlace", variables: named.variables }));
    await handleJob({ jobId: randomUUID(), businessId: randomUUID(), type: "email.send", queue: "default", payload: { template: "operator_alert", to: "owner@example.test", message: "Hi" }, trace: {}, idempotencyKey: "alert:x", scheduled: false }, { domain: { db: undefined as never }, email: { sendTemplate } });
    expect(sendTemplate).toHaveBeenLastCalledWith(expect.objectContaining({ subject: "AlloPlace notification", appName: "AlloPlace" }));
  });
  it("sends a pack reminder as its own email, with its subject in the owner's language", async () => {
    const sendTemplate = vi.fn().mockResolvedValue({ messageId: "provider-id" });
    const variables = { locale: "fr", businessName: "Maple Dental", packName: "500 minutes, 180 jours", reminder: "ends_7", minutesLeft: "120", date: "2026-12-01T03:30:00.000Z", timeZone: "America/Toronto", url: "https://app.example.test/settings/plan" };
    await handleJob({ jobId: randomUUID(), businessId: randomUUID(), type: "email.send", queue: "default", payload: { template: "pack_reminder", to: "owner@example.test", variables }, trace: {}, idempotencyKey: "billing-pack:p:ends_7:u", scheduled: false }, { domain: { db: undefined as never }, email: { sendTemplate } });
    expect(sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ template: "pack_reminder", to: "owner@example.test", subject: "Votre pack de minutes (500 minutes, 180 jours) se termine le 30 novembre 2026", variables }));
  });
  it("drains a retired phone verification send without contacting the provider", async () => {
    const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: undefined as never };
    const verifyPhone = vi.fn();
    const result = await handleJob({ jobId: randomUUID(), type: "phoneVerification.send", queue: "critical", businessId, payload: { attemptId }, trace: {}, idempotencyKey: `phone:${attemptId}`, scheduled: false }, { domain, twilio: { sendSms: vi.fn(), verifyPhone } });
    expect(result).toEqual({ status: "skipped", entityId: attemptId });
    expect(cancelRetiredPhoneVerificationSend).toHaveBeenCalledWith(domain, { businessId, attemptId });
    expect(verifyPhone).not.toHaveBeenCalled();
  });

  describe("operator phone verification codes", () => {
    const codeJob = (businessId: string, attemptId: string, locale?: string): JobEnvelope => ({ jobId: randomUUID(), type: "phoneVerification.sendCode", queue: "critical", businessId, payload: { attemptId, ...(locale ? { locale } : {}) }, trace: {}, idempotencyKey: `phone-code:${attemptId}`, scheduled: false });

    it("texts the code from the restricted alert sender and marks it sent", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: undefined as never };
      brand.appBaseUrl = "https://demo.alloplace.com";
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue({ to: "+14165550123", from: "+14165550100", code: "482913" });
      const alertSms = vi.fn().mockResolvedValue({ providerMessageId: "SMalert" }); const mainSms = vi.fn();
      const result = await handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms: mainSms }, twilioAlerts: { from: "+14165550100", sendSms: alertSms } });
      expect(result).toEqual({ status: "completed", entityId: attemptId });
      expect(issueOperatorPhoneVerificationCode).toHaveBeenCalledWith(domain, { businessId, attemptId });
      expect(alertSms).toHaveBeenCalledWith({ to: "+14165550123", from: "+14165550100", body: "AlloPlace verification code: 482913. It expires in 10 minutes." });
      expect(mainSms).not.toHaveBeenCalled();
      expect(markOperatorPhoneVerificationCodeSent).toHaveBeenCalledWith(domain, { businessId, attemptId });
    });

    it("texts the code in the operator's language", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const sendSms = vi.fn().mockResolvedValue({ providerMessageId: "SM1" });
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue({ to: "+14165550123", from: "+14165550100", code: "482913" });
      await handleJob(codeJob(businessId, attemptId, "fr"), { domain: { db: undefined as never }, twilio: { sendSms } });
      expect(sendSms).toHaveBeenCalledWith(expect.objectContaining({ body: "Code de vérification LobbyStack : 482913. Il expire dans 10 minutes." }));
    });

    it("meters the code against the alert SMS quota", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: {} as never };
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue({ to: "+14165550123", from: "+14165550100", code: "482913" });
      vi.mocked(reserveAlertSmsUsage).mockResolvedValue({ allowed: true, usageEventId: "usage-1" } as never);
      vi.mocked(correctAlertSmsUsage).mockResolvedValue("usage-1");
      const sendSms = vi.fn().mockResolvedValue({ providerMessageId: "SM1" });
      await expect(handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms } })).resolves.toEqual({ status: "completed", entityId: attemptId });
      expect(reserveAlertSmsUsage).toHaveBeenCalledWith(domain, { businessId, sourceKey: `alert_sms:phone_verification:${attemptId}`, estimatedSegments: 1 });
      // No delivery report comes back for a code, so the estimate settles its usage before it syncs.
      expect(correctAlertSmsUsage).toHaveBeenCalledWith(domain, { businessId, sourceKey: `alert_sms:phone_verification:${attemptId}`, segments: 1 });
      expect(enqueueBillingUsageSync).toHaveBeenCalledWith(domain, { businessId, usageEventId: "usage-1" });
    });

    it("fails the attempt without texting when the alert SMS quota is used up", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: {} as never };
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue({ to: "+14165550123", from: "+14165550100", code: "482913" });
      vi.mocked(reserveAlertSmsUsage).mockResolvedValue({ allowed: false, errorCode: "alert_sms_quota_reached" } as never);
      const sendSms = vi.fn();
      await expect(handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms } })).resolves.toEqual({ status: "skipped", entityId: attemptId });
      expect(sendSms).not.toHaveBeenCalled();
      expect(releaseOperatorPhoneVerificationCodeSend).toHaveBeenCalledWith(domain, { businessId, attemptId, retry: false, error: "alert_sms_quota_reached" });
    });

    it("gives back the reserved usage when the send fails", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: {} as never };
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue({ to: "+14165550123", from: "+14165550100", code: "482913" });
      vi.mocked(reserveAlertSmsUsage).mockResolvedValue({ allowed: true, usageEventId: "usage-1" } as never);
      vi.mocked(correctAlertSmsUsage).mockResolvedValue("usage-1");
      const sendSms = vi.fn().mockRejectedValue(new Error("timeout"));
      await expect(handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms } }, { isFinalAttempt: false })).rejects.toThrow("timeout");
      expect(correctAlertSmsUsage).toHaveBeenCalledWith(domain, { businessId, sourceKey: `alert_sms:phone_verification:${attemptId}`, segments: 0 });
    });

    it("uses the business's own number when it is the alert sender", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: undefined as never };
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue({ to: "+14165550123", from: "+14165550199", code: "482913" });
      const alertSms = vi.fn(); const mainSms = vi.fn().mockResolvedValue({ providerMessageId: "SMmain" });
      await handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms: mainSms }, twilioAlerts: { from: "+14165550100", sendSms: alertSms } });
      expect(mainSms).toHaveBeenCalledWith(expect.objectContaining({ from: "+14165550199" }));
      expect(alertSms).not.toHaveBeenCalled();
    });

    it("skips an attempt that was replaced before the send", async () => {
      const attemptId = randomUUID(); const sendSms = vi.fn();
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue(null);
      await expect(handleJob(codeJob(randomUUID(), attemptId), { domain: { db: undefined as never }, twilio: { sendSms } })).resolves.toEqual({ status: "skipped", entityId: attemptId });
      expect(sendSms).not.toHaveBeenCalled();
    });

    it("marks a code sent when a retry finds the text already went out", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: undefined as never }; const sendSms = vi.fn();
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue(null);
      await expect(handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms } })).resolves.toEqual({ status: "skipped", entityId: attemptId });
      expect(sendSms).not.toHaveBeenCalled();
      expect(markOperatorPhoneVerificationCodeSent).toHaveBeenCalledWith(domain, { businessId, attemptId });
    });

    it("fails the attempt without a retry when Twilio rejects the number", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: undefined as never };
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue({ to: "+14165550123", from: "+14165550100", code: "482913" });
      const sendSms = vi.fn().mockRejectedValue(Object.assign(new Error("unreachable"), { code: 21614 }));
      await expect(handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms } }, { isFinalAttempt: false })).resolves.toEqual({ status: "skipped", entityId: attemptId });
      expect(releaseOperatorPhoneVerificationCodeSend).toHaveBeenCalledWith(domain, { businessId, attemptId, retry: false, error: "Twilio error 21614." });
      expect(markOperatorPhoneVerificationCodeSent).not.toHaveBeenCalled();
    });

    it("requeues a transient failure until the final attempt", async () => {
      const businessId = randomUUID(); const attemptId = randomUUID(); const domain = { db: undefined as never };
      vi.mocked(issueOperatorPhoneVerificationCode).mockResolvedValue({ to: "+14165550123", from: "+14165550100", code: "482913" });
      const sendSms = vi.fn().mockRejectedValue(new Error("timeout"));
      await expect(handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms } }, { isFinalAttempt: false })).rejects.toThrow("timeout");
      expect(releaseOperatorPhoneVerificationCodeSend).toHaveBeenLastCalledWith(domain, { businessId, attemptId, retry: true, error: "Verification delivery failed." });
      await expect(handleJob(codeJob(businessId, attemptId), { domain, twilio: { sendSms } }, { isFinalAttempt: true })).rejects.toThrow("timeout");
      expect(releaseOperatorPhoneVerificationCodeSend).toHaveBeenLastCalledWith(domain, { businessId, attemptId, retry: false, error: "Verification delivery failed." });
    });
  });

  it("reconciles an owned Twilio number and puts it on the SIP trunk", async () => {
    const businessId = randomUUID(); const claimId = randomUUID(); const phoneNumberId = randomUUID(); const domain = { db: undefined as never };
    vi.stubEnv("APP_BASE_URL", "https://app.example.test");
    vi.stubEnv("TWILIO_SIP_TRUNK_SID", "TK123");
    vi.mocked(claimNumberProvisioning).mockResolvedValue({ id: claimId, e164: "+14165550199" });
    vi.mocked(completeNumberProvisioning).mockResolvedValue(phoneNumberId);
    const findOwnedPhoneNumber = vi.fn().mockResolvedValue({ providerPhoneId: "PN123", e164: "+14165550199" }); const purchasePhoneNumber = vi.fn();
    const addNumberToSipTrunk = vi.fn().mockResolvedValue(undefined);
    const result = await handleJob({ jobId: randomUUID(), type: "phoneNumber.provision", queue: "critical", businessId, payload: { claimId }, trace: {}, idempotencyKey: `claim:${claimId}`, scheduled: false }, { domain, twilio: { sendSms: vi.fn(), findOwnedPhoneNumber, purchasePhoneNumber, addNumberToSipTrunk } });
    expect(result).toEqual({ status: "completed", entityId: phoneNumberId });
    expect(purchasePhoneNumber).not.toHaveBeenCalled();
    expect(addNumberToSipTrunk).toHaveBeenCalledWith({ trunkSid: "TK123", providerPhoneId: "PN123" });
    expect(completeNumberProvisioning).toHaveBeenCalledWith(domain, expect.objectContaining({ businessId, claimId, providerPhoneId: "PN123", e164: "+14165550199", voiceUrl: "sip-trunk:TK123" }));
  });

  it("buys a number with SMS webhooks and no voice URL, then adds it to the SIP trunk", async () => {
    const businessId = randomUUID(); const claimId = randomUUID(); const phoneNumberId = randomUUID(); const domain = { db: undefined as never };
    vi.stubEnv("APP_BASE_URL", "https://app.example.test/");
    vi.stubEnv("TWILIO_SIP_TRUNK_SID", "TK123");
    vi.mocked(claimNumberProvisioning).mockResolvedValue({ id: claimId, e164: "+14165550199" });
    vi.mocked(completeNumberProvisioning).mockResolvedValue(phoneNumberId);
    const findOwnedPhoneNumber = vi.fn().mockResolvedValue(null);
    const purchasePhoneNumber = vi.fn().mockResolvedValue({ providerPhoneId: "PN456", e164: "+14165550199" });
    const addNumberToSipTrunk = vi.fn().mockResolvedValue(undefined);

    await handleJob({ jobId: randomUUID(), type: "phoneNumber.provision", queue: "critical", businessId, payload: { claimId }, trace: {}, idempotencyKey: `claim:${claimId}`, scheduled: false }, { domain, twilio: { sendSms: vi.fn(), findOwnedPhoneNumber, purchasePhoneNumber, addNumberToSipTrunk } });

    expect(purchasePhoneNumber).toHaveBeenCalledWith({
      e164: "+14165550199",
      friendlyName: `LobbyStack ${businessId}`,
      smsUrl: "https://app.example.test/api/webhooks/twilio/sms",
      statusCallbackUrl: "https://app.example.test/api/webhooks/twilio/status",
    });
    expect(addNumberToSipTrunk).toHaveBeenCalledWith({ trunkSid: "TK123", providerPhoneId: "PN456" });
  });

  it("releases a purchased number when it can't join the SIP trunk", async () => {
    const businessId = randomUUID(); const claimId = randomUUID(); const domain = { db: undefined as never };
    vi.stubEnv("APP_BASE_URL", "https://app.example.test");
    vi.stubEnv("TWILIO_SIP_TRUNK_SID", "TK123");
    vi.mocked(claimNumberProvisioning).mockResolvedValue({ id: claimId, e164: "+14165550199" });
    const purchasePhoneNumber = vi.fn().mockResolvedValue({ providerPhoneId: "PN789", e164: "+14165550199" });
    const addNumberToSipTrunk = vi.fn().mockRejectedValue(new Error("trunk unavailable"));
    const releasePhoneNumber = vi.fn().mockResolvedValue(undefined);

    await expect(handleJob({ jobId: randomUUID(), type: "phoneNumber.provision", queue: "critical", businessId, payload: { claimId }, trace: {}, idempotencyKey: `claim:${claimId}`, scheduled: false }, { domain, twilio: { sendSms: vi.fn(), findOwnedPhoneNumber: vi.fn().mockResolvedValue(null), purchasePhoneNumber, addNumberToSipTrunk, releasePhoneNumber } })).rejects.toThrow("trunk unavailable");
    expect(releasePhoneNumber).toHaveBeenCalledWith({ providerPhoneId: "PN789" });
    expect(failNumberProvisioning).toHaveBeenCalledWith(domain, expect.objectContaining({ businessId, claimId }));
  });

  it("retries a claim another attempt still holds once its lease ends", async () => {
    const businessId = randomUUID(); const claimId = randomUUID(); const domain = { db: undefined as never }; const retryAt = new Date(Date.now() + 60_000);
    vi.stubEnv("TWILIO_SIP_TRUNK_SID", "TK123");
    vi.mocked(claimNumberProvisioning).mockResolvedValue(null);
    vi.mocked(numberProvisioningLeaseEndsAt).mockResolvedValue(retryAt);
    const purchasePhoneNumber = vi.fn();

    await expect(handleJob({ jobId: randomUUID(), type: "phoneNumber.provision", queue: "critical", businessId, payload: { claimId }, trace: {}, idempotencyKey: `claim:${claimId}`, scheduled: false }, { domain, twilio: { sendSms: vi.fn(), findOwnedPhoneNumber: vi.fn(), purchasePhoneNumber, addNumberToSipTrunk: vi.fn() } })).resolves.toEqual({ status: "deferred", entityId: claimId, retryAt });
    expect(purchasePhoneNumber).not.toHaveBeenCalled();
  });

  it("refuses to provision a number when no SIP trunk is configured, and ends the claim", async () => {
    const businessId = randomUUID(); const claimId = randomUUID(); const domain = { db: undefined as never };
    vi.stubEnv("APP_BASE_URL", "https://app.example.test");
    vi.stubEnv("TWILIO_SIP_TRUNK_SID", "");
    vi.mocked(claimNumberProvisioning).mockClear();
    vi.mocked(failNumberProvisioning).mockClear();
    const purchasePhoneNumber = vi.fn();

    // Failing the job is better than buying a number that cannot answer.
    const failure = handleJob({ jobId: randomUUID(), type: "phoneNumber.provision", queue: "critical", businessId, payload: { claimId }, trace: {}, idempotencyKey: `claim:${claimId}`, scheduled: false }, { domain, twilio: { sendSms: vi.fn(), findOwnedPhoneNumber: vi.fn(), purchasePhoneNumber, addNumberToSipTrunk: vi.fn() } });
    await expect(failure).rejects.toThrow(/TWILIO_SIP_TRUNK_SID/);
    // No retry can fix the setup, and a claim left reserved would refuse the business's next pick.
    await expect(failure).rejects.toBeInstanceOf(UnrecoverableError);
    expect(failNumberProvisioning).toHaveBeenCalledWith(domain, { businessId, claimId, unavailable: false, error: "This server isn't set up to buy phone numbers." });
    expect(claimNumberProvisioning).not.toHaveBeenCalled();
    expect(purchasePhoneNumber).not.toHaveBeenCalled();
  });

  it("ends the claim when the worker has no Twilio account", async () => {
    const businessId = randomUUID(); const claimId = randomUUID(); const domain = { db: undefined as never };
    vi.stubEnv("TWILIO_SIP_TRUNK_SID", "TK123");
    vi.mocked(claimNumberProvisioning).mockClear();
    vi.mocked(failNumberProvisioning).mockClear();

    await expect(handleJob({ jobId: randomUUID(), type: "phoneNumber.provision", queue: "critical", businessId, payload: { claimId }, trace: {}, idempotencyKey: `claim:${claimId}`, scheduled: false }, { domain })).rejects.toThrow(/TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN/);
    expect(failNumberProvisioning).toHaveBeenCalledWith(domain, { businessId, claimId, unavailable: false, error: "This server isn't set up to buy phone numbers." });
    expect(claimNumberProvisioning).not.toHaveBeenCalled();
  });

  it("runs all tenant retention work from the hourly privacy job", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(runPrivacyRetentionSweep).mockResolvedValue({ scrubbedFollowUps: 1, scrubbedMessages: 2, scrubbedOperatorDeliveries: 1, deletedTranscripts: 3, deletedUnansweredQuestions: 2, deletedAiTraces: 0, deletedEntryLinkScanDays: 0, deletedSurveyResponses: 4, deletedInfoPackageEmails: 2, stoppedInfoPackageEmails: 1, queuedRecordings: 1 });
    vi.mocked(deleteSentProductEventsBefore).mockResolvedValueOnce(1_000).mockResolvedValueOnce(7);

    const result = await handleJob({
      jobId: randomUUID(),
      type: "privacy.scrubMessage",
      queue: "maintenance",
      businessId,
      payload: {},
      trace: {},
      idempotencyKey: `test:${randomUUID()}`,
      scheduled: true,
      recurring: true,
    }, { domain });

    expect(result).toEqual({ status: "completed", entityId: JSON.stringify({ scrubbedFollowUps: 1, scrubbedMessages: 2, scrubbedOperatorDeliveries: 1, deletedTranscripts: 3, deletedUnansweredQuestions: 2, deletedAiTraces: 0, deletedEntryLinkScanDays: 0, deletedSurveyResponses: 4, deletedInfoPackageEmails: 2, stoppedInfoPackageEmails: 1, queuedRecordings: 1 }) });
    expect(runPrivacyRetentionSweep).toHaveBeenCalledWith(domain, { businessId });
    expect(deleteSentProductEventsBefore).toHaveBeenCalledWith(domain, {
      businessId,
      before: expect.any(Date),
      limit: 1_000,
    });
    expect(deleteSentProductEventsBefore).toHaveBeenCalledTimes(2);
  });

  it("routes manual recording deletion around the automatic retention switch", async () => {
    const businessId = randomUUID(); const callId = randomUUID(); const objectId = randomUUID();
    const domain = { db: undefined as never }; const storage = { deleteObject: vi.fn() } as never;
    vi.mocked(deleteCallRecording).mockResolvedValue(true);

    const result = await handleJob({ jobId: randomUUID(), type: "privacy.deleteRecording", queue: "maintenance", businessId, payload: { callId, objectId, source: "manual" }, trace: {}, idempotencyKey: `manual:${objectId}`, scheduled: false }, { domain, storage });

    expect(result).toEqual({ status: "completed", entityId: callId });
    expect(deleteCallRecording).toHaveBeenCalledWith(domain, { businessId, callId, objectId }, storage);
    expect(deleteCallRecordingForRetention).not.toHaveBeenCalled();
  });

  it("treats legacy recording deletion jobs as gated retention work", async () => {
    const businessId = randomUUID(); const callId = randomUUID(); const objectId = randomUUID();
    const domain = { db: undefined as never }; const storage = { deleteObject: vi.fn() } as never;
    vi.mocked(deleteCallRecordingForRetention).mockResolvedValue(false);

    const result = await handleJob({ jobId: randomUUID(), type: "privacy.deleteRecording", queue: "maintenance", businessId, payload: { callId, objectId }, trace: {}, idempotencyKey: `retention:${objectId}`, scheduled: false }, { domain, storage });

    expect(result).toEqual({ status: "skipped", entityId: callId });
    expect(deleteCallRecordingForRetention).toHaveBeenCalledWith(domain, { businessId, callId, objectId }, storage);
    expect(deleteCallRecording).not.toHaveBeenCalled();
  });

  it("queues a bounded continuation when expired product events remain", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    const enqueueProductEventRetentionContinuation = vi.fn().mockResolvedValue(undefined);
    const queuedAtMs = Date.parse("2026-09-21T12:00:00.000Z");
    vi.mocked(runPrivacyRetentionSweep).mockResolvedValue({ scrubbedFollowUps: 0, scrubbedMessages: 0, scrubbedOperatorDeliveries: 0, deletedTranscripts: 0, deletedUnansweredQuestions: 0, deletedAiTraces: 0, deletedEntryLinkScanDays: 0, deletedSurveyResponses: 0, deletedInfoPackageEmails: 0, stoppedInfoPackageEmails: 0, queuedRecordings: 0 });
    vi.mocked(deleteSentProductEventsBefore).mockResolvedValue(1_000);

    await handleJob({
      jobId: randomUUID(),
      type: "privacy.scrubMessage",
      queue: "maintenance",
      businessId,
      payload: {},
      trace: {},
      idempotencyKey: `test:${randomUUID()}`,
      scheduled: true,
      recurring: true,
    }, { domain, enqueueProductEventRetentionContinuation }, {
      queueJobId: "repeat:privacy-retention:1726920000000",
      queuedAtMs,
    });

    expect(deleteSentProductEventsBefore).toHaveBeenCalledTimes(10);
    expect(enqueueProductEventRetentionContinuation).toHaveBeenCalledWith({
      businessId,
      before: new Date("2026-09-14T12:00:00.000Z"),
      chainId: expect.stringMatching(/^[a-f0-9]{32}$/),
      sequence: 1,
      availableAt: expect.any(Date),
    });
  });

  it("runs a retention continuation without repeating the full privacy sweep or start event", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    const chainId = "a".repeat(32);
    vi.mocked(deleteSentProductEventsBefore).mockResolvedValue(23);

    const result = await handleJob({
      jobId: randomUUID(),
      type: "privacy.scrubMessage",
      queue: "maintenance",
      businessId,
      payload: {
        productEventRetentionContinuation: true,
        retentionBefore: "2026-09-14T12:00:00.000Z",
        retentionChainId: chainId,
        retentionSequence: 1,
      },
      trace: {},
      idempotencyKey: `product-event-retention:${businessId}:${chainId}:1`,
      scheduled: false,
    }, { domain });

    expect(result).toEqual({ status: "completed", entityId: `${businessId}:23` });
    expect(runPrivacyRetentionSweep).not.toHaveBeenCalled();
    expect(deleteSentProductEventsBefore).toHaveBeenCalledWith(domain, {
      businessId,
      before: new Date("2026-09-14T12:00:00.000Z"),
      limit: 1_000,
    });
    expect(recordProductEvent).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "workflow.started" }));
  });

  it("runs the global affiliate payout job without a business context", async () => {
    const payoutRunId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(generateAffiliatePayoutRun).mockResolvedValue({ payoutRunId, periodKey: "2026-07", status: "draft", assignedCommissions: 0, totalCents: 0 });

    const result = await handleJob({
      jobId: randomUUID(),
      type: "affiliate.generatePayoutRun",
      queue: "maintenance",
      businessId: null,
      payload: { periodKey: "2026-07", createdAt: "2026-08-01T00:00:00.000Z" },
      trace: {},
      idempotencyKey: `test:${randomUUID()}`,
      scheduled: true,
    }, { domain });

    expect(result).toEqual({ status: "completed", entityId: payoutRunId });
    expect(generateAffiliatePayoutRun).toHaveBeenCalledWith(domain, { periodKey: "2026-07", createdAt: "2026-08-01T00:00:00.000Z" });
  });

  it("expires due prospect demos without a business context", async () => {
    const domain = { db: undefined as never };
    vi.mocked(expireProspectDemos).mockResolvedValue(2);

    const result = await handleJob({
      jobId: randomUUID(),
      type: "prospectDemo.expire",
      queue: "maintenance",
      businessId: null,
      payload: {},
      trace: {},
      idempotencyKey: "prospect-demo-expiry",
      scheduled: true,
    }, { domain });

    expect(result).toEqual({ status: "completed", entityId: "2" });
    expect(expireProspectDemos).toHaveBeenCalledWith(domain);
  });

  describe("the plan check for receptionists", () => {
    const allowanceJob = (businessId: string | null): JobEnvelope => ({ jobId: randomUUID(), type: "receptionists.enforceAllowance", queue: "default", businessId, payload: { businessId, reason: "billing_reconcile" }, trace: {}, idempotencyKey: `receptionists:${businessId}:allowance`, scheduled: false });

    it("pauses through the domain and reports how many it paused", async () => {
      const businessId = randomUUID(); const domain = { db: undefined as never };
      vi.mocked(enforceReceptionistAllowance).mockResolvedValue([randomUUID(), randomUUID()]);
      await expect(handleJob(allowanceJob(businessId), { domain })).resolves.toEqual({ status: "completed", entityId: "2" });
      // The worker passes no env: the domain reads the deployment's cap itself.
      expect(enforceReceptionistAllowance).toHaveBeenCalledWith(domain, { businessId });
    });

    it("skips when every active receptionist already fits the plan", async () => {
      vi.mocked(enforceReceptionistAllowance).mockResolvedValue([]);
      await expect(handleJob(allowanceJob(randomUUID()), { domain: { db: undefined as never } })).resolves.toEqual({ status: "skipped", entityId: "0" });
    });

    it("refuses a job without a business", async () => {
      await expect(handleJob(allowanceJob(null), { domain: { db: undefined as never } })).rejects.toThrow("Job receptionists.enforceAllowance requires a business context.");
      expect(enforceReceptionistAllowance).not.toHaveBeenCalled();
    });
  });

  it("sends an appointment change OTP through the Twilio dependency", async () => {
    const businessId = randomUUID();
    const verificationId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(claimAppointmentChangeOtp).mockResolvedValue(true);
    vi.mocked(loadAppointmentChangeOtpTarget).mockResolvedValue({ to: "+15555550123", from: "+15555550124", code: "123456", businessName: "Cedar & Stone Plumbing" });
    vi.mocked(markAppointmentChangeOtpSent).mockResolvedValue(true);
    const sendSms = vi.fn().mockResolvedValue({ providerMessageId: "SMOTP" });

    const result = await handleJob({
      jobId: randomUUID(),
      type: "appointment.sendChangeOtp",
      queue: "critical",
      businessId,
      payload: { verificationId, code: "123456", to: "+15555550123", from: "+15555550124" },
      trace: {},
      idempotencyKey: `test:${randomUUID()}`,
      scheduled: false,
    }, { domain, twilio: { sendSms } });

    expect(result).toEqual({ status: "completed", entityId: verificationId });
    expect(sendSms).toHaveBeenCalledWith({ to: "+15555550123", from: "+15555550124", body: "Cedar & Stone Plumbing verification code: 123456. It expires in 10 minutes." });
    expect(markAppointmentChangeOtpSent).toHaveBeenCalledWith(domain, { businessId, verificationId });
  });

  it("records complete Twilio SMS pricing only for terminal messages", async () => {
    const job = pricingJob("sms.syncPrice", { providerMessageId: "SM123", providerStatus: "delivered" });
    vi.mocked(recordSmsProviderPricing).mockResolvedValue(true);
    const getMessagePricing = vi.fn().mockResolvedValue({ providerPrice: -0.0045, providerPriceUnit: "usd", providerCostUsd: 0.0045, providerNumSegments: 1 });

    const result = await handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getMessagePricing } });

    expect(result).toEqual({ status: "completed", entityId: "SM123" });
    expect(getMessagePricing).toHaveBeenCalledWith({ providerMessageId: "SM123" });
    expect(recordSmsProviderPricing).toHaveBeenCalledWith({ db: undefined as never }, { businessId: job.businessId, providerMessageId: "SM123", providerPrice: -0.0045, providerPriceUnit: "usd", providerCostUsd: 0.0045, providerNumSegments: 1 });
  });

  it("does not fetch SMS pricing before the provider reaches a terminal status", async () => {
    const getMessagePricing = vi.fn();
    const job = pricingJob("sms.syncPrice", { providerMessageId: "SM123", providerStatus: "queued" });

    const result = await handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getMessagePricing } });

    expect(result).toEqual({ status: "skipped", entityId: "SM123" });
    expect(getMessagePricing).not.toHaveBeenCalled();
  });

  it("records complete Twilio call pricing for terminal calls", async () => {
    const job = pricingJob("call.syncPrice", { providerCallId: "CA123", providerCallStatus: "completed" });
    vi.mocked(recordCallProviderPricing).mockResolvedValue(true);
    const getCallPricing = vi.fn().mockResolvedValue({ providerPrice: "ignored", providerPriceUnit: "usd", providerCostUsd: 0.12 });

    const result = await handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getCallPricing } });

    expect(result).toEqual({ status: "completed", entityId: "CA123" });
    expect(getCallPricing).toHaveBeenCalledWith({ providerCallId: "CA123" });
    expect(recordCallProviderPricing).toHaveBeenCalledWith({ db: undefined as never }, { businessId: job.businessId, providerCallId: "CA123", providerPrice: "ignored", providerPriceUnit: "usd", providerCostUsd: 0.12 });
  });

  it("prices a GPT-Live phone call by finding its Twilio call on the trunk", async () => {
    const job = pricingJob("call.syncPrice", { callId: "call_1", providerCallStatus: "completed" });
    const startedAt = new Date("2026-09-26T12:00:00Z");
    vi.stubEnv("TWILIO_SIP_TRUNK_SID", "TK123");
    vi.mocked(loadLiveCallForPricing).mockResolvedValue({ startedAt, callerPhone: "+14165550134" });
    vi.mocked(recordCallProviderPricing).mockResolvedValue(true);
    const findTrunkCall = vi.fn().mockResolvedValue("CA777");
    const getCallPricing = vi.fn().mockResolvedValue({ providerPriceUnit: "usd", providerCostUsd: 0.02 });

    const result = await handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getCallPricing, findTrunkCall } });

    expect(result).toEqual({ status: "completed", entityId: "call_1" });
    expect(findTrunkCall).toHaveBeenCalledWith({ trunkSid: "TK123", near: startedAt, from: "+14165550134" });
    vi.unstubAllEnvs();
    expect(recordCallProviderPricing).toHaveBeenCalledWith({ db: undefined as never }, expect.objectContaining({ providerCallId: "CA777", callId: "call_1", providerCostUsd: 0.02 }));
  });

  it("checks a text's price again later while Twilio hasn't filled it in", async () => {
    const getMessagePricing = vi.fn().mockResolvedValue({ providerNumSegments: 1 });
    for (const [priceRecheck, recheck] of [[undefined, 1], [4, 5]] as const) {
      const job = pricingJob("sms.syncPrice", { providerMessageId: "SM123", providerStatus: "sent", ...(priceRecheck ? { priceRecheck } : {}) });

      const result = await handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getMessagePricing } });

      expect(result).toEqual({ status: "skipped", entityId: `SM123:recheck:${recheck}` });
      expect(recheckProviderPrice).toHaveBeenLastCalledWith({ db: undefined as never }, { topic: "sms.syncPrice", businessId: job.businessId, entityId: "SM123", payload: job.payload, recheck });
    }
    expect(recordSmsProviderPricing).not.toHaveBeenCalled();
  });

  it("reports a text Twilio never priced as a warning, not an error, once the rechecks run out", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const job = pricingJob("sms.syncPrice", { providerMessageId: "SM123", providerStatus: "failed", priceRecheck: PROVIDER_PRICE_RECHECKS });
    const getMessagePricing = vi.fn().mockResolvedValue({ providerNumSegments: 1 });

    const result = await handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getMessagePricing } }, { queueJobId: "job_1" });

    expect(result).toEqual({ status: "skipped", entityId: "SM123" });
    expect(recheckProviderPrice).not.toHaveBeenCalled();
    expect(recordSmsProviderPricing).not.toHaveBeenCalled();
    const lines = warn.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(lines).toContainEqual(expect.objectContaining({ level: "warn", message: expect.stringMatching(/\] warning: Twilio SMS pricing is incomplete for SM123\.$/), operation: "job.sms.syncPrice", jobType: "sms.syncPrice", jobId: "job_1", rechecks: PROVIDER_PRICE_RECHECKS, alertable: false }));
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });

  it("still fails the job when Twilio can't be reached", async () => {
    const job = pricingJob("sms.syncPrice", { providerMessageId: "SM123", providerStatus: "delivered" });
    const getMessagePricing = vi.fn().mockRejectedValue(new Error("connect ECONNRESET"));

    await expect(handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getMessagePricing } })).rejects.toThrow("connect ECONNRESET");
    expect(recheckProviderPrice).not.toHaveBeenCalled();
  });

  it("checks a call's price again later, then reports it as a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const getCallPricing = vi.fn().mockResolvedValue({ providerPriceUnit: "usd" });
    const job = pricingJob("call.syncPrice", { providerCallId: "CA123", providerCallStatus: "completed" });

    await expect(handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getCallPricing } })).resolves.toEqual({ status: "skipped", entityId: "CA123:recheck:1" });
    expect(recheckProviderPrice).toHaveBeenCalledWith({ db: undefined as never }, { topic: "call.syncPrice", businessId: job.businessId, entityId: "CA123", payload: job.payload, recheck: 1 });

    const last = pricingJob("call.syncPrice", { providerCallId: "CA123", providerCallStatus: "completed", priceRecheck: PROVIDER_PRICE_RECHECKS });
    await expect(handleJob(last, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getCallPricing } })).resolves.toEqual({ status: "skipped", entityId: "CA123" });
    expect(recheckProviderPrice).toHaveBeenCalledTimes(1);
    expect(recordCallProviderPricing).not.toHaveBeenCalled();
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>)).toContainEqual(expect.objectContaining({ level: "warn", message: expect.stringMatching(/\] warning: Twilio call pricing is incomplete for CA123\.$/), operation: "job.call.syncPrice", rechecks: PROVIDER_PRICE_RECHECKS }));
    warn.mockRestore();
  });

  it("checks a GPT-Live call's price again later while Twilio hasn't listed or priced the call", async () => {
    vi.stubEnv("TWILIO_SIP_TRUNK_SID", "TK123");
    vi.mocked(loadLiveCallForPricing).mockResolvedValue({ startedAt: new Date("2026-09-26T12:00:00Z"), callerPhone: "+14165550134" });
    const job = pricingJob("call.syncPrice", { callId: "call_1", providerCallStatus: "completed" });
    const getCallPricing = vi.fn().mockResolvedValue({});

    await expect(handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getCallPricing, findTrunkCall: vi.fn().mockResolvedValue(undefined) } })).resolves.toEqual({ status: "skipped", entityId: "call_1:recheck:1" });
    expect(getCallPricing).not.toHaveBeenCalled();
    await expect(handleJob(job, { domain: { db: undefined as never }, twilio: { sendSms: vi.fn(), getCallPricing, findTrunkCall: vi.fn().mockResolvedValue("CA777") } })).resolves.toEqual({ status: "skipped", entityId: "call_1:recheck:1" });

    expect(recheckProviderPrice).toHaveBeenCalledTimes(2);
    expect(recheckProviderPrice).toHaveBeenCalledWith({ db: undefined as never }, { topic: "call.syncPrice", businessId: job.businessId, entityId: "call_1", payload: job.payload, recheck: 1 });
    expect(recordCallProviderPricing).not.toHaveBeenCalled();
  });

  it("delivers a resolved SMS notification and records the provider id", async () => {
    const businessId = randomUUID();
    const notificationId = randomUUID();
    vi.mocked(resolveNotificationDelivery).mockResolvedValue({
      kind: "ready",
      delivery: {
        notificationId,
        businessId,
        channel: "sms",
        kind: "appointment_confirmation",
        relatedId: "appointment_1",
        to: "+15555550123",
        from: "+15555550124",
        subject: "Appointment confirmed",
        body: "Your appointment is confirmed.",
      },
    });
    vi.mocked(markNotificationSent).mockResolvedValue(true);
    vi.mocked(claimNotificationDelivery).mockResolvedValue(true);
    const sendSms = vi.fn().mockResolvedValue({ providerMessageId: "SM123" });
    const domain = { db: undefined as never };

    const result = await handleJob({ ...notificationJob({ notificationId }), businessId }, {
      domain,
      twilio: { sendSms },
    });

    expect(result).toEqual({ status: "completed", entityId: notificationId });
    expect(sendSms).toHaveBeenCalledWith({ to: "+15555550123", from: "+15555550124", body: "Your appointment is confirmed." });
    expect(markNotificationSent).toHaveBeenCalledWith(domain, { businessId, notificationId, providerMessageId: "SM123" });
  });

  it("sends a customer's appointment text from the shared sender through the alert account that owns it", async () => {
    const businessId = randomUUID();
    const notificationId = randomUUID();
    const delivery = { notificationId, businessId, channel: "sms" as const, kind: "appointment_reminder", relatedId: "appointment_1", to: "+15555550123", from: "+18446562290", subject: "Appointment reminder", body: "Reminder." };
    vi.mocked(resolveNotificationDelivery).mockResolvedValue({ kind: "ready", delivery });
    vi.mocked(claimNotificationDelivery).mockResolvedValue(true);
    vi.mocked(markNotificationSent).mockResolvedValue(true);
    const mainSend = vi.fn().mockResolvedValue({ providerMessageId: "SMmain" });
    const defaultSend = vi.fn().mockResolvedValue({ providerMessageId: "SMdefault" });
    const domain = { db: undefined as never };
    const job = { ...notificationJob({ notificationId }), businessId };

    await expect(handleJob(job, { domain, twilio: { sendSms: defaultSend }, twilioAlerts: { from: "+18446562290", sendSms: mainSend } })).resolves.toEqual({ status: "completed", entityId: notificationId });
    expect(mainSend).toHaveBeenCalledWith(expect.objectContaining({ to: "+15555550123", from: "+18446562290", body: "Reminder." }));
    expect(defaultSend).not.toHaveBeenCalled();
    expect(markNotificationSent).toHaveBeenCalledWith(domain, { businessId, notificationId, providerMessageId: "SMmain" });
    // Without a default account, the shared sender still goes out.
    await expect(handleJob(job, { domain, twilioAlerts: { from: "+18446562290", sendSms: mainSend } })).resolves.toEqual({ status: "completed", entityId: notificationId });
    expect(mainSend).toHaveBeenCalledTimes(2);
    // A self-hosted business's own number uses the default account.
    vi.mocked(resolveNotificationDelivery).mockResolvedValue({ kind: "ready", delivery: { ...delivery, from: "+14165550124" } });
    await handleJob(job, { domain, twilio: { sendSms: defaultSend }, twilioAlerts: { from: "+18446562290", sendSms: mainSend } });
    expect(defaultSend).toHaveBeenCalledWith(expect.objectContaining({ from: "+14165550124" }));
    expect(mainSend).toHaveBeenCalledTimes(2);
  });

  it("sends an appointment change code from the shared sender through the alert account", async () => {
    const businessId = randomUUID();
    const verificationId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(claimAppointmentChangeOtp).mockResolvedValue(true);
    vi.mocked(loadAppointmentChangeOtpTarget).mockResolvedValue({ to: "+15555550123", from: "+18446562290", code: "123456", businessName: "  " });
    brand.appBaseUrl = "https://demo.alloplace.com";
    vi.mocked(markAppointmentChangeOtpSent).mockResolvedValue(true);
    const mainSend = vi.fn().mockResolvedValue({ providerMessageId: "SMmain" });
    const defaultSend = vi.fn();
    const job: JobEnvelope = { jobId: randomUUID(), type: "appointment.sendChangeOtp", queue: "critical", businessId, payload: { verificationId, code: "123456", to: "+15555550123", from: "+18446562290" }, trace: {}, idempotencyKey: `test:${randomUUID()}`, scheduled: false };

    await expect(handleJob(job, { domain, twilio: { sendSms: defaultSend }, twilioAlerts: { from: "+18446562290", sendSms: mainSend } })).resolves.toEqual({ status: "completed", entityId: verificationId });
    // A business without a usable name falls back to the deployment's.
    expect(mainSend).toHaveBeenCalledWith({ to: "+15555550123", from: "+18446562290", body: "AlloPlace verification code: 123456. It expires in 10 minutes." });
    expect(defaultSend).not.toHaveBeenCalled();
  });

  it("delivers a durable operator email and records completion", async () => {
    const businessId = randomUUID();
    const deliveryId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(claimOperatorNotificationDelivery).mockResolvedValue(true);
    vi.mocked(loadOperatorNotificationDelivery).mockResolvedValue({ id: deliveryId, businessId, userId: randomUUID(), eventKind: "voiceMessage", eventKey: "voice:1", channel: "email", status: "processing", destination: "operator@example.test", sender: null, subject: "New message", body: "A caller left a message.", providerMessageId: null, scheduledFor: new Date(), sentAt: null, contentExpiresAt: new Date(), lastError: null, createdAt: new Date(), updatedAt: new Date(), businessName: "Maple Dental" });
    vi.stubEnv("APP_BASE_URL", "https://app.example.test");
    const sendTemplate = vi.fn().mockResolvedValue({ messageId: "email-123" });

    const result = await handleJob({ ...notificationJob({ operatorDeliveryId: deliveryId }), businessId }, { domain, email: { sendTemplate } });

    expect(result).toEqual({ status: "completed", entityId: deliveryId });
    // The email names the business and the alert, with its key, and links into the dashboard.
    expect(sendTemplate).toHaveBeenCalledWith(expect.objectContaining({
      template: "operator_alert",
      to: "operator@example.test",
      subject: "New message",
      variables: { message: "A caller left a message.", eventKind: "voiceMessage", eventKey: "voice:1", appUrl: "https://app.example.test", businessName: "Maple Dental" },
      idempotencyKey: `operator-notification:${deliveryId}`,
    }));
    expect(markOperatorNotificationSent).toHaveBeenCalledWith(domain, { businessId, deliveryId, providerMessageId: "email-123" });
  });

  describe("the email after a call", () => {
    const delivery = (businessId: string, deliveryId: string) => ({ id: deliveryId, businessId, userId: randomUUID(), eventKind: "callTranscript", eventKey: "callTranscript:call-1", channel: "email", status: "processing", destination: "admin@example.test", sender: null, subject: "Call email", body: "", providerMessageId: null, scheduledFor: new Date(), sentAt: null, contentExpiresAt: new Date(), lastError: null, createdAt: new Date(), updatedAt: new Date(), businessName: "Maple Dental" });
    const email = { locale: "en" as const, businessName: "Maple Dental", timeZone: "America/Toronto", channel: "phone" as const, callerName: "Jane Doe", callerPhone: "+14165550134", startedAt: "2026-10-26T19:42:10.000Z", durationSeconds: 252, outcome: { kind: "none" as const }, callUrl: "https://app.example.test/calls/call-1", settingsUrl: "https://app.example.test/settings/notifications", turns: null };
    const setup = (sendTemplate: NonNullable<WorkerDependencies["email"]>["sendTemplate"]) => {
      const businessId = randomUUID();
      const deliveryId = randomUUID();
      const domain = { db: undefined as never };
      vi.mocked(claimOperatorNotificationDelivery).mockResolvedValue(true);
      vi.mocked(loadOperatorNotificationDelivery).mockResolvedValue(delivery(businessId, deliveryId));
      vi.mocked(loadCallTranscriptEmail).mockResolvedValue({ to: "admin.new@example.test", replyTo: "owner@example.test", email });
      vi.stubEnv("APP_BASE_URL", "https://app.example.test");
      return { businessId, deliveryId, domain, run: () => handleJob({ ...notificationJob({ operatorDeliveryId: deliveryId }), businessId }, { domain, email: { sendTemplate } }) };
    };

    it("is written as it goes out, to the person's address now, with replies going to the owner", async () => {
      const sendTemplate = vi.fn().mockResolvedValue({ messageId: "email-123" });
      const { businessId, deliveryId, domain, run } = setup(sendTemplate);

      await expect(run()).resolves.toEqual({ status: "completed", entityId: deliveryId });

      expect(loadCallTranscriptEmail).toHaveBeenCalledWith(domain, { businessId, deliveryId, appUrl: "https://app.example.test" });
      expect(sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ template: "call_transcript", to: "admin.new@example.test", replyTo: "owner@example.test", subject: "Call summary: Jane Doe, 4 min", callTranscript: email, idempotencyKey: `operator-notification:${deliveryId}` }));
      expect(markOperatorNotificationSent).toHaveBeenCalledWith(domain, { businessId, deliveryId, providerMessageId: "email-123" });
    });

    it("is skipped when the call or the person's choice changed before it went out", async () => {
      const sendTemplate = vi.fn();
      const { businessId, deliveryId, domain, run } = setup(sendTemplate);
      vi.mocked(loadCallTranscriptEmail).mockResolvedValue({ skip: "The call's transcript was deleted." });

      await expect(run()).resolves.toEqual({ status: "skipped", entityId: deliveryId });

      expect(sendTemplate).not.toHaveBeenCalled();
      expect(markOperatorNotificationSkipped).toHaveBeenCalledWith(domain, { businessId, deliveryId, error: "The call's transcript was deleted." });
    });

    it("isn't tried again when the mail server refuses it for good", async () => {
      const sendTemplate = vi.fn().mockRejectedValue(Object.assign(new Error("Recipient command failed"), { code: "EENVELOPE", responseCode: 550 }));
      const { businessId, deliveryId, domain, run } = setup(sendTemplate);

      await expect(run()).resolves.toEqual({ status: "skipped", entityId: deliveryId });

      expect(markOperatorNotificationFailed).toHaveBeenCalledWith(domain, { businessId, deliveryId, error: "The mail server refused it with 550." });
      expect(releaseOperatorNotificationDelivery).not.toHaveBeenCalled();
      expect(recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "notification.delivery_failed", businessId, properties: { kind: "callTranscript" } }));
    });

    it("is tried again when the mail server can't be reached", async () => {
      const error = Object.assign(new Error("Connection refused"), { code: "ECONNECTION" });
      const sendTemplate = vi.fn().mockRejectedValue(error);
      const { businessId, deliveryId, domain, run } = setup(sendTemplate);

      await expect(run()).rejects.toThrow(error);

      expect(releaseOperatorNotificationDelivery).toHaveBeenCalledWith(domain, { businessId, deliveryId, error: "Provider delivery failed." });
      expect(markOperatorNotificationFailed).not.toHaveBeenCalled();
    });
  });

  it("uses separate main-account credentials only for the configured operator alert sender", async () => {
    const businessId = randomUUID(); const deliveryId = randomUUID(); const domain = { db: undefined as never };
    vi.mocked(claimOperatorNotificationDelivery).mockResolvedValue(true);
    vi.mocked(loadOperatorNotificationDelivery).mockResolvedValue({ id: deliveryId, businessId, userId: randomUUID(), eventKind: "voiceMessage", eventKey: "voice:1", channel: "sms", status: "processing", destination: "+14165550100", sender: "+14165550101", subject: "New message", body: "A caller left a message.", providerMessageId: null, scheduledFor: new Date(), sentAt: null, contentExpiresAt: new Date(), lastError: null, createdAt: new Date(), updatedAt: new Date(), businessName: null });
    const mainSend = vi.fn().mockResolvedValue({ providerMessageId: "SMmain" });
    const stagingSend = vi.fn().mockResolvedValue({ providerMessageId: "SMstaging" });
    const job = { ...notificationJob({ operatorDeliveryId: deliveryId }), businessId };
    await handleJob(job, { domain, twilio: { sendSms: stagingSend }, twilioAlerts: { from: "+14165550101", sendSms: mainSend } });
    expect(mainSend).toHaveBeenCalledOnce();
    expect(stagingSend).not.toHaveBeenCalled();
    await handleJob(job, { domain, twilio: { sendSms: stagingSend }, twilioAlerts: { from: "+14165550999", sendSms: mainSend } });
    expect(stagingSend).toHaveBeenCalledOnce();
  });

  it("runs the tenant-scoped daily operator summary job", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(queueDailyOperatorSummaries).mockResolvedValue({ eligible: 1, queued: 1 });

    const result = await handleJob({ ...notificationJob({}), type: "notification.dailySummary", queue: "maintenance", businessId }, { domain });

    expect(result).toEqual({ status: "completed", entityId: `${businessId}:1` });
    expect(queueDailyOperatorSummaries).toHaveBeenCalledWith(domain, { businessId });
  });

  it("does not call a provider when another worker owns the notification lease", async () => {
    const businessId = randomUUID();
    const notificationId = randomUUID();
    vi.mocked(claimNotificationDelivery).mockResolvedValue(false);
    const sendSms = vi.fn();

    const result = await handleJob({ ...notificationJob({ notificationId }), businessId }, {
      domain: { db: undefined as never },
      twilio: { sendSms },
    });

    expect(result).toEqual({ status: "skipped", entityId: notificationId });
    expect(sendSms).not.toHaveBeenCalled();
    expect(resolveNotificationDelivery).not.toHaveBeenCalled();
  });

  it("runs a notification again when the lease of a crashed send ends", async () => {
    const businessId = randomUUID();
    const notificationId = randomUUID();
    const deliveryId = randomUUID();
    const retryAt = new Date(Date.now() + 240_000);
    const domain = { db: undefined as never };
    vi.mocked(claimNotificationDelivery).mockResolvedValue(false);
    vi.mocked(notificationLeaseEndsAt).mockResolvedValue(retryAt);
    vi.mocked(claimOperatorNotificationDelivery).mockResolvedValue(false);
    vi.mocked(operatorNotificationLeaseEndsAt).mockResolvedValue(retryAt);
    const sendSms = vi.fn();

    await expect(handleJob({ ...notificationJob({ notificationId }), businessId }, { domain, twilio: { sendSms } })).resolves.toEqual({ status: "deferred", entityId: notificationId, retryAt });
    await expect(handleJob({ ...notificationJob({ operatorDeliveryId: deliveryId }), businessId }, { domain, twilio: { sendSms } })).resolves.toEqual({ status: "deferred", entityId: deliveryId, retryAt });
    expect(notificationLeaseEndsAt).toHaveBeenCalledWith(domain, { businessId, notificationId });
    expect(operatorNotificationLeaseEndsAt).toHaveBeenCalledWith(domain, { businessId, deliveryId });
    expect(sendSms).not.toHaveBeenCalled();
  });

  it("releases the notification lease when provider delivery fails", async () => {
    const businessId = randomUUID();
    const notificationId = randomUUID();
    vi.mocked(claimNotificationDelivery).mockResolvedValue(true);
    vi.mocked(resolveNotificationDelivery).mockResolvedValue({
      kind: "ready",
      delivery: {
        notificationId,
        businessId,
        channel: "sms",
        kind: "appointment_confirmation",
        relatedId: "appointment_1",
        to: "+15555550123",
        from: "+15555550124",
        subject: "Appointment confirmed",
        body: "Your appointment is confirmed.",
      },
    });
    const error = new Error("provider unavailable");
    const sendSms = vi.fn().mockRejectedValue(error);

    await expect(handleJob({ ...notificationJob({ notificationId }), businessId }, {
      domain: { db: undefined as never },
      twilio: { sendSms },
    })).rejects.toThrow(error);
    expect(transitionProcessingNotification).toHaveBeenCalledWith({ db: undefined as never }, { businessId, notificationId }, "pending");
  });

  it("stops retrying a text Twilio rejects for good, such as a country the account can't text", async () => {
    const businessId = randomUUID();
    const notificationId = randomUUID();
    vi.mocked(claimNotificationDelivery).mockResolvedValue(true);
    vi.mocked(resolveNotificationDelivery).mockResolvedValue({
      kind: "ready",
      delivery: { notificationId, businessId, channel: "sms", kind: "booking_confirmation", relatedId: "appointment_1", to: "+381695021111", from: "+14165550124", subject: "Appointment confirmed", body: "Your appointment is confirmed." },
    });
    const sendSms = vi.fn().mockRejectedValue(Object.assign(new Error("Permission to send an SMS has not been enabled for the region"), { code: 21408, status: 400 }));

    await expect(handleJob({ ...notificationJob({ notificationId }), businessId }, { domain: { db: undefined as never }, twilio: { sendSms } })).resolves.toEqual({ status: "skipped", entityId: notificationId });
    expect(transitionProcessingNotification).toHaveBeenCalledWith({ db: undefined as never }, { businessId, notificationId }, "failed");
    expect(transitionProcessingNotification).not.toHaveBeenCalledWith(expect.anything(), expect.anything(), "pending");
    expect(recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "notification.delivery_failed", businessId }));
  });

  it("emits workflow.started for an event-driven business-scoped job", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(claimNotificationDelivery).mockResolvedValue(false);

    await handleJob({ ...notificationJob({}), businessId }, { domain });

    expect(recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      name: "workflow.started",
      businessId,
      properties: { workflowName: "notification.dispatch", scope: "business" },
    }));
    expect(recordProductEvent).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "workflow.failed" }));
  });

  it("does not emit workflow.started for a scheduled maintenance tick", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(queueDailyOperatorSummaries).mockResolvedValue({ eligible: 0, queued: 0 });

    const result = await handleJob({
      ...notificationJob({}),
      type: "notification.dailySummary",
      queue: "maintenance",
      businessId,
      scheduled: true,
      recurring: true,
    }, { domain });

    expect(result).toEqual({ status: "skipped", entityId: `${businessId}:0` });
    expect(recordProductEvent).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "workflow.started" }));
  });

  it("does not make a scheduled telemetry flush generate telemetry about itself", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    const capture = vi.fn();
    vi.mocked(loadPendingProductEvents).mockResolvedValue([]);

    const result = await handleJob({
      ...notificationJob({}),
      type: "telemetry.flush",
      queue: "maintenance",
      businessId,
      scheduled: true,
      recurring: true,
    }, { domain, productAnalytics: { capture } });

    expect(result).toEqual({ status: "skipped", entityId: businessId });
    expect(capture).not.toHaveBeenCalled();
    expect(recordProductEvent).not.toHaveBeenCalled();
  });

  it("keeps workflow.started for delayed jobs whose type also has a recurring schedule", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(queueDailyOperatorSummaries).mockResolvedValue({ eligible: 0, queued: 0 });

    await handleJob({
      ...notificationJob({}),
      type: "notification.dailySummary",
      queue: "maintenance",
      businessId,
      scheduled: true,
    }, { domain });

    expect(recordProductEvent).toHaveBeenCalledWith(domain, expect.objectContaining({
      name: "workflow.started",
      businessId,
      properties: { workflowName: "notification.dailySummary", scope: "business" },
    }));
  });

  it("still emits workflow.failed when a scheduled maintenance job fails", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    const error = new Error("summary failed");
    vi.mocked(queueDailyOperatorSummaries).mockRejectedValueOnce(error);

    await expect(handleJob({
      ...notificationJob({}),
      type: "notification.dailySummary",
      queue: "maintenance",
      businessId,
      scheduled: true,
      recurring: true,
    }, { domain })).rejects.toThrow(error);

    expect(recordProductEvent).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "workflow.started" }));
    expect(recordProductEvent).toHaveBeenCalledWith(domain, expect.objectContaining({
      name: "workflow.failed",
      businessId,
      properties: { workflowName: "notification.dailySummary", scope: "business" },
    }));
  });

  it("emits workflow.failed and notification.delivery_failed when a notification provider fails", async () => {
    const businessId = randomUUID();
    const notificationId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(claimNotificationDelivery).mockResolvedValue(true);
    vi.mocked(resolveNotificationDelivery).mockResolvedValue({
      kind: "ready",
      delivery: {
        notificationId,
        businessId,
        channel: "sms",
        kind: "appointment_reminder",
        relatedId: "appointment_9",
        to: "+15555550123",
        from: "+15555550124",
        subject: "Appointment reminder",
        body: "Reminder.",
      },
    });
    const error = new Error("provider unavailable");
    const sendSms = vi.fn().mockRejectedValue(error);

    await expect(handleJob({ ...notificationJob({ notificationId }), businessId }, { domain, twilio: { sendSms } })).rejects.toThrow(error);

    expect(recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      name: "workflow.started",
      businessId,
      properties: { workflowName: "notification.dispatch", scope: "business" },
    }));
    expect(recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      name: "workflow.failed",
      businessId,
      properties: { workflowName: "notification.dispatch", scope: "business" },
    }));
    expect(recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      name: "notification.delivery_failed",
      businessId,
      properties: { kind: "appointment_reminder", appointmentId: "appointment_9" },
    }));
  });

  it("does not emit durable workflow events for global jobs", async () => {
    const domain = { db: undefined as never };
    vi.mocked(expireProspectDemos).mockResolvedValue(0);

    await handleJob({
      jobId: randomUUID(),
      type: "prospectDemo.expire",
      queue: "maintenance",
      businessId: null,
      payload: {},
      trace: {},
      idempotencyKey: "prospect-demo-expiry",
      scheduled: true,
    }, { domain });

    expect(recordProductEvent).not.toHaveBeenCalled();
  });

  it("emits notification.delivery_failed with the operator event kind", async () => {
    const businessId = randomUUID();
    const deliveryId = randomUUID();
    const domain = { db: undefined as never };
    vi.mocked(claimOperatorNotificationDelivery).mockResolvedValue(true);
    vi.mocked(loadOperatorNotificationDelivery).mockResolvedValue({ id: deliveryId, businessId, userId: randomUUID(), eventKind: "voiceMessage", eventKey: "voice:1", channel: "email", status: "processing", destination: "operator@example.test", sender: null, subject: "New message", body: "A caller left a message.", providerMessageId: null, scheduledFor: new Date(), sentAt: null, contentExpiresAt: new Date(), lastError: null, createdAt: new Date(), updatedAt: new Date(), businessName: "Maple Dental" });
    const error = new Error("smtp down");
    const sendTemplate = vi.fn().mockRejectedValue(error);

    await expect(handleJob({ ...notificationJob({ operatorDeliveryId: deliveryId }), businessId }, { domain, email: { sendTemplate } })).rejects.toThrow(error);

    expect(recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      name: "notification.delivery_failed",
      businessId,
      properties: { kind: "voiceMessage" },
    }));
  });

  it("samples a tenant outbox backlog and records a durable product event only when non-empty", async () => {
    const businessId = randomUUID();
    const domain = { db: undefined as never };
    const backlogJob = {
      jobId: randomUUID(),
      type: "outbox.backlogSample" as const,
      queue: "maintenance" as const,
      businessId,
      payload: {},
      trace: {},
      idempotencyKey: `test:${randomUUID()}`,
      scheduled: true,
      recurring: true,
    };

    vi.mocked(countPublishableOutboxMessages).mockResolvedValue(0);
    const idle = await handleJob(backlogJob, { domain });

    expect(idle).toEqual({ status: "skipped", entityId: `${businessId}:0` });
    expect(countPublishableOutboxMessages).toHaveBeenCalledWith(domain, { businessId });
    expect(recordProductEvent).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "ops.outbox.backlog_sample" }));

    vi.mocked(countPublishableOutboxMessages).mockResolvedValue(4);
    const backlogged = await handleJob(backlogJob, { domain });

    expect(backlogged).toEqual({ status: "completed", entityId: `${businessId}:1_9` });
    expect(recordProductEvent).toHaveBeenCalledWith(domain, expect.objectContaining({
      name: "ops.outbox.backlog_sample",
      businessId,
      distinctId: `system:business:${businessId}`,
      actorType: "worker",
      properties: { backlogBucket: "1_9" },
    }));
  });
});
