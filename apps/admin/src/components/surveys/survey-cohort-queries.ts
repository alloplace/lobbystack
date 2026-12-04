import type { SurveyCohort, SurveyCohortList } from "@lobbystack/domain";
import type { Jsonified, SurveyCohortAlert, SurveyCohortRule } from "@lobbystack/shared";

import { requestJson } from "@/lib/request-json";
import { surveyResultsQueryKey } from "./survey-results-queries";

// What the results page reads from and sends to /api/surveys/<id>/cohorts:
// the survey's cohorts with their rules, and the questions a rule may name.
// How many responses are in each cohort comes with the results themselves,
// which count the responses in view.

/** A cohort as the cohort routes send it. */
export type SurveyCohortData = Jsonified<SurveyCohort>;
/** A survey's cohorts and the questions a rule may name, as GET /api/surveys/<id>/cohorts sends them. */
export type SurveyCohortListData = Jsonified<SurveyCohortList>;

/** What the cohort's dialog saves: its name, its line on what it is for, its rule, and whether the team hears of each new response that joins. */
export type SurveyCohortDraft = { name: string; description: string; rule: SurveyCohortRule; alert: SurveyCohortAlert };

/** A survey's cohorts. The key is under the results' own, so whatever reads the results again reads these too. */
export const surveyCohortsQueryKey = (businessId: string | undefined, surveyId: string) => [...surveyResultsQueryKey(businessId, surveyId), "cohorts"] as const;

function address(businessId: string, surveyId: string, cohortId?: string): string {
  const cohort = cohortId ? `/${encodeURIComponent(cohortId)}` : "";
  return `/api/surveys/${encodeURIComponent(surveyId)}/cohorts${cohort}?${new URLSearchParams({ businessId }).toString()}`;
}

export async function fetchSurveyCohorts(businessId: string, surveyId: string): Promise<SurveyCohortListData> {
  return await requestJson<SurveyCohortListData>(address(businessId, surveyId));
}

/** Adds a cohort, or saves the one named, and gives it as the server keeps it. */
export async function saveSurveyCohort(businessId: string, surveyId: string, cohortId: string | null, draft: SurveyCohortDraft): Promise<SurveyCohortData> {
  const url = address(businessId, surveyId, cohortId ?? undefined);
  return (await requestJson<{ cohort: SurveyCohortData }>(url, { method: cohortId ? "PATCH" : "POST", body: JSON.stringify(draft) })).cohort;
}

export async function removeSurveyCohort(businessId: string, surveyId: string, cohortId: string): Promise<void> {
  await requestJson<{ ok: true }>(address(businessId, surveyId, cohortId), { method: "DELETE" });
}

/** While a rule is being applied to earlier responses the cohorts are read again this often: every few seconds at first, then now and then for a sorting that takes long. */
export function surveyCohortPollMs(sortingForMs: number): number {
  return sortingForMs < 60_000 ? 3_000 : 30_000;
}
