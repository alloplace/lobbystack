import type { SurveyResponseItem, SurveyResponsePage, SurveyResults, SurveyResultsQuestion } from "@lobbystack/domain";
import type { Jsonified, SurveyResponseChannel } from "@lobbystack/shared";

import { requestJson } from "@/lib/request-json";
import { surveysQueryKey } from "./survey-queries";

// What the results page reads from /api/surveys/<id>/results and
// /api/surveys/<id>/responses, the view it asks for, and the keys its
// queries are cached under. Days are dates as YYYY-MM-DD where the business
// is: the server counts them and says which one is today, so nothing here
// reads the browser's clock or time zone.

/** A survey's results as GET /api/surveys/<id>/results sends them. */
export type SurveyResultsData = Jsonified<SurveyResults>;
export type SurveyResultsQuestionData = Jsonified<SurveyResultsQuestion>;
/** A page of a survey's responses as GET /api/surveys/<id>/responses sends it. */
export type SurveyResponsePageData = Jsonified<SurveyResponsePage>;
export type SurveyResponseData = Jsonified<SurveyResponseItem>;

export const surveyResultsPeriods = ["all", "today", "last7", "last30", "last90", "thisMonth", "lastMonth", "thisYear"] as const;
/** A period the page offers by name. A custom one is two days picked on the calendar. */
export type SurveyResultsPeriod = (typeof surveyResultsPeriods)[number] | "custom";

export type SurveyDayRange = { from: string; to: string };

/** Which responses the results page shows. */
export type SurveyResultsView = {
  period: SurveyResultsPeriod;
  /** The days a custom period runs between, the last one included. */
  custom: SurveyDayRange | null;
  channel: SurveyResponseChannel | null;
  receptionistId: string | null;
  /** A QR link's id, or "none" for the responses no sign brought. */
  signId: string | null;
  /** A language code, or "none" for the responses whose language isn't known. */
  language: string | null;
  /** One of the survey's cohorts, by its id. */
  cohortId: string | null;
  /** Whether the team's own test conversations count. */
  includeTests: boolean;
  /** Whether repeats count: the other responses of a person within the days their survey counts them once. */
  includeRepeats: boolean;
};

/** Every response but the team's tests and the repeats. */
export const SURVEY_RESULTS_EVERYTHING: SurveyResultsView = { period: "all", custom: null, channel: null, receptionistId: null, signId: null, language: null, cohortId: null, includeTests: false, includeRepeats: false };

const DAY_MS = 86_400_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The day this many days after a day, or before it for a negative number. */
export function shiftSurveyDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The days a period covers, counted back from the business's today, or null
 * for all time. A named period can't be worked out before the server has
 * said which day today is, and reads as all time until then.
 */
