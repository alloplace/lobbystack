import { isSurveyDate, isUuid, normalizeSpokenLanguage, surveyResponseChannels, SURVEY_RESULTS_NONE, type ApiSurvey, type ApiSurveyDetail, type ApiSurveyResponse, type SurveyResponseChannel } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { getSurveyInTransaction, listSurveyResponsesInTransaction, listSurveysInTransaction, type SurveyResultsFilter } from "../surveys";
import { invalidRequest, notFound } from "./errors";
import { inBusiness, type ApiCaller } from "./operations";
import { pageSize, type Page, type PageRequest } from "./resources";
import { loadSurveyResponseResource, serializeSurvey, serializeSurveyDetail, serializeSurveyResponses } from "./surveyResources";

// Surveys in the v1 API (docs/features/surveys.md): a business's surveys,
// and the responses to one with their answers. Every read goes through the
// function the dashboard reads with, so the API shows what the team sees and
// no more: a response names its respondent only when they agreed to be
// contacted, and the same filters choose the same responses as the survey's
// results page. surveyResources.ts writes each of them out in the API's shape.

// The query of a request is read here, by the API's names, into what the
// dashboard's own functions take. Each refusal names the parameter that is
// wrong, in the words the rest of v1 uses for the same mistake.

const given = (query: URLSearchParams, name: string): string | undefined => query.get(name)?.trim() || undefined;

function flag(query: URLSearchParams, name: string): boolean {
  const value = given(query, name);
  if (value !== undefined && value !== "true" && value !== "false") throw invalidRequest(`${name} must be true or false.`, [{ path: name, message: "Must be true or false." }]);
  return value === "true";
}

function idOf(query: URLSearchParams, name: string): string | undefined {
  const value = given(query, name)?.toLowerCase();
  if (value !== undefined && !isUuid(value)) throw invalidRequest(`${name} must be a UUID.`, [{ path: name, message: "Must be a UUID." }]);
  return value;
}

function day(query: URLSearchParams, name: string): string | undefined {
  const value = given(query, name);
  if (value !== undefined && !isSurveyDate(value)) throw invalidRequest(`${name} must be a date as YYYY-MM-DD.`, [{ path: name, message: "Use YYYY-MM-DD." }]);
  return value;
}

/** Reads GET /surveys' query: `archived=true` for the archived surveys instead of the ones in use. */
export function readSurveysApiQuery(query: URLSearchParams): { archived: boolean } {
  return { archived: flag(query, "archived") };
}

/**
 * Reads the filters of GET /surveys/{survey_id}/responses from its query:
 * `start_date` and `end_date` as YYYY-MM-DD, `channel`, `receptionist_id`,
 * `qr_link_id` and `language` (a value or "none" for the last two),
 * `cohort_id`, and `include_tests` and `include_repeats` as true or false.
 * They are the filters of the survey's results page, so the same request
 * shows the same responses. Throws a 400 for the first one that is wrong.
 */
export function readSurveyResponsesApiFilter(query: URLSearchParams): SurveyResultsFilter {
  const from = day(query, "start_date");
  const to = day(query, "end_date");
  // Both are YYYY-MM-DD, which sorts as its days do.
  if (from && to && to < from) throw invalidRequest("end_date must be on or after start_date.", [{ path: "end_date", message: "Must be on or after start_date." }]);
  const channel = given(query, "channel");
  if (channel !== undefined && !(surveyResponseChannels as readonly string[]).includes(channel)) throw invalidRequest(`channel must be one of: ${surveyResponseChannels.join(", ")}.`, [{ path: "channel", message: `Must be one of: ${surveyResponseChannels.join(", ")}.` }]);
  const receptionistId = idOf(query, "receptionist_id");
  const sign = given(query, "qr_link_id")?.toLowerCase();
  if (sign !== undefined && sign !== SURVEY_RESULTS_NONE && !isUuid(sign)) throw invalidRequest(`qr_link_id must be a UUID, or ${SURVEY_RESULTS_NONE}.`, [{ path: "qr_link_id", message: `Must be a UUID, or ${SURVEY_RESULTS_NONE}.` }]);
  const asked = given(query, "language")?.toLowerCase();
  const language = asked === undefined || asked === SURVEY_RESULTS_NONE ? asked : normalizeSpokenLanguage(asked);
  if (language === null) throw invalidRequest(`language must be a language code such as en, or ${SURVEY_RESULTS_NONE}.`, [{ path: "language", message: `Use a code such as en, or ${SURVEY_RESULTS_NONE}.` }]);
  const cohortId = idOf(query, "cohort_id");
  const includeTests = flag(query, "include_tests");
  const includeRepeats = flag(query, "include_repeats");
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(channel ? { channel: channel as SurveyResponseChannel } : {}),
    ...(receptionistId ? { receptionistId } : {}),
    ...(sign ? { signId: sign } : {}),
    ...(language ? { language } : {}),
    ...(cohortId ? { cohortId } : {}),
    ...(includeTests ? { includeTests: true } : {}),
    ...(includeRepeats ? { includeRepeats: true } : {}),
  };
}

/** The surveys in use, newest first, or the archived ones: as the dashboard's list, all in one page. */
export async function listSurveysForApi(context: DomainContext, caller: ApiCaller, request: { archived?: boolean | undefined } = {}): Promise<ApiSurvey[]> {
  return await inBusiness(context, caller, async (tx) => (await listSurveysInTransaction(tx, { businessId: caller.businessId, view: request.archived ? "archived" : "current" })).map(serializeSurvey));
}

/** One survey with its draft and what conversations ask now. */
export async function getSurveyForApi(context: DomainContext, caller: ApiCaller, surveyId: string): Promise<ApiSurveyDetail> {
  return await inBusiness(context, caller, async (tx) => {
    const survey = await getSurveyInTransaction(tx, { businessId: caller.businessId, surveyId: surveyId.toLowerCase() });
    if (!survey) throw notFound("Survey");
    return serializeSurveyDetail(survey);
  });
}

/** The list's own refusal of a cursor it didn't give, in the words every v1 list uses. */
function asCursorError(error: unknown): unknown {
  return (error as { code?: unknown } | null)?.code === "invalid_cursor" ? invalidRequest("cursor is invalid. Pass the next_cursor value from the previous page.") : error;
}

/**
 * A survey's responses in view, newest first, a page at a time, each with
 * its answers. Test conversations and repeats are left out unless the filter
 * asks for them, as on the results page.
 */
export async function listSurveyResponsesForApi(context: DomainContext, caller: ApiCaller, surveyId: string, request: PageRequest & { filter?: SurveyResultsFilter | undefined } = {}): Promise<Page<ApiSurveyResponse>> {
  const limit = pageSize(request.limit);
  const id = surveyId.toLowerCase();
  return await inBusiness(context, caller, async (tx) => {
    const page = await listSurveyResponsesInTransaction(tx, { businessId: caller.businessId, surveyId: id, filter: request.filter, cursor: request.cursor, limit }).catch((error: unknown) => { throw asCursorError(error); });
    if (!page) throw notFound("Survey");
    return { data: serializeSurveyResponses(id, page), next_cursor: page.nextCursor, has_more: page.nextCursor !== null };
  });
}

/** One response with its answers. */
export async function getSurveyResponseForApi(context: DomainContext, caller: ApiCaller, surveyId: string, responseId: string): Promise<ApiSurveyResponse> {
  return await inBusiness(context, caller, async (tx) => {
    const response = await loadSurveyResponseResource(tx, caller.businessId, { surveyId, responseId });
    if (!response) throw notFound("Survey response");
    return response;
  });
}
