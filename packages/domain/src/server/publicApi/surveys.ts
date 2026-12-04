import type { DatabaseTransaction } from "@lobbystack/db";
import {
  isSurveyDate,
  isUuid,
  normalizeSpokenLanguage,
  surveyResponseChannels,
  SURVEY_RESULTS_NONE,
  type ApiSurvey,
  type ApiSurveyCreate,
  type ApiSurveyDetail,
  type ApiSurveyPublish,
  type ApiSurveyResponse,
  type ApiSurveyUpdate,
  type SurveyResponseChannel,
} from "@lobbystack/shared";

import type { DomainContext } from "../context";
import {
  archiveSurveyInTransaction,
  createSurveyInTransaction,
  deleteSurveyInTransaction,
  getSurveyInTransaction,
  listSurveyResponsesInTransaction,
  listSurveysInTransaction,
  publishSurveyInTransaction,
  readSurveyCreateInput,
  readSurveyPatch,
  restoreSurveyInTransaction,
  setSurveyStatusInTransaction,
  updateSurveyInTransaction,
  type Survey,
  type SurveyResultsFilter,
} from "../surveys";
import { conflict, invalidRequest, notFound, PublicApiError } from "./errors";
import { audit, callerAudit, inBusiness, type ApiCaller } from "./operations";
import { pageSize, type Page, type PageRequest } from "./resources";
import { loadSurveyResponseResource, serializeSurvey, serializeSurveyDetail, serializeSurveyResponses, surveyDraftBody, surveyIssueDetails } from "./surveyResources";

// Surveys in the v1 API (docs/features/surveys.md): a business's surveys,
// and the responses to one with their answers. Every read goes through the
// function the dashboard reads with, so the API shows what the team sees and
// no more: a response names its respondent only when they agreed to be
// contacted, and the same filters choose the same responses as the survey's
// results page. Every change goes through the function the dashboard changes
// a survey with, so the API can do what an owner can on the Surveys page and
// is refused what an owner is. surveyResources.ts writes each of them out in
// the API's shape, and reads a draft in.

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

// Changing a survey. A request is read by the dashboard's own readers, in
// the editor's names, and the change is made by the dashboard's own
// functions, so the API saves exactly what the dashboard would and is
// refused where the dashboard is. Those functions record each change. A
// second record, written here, says which key made it.

/**
 * A refusal by the dashboard's survey functions as the v1 API gives it, in
 * the dashboard's own words: a 404 is not_found, a 400 invalid_request, and
 * every other refusal a 409 conflict, since each says the survey as it stands
 * can't take the change. A draft saved meanwhile, which the dashboard words
 * for its editor, is said in the API's words.
 */
function asApiRefusal(error: unknown): unknown {
  if (error instanceof PublicApiError || !(error instanceof Error)) return error;
  const { status, code } = error as Error & { status?: unknown; code?: unknown };
  if (code === "survey_draft_conflict") return conflict("The draft was saved again after the draft_revision sent. Get the survey, and send its draft_revision with the change.");
  if (status === 404) return new PublicApiError(404, "not_found", error.message);
  if (status === 409 || status === 422) return conflict(error.message);
  if (status === 400) return invalidRequest(error.message);
  return error;
}

function refusingAsApi<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw asApiRefusal(error);
  }
}

type SurveyTarget = { businessId: string; actorUserId: string | null; surveyId: string };

/**
 * Makes one of the dashboard's changes to a survey for a caller, and gives
 * the survey as it was just before and as it is now, so the caller's own
 * record of the change says what it changed. A 404 for a survey the business
 * doesn't have.
 */
async function changeSurvey(tx: DatabaseTransaction, caller: ApiCaller, surveyId: string, change: (target: SurveyTarget) => Promise<Survey>): Promise<{ before: Survey; after: Survey }> {
  const target = { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, surveyId: surveyId.toLowerCase() };
  const before = await getSurveyInTransaction(tx, target);
  if (!before) throw notFound("Survey");
  const after = await change(target).catch((error: unknown) => { throw asApiRefusal(error); });
  return { before, after };
}

/** Adds a survey as a draft, with no questions or starting from the draft sent, as the Surveys page does. */
export async function createSurveyForApi(context: DomainContext, caller: ApiCaller, input: ApiSurveyCreate): Promise<ApiSurveyDetail> {
  const survey = refusingAsApi(() => readSurveyCreateInput({ name: input.name, ...(input.draft ? { draft: surveyDraftBody(input.draft) } : {}) }));
  return await inBusiness(context, caller, async (tx) => {
    const created = await createSurveyInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, survey }).catch((error: unknown) => { throw asApiRefusal(error); });
    await audit(tx, caller, { eventType: "api.survey.created", entityType: "survey", entityId: created.id });
    return serializeSurveyDetail(created);
  });
}

const sameIds = (one: readonly string[], other: readonly string[]) => one.length === other.length && one.every((id) => other.includes(id));

