import type { SurveyDefinition, SurveyIssue, SurveyKind, SurveyStatus } from "@lobbystack/shared";

import { requestJson } from "@/lib/request-json";

// What the Surveys page and the survey editor read from /api/surveys, the
// addresses they call and the keys their queries are cached under.

/** The version of a survey that conversations run. */
export type SurveyVersionRef = { id: string; version: number; publishedAt: string };

/** A survey as GET /api/surveys lists it. */
export type SurveyRow = {
  id: string;
  name: string;
  kind: SurveyKind;
  status: SurveyStatus;
  /** Questions in the draft. */
  questionCount: number;
  /** Null until the survey is first published. */
  currentVersion: SurveyVersionRef | null;
  /** Whether the saved draft differs from the version conversations run. */
  unpublishedChanges: boolean;
  /** The receptionists whose conversations are this survey. */
  receptionistIds: string[];
  /** Days before the same phone or browser counts as a new respondent again. */
  repeatDays: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

/** A survey with its draft, as GET /api/surveys/<id> gives it. */
export type SurveyDetail = SurveyRow & {
  draft: SurveyDefinition;
  /** Goes up with every saved edit of the draft; a save and a publication name the one they read. */
  draftRevision: number;
  draftIssues: SurveyIssue[];
  /** The questions conversations run now; null until the survey is first published. */
  published: SurveyDefinition | null;
};

export type SurveyListView = "current" | "archived";

/** What POST /api/surveys/<id> does to a survey. */
export type SurveyAction = "publish" | "pause" | "resume" | "archive" | "restore";

/** Every survey query of a business. */
export const surveysQueryKey = (businessId: string | undefined) => ["surveys", businessId] as const;

/** The lists of a business's surveys, for refreshing them after a change. */
export const surveyListsQueryKey = (businessId: string | undefined) => [...surveysQueryKey(businessId), "list"] as const;

export const surveyListQueryKey = (businessId: string | undefined, view: SurveyListView) => [...surveyListsQueryKey(businessId), view] as const;

export const surveyQueryKey = (businessId: string | undefined, surveyId: string) => [...surveysQueryKey(businessId), "survey", surveyId] as const;

/** The API address of the business's surveys: the list, and where a new one is added. */
export function surveysUrl(businessId: string, view?: SurveyListView): string {
  const query = new URLSearchParams({ businessId });
  if (view === "archived") query.set("view", view);
  return `/api/surveys?${query.toString()}`;
}

/** The API address of one survey. */
export function surveyUrl(businessId: string, surveyId: string): string {
  return `/api/surveys/${encodeURIComponent(surveyId)}?${new URLSearchParams({ businessId }).toString()}`;
}

/** The API address that writes a survey's first draft from its owner's words. */
export function surveyFirstDraftUrl(businessId: string): string {
  return `/api/surveys/first-draft?${new URLSearchParams({ businessId }).toString()}`;
}

/** One survey with its draft, read from the server. */
export async function fetchSurvey(businessId: string, surveyId: string): Promise<{ survey: SurveyDetail }> {
  return await requestJson<{ survey: SurveyDetail }>(surveyUrl(businessId, surveyId));
}

/** The business's surveys in use, or its archived ones. */
export async function fetchSurveys(businessId: string, view: SurveyListView = "current"): Promise<{ surveys: SurveyRow[] }> {
  return await requestJson<{ surveys: SurveyRow[] }>(surveysUrl(businessId, view));
}

/** The dashboard page that edits a survey. */
export function surveyEditorPath(surveyId: string): string {
  return `/agent/surveys/${encodeURIComponent(surveyId)}`;
}

export const SURVEYS_PATH = "/agent/surveys";

/**
 * What the dashboard says a survey is doing. An active survey runs only for
 * its receptionists, so one with none chosen is waiting for one.
 */
export type SurveyState = "draft" | "running" | "unassigned" | "paused" | "archived";

export function surveyState(survey: Pick<SurveyRow, "status" | "receptionistIds">): SurveyState {
  if (survey.status === "active") return survey.receptionistIds.length ? "running" : "unassigned";
  return survey.status;
}
