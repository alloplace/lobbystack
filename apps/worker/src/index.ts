import { assertDatabaseRole, businesses, createDatabaseClient, databaseHealthCheck, enqueueOutbox, listReembedBusinesses, listSchedulerBusinesses, listSummaryBackfillBusinesses, registerPoolMetrics, withBusinessTransaction, withDispatcherTransaction } from "@lobbystack/db";
import { createBusinessHoursExtractor, createBusinessSummarizer, createCallSummarizer, createConversationTranslator, createSurveyAnswerReader, createTextReplyWriter, recordedGreetingEnabled } from "@lobbystack/agent-core";
import { assertProductionSecrets, booleanSettingErrors, brandEmailLogo, brandStartupReport, currentBrand, emailSender, envFlag, isMaintenanceMode, liveModelSettingErrors } from "@lobbystack/shared";
import type { OnboardingFollowupSender } from "@lobbystack/domain";
import { createQueue, createRedisConnection, createWorkerOptions, enqueueJob, jobQueues, type FleetQueueCounts, type JobEnvelope, type JobQueue } from "@lobbystack/jobs";
import { createEmbeddingProvider } from "@lobbystack/providers/ai/embeddingProvider";
import { FirecrawlProvider } from "@lobbystack/providers/crawling/firecrawl";
import { createPackageMailer } from "@lobbystack/providers/email/packageMailer";
import { SmtpEmailProvider } from "@lobbystack/providers/email/smtp";
import { GoogleCalendarProvider } from "@lobbystack/providers/google/calendar";
import { MicrosoftCalendarProvider } from "@lobbystack/providers/microsoft/calendar";
import { createSchedulerAccess } from "@lobbystack/providers/schedulers/access";
import { createBillingCatalogClient, createBillingProvider } from "@lobbystack/providers/billing/factory";
import { checkedBilling } from "./billing/account";
import { createStorageProvider } from "@lobbystack/providers/storage/provider";
import { TwilioProvider } from "@lobbystack/providers/twilio/twilioProvider";
import { getMeter, initializeTelemetry, redactOtelExceptionText, shutdownTelemetry } from "@lobbystack/telemetry/node";
import { jobFailureLogLine } from "./jobFailureLog";
import { Worker } from "bullmq";
import { and, eq, isNull } from "drizzle-orm";
import OpenAI from "openai";

import { queueCounts, registerWorkerMetrics, startWorkerHeartbeat } from "./fleet";
import type { CalendarProviders } from "./calendarJobs";
import type { WorkerDependencies } from "./handlers";
import { startHealthServer } from "./health";
import { createJobProcessor } from "./jobProcessor";
import { createLiveCallHandler, liveDrainTimeoutMs } from "./liveCalls";
import { OutboxDispatcher } from "./outboxDispatcher";
import { configureSchedulers, type Schedule } from "./scheduler";
import { getWorkerSnapshotCache } from "./snapshot-cache";
import { logUnhandledRejections } from "./processGuards";
import { createProductAnalytics } from "./productAnalytics";

function createEmailProvider(): SmtpEmailProvider | undefined {
  const host = process.env.SMTP_HOST;
  if (!host) {
    console.warn("SMTP_HOST is missing. Authentication email jobs will fail until email delivery is configured.");
    return undefined;
  }
  const logo = brandEmailLogo();
  return new SmtpEmailProvider({
    host,
    // A deploy template can leave optional inputs blank, so "" counts as unset.
    port: Number(process.env.SMTP_PORT || 587),
    secure: envFlag(process.env, "SMTP_SECURE"),
    username: process.env.SMTP_USERNAME ?? "",
    password: process.env.SMTP_PASSWORD ?? "",
    from: emailSender(process.env),
    ...(process.env.EMAIL_REPLY_TO ? { replyTo: process.env.EMAIL_REPLY_TO } : {}),
    ...(logo ? { logo } : {}),
  });
}

function createOnboardingFollowupSender(): OnboardingFollowupSender | undefined {
  const from = process.env.ONBOARDING_FOLLOWUP_FROM?.trim();
  const name = process.env.ONBOARDING_FOLLOWUP_SENDER_NAME?.trim();
  return from && name ? { from, name } : undefined;
}

function createTwilioProvider(): TwilioProvider | undefined {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  return accountSid && authToken ? new TwilioProvider({ accountSid, authToken }) : undefined;
}

