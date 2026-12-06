import { createHash, randomUUID } from "node:crypto";
import Redis from "ioredis";
import { UnrecoverableError } from "bullmq";
import { and, eq, inArray, isNull, lte, ne, or } from "drizzle-orm";

import { hasSummarizableTranscript, type BusinessHoursExtractor, type BusinessSummarizer, type CallSummarizer, type ConversationTranslator } from "@lobbystack/agent-core";
import { realtimeEventSchema, type JobEnvelope } from "@lobbystack/contracts";
import { normalizeInterfaceLocale, permanentSmsErrorCode, smsErrorCode } from "@lobbystack/shared";
import { appointments, calls, contacts, enqueueOutbox, knowledgeChunks, knowledgeDocuments, messages, notifications, phoneNumbers, storageObjects, websiteIngestionJobs, withBusinessTransaction, type Database } from "@lobbystack/db";
import { enqueueKnowledgeDerivedRefresh, loadBusinessHoursInput, loadBusinessSummaryInput, markBusinessHoursChecked, resetGeneratedBusinessSummary, saveGeneratedBusinessHours, saveGeneratedBusinessSummary } from "@lobbystack/domain";
import { claimAppointmentChangeOtp, claimNotificationDelivery, claimSmsDelivery, countPublishableOutboxMessages, deleteCallRecording, deleteCallRecordingForRetention, deleteExpiredObjectsForBusiness, deleteSentProductEventsBefore, enqueueBillingUsageSync, expireProspectDemos, finalizeConversationSession, loadCallSummaryInput, generateAffiliatePayoutRun, indexCrawledWebsitePage, indexDocumentText, loadAppointmentChangeOtpTarget, loadPendingProductEvents, loadSmsDeliveryTarget, markAppointmentChangeOtpSent, markCalendarConnectionSync, markKnowledgeDocumentFailed, markNotificationSent, cancelRetiredPhoneVerificationSend, markProductEventsSent, reconcileResendProviderEvent, recordAiGenerationEvent, recordCallProviderPricing, loadLiveCallForPricing, recordProductEvent, recordSmsProviderPricing, refreshBusinessSnapshot, releaseAppointmentChangeOtp, releaseSmsDelivery, markSmsFailed, resolveNotificationDelivery, runPrivacyRetentionSweep, setTransferState, transitionProcessingNotification, updateAppointmentSyncState, updateNotificationDeliveryStatus, updateOperatorNotificationDeliveryStatus, upsertBusyBlocks, markSmsSent, chunkText, upsertWebsiteDocument, queueOnboardingFollowupEmail, type DurableAiUsage, type GeneratedCallSummary, type OnboardingFollowupSender } from "@lobbystack/domain";
import { claimOperatorNotificationDelivery, notificationLeaseEndsAt, operatorNotificationLeaseEndsAt, smsDeliveryLeaseEndsAt, correctAlertSmsUsage, estimateSmsSegments, loadOperatorNotificationDelivery, markFeedbackEmailFailed, markFeedbackEmailSent, markOperatorNotificationFailed, markOperatorNotificationSent, markOperatorNotificationSkipped, queueDailyOperatorSummaries, releaseOperatorNotificationDelivery, reserveAlertSmsUsage } from "@lobbystack/domain";
import { CALL_TRANSCRIPT_EVENT, loadCallTranscriptEmail } from "@lobbystack/domain";
import { claimNumberProvisioning, completeNumberProvisioning, failNumberProvisioning, numberProvisioningLeaseEndsAt } from "@lobbystack/domain";
import { enforceReceptionistAllowance, queueStarterFactsRefreshInTransaction } from "@lobbystack/domain";
import { deploymentAppName, issueOperatorPhoneVerificationCode, markOperatorPhoneVerificationCodeSent, releaseOperatorPhoneVerificationCodeSend, verificationCodeSmsBody } from "@lobbystack/domain";
import { createWebhookSender, processWebhookDelivery, pruneApiHistory, type WebhookSender } from "@lobbystack/domain";
import { LIVE_RECORDING_ATTEMPTS, listBusinessesWithOpenLiveCalls, listOpenLiveCalls, liveCallHasRecording, persistCallRecording, retryLiveCallRecording, type OpenLiveCall } from "@lobbystack/domain";
import { expireTeamRequest } from "@lobbystack/domain";
import { recordUnansweredQuestion, type UnansweredQuestionChannel } from "@lobbystack/domain";
import { isBusinessDeleted } from "@lobbystack/domain";
import { PROVIDER_PRICE_RECHECKS, recheckProviderPrice } from "@lobbystack/domain";
import type { DomainContext } from "@lobbystack/domain";
import { callTranscriptSubject, cancellationSubject, invitationSubject, packReminderSubject, permanentSmtpRefusal, promoEndingSubject, type SmtpEmailProvider } from "@lobbystack/providers/email/smtp";
import type { BillingProvider } from "@lobbystack/providers/billing/types";
import type { PolarSnapshot } from "@lobbystack/providers/polar/polarCatalog";
import type { StripeSnapshot } from "@lobbystack/providers/stripe/catalog";
import type { RuntimeStorageProvider } from "@lobbystack/providers/storage/provider";
import type { TwilioProvider } from "@lobbystack/providers/twilio/twilioProvider";
import type OpenAI from "openai";
import { ExtractionLimitError, extractDocumentTextInChildProcess, type OcrRecorder } from "./documentExtraction";
import { keepOpeningsRecorded, type GreetingRecordings } from "./greetingRecordings";
import { isLivePrototypeEnabled, type LiveRecoveryOutcome } from "./liveCalls";
import { reconcileBusinessCalendar, syncAppointmentCalendar, type CalendarOperations } from "./calendarJobs";
import { translateCallForSummary } from "./conversationTranslations";
import { jobModules, type JobModuleDependencies } from "./jobModules";
import { getMeter, logEvent, reportError, reportWarning, withCallContext } from "@lobbystack/telemetry/node";
import { bucketOutboxBacklog, getPostHogDistinctIdForBusinessSystem, redactTelemetryProperties, type TelemetryProperties } from "@lobbystack/telemetry";
import { refreshActivity } from "./activity";
import { billingJobs } from "./billing";
import { starterKnowledgeJobs } from "./starterKnowledge";
import { businessIdOrThrow } from "./jobInput";

const ragMeter = getMeter("lobbystack-rag");
const extractionDuration = ragMeter.createHistogram("rag.extraction.duration_ms", { unit: "ms" });
const ocrDuration = ragMeter.createHistogram("rag.ocr.duration_ms", { unit: "ms" });
const recordOcr: OcrRecorder = (durationMs, attributes) => ocrDuration.record(durationMs, attributes);
const chunkCount = ragMeter.createHistogram("rag.chunk.count", { unit: "{chunk}" });
const embeddingDuration = ragMeter.createHistogram("rag.embedding.duration_ms", { unit: "ms" });
const embeddingFailures = ragMeter.createCounter("rag.embedding.failures", { unit: "{failure}" });
const indexDuration = ragMeter.createHistogram("rag.index.duration_ms", { unit: "ms" });
const sentProductEventRetentionMs = 7 * 24 * 60 * 60_000;
const sentProductEventRetentionBatchSize = 1_000;
const sentProductEventRetentionMaxBatches = 10;
const sentProductEventRetentionContinuationDelayMs = 10_000;
// The admin attaches a worker within seconds of a call's start, so a call this
// old with no attach lock has lost its worker.
const ORPHANED_LIVE_CALL_MIN_AGE_MS = 60_000;

export type JobExecution = {
  isFinalAttempt?: boolean;
  queueJobId?: string;
  queuedAtMs?: number;
};

type ProductEventRetentionContinuation = {
  before: Date;
  chainId: string;
  sequence: number;
};

export type WorkerDependencies = {
  domain: DomainContext;
  storage?: RuntimeStorageProvider;
  email?: Pick<SmtpEmailProvider, "sendTemplate">;
  twilio?: Pick<TwilioProvider, "sendSms"> & Partial<Pick<TwilioProvider, "getMessagePricing" | "getCallPricing" | "findTrunkCall" | "releasePhoneNumber" | "verifyPhone" | "findOwnedPhoneNumber" | "purchasePhoneNumber" | "addNumberToSipTrunk">>;
  twilioAlerts?: Pick<TwilioProvider, "sendSms"> & { from: string };
  /** The deployment's billing provider (ADR 0010), from createBillingProvider. Without it, billing jobs wait or report the provider unavailable. */
  billing?: BillingProvider;
  /** Reads the deployment's Polar organization for the daily billing check, with the worker's POLAR_ACCESS_TOKEN. */
  billingCatalog?: { provider: "polar"; readSnapshot(options: { webhooks: false }): Promise<PolarSnapshot> } | { provider: "stripe"; readSnapshot(options: { webhooks: false }): Promise<StripeSnapshot> };
  embeddings?: { fingerprint?: string; embed(values: string[], onUsage?: (usage: DurableAiUsage) => Promise<void> | void): Promise<number[][]> };
  crawler?: { crawl(input: { url: string; limit?: number }): Promise<Array<{ url: string; title?: string; markdown?: string }>> };
  calendar?: CalendarOperations;
  productAnalytics?: { capture(events: Array<{ event: string; distinctId: string; properties: Record<string, unknown>; timestamp: string }>): Promise<void> };
  realtime?: Redis;
  /** Downloads OpenAI's stored recording of a GPT-Live session. */
  liveSessions?: Pick<OpenAI["live"]["sessions"], "downloadRecording">;
  /** Takes over an open GPT-Live call in this worker process, when its own worker died. */
  recoverLiveCall?: (call: OpenLiveCall) => Promise<LiveRecoveryOutcome>;
  /** Records each receptionist's call opening ahead of its calls; unset with LIVE_RECORDED_GREETING=false. */
  greetingRecordings?: GreetingRecordings;
  /**
   * Queues a `live.recordGreetings` job for one business on the maintenance
   * queue, once per snapshot version, so a refresh doesn't wait for GPT-Live
   * to record its openings.
   */
  queueOpeningRecordings?: (input: { businessId: string; version: string }) => Promise<void>;
  /** Every business, and whether it's active (listSchedulerBusinesses), for sweeps that cover them all. */
  listBusinesses?: () => Promise<Array<{ id: string; active: boolean }>>;
  /** Writes the one-line call summary. Without it, calls keep the transcript heuristic. */
  callSummarizer?: CallSummarizer;
  /** Translates call turns and messages into the business's translation language. Without it, conversations stay untranslated. */
  conversationTranslator?: ConversationTranslator;
  businessSummarizer?: BusinessSummarizer;
  businessHoursExtractor?: BusinessHoursExtractor;
  /** Sends one signed webhook. Defaults to the SSRF-guarded HTTPS sender. */
  webhookSender?: WebhookSender;
  /** Founder check-in sender. Without it, onboarding follow-up jobs are skipped. */
  onboardingFollowupSender?: OnboardingFollowupSender;
  enqueueProductEventRetentionContinuation?: (input: {
    businessId: string;
    before: Date;
    chainId: string;
    sequence: number;
    availableAt: Date;
  }) => Promise<void>;
} & JobModuleDependencies;

export type JobResult = { status: "completed" | "skipped"; entityId?: string } | { status: "deferred"; entityId: string; retryAt: Date };

// A worker killed mid-send leaves the row leased, and BullMQ re-runs the job
// before the lease ends. Run it again once the lease ends instead of dropping it.
function retryAfterLease(leaseEndsAt: Date | null, entityId: string): JobResult {
  return leaseEndsAt ? { status: "deferred", entityId, retryAt: leaseEndsAt } : { status: "skipped", entityId };
}

