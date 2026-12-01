// The worker's industry starter knowledge jobs (docs/features/starter-knowledge.md).
// handlers.ts sends each of them here.
import type { JobEnvelope } from "@lobbystack/contracts";
import { loadStarterKnowledge, markStarterKnowledgeLoadFailed, refreshStarterFacts } from "@lobbystack/domain";
import type { JobExecution, JobResult, WorkerDependencies } from "./handlers";
import { businessIdOrThrow } from "./jobInput";

export type StarterKnowledgeJobType = "knowledge.loadStarter" | "knowledge.refreshStarterFacts";
type StarterKnowledgeJob = (job: JobEnvelope, dependencies: WorkerDependencies, execution: JobExecution) => Promise<JobResult>;

/** What the Knowledge page shows when the worker gives up, which offers to try again. */
export const STARTER_LOAD_FAILED = "The starter knowledge couldn't be added. Try again from the Knowledge page.";

/**
 * Writes a load's guides, entries, rules and suggested services. An attempt
 * that fails starts again where the last one stopped; the last attempt marks
 * the load failed.
 */
async function loadStarter(job: JobEnvelope, dependencies: WorkerDependencies, execution: JobExecution): Promise<JobResult> {
  const businessId = businessIdOrThrow(job);
  const loadId = typeof job.payload.loadId === "string" ? job.payload.loadId : "";
  if (!loadId) return { status: "skipped", entityId: loadId };
  try {
    // The guides are stored as uploads are, so the load waits for storage like an extraction does.
    if (!dependencies.storage) throw new Error("Storage is not configured.");
    const result = await loadStarterKnowledge(dependencies.domain, { businessId, loadId }, dependencies.storage);
    return { status: result.status === "loaded" || result.status === "partial" ? "completed" : "skipped", entityId: loadId };
  } catch (error) {
    if (execution.isFinalAttempt !== false) await markStarterKnowledgeLoadFailed(dependencies.domain, { businessId, loadId, error: STARTER_LOAD_FAILED });
    throw error;
  }
}

/** Rewrites the untouched managed answers after the business's name, number, website, email, city or hours changed. */
async function refreshFacts(job: JobEnvelope, dependencies: WorkerDependencies): Promise<JobResult> {
  const businessId = businessIdOrThrow(job);
  const updated = await refreshStarterFacts(dependencies.domain, { businessId });
  return { status: updated ? "completed" : "skipped", entityId: businessId };
}

export const starterKnowledgeJobs: Record<StarterKnowledgeJobType, StarterKnowledgeJob> = {
  "knowledge.loadStarter": loadStarter,
  "knowledge.refreshStarterFacts": refreshFacts,
};