function createAlertSmsProvider(): WorkerDependencies["twilioAlerts"] {
  const accountSid = process.env.TWILIO_ALERT_ACCOUNT_SID;
  const apiKeySid = process.env.TWILIO_ALERT_API_KEY_SID;
  const apiKeySecret = process.env.TWILIO_ALERT_API_KEY_SECRET;
  const from = process.env.TWILIO_ALERT_SMS_FROM;
  if (!accountSid || !apiKeySid || !apiKeySecret || !from) return undefined;
  const provider = new TwilioProvider({ accountSid, apiKeySid, apiKeySecret });
  return { from, sendSms: input => {
    if (input.from !== from) throw new Error("Restricted alert provider cannot use another sender.");
    return provider.sendSms(input);
  } };
}

function createCrawlerProvider(): FirecrawlProvider | undefined {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  return apiKey ? new FirecrawlProvider({ apiKey, ...(process.env.FIRECRAWL_BASE_URL ? { baseUrl: process.env.FIRECRAWL_BASE_URL } : {}) }) : undefined;
}

/** A provider for each mirrored calendar whose three variables the worker has, as the admin decides which cards to show. */
function createCalendarProviders(): CalendarProviders | undefined {
  const providers: CalendarProviders = {};
  const google = { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, redirectUri: process.env.GOOGLE_REDIRECT_URI };
  if (google.clientId && google.clientSecret && google.redirectUri) providers.google = new GoogleCalendarProvider({ clientId: google.clientId, clientSecret: google.clientSecret, redirectUri: google.redirectUri });
  const microsoft = { clientId: process.env.MICROSOFT_CLIENT_ID, clientSecret: process.env.MICROSOFT_CLIENT_SECRET, redirectUri: process.env.MICROSOFT_REDIRECT_URI };
  if (microsoft.clientId && microsoft.clientSecret && microsoft.redirectUri) providers.microsoft = new MicrosoftCalendarProvider({ clientId: microsoft.clientId, clientSecret: microsoft.clientSecret, redirectUri: microsoft.redirectUri, ...(process.env.MICROSOFT_TENANT_ID?.trim() ? { tenant: process.env.MICROSOFT_TENANT_ID.trim() } : {}) });
  return Object.keys(providers).length ? providers : undefined;
}

// Containers set PORT; local `pnpm dev` only has WORKER_PORT, which the admin's WORKER_INTERNAL_URL targets.
const workerPort = Number(process.env.PORT || process.env.WORKER_PORT || 3002);