// Twilio fills in a text's or call's price some time after it ends, so a
// missing price means "look again later", not a failed job. Once the rechecks
// run out, it's reported as a warning: the only loss is a figure in the cost
// reports.
async function handleMissingPrice(dependencies: WorkerDependencies, job: JobEnvelope, execution: JobExecution, input: { topic: "sms.syncPrice" | "call.syncPrice"; entityId: string; missing: Error }): Promise<JobResult> {
  const businessId = businessIdOrThrow(job);
  const recheck = Number(job.payload.priceRecheck) || 0;
  if (recheck < PROVIDER_PRICE_RECHECKS) {
    await recheckProviderPrice(dependencies.domain, { topic: input.topic, businessId, entityId: input.entityId, payload: job.payload, recheck: recheck + 1 });
    return { status: "skipped", entityId: `${input.entityId}:recheck:${recheck + 1}` };
  }
  await reportWarning(input.missing, { operation: `job.${input.topic}`, jobType: input.topic, ...(execution.queueJobId ? { jobId: execution.queueJobId } : {}), rechecks: recheck });
  return { status: "skipped", entityId: input.entityId };
}

// Without Redis there's nowhere to keep a recording.
function recordsOpenings(dependencies: WorkerDependencies): dependencies is WorkerDependencies & { greetingRecordings: GreetingRecordings } {
  return Boolean(dependencies.greetingRecordings) && isLivePrototypeEnabled() && dependencies.realtime?.status === "ready";
}

// Keeps a business's call openings recorded ahead of its calls. A failure
// only means its next call opens with the greeting command.
async function keepOpeningsAhead(dependencies: WorkerDependencies, businessId: string, options: { phoneOnly?: boolean } = {}): Promise<boolean> {
  if (!recordsOpenings(dependencies)) return false;
  return await keepOpeningsRecorded(dependencies.greetingRecordings, dependencies.domain, businessId, options).catch(async (error: unknown) => {
    await reportWarning(error, { operation: "live.keep_greeting_recording", businessId });
    return false;
  });
}

type JobWorkflowScope = "business" | "global";

function jobWorkflowScope(job: JobEnvelope): JobWorkflowScope {
  return job.businessId ? "business" : "global";
}

function productEventRetentionContinuation(job: JobEnvelope): ProductEventRetentionContinuation | undefined {
  if (job.payload.productEventRetentionContinuation !== true) return undefined;
  const before = typeof job.payload.retentionBefore === "string" ? new Date(job.payload.retentionBefore) : new Date(Number.NaN);
  const chainId = typeof job.payload.retentionChainId === "string" ? job.payload.retentionChainId : "";
  const sequence = typeof job.payload.retentionSequence === "number" ? job.payload.retentionSequence : Number.NaN;
  if (Number.isNaN(before.getTime()) || !/^[a-f0-9]{32}$/.test(chainId) || !Number.isSafeInteger(sequence) || sequence < 1) {
    throw new Error("Invalid product event retention continuation payload.");
  }
  return { before, chainId, sequence };
}

/**
 * Emits workflow lifecycle telemetry for a single job dispatch.
 *
 * The durable product-event sink (`recordProductEvent`) is business-scoped: it
 * runs inside `withBusinessTransaction` and reads the business row for the
 * deployment mode, and `product_events` is protected by RLS. It cannot persist
 * a row with a null `business_id`, so global jobs (for example
 * `affiliate.generatePayoutRun` or `prospectDemo.expire`) are deliberately not
 * emitted here. Persisting global workflow events requires a global-safe
 * durable sink or migration, which is out of scope for this phase; the scope is
 * carried in the signature so a global sink can be wired later without changing
 * call sites.
 */
async function recordWorkflowEvent(
  dependencies: WorkerDependencies,
  job: JobEnvelope,
  name: "workflow.started" | "workflow.failed",
  scope: JobWorkflowScope,
): Promise<void> {
  if (scope !== "business" || !job.businessId) return;
  // Recurring maintenance jobs run for every tenant, often every minute, even
  // when there is no work. Persist failures, but do not turn every scheduler
  // tick or retention continuation into another durable product event. Delayed
  // event-driven jobs remain observable because `scheduled` is not used here.
  if (name === "workflow.started" && (job.recurring === true || job.payload.productEventRetentionContinuation === true)) return;
  try {
    await recordProductEvent(dependencies.domain, {
      name,
      businessId: job.businessId,
      distinctId: getPostHogDistinctIdForBusinessSystem(job.businessId),
      actorType: "worker",
      properties: { workflowName: job.type, scope },
    });
  } catch {
    // Workflow telemetry is best-effort and must never change job execution.
  }
}

async function recordNotificationDeliveryFailed(
  dependencies: WorkerDependencies,
  input: { businessId: string; kind: string; appointmentId?: string },
): Promise<void> {
  try {
    await recordProductEvent(dependencies.domain, {
      name: "notification.delivery_failed",
      businessId: input.businessId,
      distinctId: getPostHogDistinctIdForBusinessSystem(input.businessId),
      actorType: "worker",
      properties: { kind: input.kind, ...(input.appointmentId ? { appointmentId: input.appointmentId } : {}) },
    });
  } catch {
    // Notification failure telemetry is best-effort and must not mask the provider error.
  }
}


/**
 * Emits a durable outbox backlog sample for one tenant. `recordProductEvent`
 * injects `deploymentMode`; `backlogBucket` comes from the tenant-scoped count.
 * Backlog telemetry is best-effort and must never change job execution.
 */
async function recordOutboxBacklogSample(
  dependencies: WorkerDependencies,
  input: { businessId: string; backlog: number },
): Promise<void> {
  try {
    await recordProductEvent(dependencies.domain, {
      name: "ops.outbox.backlog_sample",
      businessId: input.businessId,
      distinctId: getPostHogDistinctIdForBusinessSystem(input.businessId),
      actorType: "worker",
      properties: { backlogBucket: bucketOutboxBacklog(input.backlog) },
    });
  } catch {
    // Outbox backlog telemetry is best-effort and must not mask job failures.
  }
}

function twilioStatusCallback(input: { messageId?: string; notificationId?: string; operatorDeliveryId?: string }): string | undefined {
  const configured = process.env.TWILIO_STATUS_CALLBACK_URL;
  if (!configured) return undefined;
  try {
    const url = new URL(configured);
    if (input.messageId) url.searchParams.set("messageId", input.messageId);
    if (input.notificationId) url.searchParams.set("notificationId", input.notificationId);
    if (input.operatorDeliveryId) url.searchParams.set("operatorDeliveryId", input.operatorDeliveryId);
    return url.toString();
  } catch {
    return configured;
  }
}

/**
 * The Twilio account that sends from this number. The shared sender, which
 * texts operator alerts, appointment texts and codes for cloud businesses
 * without a number of their own, goes through the alert account that owns
 * it; any other number through the default account.
 */
function smsProviderFor(dependencies: WorkerDependencies, from: string | null | undefined): Pick<TwilioProvider, "sendSms"> | undefined {
  return from && dependencies.twilioAlerts?.from === from ? dependencies.twilioAlerts : dependencies.twilio;
}

function twilioStatusCallbackOption(input: { messageId?: string; notificationId?: string; operatorDeliveryId?: string }): { statusCallback: string } | Record<string, never> {
  const statusCallback = twilioStatusCallback(input);
  return statusCallback ? { statusCallback } : {};
}

export async function handleJob(job: JobEnvelope, dependencies: WorkerDependencies, execution: JobExecution = {}): Promise<JobResult> {
  const scope = jobWorkflowScope(job);
  await recordWorkflowEvent(dependencies, job, "workflow.started", scope);
  try {
    return await dispatchJob(job, dependencies, execution);
  } catch (error) {
    await recordWorkflowEvent(dependencies, job, "workflow.failed", scope);
    throw error;
  }
}

