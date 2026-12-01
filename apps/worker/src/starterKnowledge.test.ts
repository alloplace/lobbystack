import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { JobEnvelope } from "@lobbystack/contracts";
import { loadStarterKnowledge, markStarterKnowledgeLoadFailed, refreshStarterFacts, runStarterKnowledgeUpgrade } from "@lobbystack/domain";

vi.mock("@lobbystack/domain", async (importOriginal) => ({
  ...await importOriginal<typeof import("@lobbystack/domain")>(),
  loadStarterKnowledge: vi.fn(),
  markStarterKnowledgeLoadFailed: vi.fn(async () => undefined),
  refreshStarterFacts: vi.fn(),
  runStarterKnowledgeUpgrade: vi.fn(),
}));

import { handleJob } from "./handlers";
import { STARTER_LOAD_FAILED } from "./starterKnowledge";

afterEach(() => vi.clearAllMocks());

const storage = { putObject: vi.fn() } as never;

function job(type: "knowledge.loadStarter" | "knowledge.refreshStarterFacts" | "knowledge.upgradeStarter", businessId: string, payload: Record<string, unknown>): JobEnvelope {
  return { jobId: randomUUID(), type, queue: type === "knowledge.refreshStarterFacts" ? "default" : "bulk", businessId, payload, trace: {}, idempotencyKey: `${type}:${businessId}`, scheduled: false };
}

describe("knowledge.loadStarter", () => {
  it("writes the load and reports what it wrote", async () => {
    const businessId = randomUUID();
    const loadId = randomUUID();
    vi.mocked(loadStarterKnowledge).mockResolvedValue({ status: "partial", written: 20, kept: 0, deleted: 0, failed: 3 });
    expect(await handleJob(job("knowledge.loadStarter", businessId, { loadId }), { domain: { db: {} as never }, storage })).toEqual({ status: "completed", entityId: loadId });
    expect(loadStarterKnowledge).toHaveBeenCalledWith({ db: {} }, { businessId, loadId }, storage);
  });

  it("is skipped for a load that was removed or replaced", async () => {
    vi.mocked(loadStarterKnowledge).mockResolvedValue({ status: "stopped", written: 2, kept: 0, deleted: 0, failed: 0 });
    expect(await handleJob(job("knowledge.loadStarter", randomUUID(), { loadId: randomUUID() }), { domain: { db: {} as never }, storage })).toMatchObject({ status: "skipped" });
  });

  it("is tried again after a failure, and marks the load failed on the last attempt", async () => {
    const businessId = randomUUID();
    const loadId = randomUUID();
    vi.mocked(loadStarterKnowledge).mockRejectedValue(new Error("database unavailable"));
    await expect(handleJob(job("knowledge.loadStarter", businessId, { loadId }), { domain: { db: {} as never }, storage }, { isFinalAttempt: false })).rejects.toThrow("database unavailable");
    expect(markStarterKnowledgeLoadFailed).not.toHaveBeenCalled();
    await expect(handleJob(job("knowledge.loadStarter", businessId, { loadId }), { domain: { db: {} as never }, storage }, { isFinalAttempt: true })).rejects.toThrow("database unavailable");
    expect(markStarterKnowledgeLoadFailed).toHaveBeenCalledWith({ db: {} }, { businessId, loadId, error: STARTER_LOAD_FAILED });
  });

  it("waits for storage, as the guides are stored like uploads", async () => {
    await expect(handleJob(job("knowledge.loadStarter", randomUUID(), { loadId: randomUUID() }), { domain: { db: {} as never } }, { isFinalAttempt: false })).rejects.toThrow("Storage is not configured.");
    expect(loadStarterKnowledge).not.toHaveBeenCalled();
  });
});

describe("knowledge.refreshStarterFacts", () => {
  it("rewrites the managed answers, and is skipped without loaded starter knowledge", async () => {
    const businessId = randomUUID();
    vi.mocked(refreshStarterFacts).mockResolvedValueOnce(2).mockResolvedValueOnce(null);
    expect(await handleJob(job("knowledge.refreshStarterFacts", businessId, { businessId }), { domain: { db: {} as never } })).toEqual({ status: "completed", entityId: businessId });
    expect(await handleJob(job("knowledge.refreshStarterFacts", businessId, { businessId }), { domain: { db: {} as never } })).toEqual({ status: "skipped", entityId: businessId });
  });
});

describe("knowledge.upgradeStarter", () => {
  it("queues the industry's current template when the business's turn comes, and is skipped when there's nothing to upgrade", async () => {
    const businessId = randomUUID();
    vi.mocked(runStarterKnowledgeUpgrade).mockResolvedValueOnce({ queued: true, reason: "queued" }).mockResolvedValueOnce({ queued: false, reason: "industry_changed" });
    expect(await handleJob(job("knowledge.upgradeStarter", businessId, { industry: "strata_management" }), { domain: { db: {} as never } })).toEqual({ status: "completed", entityId: businessId });
    expect(runStarterKnowledgeUpgrade).toHaveBeenCalledWith(expect.anything(), { businessId, industry: "strata_management" });
    expect(await handleJob(job("knowledge.upgradeStarter", businessId, { industry: "strata_management" }), { domain: { db: {} as never } })).toEqual({ status: "skipped", entityId: businessId });
    expect(await handleJob(job("knowledge.upgradeStarter", businessId, {}), { domain: { db: {} as never } })).toEqual({ status: "skipped", entityId: businessId });
    expect(runStarterKnowledgeUpgrade).toHaveBeenCalledTimes(2);
  });
});