/**
 * Changes a survey's name, repeat window, draft or receptionists: the fields
 * sent, and of those the ones that differ. A draft comes whole, with the
 * revision it was read at, and saving it changes nothing conversations ask.
 */
export async function updateSurveyForApi(context: DomainContext, caller: ApiCaller, surveyId: string, input: ApiSurveyUpdate): Promise<ApiSurveyDetail> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  const patch = refusingAsApi(() => readSurveyPatch({
    name: input.name,
    repeatDays: input.repeat_days,
    draft: input.draft ? surveyDraftBody(input.draft) : undefined,
    draftRevision: input.draft_revision,
    receptionistIds: input.receptionist_ids,
  }));
  return await inBusiness(context, caller, async (tx) => {
    const { before, after } = await changeSurvey(tx, caller, surveyId, (target) => updateSurveyInTransaction(tx, { ...target, patch }));
    // Only what this request sent: a change someone else made meanwhile to another field is theirs.
    const fields = [
      ...(input.name !== undefined && after.name !== before.name ? ["name"] : []),
      ...(input.repeat_days !== undefined && after.repeatDays !== before.repeatDays ? ["repeat_days"] : []),
      ...(input.draft !== undefined && after.draftRevision !== before.draftRevision ? ["draft"] : []),
      ...(input.receptionist_ids !== undefined && !sameIds(after.receptionistIds, before.receptionistIds) ? ["receptionist_ids"] : []),
    ];
    if (fields.length) await audit(tx, caller, { eventType: "api.survey.updated", entityType: "survey", entityId: after.id, payload: { fields } });
    return serializeSurveyDetail(after);
  });
}

/**
 * Publishes the draft at the revision sent as the survey's next version.
 * While the draft lacks something, the 409 names each thing in its details,
 * as the survey's draft_issues do.
 */
export async function publishSurveyForApi(context: DomainContext, caller: ApiCaller, surveyId: string, input: ApiSurveyPublish): Promise<ApiSurveyDetail> {
  return await inBusiness(context, caller, async (tx) => {
    const { before, after } = await changeSurvey(tx, caller, surveyId, async (target) => {
      try {
        return await publishSurveyInTransaction(tx, { ...target, draftRevision: input.draft_revision });
      } catch (error) {
        if ((error as { code?: unknown } | null)?.code !== "survey_incomplete") throw error;
        // The refusal holds the survey's row until this transaction ends, so the draft read here is the one that was refused.
        const refused = await getSurveyInTransaction(tx, target);
        throw new PublicApiError(409, "conflict", "The draft can't be published yet. The details name each thing it lacks, as the survey's draft_issues do.", surveyIssueDetails(refused?.draftIssues ?? []));
      }
    });
    const published = after.currentVersion;
    if (published && published.id !== before.currentVersion?.id) await audit(tx, caller, { eventType: "api.survey.published", entityType: "survey", entityId: after.id, payload: { version: published.version, versionId: published.id } });
    return serializeSurveyDetail(after);
  });
}

export type SurveyAction = "pause" | "resume" | "archive" | "restore";

const surveyActionEvents: Record<SurveyAction, string> = { pause: "api.survey.paused", resume: "api.survey.resumed", archive: "api.survey.archived", restore: "api.survey.restored" };

/**
 * Pauses, resumes, archives or restores a survey, with the dashboard's rules.
 * Asking for the state it's already in changes nothing, so a retry is safe.
 */
export async function changeSurveyForApi(context: DomainContext, caller: ApiCaller, surveyId: string, action: SurveyAction): Promise<ApiSurveyDetail> {
  return await inBusiness(context, caller, async (tx) => {
    const { before, after } = await changeSurvey(tx, caller, surveyId, async (target) => {
      if (action === "pause" || action === "resume") return await setSurveyStatusInTransaction(tx, { ...target, status: action === "pause" ? "paused" : "active" });
      return action === "archive" ? await archiveSurveyInTransaction(tx, target) : await restoreSurveyInTransaction(tx, target);
    });
    if (after.status !== before.status) await audit(tx, caller, { eventType: surveyActionEvents[action], entityType: "survey", entityId: after.id });
    return serializeSurveyDetail(after);
  });
}

/** Deletes a survey that was never published. A published one is a 409: it is archived, so its responses are kept. */
export async function deleteSurveyForApi(context: DomainContext, caller: ApiCaller, surveyId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    const target = { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, surveyId: surveyId.toLowerCase() };
    const survey = await getSurveyInTransaction(tx, target);
    if (!survey) throw notFound("Survey");
    await deleteSurveyInTransaction(tx, target).catch((error: unknown) => { throw asApiRefusal(error); });
    await audit(tx, caller, { eventType: "api.survey.deleted", entityType: "survey", entityId: survey.id, payload: { name: survey.name } });
  });
}
