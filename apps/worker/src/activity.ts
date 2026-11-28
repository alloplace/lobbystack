import { refreshBusinessActivity } from "@lobbystack/domain";
import { logEvent } from "@lobbystack/telemetry/node";

import type { JobResult, WorkerDependencies } from "./handlers";

/**
 * Keeps the counts the All businesses page reads (business_activity_daily) up
 * to date for every business of the deployment. A run logs only when it
 * counted businesses from the start or left some waiting, as after a deploy
 * or a time zone change, so an ordinary run every five minutes says nothing.
 */
export async function refreshActivity(dependencies: Pick<WorkerDependencies, "domain">): Promise<JobResult> {
  const outcome = await refreshBusinessActivity(dependencies.domain);
  if (outcome.caughtUp > 0 || outcome.waiting > 0) logEvent("info", "ops.activity.refresh", outcome);
  return { status: outcome.counted + outcome.caughtUp > 0 ? "completed" : "skipped", entityId: `${outcome.counted}:${outcome.caughtUp}:${outcome.waiting}` };
}