async function main(): Promise<void> {
  logUnhandledRejections();
  // Sampled once at boot; it does not pause work already claimed by another process.
  if (isMaintenanceMode(process.env)) {
    // Keep liveness available, but report unready and avoid all queue, scheduler, and provider startup.
    startHealthServer(workerPort, { ready: false, redis: false, database: false, storage: false, activeJobs: 0, liveCalls: 0, draining: false });
    console.warn("Worker consumer startup is isolated by maintenance mode.");
    return;
  }
  assertProductionSecrets(process.env, [
    "ENCRYPTION_KEY",
    "OTP_HASH_SECRET",
    ...(process.env.STORAGE_PROVIDER === "s3" ? [] : ["LOCAL_STORAGE_SIGNING_SECRET"]),
  ]);
  // A true/false setting whose value is neither, such as SMTP_SECURE=ssl, used to
  // read as off and say nothing (AUDIT-017). Now the worker refuses to start, and
  // names every setting it can't read, LIVE_MODEL included.
  const settingErrors = [...booleanSettingErrors(process.env), ...liveModelSettingErrors(process.env)];
  if (settingErrors.length) throw new Error(settingErrors.join(" "));
  // The brand emails and texts go out under, from APP_BASE_URL like the admin's.
  const brand = brandStartupReport(currentBrand());
  console.info(brand.info);
  for (const warning of brand.warnings) console.warn(warning);
  if (brand.error) throw new Error(brand.error);
  await initializeTelemetry({ serviceName: "lobbystack-worker" });
  // Each pool's connections go out as gauges, which have to be made after telemetry starts.
  registerPoolMetrics();
  // The worker's two pools, as SERVICE_DATABASE_ROLES.worker (@lobbystack/db) lists them for the connection budget.
  const database = createDatabaseClient("lobbystack_worker");
  const dispatcherDatabase = createDatabaseClient("lobbystack_dispatcher");
  await Promise.all([assertDatabaseRole(database), assertDatabaseRole(dispatcherDatabase)]);
  const realtime = createRedisConnection({ prefix: process.env.REDIS_PREFIX ?? "lobbystack" });
  const queues = new Map<JobQueue, ReturnType<typeof createQueue>>();
  for (const queueName of jobQueues) {
    const queue = createQueue(queueName);
    queue.on("error", (error) => console.error(JSON.stringify({ event: "queue.error", queue: queueName, message: redactOtelExceptionText(error.message) })));
    queues.set(queueName, queue);
  }
  const appliedSchedulers = new Map<string, Schedule>();
  const refreshSchedulers = async () => {
    const businessRows = await listSchedulerBusinesses(dispatcherDatabase.db);
    await configureSchedulers(queues, businessRows, appliedSchedulers);
  };
  const embeddings = createEmbeddingProvider();
  // Cal.com and Calendly, for services that book there, on calls and in jobs alike.
  const schedulers = createSchedulerAccess();
  const liveCalls = createLiveCallHandler({ domain: { db: database.db, snapshotCache: getWorkerSnapshotCache(), ...(embeddings ? { embeddings } : {}), ...(schedulers ? { schedulers } : {}) }, attachLock: realtime, greetingRecordings: realtime, packageLimits: realtime });
  // What /health/ready answers, and what this copy's heartbeat and gauges report.
  const state = { ready: false, redis: false, database: false, storage: false, activeJobs: 0, get liveCalls() { return liveCalls.activeCalls(); }, draining: false };
  // Each queue's jobs as the health check below last counted them, so reporting them costs no extra Redis call.
  const countedQueues: Record<string, FleetQueueCounts> = {};
  const fleet = { state, liveCalls: liveCalls.activeCalls, queues: () => countedQueues };
  registerWorkerMetrics(fleet);
  const health = startHealthServer(workerPort, state, liveCalls.handle);
  const email = createEmailProvider();
  const packageMailer = createPackageMailer(process.env, email);
  // Each package email a receptionist asks for would fail with "email_off" (docs/features/info-packages.md#switch-info-packages-on).
  if (envFlag(process.env, "PACKAGES_ENABLED") && !packageMailer) console.warn("PACKAGES_ENABLED is on, but neither RESEND_API_KEY nor SMTP_HOST is set, so no package email can be sent.");
  const onboardingFollowupSender = createOnboardingFollowupSender();
  const twilio = createTwilioProvider();
  const twilioAlerts = createAlertSmsProvider();
  const storage = createStorageProvider();
  // The daily billing check reads with the worker's billing token, which needs organizations:read, meters:read,
  // products:read and discounts:read for it. It never reads the webhook, so the token goes without
  // webhooks:read, with which Polar lists the webhook's signing secret.
  const billingCatalog = createBillingCatalogClient(process.env);
  const crawler = createCrawlerProvider();
  const calendar = createCalendarProviders();
  const productAnalytics = createProductAnalytics();
  // A Stripe key of another account than STRIPE_ACCOUNT_ID leaves the worker without billing.
  const billing = await checkedBilling(createBillingProvider(process.env), productAnalytics);
  const callSummarizer = createCallSummarizer();
  const conversationTranslator = createConversationTranslator();
  const surveyAnswerReader = createSurveyAnswerReader();
  const businessSummarizer = createBusinessSummarizer();
  const businessHoursExtractor = createBusinessHoursExtractor();
  const textReplyWriter = createTextReplyWriter();
  await storage.ensureReady();
  // The recording copy schedules its own retries, so the client doesn't retry a 409.
  const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 }) : undefined;
  const dependencies: WorkerDependencies = {
    domain: { db: database.db, snapshotCache: getWorkerSnapshotCache(), ...(embeddings ? { embeddings } : {}), ...(schedulers ? { schedulers } : {}) },
    realtime,
    ...(calendar ? { calendar } : {}),
    ...(crawler ? { crawler } : {}),
    ...(productAnalytics ? { productAnalytics } : {}),
    ...(callSummarizer ? { callSummarizer } : {}),
    ...(conversationTranslator ? { conversationTranslator } : {}),
    ...(surveyAnswerReader ? { surveyAnswerReader } : {}),
    ...(businessSummarizer ? { businessSummarizer } : {}),
    ...(businessHoursExtractor ? { businessHoursExtractor } : {}),
    ...(textReplyWriter ? { textReplyWriter } : {}),
    ...(email ? { email } : {}),
    ...(packageMailer ? { packageMailer } : {}),
    ...(onboardingFollowupSender ? { onboardingFollowupSender } : {}),
    ...(embeddings ? { embeddings } : {}),
    ...(twilio ? { twilio } : {}),
    ...(twilioAlerts ? { twilioAlerts } : {}),
    storage,
    ...(openai ? { liveSessions: openai.live.sessions } : {}),
    recoverLiveCall: liveCalls.recover,
    // Unless LIVE_RECORDED_GREETING=false, as on the admin, each
    // receptionist's opening is recorded ahead of its calls.
    ...(liveCalls.greetingRecordings && recordedGreetingEnabled() ? { greetingRecordings: liveCalls.greetingRecordings } : {}),
    // A refreshed snapshot's openings are recorded on the maintenance queue,
    // once per snapshot version.
    queueOpeningRecordings: async ({ businessId, version }) => {
      const maintenanceQueue = queues.get("maintenance");
      if (maintenanceQueue) await enqueueJob(maintenanceQueue, { type: "live.recordGreetings", businessId, payload: {}, idempotencyKey: `live-greeting-recordings:${businessId}:${version}` });
    },
    listBusinesses: async () => await listSchedulerBusinesses(dispatcherDatabase.db),
    ...(billing ? { billing } : {}),
    ...(billingCatalog ? { billingCatalog } : {}),
    enqueueProductEventRetentionContinuation: async (input) => {
      await withBusinessTransaction(database.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
        await enqueueOutbox(tx, {
          topic: "privacy.scrubMessage",
          businessId: input.businessId,
          aggregateType: "product_event_retention",
          dedupeKey: `product-event-retention:${input.businessId}:${input.chainId}:${input.sequence}`,
          payload: {
            productEventRetentionContinuation: true,
            retentionBefore: input.before.toISOString(),
            retentionChainId: input.chainId,
            retentionSequence: input.sequence,
          },
          availableAt: input.availableAt,
        });
      });
    },
  };
  const workers = jobQueues.map((queueName) => {
    const queue = queues.get(queueName);
    if (!queue) {
      throw new Error(`Queue ${queueName} is not configured.`);
    }
    const worker = new Worker<JobEnvelope>(queueName, createJobProcessor(queueName, dependencies, state), createWorkerOptions(queueName));
    // BullMQ emits connection problems as "error" events; without a listener
    // Node treats one as fatal.
    worker.on("error", (error) => console.error(JSON.stringify({ event: "worker.error", queue: queueName, message: redactOtelExceptionText(error.message) })));
    const failedJobs = getMeter("lobbystack-worker").createCounter("lobbystack.worker.jobs.failed");
    worker.on("failed", (job, error) => {
      failedJobs.add(1, {
        "messaging.destination.name": queueName,
        ...(job?.data.type ? { "lobbystack.job_type": job.data.type } : {}),
      });
      console.error(jobFailureLogLine(queueName, job, error));
    });
    return worker;
  });
  const dispatcher = new OutboxDispatcher(dispatcherDatabase.db, new Map(queues));
  const abort = new AbortController();
  const dispatchLoop = dispatcher.run(abort.signal).catch((error) => console.error("outbox dispatcher stopped", redactOtelExceptionText(error instanceof Error ? error.message : String(error))));
  // Workers already take jobs here, so a long pass over every business at boot
  // holds up neither jobs nor the health check.
  void (async () => {
    await refreshSchedulers();
    // The daily recording of call openings also runs as the worker starts,
    // so a deploy, or a Redis that lost them, doesn't wait a day. Workers
    // starting within the same hour share one run.
    const maintenanceQueue = queues.get("maintenance");
    if (dependencies.greetingRecordings && maintenanceQueue) {
      await enqueueJob(maintenanceQueue, { type: "live.recordGreetings", payload: {}, idempotencyKey: `live-greeting-recordings:${new Date().toISOString().slice(0, 13)}` });
    }
    // Existing businesses got summaries before AI wrote them, so write one for
    // each business that still has the sign-up placeholder and has knowledge.
    // Knowledge changes queue their own refresh, so other businesses need none.
    const summaryQueue = queues.get("bulk");
    if (businessSummarizer && summaryQueue) {
      for (const businessId of await listSummaryBackfillBusinesses(dispatcherDatabase.db)) {
        await enqueueJob(summaryQueue, {
          type: "business.generateSummary",
          businessId,
          payload: { businessId, reason: "backfill" },
          idempotencyKey: `business-summary-backfill:${businessId}:v1`,
        });
      }
    }
    // Nothing filled opening hours before, so most businesses have none and
    // instant booking found every time unavailable. Read each one's knowledge
    // for its hours once. Every run records a fingerprint, so a restart only
    // queues businesses the job hasn't read yet.
    if (businessHoursExtractor && summaryQueue) {
      const hoursBusinesses = await withDispatcherTransaction(dispatcherDatabase.db, async (tx) => await tx.select({ id: businesses.id }).from(businesses).where(and(eq(businesses.hoursSource, "none"), isNull(businesses.hoursFingerprint))));
      for (const business of hoursBusinesses) {
        await enqueueJob(summaryQueue, {
          type: "business.extractHours",
          businessId: business.id,
          payload: { businessId: business.id, reason: "backfill" },
          idempotencyKey: `business-hours-backfill:${business.id}:v1`,
        });
      }
    }
    if (embeddings) {
      const embeddingQueue = queues.get("bulk");
      if (embeddingQueue) {
        for (const businessId of await listReembedBusinesses(dispatcherDatabase.db, embeddings.fingerprint)) {
          await enqueueJob(embeddingQueue, {
            type: "knowledge.reembedBusiness",
            businessId,
            payload: { fingerprint: embeddings.fingerprint },
            idempotencyKey: `knowledge-reembed:${businessId}:${embeddings.fingerprint}`,
          });
        }
      }
    }
  })().catch((error) => console.error("startup scheduling failed", redactOtelExceptionText(error instanceof Error ? error.message : String(error))));
  const schedulerRefresh = setInterval(() => void refreshSchedulers().catch((error) => console.error("scheduler refresh failed", redactOtelExceptionText(error instanceof Error ? error.message : String(error)))), 5 * 60_000);
  schedulerRefresh.unref();
  const checkHealth = async () => {
    const [databaseStatus, storageStatus, ...redisStatuses] = await Promise.all([
      databaseHealthCheck(database).then((result) => result.ok).catch(() => false),
      storage.ensureReady().then(() => true).catch(() => false),
      ...[...queues].map(async ([queueName, queue]) => { try { countedQueues[queueName] = queueCounts(await queue.getJobCounts()); return true; } catch { return false; } }),
      realtime.ping().then((result) => result === "PONG").catch(() => false),
    ]);
    state.database = databaseStatus;
    state.storage = storageStatus;
    state.redis = redisStatuses.every(Boolean);
    state.ready = state.database && state.redis && state.storage;
  };
  await checkHealth();
  const healthRefresh = setInterval(() => void checkHealth(), 10_000);
  healthRefresh.unref();
  // This copy says it is here every 10 seconds, with what it holds, so the admin's fleet status address
  // can list every copy and notice one that went quiet.
  const heartbeat = startWorkerHeartbeat(fleet);

  const shutdown = async () => {
    // Readiness fails and new attaches get 503 at once, so new work goes to the next deployment.
    state.draining = true;
    clearInterval(schedulerRefresh);
    clearInterval(healthRefresh);
    abort.abort();
    // Stop taking jobs, and let calls in progress end on their own until the
    // drain timeout. Both still need Redis, the database pools and the HTTP
    // server (for /internal/live/end), so those close after. The heartbeat says
    // at once that this copy is shutting down, and keeps beating while it is.
    await Promise.allSettled([heartbeat.drain(), liveCalls.drain(liveDrainTimeoutMs()), dispatchLoop, ...workers.map((worker) => worker.close())]);
    // Its last beat says it was shutting down, so the fleet knows it left on purpose.
    await Promise.allSettled([heartbeat.stop(), ...[...queues.values()].map((queue) => queue.close()), realtime.quit(), database.pool.end(), dispatcherDatabase.pool.end(), new Promise<void>((resolve) => health.close(() => resolve())), shutdownTelemetry()]);
  };
  process.once("SIGINT", () => void shutdown().finally(() => process.exit(0)));
  process.once("SIGTERM", () => void shutdown().finally(() => process.exit(0)));
}

void main().catch(async (error) => {
  console.error(redactOtelExceptionText(error instanceof Error ? error.message : String(error)));
  await shutdownTelemetry();
  process.exitCode = 1;
});
