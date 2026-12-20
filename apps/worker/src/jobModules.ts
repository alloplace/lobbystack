import type { SurveyAnswerReader, TextReplyWriter } from "@lobbystack/agent-core";
import type { JobEnvelope, JobType } from "@lobbystack/contracts";
import type { PackageMailer } from "@lobbystack/providers/email/packageMailer";

import { runTranslationJob } from "./conversationTranslations";
import type { JobExecution, JobResult, WorkerDependencies } from "./handlers";
import { runInfoPackageSendJob } from "./infoPackageSend";
import { runSurveyCohortSortJob } from "./surveyCohortSort";
import { runSurveyFillJob } from "./surveyFill";
import { runTextMediaDeletionJob } from "./textMediaDeletion";
import { runTextReplyJob } from "./textReplies";

// The jobs whose whole handler is a module of its own, by job type.
//
// dispatchJob (handlers.ts) is a switch that grew a case at a time, and its
// file is held to a size budget whose ceilings only come down
// (scripts/module-size.ts). This map is the seam the switch is taken apart
// along (docs/development/README.md): a new job gets its module and an entry
// here, and dispatchJob only names its type, so the drift check
// (scripts/check-drift.ts) still finds every job type in handlers.ts. An
// older job moves here when a change touches it anyway.

/**
 * What the jobs here need of the worker beyond what handlers.ts lists itself.
 * WorkerDependencies includes them, so a new job's dependency is declared
 * beside its entry below and doesn't grow that file either.
 */
export type JobModuleDependencies = {
  /** Reads a finished survey call's answers from its transcript. Without it, a call's response stays unread. */
  surveyAnswerReader?: SurveyAnswerReader;
  /** Sends info package emails: Resend's API with RESEND_API_KEY, else SMTP. Without it, each package email is marked as not sent. */
  packageMailer?: PackageMailer;
  /** Writes the receptionist's replies to texts with the AI_CHAT_* model. Without it, every text gets the team's alert instead. */
  textReplyWriter?: TextReplyWriter;
};

/** A job's handler: it is given what the worker has, the job and its try, and says what became of it. */
export type JobModule = (dependencies: WorkerDependencies, job: JobEnvelope, execution?: JobExecution) => Promise<JobResult>;

export const jobModules = {
  "conversation.translate": runTranslationJob,
  "survey.fill": runSurveyFillJob,
  "survey.sortCohorts": runSurveyCohortSortJob,
  "package.send": runInfoPackageSendJob,
  "sms.answer": runTextReplyJob,
  "sms.deleteMedia": runTextMediaDeletionJob,
} as const satisfies Partial<Record<JobType, JobModule>>;