async function dispatchJob(job: JobEnvelope, dependencies: WorkerDependencies, execution: JobExecution = {}): Promise<JobResult> {
  const businessId = job.businessId;
  switch (job.type) {
    case "knowledge.loadStarter": case "knowledge.refreshStarterFacts": case "knowledge.upgradeStarter":
      return await starterKnowledgeJobs[job.type](job, dependencies, execution);
    case "phoneVerification.send": {
      // Retired onboarding step. Drain a queued send without contacting a
      // personal phone or re-entering the removed verification stages.
      const businessId = businessIdOrThrow(job);
      const attemptId = String(job.payload.attemptId ?? "");
      if (!attemptId) return { status: "skipped", entityId: attemptId };
      await cancelRetiredPhoneVerificationSend(dependencies.domain, { businessId, attemptId });
      return { status: "skipped", entityId: attemptId };
    }
    case "phoneVerification.sendCode": {
      // Texts the code an operator requested to verify the phone for SMS
      // alerts. The code exists only in memory here; the attempt keeps its hash.
      const businessId = businessIdOrThrow(job);
      const attemptId = String(job.payload.attemptId ?? "");
      if (!attemptId) return { status: "skipped", entityId: attemptId };
      const target = await issueOperatorPhoneVerificationCode(dependencies.domain, { businessId, attemptId });
      if (!target) {
        // A retry after the text went out but before the attempt was marked
        // sent finds it still processing with a code. Finish the mark rather
        // than leave the code screen waiting.
        await markOperatorPhoneVerificationCodeSent(dependencies.domain, { businessId, attemptId });
        return { status: "skipped", entityId: attemptId };
      }
      const sender = smsProviderFor(dependencies, target.from);
      if (!sender) {
        await releaseOperatorPhoneVerificationCodeSend(dependencies.domain, { businessId, attemptId, retry: false, error: "Alert SMS delivery is not configured." });
        return { status: "skipped", entityId: attemptId };
      }
      const body = verificationCodeSmsBody(target.code, await deploymentAppName(dependencies.domain.db), normalizeInterfaceLocale(String(job.payload.locale ?? "")) ?? "en");
      // The code goes out from the alert sender, so it counts against the alert SMS quota.
      const usageSourceKey = `alert_sms:phone_verification:${attemptId}`;
      const segments = estimateSmsSegments(body);
      let usageEventId: string | undefined;
      if (dependencies.domain.db) {
        const reservation = await reserveAlertSmsUsage(dependencies.domain, { businessId, sourceKey: usageSourceKey, estimatedSegments: segments });
        if (!reservation.allowed) {
          await releaseOperatorPhoneVerificationCodeSend(dependencies.domain, { businessId, attemptId, retry: false, error: reservation.errorCode ?? "Alert SMS quota reached." });
          return { status: "skipped", entityId: attemptId };
        }
        usageEventId = reservation.usageEventId;
      }
      try {
        await sender.sendSms({ to: target.to, from: target.from, body });
      } catch (error) {
        if (dependencies.domain.db) await correctAlertSmsUsage(dependencies.domain, { businessId, sourceKey: usageSourceKey, segments: 0 }).catch(() => undefined);
        const permanentCode = permanentSmsErrorCode(error);
        const retry = !permanentCode && execution.isFinalAttempt === false;
        await releaseOperatorPhoneVerificationCodeSend(dependencies.domain, { businessId, attemptId, retry, error: permanentCode ? `Twilio error ${permanentCode}.` : "Verification delivery failed." });
        // Twilio rejects this number on every attempt, so don't retry.
        if (permanentCode) return { status: "skipped", entityId: attemptId };
        throw error;
      }
      await markOperatorPhoneVerificationCodeSent(dependencies.domain, { businessId, attemptId });
      // No delivery report comes back for a code, so its estimate settles the usage.
      if (usageEventId) await enqueueBillingUsageSync(dependencies.domain, { businessId, usageEventId: await correctAlertSmsUsage(dependencies.domain, { businessId, sourceKey: usageSourceKey, segments }) });
      return { status: "completed", entityId: attemptId };
    }
    case "snapshot.refresh": {
      const businessId = businessIdOrThrow(job);
      const version = await refreshBusinessSnapshot(dependencies.domain, { businessId });
      // A changed opening, such as a new receptionist's, is recorded before
      // its next call, in a job of its own, since recording each takes GPT-Live
      // 10 seconds or more. A failure to queue it only means that call opens
      // with the greeting command.
      if (recordsOpenings(dependencies) && dependencies.queueOpeningRecordings) {
        await dependencies.queueOpeningRecordings({ businessId, version }).catch(async (error: unknown) => {
          await reportWarning(error, { operation: "live.queue_greeting_recordings", businessId });
        });
      }
      return { status: "completed", entityId: version };
    }
    case "receptionists.enforceAllowance": {
      // A plan change paused the newest receptionists past the plan's number.
      const businessId = businessIdOrThrow(job);
      const paused = await enforceReceptionistAllowance(dependencies.domain, { businessId });
      return { status: paused.length ? "completed" : "skipped", entityId: String(paused.length) };
    }
    case "business.generateSummary":
      return await generateBusinessSummary(dependencies, { businessId: businessIdOrThrow(job), force: job.payload.force === true });
    case "business.extractHours":
      return await extractBusinessHours(dependencies, { businessId: businessIdOrThrow(job) });
    case "knowledge.extractDocument": {
      const businessId = businessIdOrThrow(job);
      const documentId = String(job.payload.documentId);
      const source = await loadKnowledgeSource(dependencies.domain.db, { businessId, documentId });
      if (!source || !dependencies.storage) return { status: "skipped", entityId: documentId };
      let body: Uint8Array;
      try {
        body = await dependencies.storage.getObject({ key: source.objectKey });
      } catch (error) {
        await markKnowledgeDocumentFailed(dependencies.domain, { businessId, documentId });
        throw error;
      }
      let text: string;
      try {
        const extractionStartedAt = performance.now();
        text = await extractDocumentTextInChildProcess({ body, contentType: source.contentType }, recordOcr);
        extractionDuration.record(performance.now() - extractionStartedAt, { content_type: source.contentType.split(";", 1)[0] ?? "unknown" });
      } catch (error) {
        // A document that passed the memory cap or the deadline passes it again on every attempt,
        // and each attempt costs the machine that memory again, so this one stops here (AUDIT-025).
        const permanent = error instanceof ExtractionLimitError;
        if (permanent || execution.isFinalAttempt !== false) await markKnowledgeDocumentFailed(dependencies.domain, { businessId, documentId, error: "We couldn't read the text in this document." });
        throw permanent ? new UnrecoverableError(error.message) : error;
      }
      const result = await indexKnowledgeText(dependencies, { businessId, documentId, text });
      return { status: "completed", entityId: `${documentId}:${result.chunkCount}` };
    }
    case "knowledge.crawlWebsite": {
      const url = String(job.payload.url ?? job.payload.websiteUrl ?? "").trim();
      const documentId = typeof job.payload.documentId === "string" ? job.payload.documentId : undefined;
      const websiteIngestionJobId = typeof job.payload.websiteIngestionJobId === "string" ? job.payload.websiteIngestionJobId : undefined;
      const source = documentId ? await withBusinessTransaction(dependencies.domain.db, { businessId: businessIdOrThrow(job), actorType: "worker" }, async (tx) => (await tx.select({ revision: knowledgeDocuments.revision, status: knowledgeDocuments.status }).from(knowledgeDocuments).where(and(eq(knowledgeDocuments.id, documentId), eq(knowledgeDocuments.businessId, businessIdOrThrow(job)))).limit(1))[0]) : undefined;
      if (documentId && (!source || source.status !== "processing" || (typeof job.payload.revision === "number" && source.revision !== job.payload.revision))) return { status: "skipped", entityId: documentId };
      const importGuard = documentId && source ? { documentId, revision: source.revision } : undefined;

      if (!url || !dependencies.crawler) {
        if (documentId) await markKnowledgeDocumentFailed(dependencies.domain, { businessId: businessIdOrThrow(job), documentId, ...(source ? { expectedRevision: source.revision } : {}), error: "Website crawling is not configured." });
        if (websiteIngestionJobId && !documentId) await updateWebsiteIngestion(dependencies.domain.db, { businessId: businessIdOrThrow(job), websiteIngestionJobId, status: "failed", error: "Website crawling is not configured." });
        return { status: "skipped", entityId: String(job.payload.jobId ?? "") };
      }
      const progress = async (status: string, importedCount = 0, indexedCount = 0) => {
        if (!websiteIngestionJobId) return true;
        return await withBusinessTransaction(dependencies.domain.db, { businessId: businessIdOrThrow(job), actorType: "worker" }, async tx => {
          if (importGuard) {
            const current = (await tx.select({ revision: knowledgeDocuments.revision, status: knowledgeDocuments.status }).from(knowledgeDocuments).where(and(eq(knowledgeDocuments.id, importGuard.documentId), eq(knowledgeDocuments.businessId, businessIdOrThrow(job)))).limit(1).for("update"))[0];
            if (!current || current.revision !== importGuard.revision || current.status !== "processing") return false;
          }
          const changed = await tx.update(websiteIngestionJobs).set({ status, importedCount, indexedCount, updatedAt: new Date() }).where(and(eq(websiteIngestionJobs.id, websiteIngestionJobId), eq(websiteIngestionJobs.businessId, businessIdOrThrow(job)), ne(websiteIngestionJobs.status, "cancelled"), ne(websiteIngestionJobs.status, "completed"))).returning({ id: websiteIngestionJobs.id });
          return changed.length > 0;
        });
      };
      if (!await progress("crawling")) return { status: "skipped", entityId: documentId ?? websiteIngestionJobId ?? "" };
      let pages: Array<{ url: string; title?: string; markdown?: string }>;
      try {
        pages = await dependencies.crawler.crawl({ url, ...(typeof job.payload.limit === "number" ? { limit: job.payload.limit } : {}) });
      } catch (error) {
        if (execution.isFinalAttempt !== false) {
          if (documentId) await markKnowledgeDocumentFailed(dependencies.domain, { businessId: businessIdOrThrow(job), documentId, ...(source ? { expectedRevision: source.revision } : {}), error: "Website crawling failed." });
          if (websiteIngestionJobId && !documentId) await updateWebsiteIngestion(dependencies.domain.db, { businessId: businessIdOrThrow(job), websiteIngestionJobId, status: "failed", error: "Website crawling failed." });
        }
        throw error;
      }
      let indexedChunks = 0;
      let indexedPages = 0;
      if (!await progress("indexing", pages.length)) return { status: "skipped", entityId: documentId ?? websiteIngestionJobId ?? "" };
      for (const page of pages) {
        indexedChunks += await indexWebsitePage(dependencies, businessIdOrThrow(job), page, importGuard, execution.isFinalAttempt === false);
        indexedPages += 1;
        if (!await progress("indexing", pages.length, indexedPages)) return { status: "skipped", entityId: documentId ?? websiteIngestionJobId ?? "" };
      }
      if (indexedChunks === 0 && documentId) {
        await markKnowledgeDocumentFailed(dependencies.domain, { businessId: businessIdOrThrow(job), documentId, ...(source ? { expectedRevision: source.revision } : {}), error: "Website crawl returned no readable content." });
      }
      if (indexedChunks > 0) {
        await withBusinessTransaction(dependencies.domain.db, { businessId: businessIdOrThrow(job), actorType: "worker" }, async tx => {
          if (importGuard) {
            const changed = await tx.update(knowledgeDocuments).set({ status: "indexed", processingProgress: 100, revision: importGuard.revision + 1, updatedAt: new Date() }).where(and(eq(knowledgeDocuments.id, importGuard.documentId), eq(knowledgeDocuments.businessId, businessIdOrThrow(job)), eq(knowledgeDocuments.status, "processing"), eq(knowledgeDocuments.revision, importGuard.revision))).returning({ id: knowledgeDocuments.id });
            if (!changed.length) return;
          }
          if (websiteIngestionJobId) {
            await tx.update(websiteIngestionJobs).set({ status: "completed", importedCount: pages.length, indexedCount: indexedPages, errorCount: 0, lastError: null, updatedAt: new Date() }).where(and(eq(websiteIngestionJobs.id, websiteIngestionJobId), eq(websiteIngestionJobs.businessId, businessIdOrThrow(job)), ne(websiteIngestionJobs.status, "cancelled")));
            await enqueueOutbox(tx, { topic: "snapshot.refresh", businessId: businessIdOrThrow(job), aggregateType: "website_ingestion_job", aggregateId: websiteIngestionJobId, dedupeKey: `website-ingestion:${websiteIngestionJobId}:snapshot:${source?.revision ?? 0}`, payload: { businessId: businessIdOrThrow(job), reason: "website_ingestion_completed" } });
            await enqueueKnowledgeDerivedRefresh(tx, { businessId: businessIdOrThrow(job), reason: "website_ingestion_completed" });
          }
        });
      } else if (websiteIngestionJobId && !documentId) {
        await updateWebsiteIngestion(dependencies.domain.db, { businessId: businessIdOrThrow(job), websiteIngestionJobId, status: "failed", error: "Website crawl returned no readable content." });
      }
      return { status: "completed", entityId: `${String(job.payload.jobId ?? job.jobId)}:${indexedChunks}` };
    }
    case "knowledge.reembedBusiness": {
      const businessId = businessIdOrThrow(job);
      const fingerprint = dependencies.embeddings?.fingerprint;
      if (!dependencies.embeddings || !fingerprint) return { status: "skipped", entityId: businessId };
      const batchSize = 64;
      let reembedded = 0;
      while (true) {
        const rows = await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) =>
          await tx.select({ id: knowledgeChunks.id, content: knowledgeChunks.content })
            .from(knowledgeChunks)
            .where(and(eq(knowledgeChunks.businessId, businessId), or(isNull(knowledgeChunks.embeddingFingerprint), ne(knowledgeChunks.embeddingFingerprint, fingerprint), isNull(knowledgeChunks.embedding), eq(knowledgeChunks.embeddingStatus, "pending"), eq(knowledgeChunks.embeddingStatus, "failed"))))
            .limit(batchSize),
        );
        if (rows.length === 0) break;
        const rowIds = rows.map((row) => row.id);
        let embeddings: number[][];
        try {
          await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => {
            await tx.update(knowledgeChunks).set({ embeddingStatus: "pending", embeddingError: null, updatedAt: new Date() }).where(and(eq(knowledgeChunks.businessId, businessId), inArray(knowledgeChunks.id, rowIds)));
          });
          embeddings = await dependencies.embeddings.embed(rows.map((row) => row.content));
          if (embeddings.length !== rows.length) throw new Error("Embedding provider returned an incomplete re-embedding batch.");
          if (embeddings.some((embedding) => embedding.length !== 1536 || embedding.some((value) => !Number.isFinite(value)) || embedding.every((value) => value === 0))) {
            throw new Error("Embedding provider returned an incompatible re-embedding vector.");
          }
        } catch (error) {
          await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => {
            await tx.update(knowledgeChunks).set({ embeddingStatus: "failed", embeddingError: error instanceof Error ? error.message.slice(0, 1000) : "Embedding failed.", updatedAt: new Date() }).where(and(eq(knowledgeChunks.businessId, businessId), inArray(knowledgeChunks.id, rowIds)));
          });
          throw error;
        }
        await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => {
          for (const [index, row] of rows.entries()) {
            const embedding = embeddings[index];
            if (!embedding) throw new Error("Embedding provider returned an incompatible re-embedding vector.");
            await tx.update(knowledgeChunks).set({ embedding, embeddingFingerprint: fingerprint, embeddingStatus: "completed", embeddingError: null, updatedAt: new Date() }).where(and(eq(knowledgeChunks.id, row.id), eq(knowledgeChunks.businessId, businessId)));
          }
        });
        reembedded += rows.length;
      }
      return { status: reembedded > 0 ? "completed" : "skipped", entityId: `${businessId}:${reembedded}` };
    }
    case "calendar.syncAppointment":
      return await syncAppointmentCalendar(dependencies, { businessId: businessIdOrThrow(job), appointmentId: String(job.payload.appointmentId ?? "") });
    case "calendar.reconcileBusiness":
      return await reconcileBusinessCalendar(dependencies, businessIdOrThrow(job));
    case "email.send":
      if (!dependencies.email) {
        if (["verify_email", "password_reset", "existing_account", "account_setup"].includes(String(job.payload.template))) {
          throw new Error("Authentication email delivery requires SMTP configuration.");
        }
        return { status: "skipped" };
      }
      {
        const template = job.payload.template === "existing_account" || job.payload.template === "account_setup" || job.payload.template === "verify_email" || job.payload.template === "password_reset" || job.payload.template === "invitation" || job.payload.template === "operator_alert" || job.payload.template === "feedback_submission" || job.payload.template === "onboarding_followup" || job.payload.template === "promo_ending" || job.payload.template === "pack_reminder" || job.payload.template === "cancellation_confirm" || job.payload.template === "cancellation_request" || job.payload.template === "cancellation_completed"
          ? job.payload.template
          : "operator_alert";
        const variables = typeof job.payload.variables === "object" && job.payload.variables !== null
          ? Object.fromEntries(Object.entries(job.payload.variables).map(([key, value]) => [key, String(value)]))
          : { message: String(job.payload.message ?? ""), url: String(job.payload.url ?? "") };
        const feedbackSubmissionId = typeof job.payload.feedbackSubmissionId === "string" ? job.payload.feedbackSubmissionId : undefined;
        const appName = await deploymentAppName(dependencies.domain.db);
        try {
          const sent = await dependencies.email.sendTemplate({
            template,
            to: String(job.payload.to ?? job.payload.email ?? ""),
            subject: String(job.payload.subject ?? (template === "invitation" ? invitationSubject(variables, appName) : template === "promo_ending" ? promoEndingSubject(variables) : template === "pack_reminder" ? packReminderSubject(variables) : template === "cancellation_confirm" || template === "cancellation_request" || template === "cancellation_completed" ? cancellationSubject(template, variables) : `${appName} notification`)),
            variables,
            appName,
            idempotencyKey: job.idempotencyKey,
            ...(typeof job.payload.from === "string" && job.payload.from ? { from: job.payload.from } : {}),
          });
          if (feedbackSubmissionId) await markFeedbackEmailSent(dependencies.domain, { feedbackSubmissionId, ...(businessId ? { businessId } : {}), providerMessageId: sent.messageId });
        } catch (error) {
          if (feedbackSubmissionId) await markFeedbackEmailFailed(dependencies.domain, { feedbackSubmissionId, ...(businessId ? { businessId } : {}), error: error instanceof Error ? error.message : String(error) }).catch(() => undefined);
          throw error;
        }
      }
      return { status: "completed" };
    case "email.reconcileDelivery": {
      const providerEventId = String(job.payload.providerEventId ?? "");
      if (!providerEventId) return { status: "skipped" };
      const reconciled = await reconcileResendProviderEvent(dependencies.domain, { businessId: businessIdOrThrow(job), providerEventId });
      return { status: reconciled ? "completed" : "skipped", entityId: providerEventId };
    }
    case "sms.send":
      if (!dependencies.twilio) {
        return { status: "skipped" };
      }
      {
        const businessId = businessIdOrThrow(job);
        const messageId = String(job.payload.messageId);
        if (!await claimSmsDelivery(dependencies.domain, { businessId, messageId })) return retryAfterLease(await smsDeliveryLeaseEndsAt(dependencies.domain, { businessId, messageId }), messageId);
        const target = await loadSmsDeliveryTarget(dependencies.domain.db, { businessId, messageId });
        if (!target) {
          await releaseSmsDelivery(dependencies.domain, { businessId, messageId });
          return { status: "skipped", entityId: messageId };
        }
        if (!target.ok) {
          // The contact can't get texts now, such as after texting STOP since the reply was written: it fails with the reason instead of waiting forever.
          await markSmsFailed(dependencies.domain, { businessId, messageId, failure: { held: target.reason } });
          return { status: "skipped", entityId: messageId };
        }
        let sent = false;
        try {
          const result = await dependencies.twilio.sendSms({ to: target.to, from: target.from, body: target.body, ...twilioStatusCallbackOption({ messageId }) });
          sent = true;
          await markSmsSent(dependencies.domain, { businessId, messageId, providerMessageId: result.providerMessageId });
          return { status: "completed", entityId: messageId };
        } catch (error) {
          const permanentCode = permanentSmsErrorCode(error);
          if (permanentCode) {
            // Twilio rejects this number on every attempt, so the text fails now instead of after every retry.
            await markSmsFailed(dependencies.domain, { businessId, messageId, failure: { rejected: permanentCode } });
            return { status: "skipped", entityId: messageId };
          }
          // Twilio refused it on every try for another reason, such as a text
          // that's too long, or was down all along: it fails instead of
          // waiting forever. A text that went out is never marked failed.
          if (!sent && execution.isFinalAttempt) await markSmsFailed(dependencies.domain, { businessId, messageId, failure: { unsent: smsErrorCode(error) } });
          else await releaseSmsDelivery(dependencies.domain, { businessId, messageId });
          throw error;
        }
      }
    case "appointment.sendChangeOtp": {
      const businessId = businessIdOrThrow(job);
      const verificationId = String(job.payload.verificationId ?? "");
      const code = String(job.payload.code ?? "");
      const to = String(job.payload.to ?? "");
      const from = String(job.payload.from ?? "");
      const sender = smsProviderFor(dependencies, from);
      if (!sender || !verificationId || !code || !to || !from) return { status: "skipped", entityId: verificationId };
      if (!await claimAppointmentChangeOtp(dependencies.domain, { businessId, verificationId })) return { status: "skipped", entityId: verificationId };
      const target = await loadAppointmentChangeOtpTarget(dependencies.domain, { businessId, verificationId, to, from, code });
      if (!target) {
        await releaseAppointmentChangeOtp(dependencies.domain, { businessId, verificationId });
        return { status: "skipped", entityId: verificationId };
      }
      try {
        await sender.sendSms({ to: target.to, from: target.from, body: verificationCodeSmsBody(target.code, target.businessName.trim() || await deploymentAppName(dependencies.domain.db)) });
        await markAppointmentChangeOtpSent(dependencies.domain, { businessId, verificationId });
        return { status: "completed", entityId: verificationId };
      } catch (error) {
        await releaseAppointmentChangeOtp(dependencies.domain, { businessId, verificationId });
        throw error;
      }
    }
    case "sms.syncPrice": {
      const providerMessageId = String(job.payload.providerMessageId ?? "").trim();
      const providerStatus = String(job.payload.providerStatus ?? "").trim();
      if (!dependencies.twilio?.getMessagePricing || !providerMessageId || !isTerminalSmsStatus(providerStatus)) return { status: "skipped", entityId: providerMessageId };
      const pricing = await dependencies.twilio.getMessagePricing({ providerMessageId });
      if (pricing.providerCostUsd === undefined || pricing.providerNumSegments === undefined) return await handleMissingPrice(dependencies, job, execution, { topic: "sms.syncPrice", entityId: providerMessageId, missing: new Error(`Twilio SMS pricing is incomplete for ${providerMessageId}.`) });
      const businessId = businessIdOrThrow(job);
      const notificationId = typeof job.payload.notificationId === "string" ? job.payload.notificationId : undefined;
      const operatorDeliveryId = typeof job.payload.operatorDeliveryId === "string" ? job.payload.operatorDeliveryId : undefined;
      const recorded = notificationId
        ? await updateNotificationDeliveryStatus(dependencies.domain, { businessId, notificationId, providerMessageId, providerStatus, ...pricing })
        : operatorDeliveryId
          ? await updateOperatorNotificationDeliveryStatus(dependencies.domain, { businessId, deliveryId: operatorDeliveryId, providerMessageId, providerStatus, ...pricing })
          : await recordSmsProviderPricing(dependencies.domain, { businessId, providerMessageId, ...pricing });
      return { status: recorded ? "completed" : "skipped", entityId: providerMessageId };
    }
    case "call.syncPrice": {
      const liveCallId = String(job.payload.callId ?? "").trim();
      if (liveCallId && !job.payload.providerCallId) {
        // A GPT-Live phone call: find the Twilio call on the SIP trunk first.
        const trunkSid = process.env.TWILIO_SIP_TRUNK_SID?.trim();
        if (!dependencies.twilio?.getCallPricing || !dependencies.twilio.findTrunkCall || !trunkSid) return { status: "skipped", entityId: liveCallId };
        const businessId = businessIdOrThrow(job);
        const call = await loadLiveCallForPricing(dependencies.domain, { businessId, callId: liveCallId });
        if (!call) return { status: "skipped", entityId: liveCallId };
        const twilioCallId = await dependencies.twilio.findTrunkCall({ trunkSid, near: call.startedAt, ...(call.callerPhone ? { from: call.callerPhone } : {}) });
        if (!twilioCallId) return await handleMissingPrice(dependencies, job, execution, { topic: "call.syncPrice", entityId: liveCallId, missing: new Error(`No Twilio call found yet for live call ${liveCallId}.`) });
        const pricing = await dependencies.twilio.getCallPricing({ providerCallId: twilioCallId });
        if (pricing.providerCostUsd === undefined) return await handleMissingPrice(dependencies, job, execution, { topic: "call.syncPrice", entityId: liveCallId, missing: new Error(`Twilio call pricing is incomplete for ${twilioCallId}.`) });
        const recorded = await recordCallProviderPricing(dependencies.domain, { businessId, providerCallId: twilioCallId, callId: liveCallId, ...pricing });
        return { status: recorded ? "completed" : "skipped", entityId: liveCallId };
      }
      const providerCallId = String(job.payload.providerCallId ?? "").trim();
      const providerCallStatus = String(job.payload.providerCallStatus ?? "").trim();
      if (!dependencies.twilio?.getCallPricing || !providerCallId || !isTerminalCallStatus(providerCallStatus)) return { status: "skipped", entityId: providerCallId };
      const pricing = await dependencies.twilio.getCallPricing({ providerCallId });
      if (pricing.providerCostUsd === undefined) return await handleMissingPrice(dependencies, job, execution, { topic: "call.syncPrice", entityId: providerCallId, missing: new Error(`Twilio call pricing is incomplete for ${providerCallId}.`) });
      const recorded = await recordCallProviderPricing(dependencies.domain, { businessId: businessIdOrThrow(job), providerCallId, ...pricing });
      return { status: recorded ? "completed" : "skipped", entityId: providerCallId };
    }
    case "call.saveRecording": {
      // Copies OpenAI's stored stereo recording into our storage so it follows
      // the plan's retention like every other call recording.
      const businessId = businessIdOrThrow(job);
      const callId = String(job.payload.callId ?? "");
      const sessionId = String(job.payload.sessionId ?? "");
      const durationMs = Number(job.payload.durationMs) || 0;
      const attempt = Number(job.payload.attempt) || 1;
      if (!dependencies.storage || !dependencies.liveSessions || !callId || !sessionId) return { status: "skipped", entityId: callId };
      // Delivery is at least once, so a repeated job finds the copy made.
      if (await liveCallHasRecording(dependencies.domain, { businessId, callId })) return { status: "skipped", entityId: callId };
      let body: Uint8Array;
      try {
        body = new Uint8Array(await (await dependencies.liveSessions.downloadRecording(sessionId)).arrayBuffer());
      } catch (error) {
        const status = typeof error === "object" && error !== null && "status" in error ? (error as { status?: number }).status : undefined;
        // 404 and 409 mean OpenAI hasn't finished the recording; anything else won't get better.
        if (status === 404 || status === 409) {
          if (attempt < LIVE_RECORDING_ATTEMPTS) {
            await retryLiveCallRecording(dependencies.domain, { businessId, callId, sessionId, durationMs, attempt: attempt + 1 });
            return { status: "skipped", entityId: `${callId}:retry:${attempt + 1}` };
          }
          logEvent("error", "live.recording_never_available", { callId, sessionId, attempt });
        } else {
          logEvent("error", "live.recording_unavailable", { callId, sessionId, status, error });
        }
        return { status: "skipped", entityId: callId };
      }
      // A storage or database failure throws, so the queue retries the job.
      await persistCallRecording(dependencies.domain, { businessId, callId, durationMs, contentType: "audio/wav", body }, dependencies.storage);
      return { status: "completed", entityId: callId };
    }
    case "live.recoverOrphans": {
      // One job for all businesses. A job with a business comes from a
      // per-business scheduler of an older release, so it would repeat that
      // sweep once per business. Without GPT-Live there are no calls, and
      // without Redis no attach lock to tell a dead owner from a live one.
      if (job.businessId || !isLivePrototypeEnabled() || !dependencies.recoverLiveCall || dependencies.realtime?.status !== "ready") return { status: "skipped" };
      const startedBefore = new Date(Date.now() - ORPHANED_LIVE_CALL_MIN_AGE_MS);
      const outcomes: string[] = [];
      for (const businessId of await listBusinessesWithOpenLiveCalls(dependencies.domain, { startedBefore })) {
        // One business that fails to list doesn't hold up recovery for the rest.
        const open = await listOpenLiveCalls(dependencies.domain, { businessId, startedBefore }).catch(async (error: unknown) => {
          await reportError(error, { operation: "live.list_open_calls", businessId });
          return [];
        });
        for (const call of open) {
          // Each recovery runs in its call's context, so a re-attached call keeps its IDs.
          const ids = { sessionId: call.sessionId, callId: call.callId, businessId: call.businessId };
          outcomes.push(await withCallContext(ids, async () => await dependencies.recoverLiveCall!(call)).catch(async (error: unknown) => {
            await reportError(error, { operation: "live.recover", ...ids });
            return "failed";
          }));
        }
      }
      const acted = outcomes.filter((outcome) => outcome === "attached" || outcome === "finished").length;
      return { status: acted > 0 ? "completed" : "skipped", entityId: String(acted) };
    }
    case "live.recordGreetings": {
      if (!recordsOpenings(dependencies)) return { status: "skipped" };
      // One business's, after its snapshot refreshed: every active receptionist's opening.
      if (job.businessId) {
        const kept = await keepOpeningsAhead(dependencies, job.businessId);
        return { status: kept ? "completed" : "skipped", entityId: job.businessId };
      }
      // Every business with a phone number, once a day and as the worker
      // starts, since its callers may call any time. A business without one
      // takes only browser calls: the dashboard's test calls ask for their
      // opening, and a website call after a quiet week records it for the next.
      if (!dependencies.listBusinesses) return { status: "skipped" };
      let kept = 0;
      for (const business of await dependencies.listBusinesses()) {
        // A dormant business's next call records its opening, as before.
        if (!business.active) continue;
        // One at a time, so the first sweep after a deploy doesn't open a GPT-Live session for every business at once.
        if (await withCallContext({ businessId: business.id }, async () => await keepOpeningsAhead(dependencies, business.id, { phoneOnly: true }))) kept += 1;
      }
      return { status: kept > 0 ? "completed" : "skipped", entityId: String(kept) };
    }
    case "billing.syncUsage":
    case "billing.reconcile":
    case "billing.refreshUnitEconomics":
    case "billing.createCheckout":
    case "billing.createPackCheckout":
    case "billing.closePackCheckout":
    case "billing.endPromoPlan":
    case "billing.expirePacks":
    case "billing.revokeSubscription":
    case "billing.endPlanForPack":
    case "billing.ensureOverage":
    case "billing.changeSubscription":
    case "billing.checkUsageTotals":
    case "billing.sweep":
    case "billing.verifyCatalog":
      return await billingJobs[job.type](job, dependencies, execution);
    case "notification.dispatch": {
      const operatorDeliveryId = String(job.payload.operatorDeliveryId ?? "");
      if (operatorDeliveryId) {
        const businessId = businessIdOrThrow(job);
        if (!await claimOperatorNotificationDelivery(dependencies.domain, { businessId, deliveryId: operatorDeliveryId })) return retryAfterLease(await operatorNotificationLeaseEndsAt(dependencies.domain, { businessId, deliveryId: operatorDeliveryId }), operatorDeliveryId);
        const delivery = await loadOperatorNotificationDelivery(dependencies.domain, { businessId, deliveryId: operatorDeliveryId });
        if (!delivery) {
          await markOperatorNotificationSkipped(dependencies.domain, { businessId, deliveryId: operatorDeliveryId, error: "SMS consent or destination changed before delivery." });
          return { status: "skipped", entityId: operatorDeliveryId };
        }
        try {
          let providerMessageId: string;
          if (delivery.channel === "sms") {
            const sender = smsProviderFor(dependencies, delivery.sender);
            if (!sender || !delivery.sender) throw new Error("Operator SMS delivery is not configured.");
            if (dependencies.domain.db) {
              const reservation = await reserveAlertSmsUsage(dependencies.domain, { businessId, sourceKey: `alert_sms:operator_notification:${delivery.id}`, estimatedSegments: estimateSmsSegments(delivery.body) });
              if (!reservation.allowed) {
                await markOperatorNotificationSkipped(dependencies.domain, { businessId, deliveryId: delivery.id, error: reservation.errorCode ?? "Alert SMS quota reached." });
                return { status: "skipped", entityId: delivery.id };
              }
            }
            providerMessageId = (await sender.sendSms({ to: delivery.destination, from: delivery.sender, body: delivery.body, ...twilioStatusCallbackOption({ operatorDeliveryId: delivery.id }) })).providerMessageId;
          } else if (delivery.eventKind === CALL_TRANSCRIPT_EVENT) {
            if (!dependencies.email) throw new Error("Operator email delivery is not configured.");
            // The email after a call is written now, from the call as it stands, in the reader's language.
            const call = await loadCallTranscriptEmail(dependencies.domain, { businessId, deliveryId: delivery.id, appUrl: process.env.APP_BASE_URL ?? "http://localhost:3000" });
            if ("skip" in call) {
              await markOperatorNotificationSkipped(dependencies.domain, { businessId, deliveryId: delivery.id, error: call.skip });
              return { status: "skipped", entityId: delivery.id };
            }
            providerMessageId = (await dependencies.email.sendTemplate({ template: "call_transcript", to: call.to, subject: callTranscriptSubject(call.email), variables: {}, callTranscript: call.email, replyTo: call.replyTo, appName: await deploymentAppName(dependencies.domain.db), idempotencyKey: `operator-notification:${delivery.id}` })).messageId;
          } else {
            if (!dependencies.email) throw new Error("Operator email delivery is not configured.");
            // The email says which business and alert it's about, and links to where to act on it: for some kinds, the page the alert's key names.
            const variables = { message: delivery.body, eventKind: delivery.eventKind, eventKey: delivery.eventKey, appUrl: process.env.APP_BASE_URL ?? "http://localhost:3000", ...(delivery.businessName ? { businessName: delivery.businessName } : {}) };
            providerMessageId = (await dependencies.email.sendTemplate({ template: "operator_alert", to: delivery.destination, subject: delivery.subject, variables, appName: await deploymentAppName(dependencies.domain.db), idempotencyKey: `operator-notification:${delivery.id}` })).messageId;
          }
          await markOperatorNotificationSent(dependencies.domain, { businessId, deliveryId: delivery.id, providerMessageId });
          // Twilio's delivery report settles the segments the SMS used, and that queues its sync to Polar.
          return { status: "completed", entityId: delivery.id };
        } catch (error) {
          await recordNotificationDeliveryFailed(dependencies, { businessId, kind: delivery.eventKind });
          if (delivery.channel === "sms" && dependencies.domain.db) await correctAlertSmsUsage(dependencies.domain, { businessId, sourceKey: `alert_sms:operator_notification:${delivery.id}`, segments: 0 }).catch(() => undefined);
          const permanentCode = delivery.channel === "sms" ? permanentSmsErrorCode(error) : undefined;
          if (permanentCode) {
            // Twilio rejects this destination on every attempt, so don't retry.
            await markOperatorNotificationSkipped(dependencies.domain, { businessId, deliveryId: delivery.id, error: `Twilio error ${permanentCode}.` });
            return { status: "skipped", entityId: delivery.id };
          }
          const refusal = delivery.channel === "email" ? permanentSmtpRefusal(error) : undefined;
          if (refusal) {
            // The mail server refuses this address or this email on every attempt, so don't retry for hours.
            await markOperatorNotificationFailed(dependencies.domain, { businessId, deliveryId: delivery.id, error: `The mail server refused it with ${refusal}.` });
            return { status: "skipped", entityId: delivery.id };
          }
          await releaseOperatorNotificationDelivery(dependencies.domain, { businessId, deliveryId: delivery.id, error: "Provider delivery failed." });
          throw error;
        }
      }
      if (!dependencies.twilio && !dependencies.twilioAlerts && !dependencies.email) return { status: "skipped", entityId: String(job.payload.notificationId ?? "") };
      const notificationId = String(job.payload.notificationId ?? "");
      if (!notificationId) return { status: "skipped" };
      const businessId = businessIdOrThrow(job);
      if (!await claimNotificationDelivery(dependencies.domain, { businessId, notificationId })) {
        return retryAfterLease(await notificationLeaseEndsAt(dependencies.domain, { businessId, notificationId }), notificationId);
      }
      const resolution = await resolveNotificationDelivery(dependencies.domain, { businessId, notificationId });
      if (!resolution) {
        await transitionProcessingNotification(dependencies.domain, { businessId, notificationId }, "pending");
        return { status: "skipped", entityId: notificationId };
      }
      if (resolution.kind === "skipped") {
        await transitionProcessingNotification(dependencies.domain, { businessId, notificationId: resolution.notificationId }, "skipped");
        return { status: "skipped", entityId: resolution.notificationId };
      }
      const delivery = resolution.delivery;
      try {
        let providerMessageId: string;
        if (delivery.channel === "sms") {
          const sender = smsProviderFor(dependencies, delivery.from);
          if (!sender || !delivery.from) {
            await transitionProcessingNotification(dependencies.domain, { businessId, notificationId: delivery.notificationId }, "skipped");
            return { status: "skipped", entityId: delivery.notificationId };
          }
          if (dependencies.domain.db) {
            const reservation = await reserveAlertSmsUsage(dependencies.domain, { businessId, sourceKey: `alert_sms:notification:${delivery.notificationId}`, estimatedSegments: estimateSmsSegments(delivery.body) });
            if (!reservation.allowed) {
              await transitionProcessingNotification(dependencies.domain, { businessId, notificationId: delivery.notificationId }, "skipped");
              return { status: "skipped", entityId: delivery.notificationId };
            }
          }
          const sent = await sender.sendSms({ to: delivery.to, from: delivery.from, body: delivery.body, ...twilioStatusCallbackOption({ notificationId: delivery.notificationId }) });
          providerMessageId = sent.providerMessageId;
        } else {
          if (!dependencies.email) {
            await transitionProcessingNotification(dependencies.domain, { businessId, notificationId: delivery.notificationId }, "skipped");
            return { status: "skipped", entityId: delivery.notificationId };
          }
          const sent = await dependencies.email.sendTemplate({ template: "operator_alert", to: delivery.to, subject: delivery.subject, variables: { message: delivery.body }, appName: await deploymentAppName(dependencies.domain.db), idempotencyKey: `notification:${delivery.notificationId}` });
          providerMessageId = sent.messageId;
        }
        await markNotificationSent(dependencies.domain, { businessId: delivery.businessId, notificationId: delivery.notificationId, providerMessageId });
        // Twilio's delivery report settles the segments the SMS used, and that queues its sync to Polar.
        return { status: "completed", entityId: delivery.notificationId };
      } catch (error) {
        await recordNotificationDeliveryFailed(dependencies, { businessId, kind: delivery.kind, ...(delivery.relatedId ? { appointmentId: delivery.relatedId } : {}) });
        if (delivery.channel === "sms" && dependencies.domain.db) await correctAlertSmsUsage(dependencies.domain, { businessId, sourceKey: `alert_sms:notification:${delivery.notificationId}`, segments: 0 }).catch(() => undefined);
        if (delivery.channel === "sms" && permanentSmsErrorCode(error)) {
          // Twilio rejects this destination on every attempt, so don't retry.
          await transitionProcessingNotification(dependencies.domain, { businessId, notificationId: delivery.notificationId }, "failed");
          return { status: "skipped", entityId: delivery.notificationId };
        }
        await transitionProcessingNotification(dependencies.domain, { businessId, notificationId: delivery.notificationId }, "pending");
        throw error;
      }
      }
    case "notification.dailySummary": {
      const businessId = businessIdOrThrow(job);
      const result = await queueDailyOperatorSummaries(dependencies.domain, { businessId });
      return { status: result.queued > 0 ? "completed" : "skipped", entityId: `${businessId}:${result.queued}` };
    }
    case "conversation.finalizeSession": {
      const callId = String(job.payload.callId ?? "");
      if (!callId) return { status: "skipped" };
      const businessId = businessIdOrThrow(job);
      // The call's translation runs beside its summary and is saved with it, so its emails hold it.
      const [summarized, translated] = await Promise.all([generateCallSummary(dependencies, { businessId, callId }), translateCallForSummary(dependencies, { businessId, callId })]);
      const result = await finalizeConversationSession(dependencies.domain, { businessId, callId, ...(summarized?.generated ? { generated: summarized.generated } : {}), ...translated });
      // Only the run that finalizes the call saves them, so a retried job doesn't count them twice.
      if (result.finalized && summarized?.unanswered) await saveCallUnansweredQuestions(dependencies, { businessId, callId, ...summarized.unanswered });
      return { status: result.finalized ? "completed" : "skipped", entityId: result.sessionId ?? callId };
    }
    case "conversation.translate": case "survey.fill": case "survey.sortCohorts": case "package.send":
      return await jobModules[job.type](dependencies, job, execution);
    case "conversation.expireTeamRequest": {
      // A website visitor asked for a person: hand the chat back to the receptionist if nobody joined.
      const conversationId = String(job.payload.conversationId ?? "");
      const requestedAt = new Date(String(job.payload.requestedAt ?? ""));
      if (!conversationId || !Number.isFinite(requestedAt.getTime())) return { status: "skipped" };
      const businessId = businessIdOrThrow(job);
      const result = await expireTeamRequest(dependencies.domain, { businessId, conversationId, requestedAt, locale: normalizeInterfaceLocale(String(job.payload.locale ?? "")) ?? "en" });
      return { status: result.expired ? "completed" : "skipped", entityId: conversationId };
    }
    case "privacy.scrubMessage": {
      const businessId = businessIdOrThrow(job);
      const continuation = productEventRetentionContinuation(job);
      const result = continuation ? undefined : await runPrivacyRetentionSweep(dependencies.domain, { businessId });
      const queuedAtMs = execution.queuedAtMs ?? Date.now();
      const before = continuation?.before ?? new Date(queuedAtMs - sentProductEventRetentionMs);
      const chainId = continuation?.chainId ?? createHash("sha256")
        .update(`${businessId}:${execution.queueJobId ?? job.jobId}:${queuedAtMs}`)
        .digest("hex")
        .slice(0, 32);
      let deleted = 0;
      let hasMore = false;
      for (let batch = 0; batch < sentProductEventRetentionMaxBatches; batch += 1) {
        const batchDeleted = await deleteSentProductEventsBefore(dependencies.domain, {
          businessId,
          before,
          limit: sentProductEventRetentionBatchSize,
        });
        deleted += batchDeleted;
        hasMore = batchDeleted === sentProductEventRetentionBatchSize;
        if (!hasMore) break;
      }
      if (hasMore) {
        const nextSequence = (continuation?.sequence ?? 0) + 1;
        if (!dependencies.enqueueProductEventRetentionContinuation) {
          throw new Error("Product event retention continuation queue is not configured.");
        }
        await dependencies.enqueueProductEventRetentionContinuation({
          businessId,
          before,
          chainId,
          sequence: nextSequence,
          availableAt: new Date(Date.now() + sentProductEventRetentionContinuationDelayMs),
        });
      }
      return {
        status: "completed",
        entityId: result ? JSON.stringify(result) : `${businessId}:${deleted}`,
      };
    }
    case "privacy.deleteRecording": {
      if (!dependencies.storage) return { status: "skipped", entityId: String(job.payload.callId ?? "") };
      const callId = String(job.payload.callId ?? "");
      const objectId = typeof job.payload.objectId === "string" ? job.payload.objectId : undefined;
      const input = { businessId: businessIdOrThrow(job), callId, ...(objectId ? { objectId } : {}) };
      // Legacy jobs predate the source discriminator and are treated as
      // automatic retention work so the kill switch remains fail-safe.
      const deleted = job.payload.source === "manual"
        ? await deleteCallRecording(dependencies.domain, input, dependencies.storage)
        : await deleteCallRecordingForRetention(dependencies.domain, input, dependencies.storage);
      return { status: deleted ? "completed" : "skipped", entityId: callId };
    }
    case "privacy.cleanupPendingUpload": {
      if (!dependencies.storage) return { status: "skipped", entityId: businessIdOrThrow(job) };
      const deleted = await deleteExpiredObjectsForBusiness(dependencies.domain, { businessId: businessIdOrThrow(job) }, dependencies.storage);
      return { status: deleted > 0 ? "completed" : "skipped", entityId: String(deleted) };
    }
    case "privacy.deleteStoredObjects":
      return await deleteDeletedBusinessFiles(dependencies, job, execution);
    case "phoneNumber.provision": {
      const businessId = businessIdOrThrow(job); const claimId = String(job.payload.claimId ?? "");
      if (!claimId) return { status: "skipped", entityId: claimId };
      // Calls reach GPT-Live only through the Twilio SIP trunk. A number off the
      // trunk has nothing to answer it, so refuse to buy one without a trunk.
      const sipTrunkSid = process.env.TWILIO_SIP_TRUNK_SID?.trim();
      const twilio = dependencies.twilio;
      if (!twilio?.findOwnedPhoneNumber || !twilio.purchasePhoneNumber || !twilio.addNumberToSipTrunk || !sipTrunkSid) {
        // No attempt can buy the number, so end the claim now and don't retry.
        // Left reserved, it would refuse the business's next pick for 15 minutes.
        await failNumberProvisioning(dependencies.domain, { businessId, claimId, unavailable: false, error: "This server isn't set up to buy phone numbers." });
        throw new UnrecoverableError(!twilio?.findOwnedPhoneNumber || !twilio.purchasePhoneNumber
          ? "TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN are required to provision a phone number."
          : !sipTrunkSid ? "TWILIO_SIP_TRUNK_SID is required to provision a phone number. See docs/voice/runtime.md." : "The Twilio provider can't assign numbers to a SIP trunk.");
      }
      const addNumberToSipTrunk = twilio.addNumberToSipTrunk.bind(twilio);
      const claim = await claimNumberProvisioning(dependencies.domain, { businessId, claimId });
      // A worker killed mid-purchase leaves the claim provisioning. Retry once its lease ends instead of leaving it stuck.
      if (!claim) return retryAfterLease(await numberProvisioningLeaseEndsAt(dependencies.domain, { businessId, claimId }), claimId);
      const baseUrl = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
      const smsUrl = `${baseUrl}/api/webhooks/twilio/sms`; const statusCallbackUrl = `${baseUrl}/api/webhooks/twilio/status`;
      let purchased = false; let providerPhoneId: string | undefined;
      try {
        const owned = await twilio.findOwnedPhoneNumber({ e164: claim.e164 });
        if (owned) providerPhoneId = owned.providerPhoneId;
        else { const result = await twilio.purchasePhoneNumber({ e164: claim.e164, friendlyName: `LobbyStack ${businessId}`, smsUrl, statusCallbackUrl }); providerPhoneId = result.providerPhoneId; purchased = true; }
        await addNumberToSipTrunk({ trunkSid: sipTrunkSid, providerPhoneId });
        const phoneNumberId = await completeNumberProvisioning(dependencies.domain, { businessId, claimId, e164: claim.e164, providerPhoneId, voiceUrl: `sip-trunk:${sipTrunkSid}`, smsUrl });
        return { status: "completed", entityId: phoneNumberId };
      } catch (error) {
        if (purchased && providerPhoneId && twilio.releasePhoneNumber) await twilio.releasePhoneNumber({ providerPhoneId }).catch(() => undefined);
        const { getTwilioProviderErrorCode } = await import("@lobbystack/providers/twilio/twilioProvider");
        await failNumberProvisioning(dependencies.domain, { businessId, claimId, unavailable: getTwilioProviderErrorCode(error) === 21422 });
        throw error;
      }
    }
    case "phoneNumber.reclaim": {
      const businessId = businessIdOrThrow(job);
      const phoneNumberId = String(job.payload.phoneNumberId ?? "");
      if (!phoneNumberId) {
        const queued = await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => {
          const due = await tx.select({ id: phoneNumbers.id }).from(phoneNumbers).where(and(eq(phoneNumbers.businessId, businessId), eq(phoneNumbers.status, "active"), lte(phoneNumbers.reclaimScheduledAt, new Date())));
          for (const number of due) {
            // One key per hour, so a release that failed is tried again by the next sweep.
            await enqueueOutbox(tx, { topic: "phoneNumber.reclaim", businessId, aggregateType: "phone_number", aggregateId: number.id, dedupeKey: `phone-number:${number.id}:reclaim:${new Date().toISOString().slice(0, 13)}`, payload: { phoneNumberId: number.id } });
          }
          return due.length;
        });
        return { status: queued > 0 ? "completed" : "skipped", entityId: `${businessId}:${queued}` };
      }
      const claimed = await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => {
        const rows = await tx.update(phoneNumbers)
          .set({ status: "reclaiming", updatedAt: new Date() })
          .where(and(eq(phoneNumbers.id, phoneNumberId), eq(phoneNumbers.businessId, businessId), eq(phoneNumbers.status, "active"), lte(phoneNumbers.reclaimScheduledAt, new Date())))
          .returning({ id: phoneNumbers.id, providerPhoneId: phoneNumbers.providerPhoneId });
        return rows[0] ?? null;
      });
      if (!claimed) return { status: "skipped", entityId: phoneNumberId };
      try {
        if (claimed.providerPhoneId) {
          if (!dependencies.twilio?.releasePhoneNumber) throw new Error("Twilio phone-number release is not configured.");
          await dependencies.twilio.releasePhoneNumber({ providerPhoneId: claimed.providerPhoneId });
        }
        await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => {
          const released = await tx.update(phoneNumbers).set({ status: "reclaimed", voiceEnabled: false, smsEnabled: false, reclaimScheduledAt: null, updatedAt: new Date() }).where(and(eq(phoneNumbers.id, claimed.id), eq(phoneNumbers.businessId, businessId), eq(phoneNumbers.status, "reclaiming"))).returning({ id: phoneNumbers.id });
          // The receptionist's snapshot names the number it gives out, and so may a starter contact answer, so both drop this one.
          if (released.length) await enqueueOutbox(tx, { topic: "snapshot.refresh", businessId, aggregateType: "phone_number", aggregateId: claimed.id, dedupeKey: `phone-number:${claimed.id}:snapshot:released`, payload: { businessId, reason: "phone_number_released" } });
          if (released.length) await queueStarterFactsRefreshInTransaction(tx, businessId);
        });
        return { status: "completed", entityId: phoneNumberId };
      } catch (error) {
        await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => {
          await tx.update(phoneNumbers).set({ status: "active", updatedAt: new Date() }).where(and(eq(phoneNumbers.id, claimed.id), eq(phoneNumbers.businessId, businessId), eq(phoneNumbers.status, "reclaiming")));
        });
        throw error;
      }
    }
    case "phoneNumber.releaseDeleted":
      return await releaseDeletedBusinessNumber(dependencies, job, execution);
    case "prospectDemo.expire": {
      const expired = await expireProspectDemos(dependencies.domain);
      return { status: expired > 0 ? "completed" : "skipped", entityId: String(expired) };
    }
    case "activity.refresh":
      return await refreshActivity(dependencies);
    case "onboarding.sendFollowup": {
      const businessId = businessIdOrThrow(job);
      if (!dependencies.email || !dependencies.onboardingFollowupSender) return { status: "skipped" };
      const completedAt = typeof job.payload.completedAt === "string" ? new Date(job.payload.completedAt) : new Date(Number.NaN);
      if (Number.isNaN(completedAt.getTime())) throw new Error("Invalid onboarding follow-up payload.");
      const queued = await queueOnboardingFollowupEmail(dependencies.domain, { businessId, completedAt, sender: dependencies.onboardingFollowupSender });
      return { status: queued ? "completed" : "skipped", entityId: businessId };
    }
    case "affiliate.generatePayoutRun": {
      const periodKey = typeof job.payload.periodKey === "string" && job.payload.periodKey.trim() ? job.payload.periodKey.trim() : undefined;
      const createdAt = typeof job.payload.createdAt === "string" && job.payload.createdAt.trim() ? job.payload.createdAt.trim() : undefined;
      const result = await generateAffiliatePayoutRun(dependencies.domain, { ...(periodKey ? { periodKey } : {}), ...(createdAt ? { createdAt } : {}) });
      return { status: "completed", entityId: result.payoutRunId };
    }
    case "outbox.backlogSample": {
      const businessId = businessIdOrThrow(job);
      const backlog = await countPublishableOutboxMessages(dependencies.domain, { businessId });
      if (backlog <= 0) return { status: "skipped", entityId: `${businessId}:0` };
      await recordOutboxBacklogSample(dependencies, { businessId, backlog });
      return { status: "completed", entityId: `${businessId}:${bucketOutboxBacklog(backlog)}` };
    }
    case "telemetry.flush": {
      const businessId = businessIdOrThrow(job);
      if (!dependencies.productAnalytics) return { status: "skipped", entityId: businessId };
      const events = await loadPendingProductEvents(dependencies.domain, { businessId });
      if (events.length === 0) return { status: "skipped", entityId: businessId };
      await dependencies.productAnalytics.capture(events.map((event) => ({ event: event.name, distinctId: event.distinctId, properties: redactTelemetryProperties(event.properties as TelemetryProperties), timestamp: event.occurredAt.toISOString() })));
      const sent = await markProductEventsSent(dependencies.domain, { businessId, eventIds: events.map((event) => event.id) });
      return { status: sent > 0 ? "completed" : "skipped", entityId: `${businessId}:${sent}` };
    }
    case "webhook.deliver": {
      const deliveryId = String(job.payload.deliveryId ?? "");
      const attempt = Number(job.payload.attempt ?? 1);
      if (!deliveryId || !Number.isSafeInteger(attempt) || attempt < 1) return { status: "skipped" };
      const result = await processWebhookDelivery(dependencies.domain, { businessId: businessIdOrThrow(job), deliveryId, attempt, send: dependencies.webhookSender ?? defaultWebhookSender() });
      return { status: result.outcome === "succeeded" || result.outcome === "retry_scheduled" || result.outcome === "failed" ? "completed" : "skipped", entityId: `${deliveryId}:${attempt}:${result.outcome}` };
    }
    case "api.retention": {
      const businessId = businessIdOrThrow(job);
      const result = await pruneApiHistory(dependencies.domain, { businessId });
      return { status: result.events + result.idempotencyKeys > 0 ? "completed" : "skipped", entityId: `${businessId}:${result.events}:${result.idempotencyKeys}` };
    }
    case "realtime.publish": {
      if (!dependencies.realtime) return { status: "skipped" };
      const event = realtimeEventSchema.parse({ id: randomUUID(), type: String(job.payload.type ?? "document.progressed"), businessId: businessIdOrThrow(job), entityId: typeof job.payload.entityId === "string" ? job.payload.entityId : undefined, revision: typeof job.payload.revision === "number" ? job.payload.revision : undefined, occurredAt: new Date().toISOString(), payload: job.payload, trace: job.trace });
      await dependencies.realtime.publish(`${process.env.REDIS_PREFIX ?? "lobbystack"}:realtime:${event.businessId}`, JSON.stringify(event));
      return { status: "completed", ...(event.entityId ? { entityId: event.entityId } : {}) };
    }
  }
  throw new Error(`Worker handler is not configured for ${(job as JobEnvelope).type}.`);
}

