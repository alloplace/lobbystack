import { surveyConditionText, type SurveyCohortRule, type SurveyCondition, type SurveyQuestion } from "@lobbystack/shared";

import { intlLocale } from "@/lib/locale";
import { formatSurveyDay, formatSurveyNumber } from "./survey-results-format";

// How the results page writes a cohort's rule, and why a response is in a
// cohort, in the dashboard's language: a question by its short name, an
// answer as the results write it, and the conditions joined the way the rule
// joins them.

type Translate = (key: string, options: Record<string, string | number>) => string;

/** What the words are made from: the dashboard's language, and the survey's questions as its results list them. */
export type SurveyCohortWords = { t: Translate; locale: string; questions: readonly SurveyQuestion[] };

/** What a condition compares with: a number, yes or no, a choice by its name, or a day. */
function valueWords(condition: SurveyCondition, question: SurveyQuestion | undefined, { t, locale }: SurveyCohortWords): string {
  const { value } = condition;
  if (typeof value === "boolean") return t(value ? "condition.yes" : "condition.no", {});
  if (typeof value === "number") return formatSurveyNumber(value, locale);
  if (typeof value !== "string") return "";
  if (question?.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatSurveyDay(value, locale);
  // A choice the question no longer has keeps the name it was saved under.
  return question?.choices?.find((choice) => choice.key === value)?.label || value;
}

/** One condition as a sentence, such as "Recommend is at most 6". */
export function surveyConditionWords(condition: SurveyCondition, words: SurveyCohortWords): string {
  const question = words.questions.find((entry) => entry.key === condition.question);
  const name = question?.label || words.t("condition.questionGone", {});
  if (condition.operator === "within_days") return words.t("cohorts.rule.within_days", { question: name, count: typeof condition.value === "number" ? condition.value : 0 });
  const dated = question?.type === "date" && (condition.operator === "at_least" || condition.operator === "at_most");
  return words.t(`cohorts.rule.${dated ? "date_" : ""}${condition.operator}`, { question: name, value: valueWords(condition, question, words) });
}

/** Conditions as one line, joined by "and" or by "or" the way the language writes a list. */
function joined(conditions: readonly SurveyCondition[], type: "conjunction" | "disjunction", words: SurveyCohortWords): string {
  return new Intl.ListFormat(intlLocale(words.locale), { style: "long", type }).format(conditions.map((condition) => surveyConditionWords(condition, words)));
}

/** A rule's conditions as one line, joined by "and" for a rule that needs them all and by "or" for one that needs any. */
export function surveyRuleWords(rule: SurveyCohortRule, words: SurveyCohortWords): string {
  return joined(rule.conditions, rule.match === "all" ? "conjunction" : "disjunction", words);
}

/**
 * Why a response is in a cohort. Its place keeps the comparisons that held
 * as a few signs, such as "recommend ≤ 6" (surveyConditionText). Where each
 * of them is still one of the rule's conditions, they are written as the
 * rule is written, and joined by "and": every one of them held, also where
 * the rule asks for any. Where the rule has changed since, or couldn't be
 * read, the signs are shown as they were kept, which is still what put the
 * response there.
 */
export function surveyReasonWords(reason: string, rule: SurveyCohortRule | undefined, words: SurveyCohortWords): string {
  if (!rule) return reason;
  const held = reason.split(rule.match === "all" ? " and " : " or ").map((part) => rule.conditions.find((condition) => surveyConditionText(condition) === part));
  if (!held.every((condition): condition is SurveyCondition => condition !== undefined)) return reason;
  return joined(held, "conjunction", words);
}
