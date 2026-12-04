import { and, eq } from "drizzle-orm";

import { surveyResponses, type DatabaseTransaction } from "@lobbystack/db";
import {
  isUuid,
  surveyAnswerText,
  type ApiSurvey,
  type ApiSurveyDefinition,
  type ApiSurveyDefinitionInput,
  type ApiSurveyDetail,
  type ApiSurveyResponse,
  type ApiSurveyResponseCohortAssigned,
  type SurveyCondition,
  type SurveyDefinition,
  type SurveyIssue,
  type SurveyIssueCode,
  type SurveyResultsVersion,
  type WebhookEventType,
} from "@lobbystack/shared";

import { listSurveyResponsesInTransaction, type SurveyResponseItem, type SurveyResponsePage } from "../surveys/surveyResults";
import type { PublicApiErrorDetail } from "./errors";
import type { Survey, SurveySummary } from "../surveys/surveys";

// Surveys and their responses as the v1 API gives them (docs/features/surveys.md):
// what its addresses answer with (surveys.ts) and what its webhook events
// carry (webhooks.ts). And the other way round, a draft as a request sends it.
//
// A definition is kept in the editor's field names. The API gives it, and
// takes it, in its own snake_case, each field written out below, so a change
// to how a definition is kept can't change the published contract by accident.
//
// The survey modules are named one by one here, not through their index. The
// index also holds the writes that settle a response, and those send the
// webhook events that read a response through this file.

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

type ApiSurveyConditionInput = ApiSurveyDefinitionInput["closings"][number]["when"];

/**
 * A draft as a request sends it, in the names the dashboard's editor sends
 * one, so the one reader both go through (readSurveyDefinition) saves them
 * alike. It is serializeSurveyDefinition the other way round: a draft the
 * API gave reads back as the definition it was written from. What a request
 * leaves out or sends as null is left out here.
 */
export function surveyDraftBody(draft: ApiSurveyDefinitionInput): Record<string, unknown> {
  const condition = (when: ApiSurveyConditionInput) => ({ question: when.question, operator: when.operator, value: when.value ?? undefined });
  return {
    purpose: draft.purpose,
    opening: draft.opening,
    audience: draft.audience,
    closing: draft.closing,
    closings: draft.closings.map((closing) => ({ when: condition(closing.when), say: closing.say })),
    questions: draft.questions.map((question) => ({
      key: question.key,
      label: question.label,
      ask: question.ask,
      type: question.type,
      required: question.required,
      choices: question.choices?.map((choice) => ({ key: choice.key, label: choice.label, synonyms: choice.synonyms })),
      rotateChoices: question.rotate_choices,
      min: question.min ?? undefined,
      max: question.max ?? undefined,
      lowLabel: question.low_label ?? undefined,
      highLabel: question.high_label ?? undefined,
      keypad: question.keypad,
      sensitive: question.sensitive,
      onlyIf: question.only_if ? condition(question.only_if) : undefined,
      role: question.role ?? undefined,
    })),
    maxMinutes: draft.max_minutes,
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

/** Each kind of issue in a sentence, with {limit} where the issue has one. Every code has its words, or this doesn't compile. */
const issueWords: Record<SurveyIssueCode, string> = {
  required: "Required.",
  too_long: "Too long: up to {limit} characters.",
  too_few: "Too few: at least {limit}.",
  too_many: "Too many: up to {limit}.",
  invalid: "Not a value this takes.",
  duplicate: "Used more than once.",
  unknown_question: "Names a question the survey doesn't have.",
  not_earlier: "Names a question that is asked later. A question can depend only on one asked before it.",
  operator_not_allowed: "The question's type doesn't take this comparison.",
  value_invalid: "Not a value the question's answer can be compared with.",
  choices_not_allowed: "Only single_choice and multiple_choice questions have choices.",
  range_not_allowed: "Only a number question has min and max.",
  range_invalid: "min and max must be numbers, with min no higher than max.",
  scale_labels_not_allowed: "Only rating and nps questions have low_label and high_label.",
  keypad_not_allowed: "This question's answer can't be pressed on a keypad.",
  role_not_allowed: "Only a yes_no question can be the follow_up_consent question.",
};

/** A draft's issues as the details of an error: where each is, in the API's names as draft_issues gives it, its code, and the code in a sentence. */
export function surveyIssueDetails(issues: readonly SurveyIssue[]): PublicApiErrorDetail[] {
  return issues.map((issue) => ({ path: surveyIssueApiPath(issue.path), message: issueWords[issue.code].replace("{limit}", String(issue.limit ?? "")), code: issue.code }));
}

/** A survey as a list gives it, without its questions. */
export function serializeSurvey(survey: SurveySummary): ApiSurvey {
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

/** A survey with its draft, the draft's issues and what conversations ask now. */
export function serializeSurveyDetail(survey: Survey): ApiSurveyDetail {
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

/** A page of responses as the API gives them, each read against the version it answered. */
export function serializeSurveyResponses(surveyId: string, page: SurveyResponsePage): ApiSurveyResponse[] {
  const versions = new Map(page.versions.map((version) => [version.id, version]));
  return page.responses.map((response) => serializeSurveyResponse(surveyId, response, versions.get(response.versionId)));
}

/**
 * One response of a survey as the API gives it, whatever a list leaves out,
 * a test conversation or a repeat among them. Undefined for a response the
 * survey doesn't have, and for a survey the business doesn't have.
 */
export async function loadSurveyResponseResource(tx: DatabaseTransaction, businessId: string, input: { surveyId: string; responseId: string }): Promise<ApiSurveyResponse | undefined> {
  const surveyId = input.surveyId.toLowerCase();
  const page = await listSurveyResponsesInTransaction(tx, { businessId, surveyId, only: input.responseId.toLowerCase() });
  return page ? serializeSurveyResponses(surveyId, page)[0] : undefined;
}

/**
 * What a webhook event about a response carries: the response as
 * GET /surveys/{survey_id}/responses/{response_id} gives it and, for
 * survey_response.cohort_assigned, `cohort`: the cohort the event is about,
 * as the response names it. Null when the business has no such response, and
 * for a cohort the response isn't in, so no event says what isn't so.
 */
export async function loadSurveyResponseEventData(tx: DatabaseTransaction, businessId: string, input: { type: WebhookEventType; responseId: string; cohortId?: string | undefined }): Promise<ApiSurveyResponse | ApiSurveyResponseCohortAssigned | null> {
  if (!isUuid(input.responseId)) return null;
  const [found] = await tx.select({ surveyId: surveyResponses.surveyId }).from(surveyResponses).where(and(eq(surveyResponses.businessId, businessId), eq(surveyResponses.id, input.responseId.toLowerCase()))).limit(1);
  if (!found) return null;
  const response = await loadSurveyResponseResource(tx, businessId, { surveyId: found.surveyId, responseId: input.responseId });
  if (!response) return null;
  if (input.type !== "survey_response.cohort_assigned") return response;
  const cohort = response.cohorts.find((entry) => entry.id === input.cohortId?.toLowerCase());
  return cohort ? { ...response, cohort } : null;
}
