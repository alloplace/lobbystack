// Rule cohorts: groups of responses defined by conditions on their answers,
// such as "0 to 6 on the recommend question". A rule is exact and easy to
// explain: the same answers always land in the same cohorts, and each
// membership carries the comparison that put it there.

import type { SurveyAnswerMap } from "./answers";
import { checkSurveyCondition, readSurveyCondition, surveyQuestionTypes, type SurveyCondition, type SurveyIssue, type SurveyQuestion, type SurveyQuestionType } from "./definition";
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

/** How the team hears of a response that joins a cohort: not at all, or as an alert, which each member gets the way they chose to hear of alerts. */
export const surveyCohortAlerts = ["none", "team"] as const;
export type SurveyCohortAlert = (typeof surveyCohortAlerts)[number];

/** A rule from stored or posted JSON, in this module's shape. It never throws; validateSurveyCohortRule says what is wrong with it. */
export function readSurveyCohortRule(input: unknown): SurveyCohortRule {
  const record = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const conditions = (Array.isArray(record.conditions) ? record.conditions : []).flatMap((entry) => readSurveyCondition(entry) ?? []);
  return { match: record.match === "any" ? "any" : "all", conditions };
}

/**
 * What keeps a rule from being saved against these questions: no conditions,
 * too many, or one that names a question the survey lacks or compares it in
 * a way its type doesn't take. A published survey's rule is checked against
 * the questions its results list (surveyListedQuestions in results.ts).
 */
export function validateSurveyCohortRule(rule: SurveyCohortRule, definition: { questions: readonly SurveyQuestion[] }): SurveyIssue[] {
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
 * A rule as a cohort keeps it: with the type each question it names had when
 * the rule was saved, which is the type its conditions were written for. A
 * survey is published again and again, and a question can come back under
 * its key as another type: a rule written for a 0 to 10 score must never be
 * read against a 1 to 5 rating.
 */
export type SurveyCohortKeptRule = SurveyCohortRule & { types: Record<string, SurveyQuestionType> };

/** A rule as it is kept for these questions, by key. Check it first (validateSurveyCohortRule): a question the survey lacks gets no type, and its conditions then hold for nothing. */
export function keepSurveyCohortRule(rule: SurveyCohortRule, questions: ReadonlyMap<string, Pick<SurveyQuestion, "type">>): SurveyCohortKeptRule {
  const types: Record<string, SurveyQuestionType> = {};
  for (const condition of rule.conditions) {
    const type = questions.get(condition.question)?.type;
    if (type) types[condition.question] = type;
  }
  return { match: rule.match, conditions: rule.conditions, types };
}

/** A kept rule from stored JSON. It never throws: a type it can't read is left out. */
export function readSurveyCohortKeptRule(input: unknown): SurveyCohortKeptRule {
  const rule = readSurveyCohortRule(input);
  const stored = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>).types : undefined;
  const record = typeof stored === "object" && stored !== null && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const types: Record<string, SurveyQuestionType> = {};
  for (const condition of rule.conditions) {
    const type = surveyQuestionTypes.find((entry) => entry === record[condition.question]);
    if (type) types[condition.question] = type;
  }
  return { ...rule, types };
}

/**
 * Whether a kept rule still fits the survey's questions as its results list
 * them now: every condition passes the check, and no question it names has
 * changed its type since the rule was saved. One that no longer fits keeps
 * sorting by what it was written for, so it matches fewer and fewer new
 * responses, and is one for its owner to look at again.
 */
export function surveyCohortRuleFits(rule: SurveyCohortKeptRule, definition: { questions: readonly SurveyQuestion[] }): boolean {
  if (validateSurveyCohortRule(rule, definition).length) return false;
  const now = new Map(definition.questions.map((question) => [question.key, question.type]));
  return rule.conditions.every((condition) => now.get(condition.question) === rule.types[condition.question]);
}

function membershipOf(rule: SurveyCohortRule, held: readonly SurveyCondition[]): { member: boolean; reason: string } {
  const member = rule.conditions.length > 0 && (rule.match === "all" ? held.length === rule.conditions.length : held.length > 0);
  return { member, reason: member ? held.map(surveyConditionText).join(rule.match === "all" ? " and " : " or ") : "" };
}

/**
 * Whether a response belongs to a rule's cohort, and the conditions that put
 * it there: all of them for an "all" rule, the ones that held for an "any"
 * rule. A rule with no conditions matches nothing.
 */
export function surveyCohortMembership(rule: SurveyCohortRule, answers: SurveyAnswerMap, context: SurveyConditionContext = {}): { member: boolean; reason: string } {
  return membershipOf(rule, rule.conditions.filter((condition) => surveyConditionHolds(condition, answers, context)));
}

/**
 * Whether a response belongs to a kept rule's cohort. A response answered
 * the version it was asked, whose questions `asked` holds by key. A
 * condition is read only where that version asked its question as the type
 * the rule was written for; where the question had another type the
 * condition holds for nothing, not even "not answered", as the results leave
 * such an answer out of the question's figures. A version that never asked
 * the question left it unanswered, which only "not answered" meets.
 */
export function sortIntoSurveyCohort(rule: SurveyCohortKeptRule, response: { answers: SurveyAnswerMap; asked: ReadonlyMap<string, Pick<SurveyQuestion, "type">> }, context: SurveyConditionContext = {}): { member: boolean; reason: string } {
  const held = rule.conditions.filter((condition) => {
    const type = response.asked.get(condition.question)?.type;
    if (type !== undefined && type !== rule.types[condition.question]) return false;
    return surveyConditionHolds(condition, response.answers, context);
  });
  return membershipOf(rule, held);
}
