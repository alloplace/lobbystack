import type { JobEnvelope } from "@lobbystack/contracts";
import { reportWarning } from "@lobbystack/telemetry/node";

import type { JobExecution, JobResult, WorkerDependencies } from "./handlers";

/**
 * Deletes Twilio's copy of a text's pictures and files once the text's
 * content expires (docs/features/sms.md#see-the-pictures-people-text). The
 * retention sweep queues it with the SIDs it read before it blanked the
 * text, so this job is the only place they still are: a file that fails
 * fails the try, which deletes them all again (one Twilio no longer has
 * counts as deleted), and the last try tells the operator which text's
 * files to delete in Twilio's console.
 */
export async function runTextMediaDeletionJob(dependencies: WorkerDependencies, job: JobEnvelope, execution: JobExecution = {}): Promise<JobResult> {
  const messageSid = typeof job.payload.messageSid === "string" ? job.payload.messageSid : "";
  const mediaSids = Array.isArray(job.payload.mediaSids) ? job.payload.mediaSids.filter((sid): sid is string => typeof sid === "string") : [];
  if (!messageSid || mediaSids.length === 0) return { status: "skipped", ...(messageSid ? { entityId: messageSid } : {}) };
  try {
    const twilio = dependencies.twilio;
    if (!twilio?.deleteMessageMedia) throw new Error("Twilio isn't configured, so a text's media can't be deleted there.");
    const failures: unknown[] = [];
    for (const mediaSid of mediaSids) {
      try {
        await twilio.deleteMessageMedia({ messageSid, mediaSid });
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) throw failures[0];
    return { status: "completed", entityId: messageSid };
  } catch (error) {
    if (execution.isFinalAttempt) await reportWarning(new Error(`Twilio's copy of a text's pictures or files (${messageSid}) couldn't be deleted. Delete its media in Twilio's console.`), { operation: "job.sms.deleteMedia", ...(job.businessId ? { businessId: job.businessId } : {}) });
    throw error;
  }
}