let sharedWebhookSender: WebhookSender | undefined;
function defaultWebhookSender(): WebhookSender {
  sharedWebhookSender ??= createWebhookSender();
  return sharedWebhookSender;
}

async function updateWebsiteIngestion(db: Database, input: { businessId: string; websiteIngestionJobId: string; status: string; error: string }): Promise<void> {
  await withBusinessTransaction(db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    await tx.update(websiteIngestionJobs).set({ status: input.status, errorCount: 1, lastError: input.error, updatedAt: new Date() }).where(and(eq(websiteIngestionJobs.id, input.websiteIngestionJobId), eq(websiteIngestionJobs.businessId, input.businessId)));
  });
}

const terminalSmsStatuses = new Set(["sent", "delivered", "undelivered", "failed", "canceled"]);
const terminalCallStatuses = new Set(["busy", "canceled", "completed", "failed", "no-answer"]);

function isTerminalSmsStatus(status: string): boolean {
  return terminalSmsStatuses.has(status.toLowerCase());
}

function isTerminalCallStatus(status: string): boolean {
  return terminalCallStatuses.has(status.toLowerCase());
}

async function loadKnowledgeSource(db: Database, input: { businessId: string; documentId: string }): Promise<{ objectKey: string; contentType: string } | null> {
  return await withBusinessTransaction(db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const row = (await tx.select({ objectKey: storageObjects.objectKey, contentType: storageObjects.contentType })
      .from(knowledgeDocuments)
      .innerJoin(storageObjects, and(eq(storageObjects.id, knowledgeDocuments.storageObjectId!), eq(storageObjects.businessId, input.businessId)))
      .where(and(eq(knowledgeDocuments.id, input.documentId), eq(knowledgeDocuments.businessId, input.businessId)))
      .limit(1))[0];
    return row ?? null;
  });
}

