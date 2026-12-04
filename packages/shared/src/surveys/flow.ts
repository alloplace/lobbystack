// Which question comes next. The code decides, from the answers so far,
// never the model: a condition is a comparison on one answer, so the same
// answers always lead to the same question, the same closing and the same
// cohorts.

import type { SurveyAnswerMap, SurveyAnswerValue } from "./answers";
import type { SurveyCondition, SurveyDefinition, SurveyQuestion } from "./definition";

/** What a condition may need besides the answers: the day the response was given, as YYYY-MM-DD in the business's time zone, for "within days". */
export type SurveyConditionContext = { today?: string | undefined };

const DAY_MS = 86_400_000;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS);
}

function compare(operator: SurveyCondition["operator"], answer: SurveyAnswerValue, value: SurveyCondition["value"], context: SurveyConditionContext): boolean {
  switch (operator) {
    case "equals": return !Array.isArray(answer) && answer === value;
    case "not_equals": return !Array.isArray(answer) && answer !== value;
    // Numbers compare as numbers and dates, written YYYY-MM-DD, as text: both orders are the natural one.
    case "at_least": return typeof answer === typeof value && (typeof answer === "number" || typeof answer === "string") && answer >= (value as number | string);
    case "at_most": return typeof answer === typeof value && (typeof answer === "number" || typeof answer === "string") && answer <= (value as number | string);
    case "includes": return Array.isArray(answer) && typeof value === "string" && answer.includes(value);
    case "excludes": return Array.isArray(answer) && typeof value === "string" && !answer.includes(value);
    case "within_days": {
      if (typeof answer !== "string" || typeof value !== "number" || !context.today) return false;
      const days = daysBetween(context.today, answer);
      return days >= 0 && days <= value;
    }
    default: return false;
  }
}

/**
 * Whether a condition holds for these answers. Only an answered question can
 * meet a comparison, so a question that was declined, unclear or never asked
 * fails every one of them and meets only not_answered.
 */
export function surveyConditionHolds(condition: SurveyCondition, answers: SurveyAnswerMap, context: SurveyConditionContext = {}): boolean {
  const answer = answers[condition.question];
  const value = answer?.status === "answered" ? answer.value : undefined;
  if (condition.operator === "answered") return value !== undefined;
  if (condition.operator === "not_answered") return value === undefined;
  return value !== undefined && compare(condition.operator, value, condition.value, context);
}

/** Whether a question is one to ask, given the answers so far: it has no "only ask if", or it holds. */
export function surveyQuestionApplies(question: SurveyQuestion, answers: SurveyAnswerMap, context: SurveyConditionContext = {}): boolean {
  return !question.onlyIf || surveyConditionHolds(question.onlyIf, answers, context);
}

/**
 * The next question to ask: the first one, in the survey's order, that
 * applies and has nothing recorded yet. Undefined once every question that
 * applies has been answered, declined or left unclear, which is when the
 * closing follows.
 */
export function nextSurveyQuestion(definition: SurveyDefinition, answers: SurveyAnswerMap, context: SurveyConditionContext = {}): SurveyQuestion | undefined {
  return definition.questions.find((question) => {
    const status = answers[question.key]?.status;
    return (status === undefined || status === "not_asked") && surveyQuestionApplies(question, answers, context);
  });
}

/** How far a response is: the questions that apply so far, how many of them have come up, and how many were answered. */
export type SurveyProgress = { applicable: number; asked: number; answered: number; done: boolean };

export function surveyProgress(definition: SurveyDefinition, answers: SurveyAnswerMap, context: SurveyConditionContext = {}): SurveyProgress {
  let applicable = 0;
  let asked = 0;
  let answered = 0;
  for (const question of definition.questions) {
    if (!surveyQuestionApplies(question, answers, context)) continue;
    applicable += 1;
    const status = answers[question.key]?.status;
    if (status !== undefined && status !== "not_asked") asked += 1;
    if (status === "answered") answered += 1;
  }
  return { applicable, asked, answered, done: applicable > 0 && asked === applicable };
}

/** What the receptionist says last: the first closing whose condition holds, or the one every respondent gets otherwise. */
export function surveyClosing(definition: SurveyDefinition, answers: SurveyAnswerMap, context: SurveyConditionContext = {}): string {
  return definition.closings.find((closing) => surveyConditionHolds(closing.when, answers, context))?.say ?? definition.closing;
}

/**
 * Whether the respondent agreed to be followed up: their answer to the
 * question with the follow_up_consent role. Undefined when the survey has no
 * such question or it went unanswered, which counts as no.
 */
export function surveyFollowUpConsent(definition: SurveyDefinition, answers: SurveyAnswerMap): boolean | undefined {
  const question = definition.questions.find((entry) => entry.role === "follow_up_consent");
  const answer = question ? answers[question.key] : undefined;
  return answer?.status === "answered" && typeof answer.value === "boolean" ? answer.value : undefined;
}