export function surveyPeriodRange(view: Pick<SurveyResultsView, "period" | "custom">, today: string | undefined): SurveyDayRange | null {
  if (view.period === "custom") return view.custom;
  if (view.period === "all" || !today || !DAY.test(today)) return null;
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (view.period) {
    case "today": return { from: today, to: today };
    case "last7": return { from: shiftSurveyDay(today, -6), to: today };
    case "last30": return { from: shiftSurveyDay(today, -29), to: today };
    case "last90": return { from: shiftSurveyDay(today, -89), to: today };
    case "thisMonth": return { from: monthStart, to: today };
    case "lastMonth": {
      const lastDay = shiftSurveyDay(monthStart, -1);
      return { from: `${lastDay.slice(0, 7)}-01`, to: lastDay };
    }
    case "thisYear": return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}

/** The view as the two routes' query takes it, without the business. */
export function surveyResultsQuery(view: SurveyResultsView, today: string | undefined): URLSearchParams {
  const query = new URLSearchParams();
  const range = surveyPeriodRange(view, today);
  if (range) {
    query.set("from", range.from);
    query.set("to", range.to);
  }
  if (view.channel) query.set("channel", view.channel);
  if (view.receptionistId) query.set("receptionist", view.receptionistId);
  if (view.signId) query.set("sign", view.signId);
  if (view.language) query.set("language", view.language);
  if (view.cohortId) query.set("cohort", view.cohortId);
  if (view.includeTests) query.set("tests", "1");
  if (view.includeRepeats) query.set("repeats", "1");
  return query;
}

/** Whether a view leaves any response out, other than the team's tests and the repeats. */
export function surveyViewIsNarrowed(view: SurveyResultsView): boolean {
  return view.period !== "all" || Boolean(view.channel || view.receptionistId || view.signId || view.language || view.cohortId);
}

function address(businessId: string, surveyId: string, part: "results" | "responses", query: URLSearchParams): string {
  const all = new URLSearchParams(query);
  all.set("businessId", businessId);
  return `/api/surveys/${encodeURIComponent(surveyId)}/${part}?${all.toString()}`;
}

/** Every results query of a survey: its figures and its list of responses, whatever the view. */
export const surveyResultsQueryKey = (businessId: string | undefined, surveyId: string) => [...surveysQueryKey(businessId), "results", surveyId] as const;

export const surveyFiguresQueryKey = (businessId: string | undefined, surveyId: string, query: URLSearchParams) => [...surveyResultsQueryKey(businessId, surveyId), "figures", query.toString()] as const;

export const surveyResponsesQueryKey = (businessId: string | undefined, surveyId: string, query: URLSearchParams) => [...surveyResultsQueryKey(businessId, surveyId), "responses", query.toString()] as const;

/** One response of a survey, read by its id for a link that names it. */
export const surveyResponseQueryKey = (businessId: string | undefined, surveyId: string, responseId: string) => [...surveyResultsQueryKey(businessId, surveyId), "response", responseId] as const;

/** What a survey's figures, its lists of responses and a response read by its id are cached under, in every view: what goes stale when responses change cohorts. */
export const surveyCountedQueryKeys = (businessId: string | undefined, surveyId: string) => [[...surveyResultsQueryKey(businessId, surveyId), "figures"], [...surveyResultsQueryKey(businessId, surveyId), "responses"], [...surveyResultsQueryKey(businessId, surveyId), "response"]] as const;

/** The survey's results for the responses a query leaves in view. */
export async function fetchSurveyResults(businessId: string, surveyId: string, query: URLSearchParams): Promise<SurveyResultsData> {
  return (await requestJson<{ results: SurveyResultsData }>(address(businessId, surveyId, "results", query))).results;
}

/** One page of the responses in view, newest first, from the start or from the cursor of the page before. */
export async function fetchSurveyResponses(businessId: string, surveyId: string, query: URLSearchParams, page: { cursor?: string | null; limit?: number } = {}): Promise<SurveyResponsePageData> {
  const paged = new URLSearchParams(query);
  if (page.cursor) paged.set("cursor", page.cursor);
  if (page.limit) paged.set("limit", String(page.limit));
  return await requestJson<SurveyResponsePageData>(address(businessId, surveyId, "responses", paged));
}

/**
 * One response of a survey by its id, with the version it answered, or null
 * when the survey has none with that id. The view doesn't matter to it: a
 * test conversation, a repeat or a response from before the period is given
 * too.
 */
export async function fetchSurveyResponse(businessId: string, surveyId: string, responseId: string): Promise<{ response: SurveyResponseData; version: SurveyResponsePageData["versions"][number] | undefined } | null> {
  const page = await requestJson<SurveyResponsePageData>(address(businessId, surveyId, "responses", new URLSearchParams({ response: responseId })));
  const response = page.responses.find((entry) => entry.id === responseId);
  return response ? { response, version: page.versions.find((version) => version.id === response.versionId) } : null;
}

/** The dashboard page that shows a survey's results, which a link can open at a cohort and a response. */
export { surveyResultsPath } from "@lobbystack/shared";