type CallUnansweredQuestions = { channel: UnansweredQuestionChannel; conversationId: string; questions: string[] };

/**
 * Ask the text model for a one-line summary, the caller's name and the
 * questions the receptionist couldn't answer before the call is finalized. Any
 * failure returns undefined and finalization falls back to the transcript
 * heuristic, so a model outage never blocks the call log.
 */
async function generateCallSummary(
  dependencies: WorkerDependencies,
  input: { businessId: string; callId: string },
): Promise<{ generated: GeneratedCallSummary; unanswered?: CallUnansweredQuestions } | undefined> {
  if (!dependencies.callSummarizer) return undefined;
  const summaryInput = await loadCallSummaryInput(dependencies.domain, input);
  if (!summaryInput || !hasSummarizableTranscript(summaryInput.transcript)) return undefined;
  const startedAt = performance.now();
  try {
    const result = await dependencies.callSummarizer.summarize({
      transcript: summaryInput.transcript,
      locale: summaryInput.locale,
      disposition: summaryInput.disposition,
    });
    await recordAiGenerationEvent(dependencies.domain, {
      ...result.usage,
      businessId: input.businessId,
      operation: "call.summary",
      callId: input.callId,
      conversationId: summaryInput.conversationId,
    }).catch(() => undefined);
    return {
      generated: {
        ...(summaryInput.needsSummary ? { summary: result.summary } : {}),
        ...(summaryInput.needsCallerName ? { callerName: result.callerName } : {}),
      },
      ...(summaryInput.needsUnansweredQuestions && result.unansweredQuestions.length
        ? { unanswered: { channel: summaryInput.channel, conversationId: summaryInput.conversationId, questions: result.unansweredQuestions } }
        : {}),
    };
  } catch (error) {
    // Only a stable category is recorded: provider errors can echo transcript text.
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    const category = timedOut ? "generation_timeout" : "generation_failed";
    // The log says why a call has no summary and saved no unanswered questions.
    logEvent("warn", "call.summary_failed", { businessId: input.businessId, callId: input.callId, error: category });
    await recordAiGenerationEvent(dependencies.domain, {
      ...dependencies.callSummarizer.modelId,
      businessId: input.businessId,
      operation: "call.summary",
      callId: input.callId,
      conversationId: summaryInput.conversationId,
      latencyMs: performance.now() - startedAt,
      isError: true,
      error: category,
    }).catch(() => undefined);
    return undefined;
  }
}

