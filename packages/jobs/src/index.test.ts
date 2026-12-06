import { describe, expect, it, vi } from "vitest";

import { jobEnvelopeSchema, jobQueues, jobTypes } from "@lobbystack/contracts";

import { enqueueJob, createRedisConnection, createWorkerOptions, isKnownJobType, jobEnvelopeSchema as reexportedEnvelopeSchema, jobQueues as reexportedQueues, jobTypes as reexportedTypes, queueForJobType } from "./index";

const UUID_V5_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function createQueueStub(name = "default") {
  const add = vi.fn(async () => ({ id: "job" }));
  return { queue: { name, add } as never, add };
}

describe("job queue contracts", () => {
  it("re-exports the contract enums without redefining them", () => {
    expect(reexportedEnvelopeSchema).toBe(jobEnvelopeSchema);
    expect(reexportedQueues).toBe(jobQueues);
    expect(reexportedTypes).toBe(jobTypes);
  });

  it("routes every known job type to a declared queue", () => {
    expect(Object.keys(queueForJobType).sort()).toEqual([...jobTypes].sort());
    for (const type of jobTypes) {
      const queue = queueForJobType[type];
      expect(jobQueues).toContain(queue);
    }
    // A slow customer endpoint must not take slots from bookings and reminders.
    expect(queueForJobType["webhook.deliver"]).toBe("webhooks");
  });

  it("recognizes only declared job types", () => {
    expect(isKnownJobType("email.send")).toBe(true);
    expect(isKnownJobType("not.a.job")).toBe(false);
  });

  it("uses queue-aware worker concurrency without opening a connection", () => {
    for (const [queue, expected] of [["bulk", 2], ["default", 8], ["critical", 8], ["maintenance", 8], ["webhooks", 8]] as const) {
      const options = createWorkerOptions(queue, { prefix: "test-prefix" });
      expect(options.concurrency).toBe(expected);
      expect(options.prefix).toBe("test-prefix");
      (options.connection as unknown as { disconnect: () => void }).disconnect();
    }
  });

  it("keeps BullMQ connections on RESP2 with unlimited command retries", () => {
    const connection = createRedisConnection({ prefix: "test-prefix" });
    expect(connection.options).toMatchObject({ protocol: 2, maxRetriesPerRequest: null, connectionName: "test-prefix:client" });
    connection.disconnect();
  });
});

