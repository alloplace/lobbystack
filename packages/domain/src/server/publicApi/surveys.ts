import type { DatabaseTransaction } from "@lobbystack/db";
import {
  isSurveyDate,
  isUuid,
  normalizeSpokenLanguage,
  surveyAnswerText,
  surveyResponseChannels,
  SURVEY_RESULTS_NONE,
  type ApiSurvey,
  type ApiSurveyDefinition,
  type ApiSurveyDetail,
  type ApiSurveyResponse,
  type SurveyCondition,
  type SurveyDefinition,
  type SurveyIssue,
  type SurveyResponseChannel,
  type SurveyResultsVersion,
} from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { getSurveyInTransaction, listSurveyResponsesInTransaction, listSurveysInTransaction, type Survey, type SurveyResponseItem, type SurveyResponsePage, type SurveyResultsFilter, type SurveySummary } from "../surveys";
import { invalidRequest, notFound } from "./errors";
import { inBusiness, type ApiCaller } from "./operations";
import { pageSize, type Page, type PageRequest } from "./resources";

// Surveys in the v1 API (docs/features/surveys.md): a business's surveys,
// and the responses to one with their answers. Every read goes through the
// function the dashboard reads with, so the API shows what the team sees and
// no more: a response names its respondent only when they agreed to be
// contacted, and the same filters choose the same responses as the survey's
// results page.
//
// A definition is kept in the editor's field names. The API gives it in its
// own snake_case, each field written out below, so a change to how a
// definition is kept can't change the published contract by accident.

type ApiSurveyCondition = ApiSurveyDefinition["closings"][number]["when"];

function serializeCondition(condition: SurveyCondition): ApiSurveyCondition {
  return { question: condition.question, operator: condition.operator, value: condition.value ?? null };
}

/** A definition as the API gives it: every field present, and what a question has no use for null or false. */
export function serializeSurveyDefinition(definition: SurveyDefinition): ApiSurveyDefinition {
  return {
    purpose: definition.purpose,
    opening: definition.opening,
    audience: definition.audience,
    closing: definition.closing,
    closings: definition.closings.map((closing) => ({ when: serializeCondition(closing.when), say: closing.say })),
    questions: definition.questions.map((question) => ({
      key: question.key,
      label: question.label,
      ask: question.ask,
      type: question.type,
      required: question.required,
      choices: question.choices ? question.choices.map((choice) => ({ key: choice.key, label: choice.label, synonyms: [...choice.synonyms] })) : null,
      rotate_choices: question.rotateChoices === true,
      min: question.min ?? null,
      max: question.max ?? null,
      low_label: question.lowLabel ?? null,
      high_label: question.highLabel ?? null,
      keypad: question.keypad === true,
      sensitive: question.sensitive === true,
      only_if: question.onlyIf ? serializeCondition(question.onlyIf) : null,
      role: question.role ?? null,
    })),
    max_minutes: definition.maxMinutes,
  };
}

/**
 * Where an issue is, in the API's names: the definition's own path with each
 * field in snake_case, so "questions.2.lowLabel" is "questions.2.low_label".
 */
export function surveyIssueApiPath(path: string): string {
  return path.split(".").map((part) => part.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)).join(".");
}

function serializeIssue(issue: SurveyIssue): ApiSurveyDetail["draft_issues"][number] {
  return { path: surveyIssueApiPath(issue.path), code: issue.code, limit: issue.limit ?? null };
}

function serializeSurvey(survey: SurveySummary): ApiSurvey {
  return {
    id: survey.id,
    name: survey.name,
    kind: survey.kind,
    status: survey.status,
    question_count: survey.questionCount,
    current_version: survey.currentVersion ? { id: survey.currentVersion.id, version: survey.currentVersion.version, published_at: survey.currentVersion.publishedAt.toISOString() } : null,
    unpublished_changes: survey.unpublishedChanges,
    receptionist_ids: [...survey.receptionistIds],
    repeat_days: survey.repeatDays,
    created_at: survey.createdAt.toISOString(),
    updated_at: survey.updatedAt.toISOString(),
    archived_at: survey.archivedAt?.toISOString() ?? null,
  };
}