/**
 * Puts what the receptionist couldn't answer on the business's unanswered
 * questions, for the team to answer on the Knowledge page. A failed save only
 * logs: the call is already finalized.
 */
async function saveCallUnansweredQuestions(
  dependencies: WorkerDependencies,
  input: { businessId: string; callId: string } & CallUnansweredQuestions,
): Promise<void> {
  for (const question of input.questions) {
    await recordUnansweredQuestion(dependencies.domain, { businessId: input.businessId, question, channel: input.channel, callId: input.callId, conversationId: input.conversationId })
      .catch((error: unknown) => logEvent("warn", "knowledge.unanswered_question_failed", { businessId: input.businessId, callId: input.callId, error }));
  }
}

/**
 * Writes the business summary from its knowledge with AI. Skips a summary an
 * operator wrote, a business with no knowledge yet, and knowledge that hasn't
 * changed since the last summary unless the operator asked to regenerate.
 */
async function generateBusinessSummary(dependencies: WorkerDependencies, input: { businessId: string; force: boolean }): Promise<JobResult> {
  const summarizer = dependencies.businessSummarizer;
  if (!summarizer) return { status: "skipped", entityId: input.businessId };
  const summaryInput = await loadBusinessSummaryInput(dependencies.domain, { businessId: input.businessId });
  if (!summaryInput || summaryInput.summarySource === "operator") return { status: "skipped", entityId: input.businessId };
  if (!summaryInput.sources.length) {
    // Every source is gone: a generated summary would describe removed content.
    const reset = summaryInput.summarySource === "generated" && await resetGeneratedBusinessSummary(dependencies.domain, { businessId: input.businessId, businessName: summaryInput.businessName });
    return { status: reset ? "completed" : "skipped", entityId: input.businessId };
  }
  if (!input.force && summaryInput.summarySource === "generated" && summaryInput.fingerprint === summaryInput.currentFingerprint) return { status: "skipped", entityId: input.businessId };
  const startedAt = performance.now();
  let summary: string | null;
  try {
    const result = await summarizer.summarize({ businessName: summaryInput.businessName, locale: summaryInput.locale, sources: summaryInput.sources });
    summary = result.summary;
    await recordAiGenerationEvent(dependencies.domain, { ...result.usage, businessId: input.businessId, operation: "business.summary" }).catch(() => undefined);
  } catch (error) {
    // Only a stable category is recorded: provider errors can echo source text.
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    await recordAiGenerationEvent(dependencies.domain, { ...summarizer.modelId, businessId: input.businessId, operation: "business.summary", latencyMs: performance.now() - startedAt, isError: true, error: timedOut ? "generation_timeout" : "generation_failed" }).catch(() => undefined);
    throw error;
  }
  if (!summary) return { status: "skipped", entityId: input.businessId };
  const saved = await saveGeneratedBusinessSummary(dependencies.domain, { businessId: input.businessId, summary, fingerprint: summaryInput.fingerprint });
  return { status: saved ? "completed" : "skipped", entityId: input.businessId };
}