describe("enqueueJob job ids", () => {
  it("derives a stable UUID job id from the type and idempotency key", async () => {
    const first = createQueueStub();
    const second = createQueueStub();

    const idA = await enqueueJob(first.queue, { type: "email.send", payload: { to: "a@example.com" }, idempotencyKey: "opaque-key" });
    const idB = await enqueueJob(second.queue, { type: "email.send", payload: { to: "b@example.com" }, idempotencyKey: "opaque-key" });

    expect(idA).toMatch(UUID_V5_PATTERN);
    expect(idA).toBe(idB);
    // The id depends on the type too, not just the key.
    const idC = await enqueueJob(first.queue, { type: "sms.send", payload: {}, idempotencyKey: "opaque-key" });
    expect(idC).not.toBe(idA);
  });

  it("sends a validated envelope and options to the queue", async () => {
    const { queue, add } = createQueueStub("critical");

    const jobId = await enqueueJob(queue, {
      type: "sms.send",
      businessId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3e",
      payload: { notificationId: "notification-1" },
      trace: { traceparent: "00-abc-def-01" },
      idempotencyKey: "dispatch-key",
      delayMs: 60_000,
    });

    expect(add).toHaveBeenCalledTimes(1);
    const [type, envelope, options] = add.mock.calls[0] as unknown as [string, unknown, { jobId: string; delay?: number }];
    expect(type).toBe("sms.send");
    expect(jobEnvelopeSchema.parse(envelope)).toMatchObject({
      jobId,
      type: "sms.send",
      queue: "critical",
      businessId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3e",
      idempotencyKey: "dispatch-key",
      scheduled: true,
      trace: { traceparent: "00-abc-def-01" },
    });
    expect(options.jobId).toBe(jobId);
    expect(options).toEqual({ jobId, delay: 60_000 });
  });

  it("defaults the business scope to null and omits delay for immediate jobs", async () => {
    const { queue, add } = createQueueStub();

    await enqueueJob(queue, { type: "email.send", payload: {}, idempotencyKey: "immediate" });

    const [, envelope, options] = add.mock.calls[0] as unknown as [string, unknown, { delay?: number }];
    expect(jobEnvelopeSchema.parse(envelope)).toMatchObject({ businessId: null, scheduled: false });
    expect(options).not.toHaveProperty("delay");
  });

  it("retries usage billing, Polar events, notifications, promo plan endings, queued pack runs and call summaries for hours instead of the queue's 15 seconds", async () => {
    const { queue, add } = createQueueStub("critical");

    for (const type of ["billing.syncUsage", "billing.reconcile", "notification.dispatch", "billing.endPromoPlan", "billing.expirePacks", "conversation.finalizeSession", "sms.send", "billing.createCheckout"] as const) await enqueueJob(queue, { type, payload: {}, idempotencyKey: type });

    const options = add.mock.calls.map((call) => (call as unknown as [string, unknown, Record<string, unknown>])[2]);
    for (const long of options.slice(0, 6)) expect(long).toMatchObject({ attempts: 12, backoff: { type: "exponential", delay: 5_000 } });
    // Someone waits on a checkout's page, so it gives up as fast as the queue does.
    for (const short of options.slice(6)) expect(short).not.toHaveProperty("attempts");
  });

  it("retries the reading of a survey call's answers for hours on the default queue, since nothing queues it again", async () => {
    expect(queueForJobType["survey.fill"]).toBe("default");
    const { queue, add } = createQueueStub("default");
    await enqueueJob(queue, { type: "survey.fill", businessId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3e", payload: { responseId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3f" }, idempotencyKey: "survey-response:3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3f:fill" });
    const [, , options] = add.mock.calls[0] as unknown as [string, unknown, Record<string, unknown>];
    expect(options).toMatchObject({ attempts: 12, backoff: { type: "exponential", delay: 5_000 } });
  });

  it("retries an info package email for hours on the default queue, since the person who asked for it was told it is on its way", async () => {
    expect(queueForJobType["package.send"]).toBe("default");
    const { queue, add } = createQueueStub("default");
    await enqueueJob(queue, { type: "package.send", businessId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3e", payload: { deliveryId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f41" }, idempotencyKey: "package-send:3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f41" });
    const [, , options] = add.mock.calls[0] as unknown as [string, unknown, Record<string, unknown>];
    expect(options).toMatchObject({ attempts: 12, backoff: { type: "exponential", delay: 5_000 } });
  });

  it("retries the sorting of a survey's responses into its cohorts for hours on the default queue, since nothing queues it again", async () => {
    expect(queueForJobType["survey.sortCohorts"]).toBe("default");
    const { queue, add } = createQueueStub("default");
    const chain = "survey-cohort:3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f40:sort:2";
    await enqueueJob(queue, { type: "survey.sortCohorts", businessId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3e", payload: { surveyId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3f", chain }, idempotencyKey: chain });
    const [, , options] = add.mock.calls[0] as unknown as [string, unknown, Record<string, unknown>];
    expect(options).toMatchObject({ attempts: 12, backoff: { type: "exponential", delay: 5_000 } });
  });

  it("retries closing a pack's payment page a plan's start closed for longer than the page stays open, so nobody pays on it meanwhile", async () => {
    expect(queueForJobType["billing.closePackCheckout"]).toBe("critical");
    const { queue, add } = createQueueStub("critical");
    await enqueueJob(queue, { type: "billing.closePackCheckout", businessId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3e", payload: { checkoutId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3f", providerCheckoutId: "cs_1" }, idempotencyKey: "billing-pack-checkout:3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3f:close" });
    const [, , options] = add.mock.calls[0] as unknown as [string, unknown, Record<string, unknown>];
    expect(options).toMatchObject({ attempts: 12, backoff: { type: "exponential", delay: 5_000 } });
  });

  it("runs the end of a subscription a prepaid pack replaced on the critical queue and retries it for hours, since the business pays for both until it ends", async () => {
    expect(queueForJobType["billing.endPlanForPack"]).toBe("critical");
    const { queue, add } = createQueueStub("critical");
    await enqueueJob(queue, { type: "billing.endPlanForPack", businessId: "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3e", payload: { subscriptionId: "sub_1" }, idempotencyKey: "end-plan-for-pack:sub_1" });
    const [, , options] = add.mock.calls[0] as unknown as [string, unknown, Record<string, unknown>];
    expect(options).toMatchObject({ attempts: 12, backoff: { type: "exponential", delay: 5_000 } });
  });
});
