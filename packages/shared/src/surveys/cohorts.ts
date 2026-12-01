// Rule cohorts: groups of responses defined by conditions on their answers,
// such as "0 to 6 on the recommend question". A rule is exact and easy to
// explain: the same answers always land in the same cohorts, and each
// membership carries the comparison that put it there.

import type { SurveyAnswerMap } from "./answers";
import { checkSurveyCondition, readSurveyCondition, type SurveyCondition, type SurveyDefinition, type SurveyIssue, type SurveyQuestion } from "./definition";
import { surveyConditionHolds, type SurveyConditionContext } from "./flow";

export const SURVEY_COHORT_NAME_MAX_LENGTH = 60;
export const SURVEY_COHORT_DESCRIPTION_MAX_LENGTH = 200;
/** Cohorts one survey may have. */
export const MAX_COHORTS_PER_SURVEY = 20;
/** Conditions one rule may join. */
export const SURVEY_COHORT_MAX_CONDITIONS = 5;

/** How a rule joins its conditions: every one must hold, or any one. */
export const surveyCohortMatchModes = ["all", "any"] as const;
export type SurveyCohortMatch = (typeof surveyCohortMatchModes)[number];

export type SurveyCohortRule = { match: SurveyCohortMatch; conditions: SurveyCondition[] };

/** How the team hears of a response that joins a cohort: not at all, or as an item in the dashboard's inbox. */
export const surveyCohortAlerts = ["none", "inbox"] as const;
export type SurveyCohortAlert = (typeof surveyCohortAlerts)[number];

/** A rule from stored or posted JSON, in this module's shape. It never throws; validateSurveyCohortRule says what is wrong with it. */
export function readSurveyCohortRule(input: unknown): SurveyCohortRule {
  const record = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const conditions = (Array.isArray(record.conditions) ? record.conditions : []).flatMap((entry) => readSurveyCondition(entry) ?? []);
  return { match: record.match === "any" ? "any" : "all", conditions };
}

/** What keeps a rule from being saved against this definition: no conditions, too many, or one that names a question the survey lacks or compares it in a way its type doesn't take. */
export function validateSurveyCohortRule(rule: SurveyCohortRule, definition: SurveyDefinition): SurveyIssue[] {
  const issues: SurveyIssue[] = [];
  if (!rule.conditions.length) issues.push({ path: "conditions", code: "too_few", limit: 1 });
  if (rule.conditions.length > SURVEY_COHORT_MAX_CONDITIONS) issues.push({ path: "conditions", code: "too_many", limit: SURVEY_COHORT_MAX_CONDITIONS });
  const questions = new Map<string, SurveyQuestion>(definition.questions.map((question) => [question.key, question]));
  rule.conditions.forEach((condition, index) => issues.push(...checkSurveyCondition(condition, questions, { path: `conditions.${index}` })));
  return issues;
}

const SIGNS: Record<SurveyCondition["operator"], string> = { equals: "=", not_equals: "≠", at_least: "≥", at_most: "≤", includes: "includes", excludes: "excludes", within_days: "within days:", answered: "answered", not_answered: "not answered" };

/** A condition in a few signs, such as "recommend ≤ 6", for a membership's record of why it was made. */
export function surveyConditionText(condition: SurveyCondition): string {
  return condition.value === undefined ? `${condition.question} ${SIGNS[condition.operator]}` : `${condition.question} ${SIGNS[condition.operator]} ${String(condition.value)}`;
}

/**
 * Whether a response belongs to a rule's cohort, and the conditions that put
 * it there: all of them for an "all" rule, the ones that held for an "any"
 * rule. A rule with no conditions matches nothing.
 */
export function surveyCohortMembership(rule: SurveyCohortRule, answers: SurveyAnswerMap, context: SurveyConditionContext = {}): { member: boolean; reason: string } {
  const held = rule.conditions.filter((condition) => surveyConditionHolds(condition, answers, context));
  const member = rule.conditions.length > 0 && (rule.match === "all" ? held.length === rule.conditions.length : held.length > 0);
  return { member, reason: member ? held.map(surveyConditionText).join(rule.match === "all" ? " and " : " or ") : "" };
}
