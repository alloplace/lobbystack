// What the Surveys page, the survey editor and a survey's results say when
// the server refuses a change, by the code it sends, as keys in the surveys
// namespace. The server's own words are English, so a code the pages don't
// know gets a general message, with the error ID a logged failure came with.

import { MAX_COHORTS_PER_SURVEY, MAX_SURVEYS_PER_BUSINESS, SURVEY_NAME_MAX_LENGTH, SURVEY_REPEAT_DAYS_MAX } from "@lobbystack/shared";

type Translate = (key: string, options: Record<string, string | number>) => string;

// The numbers the sentences name, so the words never say another limit than the server keeps.
const limits = { surveys: MAX_SURVEYS_PER_BUSINESS, characters: SURVEY_NAME_MAX_LENGTH, days: SURVEY_REPEAT_DAYS_MAX, cohorts: MAX_COHORTS_PER_SURVEY };

const keysByCode: Record<string, string> = {
  survey_not_found: "errors.notFound",
  survey_archived: "errors.archived",
  survey_draft_conflict: "errors.conflict",
  survey_limit: "errors.limit",
  survey_incomplete: "errors.incomplete",
  survey_not_published: "errors.notPublished",
  survey_published: "errors.published",
  survey_too_large: "errors.tooLarge",
  survey_too_long_for_calls: "errors.tooLongForCalls",
  receptionist_not_found: "errors.receptionistGone",
  default_receptionist: "errors.defaultReceptionist",
  receptionist_has_survey: "errors.receptionistTaken",
  invalid_name: "errors.name",
  invalid_repeat_days: "errors.repeatDays",
  survey_first_draft_empty: "firstDraft.errors.empty",
  survey_first_draft_rate_limited: "firstDraft.errors.rateLimited",
  ai_provider_unavailable: "firstDraft.errors.unavailable",
  cohort_not_found: "cohorts.errors.gone",
  cohort_limit: "cohorts.errors.limit",
  cohort_name_taken: "cohorts.errors.nameTaken",
  cohort_rule_invalid: "cohorts.errors.ruleInvalid",
  survey_template_not_found: "templates.errors.gone",
};

/** The code the server sent with a refusal, if it sent one. */
export function surveyErrorCode(error: unknown): string | null {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code : null;
}

/** Explains a refused survey change in the dashboard's language, with `fallback` for a refusal the pages don't know. */
export function surveyErrorMessage(error: unknown, t: Translate, fallback = "errors.generic"): string {
  const code = surveyErrorCode(error);
  if (code && Object.hasOwn(keysByCode, code)) return t(keysByCode[code]!, limits);
  const errorId = typeof error === "object" && error !== null ? (error as { errorId?: unknown }).errorId : undefined;
  if (typeof errorId === "string" && errorId) return t("errors.withErrorId", { message: t(fallback, {}), errorId });
  return t(fallback, {});
}
