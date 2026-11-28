import { describe, expect, it, vi } from "vitest";

import type { JobQueue } from "@lobbystack/jobs";

import { configureSchedulers, type Schedule } from "./scheduler";

function fakeQueues(inRedis: string[] = []) {
  const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
  const removeJobScheduler = vi.fn().mockResolvedValue(true);
  const getJobSchedulers = vi.fn().mockResolvedValue(inRedis.map((key) => ({ key, name: "job" })));
  const queue = { upsertJobScheduler, removeJobScheduler, getJobSchedulers };
  const queues = new Map<JobQueue, never>([["maintenance", queue as never], ["default", queue as never], ["critical", queue as never]]);
  return { queues: queues as never, upsertJobScheduler, removeJobScheduler, getJobSchedulers };
}

describe("worker schedulers", () => {
  it("creates tenant-scoped schedules and one orphan recovery job for all businesses", async () => {
    const { queues, upsertJobScheduler, removeJobScheduler } = fakeQueues();

    await configureSchedulers(queues, [{ id: "business-a", active: true }, { id: "business-b", active: true }]);

    expect(upsertJobScheduler).toHaveBeenCalledTimes(31);
    const tenantCalls = upsertJobScheduler.mock.calls.filter((call) => call[2].data.businessId !== null);
    expect(tenantCalls).toHaveLength(24);
    expect(tenantCalls.filter((call) => call[2].data.type === "api.retention")).toHaveLength(2);
    for (const call of tenantCalls) {
      expect(call[2].data.businessId).toMatch(/^business-[ab]$/);
      expect(call[2].data.recurring).toBe(true);
    }
    // Calls left without a worker are found within about a minute, by one job.
    expect(upsertJobScheduler.mock.calls.filter((call) => call[2].data.type === "live.recoverOrphans").map((call) => [call[0], call[1], call[2].data.queue, call[2].data.businessId])).toEqual([
      ["live-orphan-recovery", { every: 60_000 }, "critical", null],
    ]);
    // The per-business recovery schedulers from before go away.
    expect(removeJobScheduler.mock.calls.map((call) => call[0])).toEqual(["live-orphan-recovery:business-a", "live-orphan-recovery:business-b"]);
    expect(upsertJobScheduler.mock.calls.find((call) => call[2].data.type === "affiliate.generatePayoutRun")?.[2].data).toEqual(expect.objectContaining({ businessId: null, recurring: true }));
    expect(upsertJobScheduler.mock.calls.find((call) => call[2].data.type === "prospectDemo.expire")?.[2].data).toEqual(expect.objectContaining({ businessId: null, recurring: true }));
    // One daily billing check for the whole deployment.
    expect(upsertJobScheduler.mock.calls.filter((call) => call[2].data.type === "billing.verifyCatalog").map((call) => [call[0], call[1], call[2].data.queue, call[2].data.businessId])).toEqual([
      ["billing-verify", { every: 24 * 60 * 60_000 }, "maintenance", null],
    ]);
    // And one sweep for billing work that never finished, every five minutes.
    expect(upsertJobScheduler.mock.calls.filter((call) => call[2].data.type === "billing.sweep").map((call) => [call[0], call[1], call[2].data.queue, call[2].data.businessId])).toEqual([
      ["billing-sweep", { every: 5 * 60_000 }, "maintenance", null],
    ]);
    // And one count of every business's activity by day, which the All businesses page reads.
    expect(upsertJobScheduler.mock.calls.filter((call) => call[2].data.type === "activity.refresh").map((call) => [call[0], call[1], call[2].data.queue, call[2].data.businessId])).toEqual([
      ["activity-refresh", { every: 5 * 60_000 }, "maintenance", null],
    ]);
    // And one daily pass that keeps every phone business's call opening recorded.
    expect(upsertJobScheduler.mock.calls.filter((call) => call[2].data.type === "live.recordGreetings").map((call) => [call[0], call[1], call[2].data.queue, call[2].data.businessId])).toEqual([
      ["live-greeting-recordings", { every: 24 * 60 * 60_000 }, "maintenance", null],
    ]);
  });

  it("drops the per-minute jobs of a dormant business, keeps its cleanup jobs and flushes its telemetry hourly", async () => {
    const { queues, upsertJobScheduler, removeJobScheduler } = fakeQueues();

    await configureSchedulers(queues, [{ id: "dormant", active: false }]);

    expect(removeJobScheduler.mock.calls.map((call) => call[0]).sort()).toEqual([
      "live-orphan-recovery:dormant",
      "operator-daily-summary:dormant",
      "outbox-backlog-sample:dormant",
    ]);
    const tenantTypes = upsertJobScheduler.mock.calls.filter((call) => call[2].data.businessId === "dormant").map((call) => call[2].data.type);
    expect(tenantTypes).toHaveLength(10);
    expect(tenantTypes).toContain("privacy.scrubMessage");
    // A dormant business can still pay for a promo plan that ends.
    expect(upsertJobScheduler).toHaveBeenCalledWith("promo-plan-end:dormant", { every: 24 * 60 * 60_000 }, expect.anything());
    // And still have a pack that ends, or reminders due before it does.
    expect(upsertJobScheduler).toHaveBeenCalledWith("pack-expiry:dormant", { every: 24 * 60 * 60_000 }, expect.anything());
    expect(upsertJobScheduler).toHaveBeenCalledWith("telemetry-flush:dormant", { every: 60 * 60_000 }, expect.anything());
  });

  it("keeps only a canceled business's housekeeping jobs, at the dormant pace", async () => {
    const { queues, upsertJobScheduler, removeJobScheduler } = fakeQueues();

    await configureSchedulers(queues, [{ id: "closed", active: false, closed: true }]);

    // Nothing more reaches its owners, customers, calendar or Polar.
    expect(removeJobScheduler.mock.calls.map((call) => call[0]).sort()).toEqual([
      "calendar-reconcile:closed",
      "live-orphan-recovery:closed",
      "operator-daily-summary:closed",
      "outbox-backlog-sample:closed",
      "pack-expiry:closed",
      "promo-plan-end:closed",
      "usage-totals-check:closed",
    ]);
    expect(upsertJobScheduler.mock.calls.filter((call) => call[2].data.businessId === "closed").map((call) => [call[0], call[1].every]).sort()).toEqual([
      ["api-retention:closed", 60 * 60_000],
      ["pending-upload-cleanup:closed", 15 * 60_000],
      // Its numbers still go back to Twilio when their 30 days are up.
      ["phone-number-reclaim:closed", 60 * 60_000],
      ["privacy-retention-sweep:closed", 60 * 60_000],
      ["telemetry-flush:closed", 60 * 60_000],
      ["unit-economics-rollup:closed", 60 * 60_000],
    ]);

    // Brought back, it gets its jobs again on the next refresh.
    const applied = new Map<string, Schedule>();
    await configureSchedulers(queues, [{ id: "closed", active: false, closed: true }], applied);
    upsertJobScheduler.mockClear();
    await configureSchedulers(queues, [{ id: "closed", active: true, closed: false }], applied);
    expect(upsertJobScheduler.mock.calls.map((call) => call[0]).sort()).toEqual(["calendar-reconcile:closed", "operator-daily-summary:closed", "outbox-backlog-sample:closed", "pack-expiry:closed", "promo-plan-end:closed", "telemetry-flush:closed", "usage-totals-check:closed"]);
  });

  it("calls Redis on a refresh only for what changed", async () => {
    const { queues, upsertJobScheduler, removeJobScheduler } = fakeQueues();
    const applied = new Map<string, Schedule>();
    await configureSchedulers(queues, [{ id: "a", active: true }, { id: "b", active: true }], applied);
    upsertJobScheduler.mockClear();
    removeJobScheduler.mockClear();

    await configureSchedulers(queues, [{ id: "a", active: true }, { id: "b", active: true }], applied);
    expect(upsertJobScheduler).not.toHaveBeenCalled();
    expect(removeJobScheduler).not.toHaveBeenCalled();

    // b goes dormant: only its three per-minute schedulers change.
    await configureSchedulers(queues, [{ id: "a", active: true }, { id: "b", active: false }], applied);
    expect(removeJobScheduler.mock.calls.map((call) => call[0]).sort()).toEqual(["operator-daily-summary:b", "outbox-backlog-sample:b"]);
    expect(upsertJobScheduler.mock.calls.map((call) => [call[0], call[1]])).toEqual([["telemetry-flush:b", { every: 60 * 60_000 }]]);
    upsertJobScheduler.mockClear();
    removeJobScheduler.mockClear();

    // b leaves the list: the schedulers it still has go, and nothing else changes.
    await configureSchedulers(queues, [{ id: "a", active: true }], applied);
    expect(upsertJobScheduler).not.toHaveBeenCalled();
    expect(removeJobScheduler.mock.calls.map((call) => call[0]).sort()).toEqual([
      "api-retention:b",
      "calendar-reconcile:b",
      "pack-expiry:b",
      "pending-upload-cleanup:b",
      "phone-number-reclaim:b",
      "privacy-retention-sweep:b",
      "promo-plan-end:b",
      "telemetry-flush:b",
      "unit-economics-rollup:b",
      "usage-totals-check:b",
    ]);
    expect([...applied.keys()].some((name) => name.endsWith(":b"))).toBe(false);
  });

  it("tries a failed call again on the next refresh", async () => {
    const { queues, upsertJobScheduler } = fakeQueues();
    const applied = new Map<string, Schedule>();
    upsertJobScheduler.mockRejectedValueOnce(new Error("Redis is down"));
    await expect(configureSchedulers(queues, [], applied)).rejects.toThrow("Redis is down");
    upsertJobScheduler.mockClear();

    await configureSchedulers(queues, [], applied);
    expect(upsertJobScheduler.mock.calls.map((call) => call[0])).toEqual(["prospect-demo-expiry", "affiliate-payout", "billing-verify", "billing-sweep", "activity-refresh", "live-orphan-recovery", "live-greeting-recordings"]);
  });

  it("drops at boot the schedulers a deleted business left in Redis, and only those", async () => {
    const { queues, removeJobScheduler, getJobSchedulers } = fakeQueues(["telemetry-flush:gone", "promo-plan-end:gone", "live-orphan-recovery:gone", "telemetry-flush:a", "billing-sweep", "someone-elses:gone"]);
    const applied = new Map<string, Schedule>();

    await configureSchedulers(queues, [{ id: "a", active: true }], applied);
    expect(removeJobScheduler.mock.calls.map((call) => call[0]).filter((name) => name.endsWith(":gone")).sort()).toEqual(["live-orphan-recovery:gone", "promo-plan-end:gone", "telemetry-flush:gone"]);
    expect(removeJobScheduler).not.toHaveBeenCalledWith("telemetry-flush:a");
    expect(removeJobScheduler).not.toHaveBeenCalledWith("billing-sweep");

    // Once this process has set them, it knows what it set, and Redis isn't read again.
    getJobSchedulers.mockClear();
    await configureSchedulers(queues, [{ id: "a", active: true }], applied);
    expect(getJobSchedulers).not.toHaveBeenCalled();
  });

  it("does not register tenant jobs when no businesses are available", async () => {
    const upsertJobScheduler = vi.fn();
    const getJobSchedulers = vi.fn().mockResolvedValue([]);
    const queues = new Map([["maintenance", { upsertJobScheduler, getJobSchedulers }] as never, ["default", { upsertJobScheduler, getJobSchedulers }] as never]);

    await configureSchedulers(queues as never);

    expect(upsertJobScheduler).toHaveBeenCalledTimes(6);
    expect(upsertJobScheduler.mock.calls.map((call) => call[2].data)).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "affiliate.generatePayoutRun", businessId: null }),
      expect.objectContaining({ type: "prospectDemo.expire", businessId: null }),
      expect.objectContaining({ type: "billing.verifyCatalog", businessId: null }),
      expect.objectContaining({ type: "billing.sweep", businessId: null }),
      expect.objectContaining({ type: "activity.refresh", businessId: null }),
      expect.objectContaining({ type: "live.recordGreetings", businessId: null }),
    ]));
  });
});