/**
 * Fills the opening hours with AI from the passages of the knowledge sources
 * that look like they state them. Skips hours a person set, knowledge with no
 * such passage, and passages already read. Hours the sources no longer state
 * stay as they are: removing them would stop booking again.
 */
async function extractBusinessHours(dependencies: WorkerDependencies, input: { businessId: string }): Promise<JobResult> {
  const extractor = dependencies.businessHoursExtractor;
  if (!extractor) return { status: "skipped", entityId: input.businessId };
  const hoursInput = await loadBusinessHoursInput(dependencies.domain, { businessId: input.businessId });
  if (!hoursInput || hoursInput.hoursSource === "operator" || hoursInput.fingerprint === hoursInput.currentFingerprint) return { status: "skipped", entityId: input.businessId };
  // Record the read even when there's nothing to extract, so the startup backfill doesn't queue this business again.
  if ((hoursInput.hoursSource === "none" && hoursInput.existingWindows > 0) || !hoursInput.sources.length) {
    await markBusinessHoursChecked(dependencies.domain, { businessId: input.businessId, fingerprint: hoursInput.fingerprint });
    return { status: "skipped", entityId: input.businessId };
  }
  const startedAt = performance.now();
  let extraction: Awaited<ReturnType<BusinessHoursExtractor["extract"]>>;
  try {
    extraction = await extractor.extract({ businessName: hoursInput.businessName, sources: hoursInput.sources });
    await recordAiGenerationEvent(dependencies.domain, { ...extraction.usage, businessId: input.businessId, operation: "business.hours" }).catch(() => undefined);
  } catch (error) {
    // Only a stable category is recorded: provider errors can echo source text.
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    await recordAiGenerationEvent(dependencies.domain, { ...extractor.modelId, businessId: input.businessId, operation: "business.hours", latencyMs: performance.now() - startedAt, isError: true, error: timedOut ? "generation_timeout" : "generation_failed" }).catch(() => undefined);
    throw error;
  }
  if (extraction.result.status !== "found") {
    await markBusinessHoursChecked(dependencies.domain, { businessId: input.businessId, fingerprint: hoursInput.fingerprint });
    return { status: "skipped", entityId: input.businessId };
  }
  const saved = await saveGeneratedBusinessHours(dependencies.domain, { businessId: input.businessId, hours: extraction.result.hours, fingerprint: hoursInput.fingerprint });
  return { status: saved ? "completed" : "skipped", entityId: input.businessId };
}

