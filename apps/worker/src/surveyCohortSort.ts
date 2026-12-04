import type { JobEnvelope } from "@lobbystack/contracts";
import { readSurveyCohortSortJob, sortSurveyCohortsPage, type DomainContext } from "@lobbystack/domain";
import { logEvent } from "@lobbystack/telemetry/node";

import type { JobResult } from "./handlers";
import { businessIdOrThrow } from "./jobInput";

// Sorting a survey's earlier responses into its cohorts after a cohort is
// added or its rule changes (docs/features/surveys.md): the
// survey.sortCohorts job.
//
// A new response is sorted by the write that settles it, so this job is only
// for the responses a survey already had. It works a page at a time: each
// page is one short transaction of the domain's
// (sortSurveyCohortsPageInTransaction), which queues the next page itself, so
// a survey with many responses never holds its rows for long, and a page
// that fails is tried again without redoing the ones before it. No model is
// asked and nobody is told of a response that joins.

type Dependencies = { domain: DomainContext };

/**
 * survey.sortCohorts: sorts one page of a survey's earlier responses by the
 * cohorts whose rule is still to apply. Skipped for a payload that names no
 * survey, and for a page with nothing to do: its cohorts were removed or
 * changed again, as a job delivered twice or overtaken by a later change
 * finds them. A page that fails throws, so the job tries again later:
 * nothing else queues it again.
 */
export async function runSurveyCohortSortJob(dependencies: Dependencies, job: JobEnvelope): Promise<JobResult> {
  const businessId = businessIdOrThrow(job);
  const page = readSurveyCohortSortJob(job.payload);
  if (!page) return { status: "skipped" };
  const { surveyId } = page;
  const sorted = await sortSurveyCohortsPage(dependencies.domain, { businessId, ...page });
  if (!sorted.cohorts) return { status: "skipped", entityId: surveyId };
  // What the page did, in counts alone: never a rule, an answer or a reason.
  logEvent("info", "survey.cohorts_sorted", { businessId, surveyId, cohorts: sorted.cohorts, responses: sorted.responses, joined: sorted.joined, done: sorted.done });
  return { status: "completed", entityId: surveyId };
}