function serializeSurveyDetail(survey: Survey): ApiSurveyDetail {
  return {
    ...serializeSurvey(survey),
    draft: serializeSurveyDefinition(survey.draft),
    draft_revision: survey.draftRevision,
    draft_issues: survey.draftIssues.map(serializeIssue),
    published: survey.published ? serializeSurveyDefinition(survey.published) : null,
  };
}

/**
 * A response as the API gives it. Each answer carries its question's short
 * name and type from the version the response answered, and the answer as
 * plain text, so a response can be read without the survey beside it.
 */
function serializeSurveyResponse(surveyId: string, response: SurveyResponseItem, version: SurveyResultsVersion | undefined): ApiSurveyResponse {
  const questions = new Map((version?.definition.questions ?? []).map((question) => [question.key, question]));
  return {
    id: response.id,
    survey_id: surveyId,
    version_id: response.versionId,
    version: response.version,
    status: response.status,
    channel: response.channel,
    test: response.test,
    repeat_of: response.repeatOf ? { id: response.repeatOf.id, started_at: response.repeatOf.startedAt.toISOString() } : null,
    language: response.language,
    started_at: response.startedAt.toISOString(),
    ended_at: response.endedAt?.toISOString() ?? null,
    receptionist_id: response.receptionist?.id ?? null,
    qr_link_id: response.sign?.id ?? null,
    call_id: response.callId,
    conversation_id: response.conversationId,
    follow_up_consent: response.followUp,
    contact: response.contact ? { id: response.contact.id, name: response.contact.name, phone: response.contact.phone, email: response.contact.email } : null,
    answers: response.answers.map((answer) => {
      const question = questions.get(answer.questionKey);
      // Only an answered question has a value, as the answers are saved.
      const value = answer.status === "answered" ? answer.value : null;
      return {
        question_key: answer.questionKey,
        label: question?.label ?? answer.questionKey,
        type: question?.type ?? null,
        status: answer.status,
        value,
        text: value === null ? null : surveyAnswerText(question ?? {}, value),
        quote: answer.quote,
        source: answer.source,
      };
    }),
    cohorts: response.cohorts.map((cohort) => ({ id: cohort.id, name: cohort.name, reason: cohort.reason })),
  };
}

function serializeResponses(surveyId: string, page: SurveyResponsePage): ApiSurveyResponse[] {
  const versions = new Map(page.versions.map((version) => [version.id, version]));
  return page.responses.map((response) => serializeSurveyResponse(surveyId, response, versions.get(response.versionId)));
}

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
    return { data: serializeResponses(id, page), next_cursor: page.nextCursor, has_more: page.nextCursor !== null };
  });
}

/**
 * One response of a survey as the API gives it, whatever a list leaves out,
 * a test conversation or a repeat among them. Undefined for a response the
 * survey doesn't have, and for a survey the business doesn't have.
 */
export async function loadSurveyResponseResource(tx: DatabaseTransaction, businessId: string, input: { surveyId: string; responseId: string }): Promise<ApiSurveyResponse | undefined> {
  const surveyId = input.surveyId.toLowerCase();
  const page = await listSurveyResponsesInTransaction(tx, { businessId, surveyId, only: input.responseId.toLowerCase() });
  return page ? serializeResponses(surveyId, page)[0] : undefined;
}

/** One response with its answers. */
export async function getSurveyResponseForApi(context: DomainContext, caller: ApiCaller, surveyId: string, responseId: string): Promise<ApiSurveyResponse> {
  return await inBusiness(context, caller, async (tx) => {
    const response = await loadSurveyResponseResource(tx, caller.businessId, { surveyId, responseId });
    if (!response) throw notFound("Survey response");
    return response;
  });
}