async function indexWebsitePage(
  dependencies: WorkerDependencies,
  businessId: string,
  page: { url: string; title?: string; markdown?: string },
  importGuard?: { documentId: string; revision: number },
  deferFailure = false,
): Promise<number> {
  const text = page.markdown?.trim() ?? "";
  if (!text || !page.url) return 0;
  if (importGuard) {
    const active = await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => (await tx.select({ id: knowledgeDocuments.id }).from(knowledgeDocuments).where(and(eq(knowledgeDocuments.id, importGuard.documentId), eq(knowledgeDocuments.businessId, businessId), eq(knowledgeDocuments.revision, importGuard.revision), eq(knowledgeDocuments.status, "processing"))).limit(1)).length > 0);
    if (!active) return 0;
    const result = await indexKnowledgeText(dependencies, { businessId, documentId: importGuard.documentId, text, websitePage: { sourceUrl: page.url, title: page.title ?? page.url, sourceRevision: importGuard.revision }, deferFailure });
    return result.chunkCount;
  }
  const documentId = await upsertWebsiteDocument(dependencies.domain, { businessId, sourceUrl: page.url, title: page.title ?? page.url });
  const result = await indexKnowledgeText(dependencies, { businessId, documentId, text });
  return result.chunkCount;
}

async function indexKnowledgeText(
  dependencies: WorkerDependencies,
  input: { businessId: string; documentId: string; text: string; websitePage?: { sourceUrl: string; title: string; sourceRevision: number }; deferFailure?: boolean },
): Promise<{ chunkCount: number }> {
  const chunks = chunkText(input.text);
  chunkCount.record(chunks.length, { operation: "knowledge.index" });
  if (!dependencies.embeddings) {
    if (!input.deferFailure) await markKnowledgeDocumentFailed(dependencies.domain, {
      businessId: input.businessId,
      documentId: input.documentId,
      ...(input.websitePage ? { expectedRevision: input.websitePage.sourceRevision } : {}),
      error: "Knowledge embedding provider is not configured.",
    });
    throw new Error("Knowledge embedding provider is not configured.");
  }

  let embeddings: number[][];
  let usage: DurableAiUsage | undefined;
  try {
    const embeddingStartedAt = performance.now();
    embeddings = await dependencies.embeddings.embed(chunks, (value) => {
      usage = value;
    });
    embeddingDuration.record(performance.now() - embeddingStartedAt, { provider: usage?.provider ?? "unknown" });
  } catch (error) {
    embeddingFailures.add(1, { operation: "knowledge.index" });
    if (!input.deferFailure) await markKnowledgeDocumentFailed(dependencies.domain, {
      businessId: input.businessId,
      documentId: input.documentId,
      ...(input.websitePage ? { expectedRevision: input.websitePage.sourceRevision } : {}),
      error: "Knowledge embedding provider failed.",
    });
    throw error;
  }

  if (embeddings.length !== chunks.length) {
    if (!input.deferFailure) await markKnowledgeDocumentFailed(dependencies.domain, {
      businessId: input.businessId,
      documentId: input.documentId,
      ...(input.websitePage ? { expectedRevision: input.websitePage.sourceRevision } : {}),
      error: "Knowledge embedding provider returned an incomplete result.",
    });
    throw new Error("Knowledge embedding provider returned an incomplete result.");
  }

  const indexStartedAt = performance.now();
  const prepared = { businessId: input.businessId, documentId: input.documentId, text: input.text, embeddings, ...(dependencies.embeddings?.fingerprint ? { embeddingFingerprint: dependencies.embeddings.fingerprint } : {}) };
  const indexed = input.websitePage ? await indexCrawledWebsitePage(dependencies.domain, { ...prepared, ...input.websitePage }) : await indexDocumentText(dependencies.domain, prepared);
  indexDuration.record(performance.now() - indexStartedAt, { operation: "knowledge.index" });
  if (usage) {
    await recordAiGenerationEvent(dependencies.domain, {
      ...usage,
      businessId: input.businessId,
      operation: "knowledge.embed",
    }).catch(() => undefined);
  }
  return indexed;
}

/** Twilio's answer for a number it no longer has. */
function isTwilioNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && ((error as { status?: unknown }).status === 404 || (error as { code?: unknown }).code === 20404);
}

/**
 * Gives a deleted business's phone number back to Twilio, so it stops costing
 * and stops ringing. The business is named in the payload, since the job
 * outlives it, and the number goes only once the business no longer exists.
 * The last try that fails tells the operator, who can release it by hand.
 */
async function releaseDeletedBusinessNumber(dependencies: WorkerDependencies, job: JobEnvelope, execution: JobExecution): Promise<JobResult> {
  const businessId = typeof job.payload.businessId === "string" ? job.payload.businessId : "";
  const providerPhoneId = typeof job.payload.providerPhoneId === "string" ? job.payload.providerPhoneId : "";
  if (!businessId || !providerPhoneId || !await isBusinessDeleted(dependencies.domain, businessId)) return { status: "skipped", entityId: providerPhoneId };
  try {
    if (!dependencies.twilio?.releasePhoneNumber) throw new Error("Twilio phone-number release is not configured.");
    await dependencies.twilio.releasePhoneNumber({ providerPhoneId });
    return { status: "completed", entityId: providerPhoneId };
  } catch (error) {
    // Released already, as when a release the business scheduled finished first.
    if (isTwilioNotFound(error)) return { status: "skipped", entityId: providerPhoneId };
    if (execution.isFinalAttempt) await reportWarning(new Error(`A deleted business's phone number (${providerPhoneId}) couldn't be released. Release it in Twilio's console.`), { operation: "job.phoneNumber.releaseDeleted", businessId });
    throw error;
  }
}

/**
 * Deletes a deleted business's stored files: recordings, documents and
 * uploads. Only keys in the business's own folder go, and only once the
 * business no longer exists. A failed file fails the try, which deletes them
 * all again: deleting a file that's gone changes nothing.
 */
async function deleteDeletedBusinessFiles(dependencies: WorkerDependencies, job: JobEnvelope, execution: JobExecution): Promise<JobResult> {
  const businessId = typeof job.payload.businessId === "string" ? job.payload.businessId : "";
  const objectKeys = Array.isArray(job.payload.objectKeys) ? job.payload.objectKeys.filter((key): key is string => typeof key === "string") : [];
  const keys = businessId ? objectKeys.filter((key) => key.startsWith(`${businessId}/`)) : [];
  if (keys.length < objectKeys.length) await reportWarning(new Error(`A deleted business's file cleanup skipped ${objectKeys.length - keys.length} keys outside its folder.`), { operation: "job.privacy.deleteStoredObjects", ...(businessId ? { businessId } : {}) });
  if (keys.length === 0 || !await isBusinessDeleted(dependencies.domain, businessId)) return { status: "skipped", entityId: businessId };
  if (!dependencies.storage) throw new Error("Storage is not configured.");
  const failures: unknown[] = [];
  for (const key of keys) {
    try {
      await dependencies.storage.deleteObject({ key });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    if (execution.isFinalAttempt) await reportWarning(new Error(`${failures.length} of a deleted business's stored files couldn't be deleted.`), { operation: "job.privacy.deleteStoredObjects", businessId });
    throw failures[0];
  }
  return { status: "completed", entityId: `${businessId}:${keys.length}` };
}

