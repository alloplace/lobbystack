import { describe, expect, it } from "vitest";

import type { SurveyAnswerMap } from "./answers";
import { SURVEY_COHORT_MAX_CONDITIONS, keepSurveyCohortRule, readSurveyCohortKeptRule, readSurveyCohortRule, sortIntoSurveyCohort, surveyCohortAlerts, surveyCohortMembership, surveyCohortRuleFits, surveyConditionText, validateSurveyCohortRule, type SurveyCohortRule } from "./cohorts";
import type { SurveyQuestion } from "./definition";
import { surveyListedQuestions } from "./results";
import { visitSurvey } from "./testing";

const survey = visitSurvey();
const answered = (value: NonNullable<SurveyAnswerMap[string]>["value"]) => ({ status: "answered" as const, value });
const detractors: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };
const typesOf = (questions: readonly SurveyQuestion[]) => new Map(questions.map((question) => [question.key, question]));

describe("a cohort rule", () => {
  it("reads from stored JSON, and reads anything else as an empty rule", () => {
    expect(readSurveyCohortRule(JSON.parse(JSON.stringify(detractors)))).toEqual(detractors);
    expect(readSurveyCohortRule({ match: "any", conditions: [{ question: " order ", operator: "equals", value: " delivery ", extra: 1 }, "nonsense", null] })).toEqual({ match: "any", conditions: [{ question: "order", operator: "equals", value: "delivery" }] });
    for (const input of [null, "rule", [], { match: "most", conditions: "none" }]) expect(readSurveyCohortRule(input)).toEqual({ match: "all", conditions: [] });
  });

  it("needs one to five conditions that fit the survey's questions", () => {
    expect(validateSurveyCohortRule(detractors, survey)).toEqual([]);
    expect(validateSurveyCohortRule({ match: "all", conditions: [] }, survey)).toEqual([{ path: "conditions", code: "too_few", limit: 1 }]);
    expect(validateSurveyCohortRule({ match: "any", conditions: Array.from({ length: SURVEY_COHORT_MAX_CONDITIONS + 1 }, () => detractors.conditions[0]!) }, survey)).toEqual([{ path: "conditions", code: "too_many", limit: SURVEY_COHORT_MAX_CONDITIONS }]);
    expect(validateSurveyCohortRule({ match: "all", conditions: [{ question: "price", operator: "answered" }, { question: "order", operator: "at_least", value: 2 }, { question: "liked", operator: "includes", value: "music" }] }, survey)).toEqual([
      { path: "conditions.0.question", code: "unknown_question" },
      { path: "conditions.1.operator", code: "operator_not_allowed" },
      { path: "conditions.2.value", code: "value_invalid" },
    ]);
  });

  it("puts a response in the cohort when every condition holds, with the comparisons as the reason", () => {
    const hot: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_least", value: 9 }, { question: "first_visit", operator: "equals", value: true }] };
    expect(surveyCohortMembership(hot, { recommend: answered(10), first_visit: answered(true) })).toEqual({ member: true, reason: "recommend ≥ 9 and first_visit = true" });
    expect(surveyCohortMembership(hot, { recommend: answered(10), first_visit: answered(false) })).toEqual({ member: false, reason: "" });
    expect(surveyCohortMembership(hot, { recommend: answered(10) })).toEqual({ member: false, reason: "" });
  });

  it("puts a response in an any-rule's cohort when one condition holds, naming the ones that did", () => {
    const unhappy: SurveyCohortRule = { match: "any", conditions: [{ question: "recommend", operator: "at_most", value: 6 }, { question: "service", operator: "at_most", value: 2 }, { question: "why_low", operator: "answered" }] };
    expect(surveyCohortMembership(unhappy, { recommend: answered(8), service: answered(1) })).toEqual({ member: true, reason: "service ≤ 2" });
    expect(surveyCohortMembership(unhappy, { recommend: answered(3), service: answered(5), why_low: answered("Cold coffee") })).toEqual({ member: true, reason: "recommend ≤ 6 or why_low answered" });
    expect(surveyCohortMembership(unhappy, { recommend: answered(9), service: answered(4) })).toEqual({ member: false, reason: "" });
  });

  it("matches nothing without conditions, and nothing on questions nobody answered", () => {
    expect(surveyCohortMembership({ match: "all", conditions: [] }, { recommend: answered(1) }).member).toBe(false);
    expect(surveyCohortMembership({ match: "any", conditions: [] }, { recommend: answered(1) }).member).toBe(false);
    expect(surveyCohortMembership(detractors, {}).member).toBe(false);
    expect(surveyCohortMembership(detractors, { recommend: { status: "declined" } }).member).toBe(false);
  });

  it("counts days from the day of the response", () => {
    const soon: SurveyCohortRule = { match: "all", conditions: [{ question: "next_visit", operator: "within_days", value: 30 }] };
    expect(surveyCohortMembership(soon, { next_visit: answered("2026-12-20") }, { today: "2026-12-01" })).toEqual({ member: true, reason: "next_visit within days: 30" });
    expect(surveyCohortMembership(soon, { next_visit: answered("2027-02-01") }, { today: "2026-12-01" }).member).toBe(false);
  });

  it("tells the team of a response that joins, or nobody", () => {
    expect(surveyCohortAlerts).toEqual(["none", "team"]);
  });

  it("is checked against the questions the results list, an earlier version's among them", () => {
    const earlier = { ...survey, questions: [...survey.questions, { key: "parking", label: "Parking", ask: "Did you find parking?", type: "yes_no", required: false } satisfies SurveyQuestion] };
    const { listed } = surveyListedQuestions([{ id: "v1", version: 1, definition: earlier }, { id: "v2", version: 2, definition: survey }], "v2");
    const questions = { questions: [...listed.values()] };
    expect(validateSurveyCohortRule({ match: "all", conditions: [{ question: "parking", operator: "equals", value: false }, { question: "recommend", operator: "at_most", value: 6 }] }, questions)).toEqual([]);
    expect(validateSurveyCohortRule({ match: "all", conditions: [{ question: "parking", operator: "equals", value: false }] }, survey)).toEqual([{ path: "conditions.0.question", code: "unknown_question" }]);
  });

  it("keeps the type of each question it names, and reads it back from stored JSON", () => {
    const kept = keepSurveyCohortRule({ match: "any", conditions: [{ question: "recommend", operator: "at_most", value: 6 }, { question: "liked", operator: "includes", value: "food" }, { question: "gone", operator: "answered" }] }, typesOf(survey.questions));
    expect(kept.types).toEqual({ recommend: "nps", liked: "multiple_choice" });
    expect(readSurveyCohortKeptRule(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
    expect(readSurveyCohortKeptRule({ ...detractors, types: { recommend: "stars", service: "rating" } })).toEqual({ ...detractors, types: {} });
    for (const input of [null, [], { match: "all", conditions: detractors.conditions, types: ["nps"] }]) expect(readSurveyCohortKeptRule(input).types).toEqual({});
  });

  it("reads a condition only against a question of the type it was written for", () => {
    const rule = keepSurveyCohortRule(detractors, typesOf(survey.questions));
    const asScore = typesOf(survey.questions);
    // An earlier version asked for a 1 to 5 rating where the survey now asks for a 0 to 10 score.
    const asRating = typesOf(survey.questions.map((question) => (question.key === "recommend" ? { ...question, type: "rating" as const } : question)));
    expect(sortIntoSurveyCohort(rule, { answers: { recommend: answered(4) }, asked: asScore })).toEqual({ member: true, reason: "recommend ≤ 6" });
    expect(sortIntoSurveyCohort(rule, { answers: { recommend: answered(4) }, asked: asRating })).toEqual({ member: false, reason: "" });
    // Not even "not answered" holds for it there, or every response to that version would join.
    const silent = keepSurveyCohortRule({ match: "all", conditions: [{ question: "recommend", operator: "not_answered" }] }, asScore);
    expect(sortIntoSurveyCohort(silent, { answers: {}, asked: asScore })).toEqual({ member: true, reason: "recommend not answered" });
    expect(sortIntoSurveyCohort(silent, { answers: {}, asked: asRating }).member).toBe(false);
    // A version that never asked the question left it unanswered.
    expect(sortIntoSurveyCohort(silent, { answers: {}, asked: new Map() }).member).toBe(true);
    expect(sortIntoSurveyCohort(rule, { answers: {}, asked: new Map() }).member).toBe(false);
    // An any-rule goes by its other conditions.
    const unhappy = keepSurveyCohortRule({ match: "any", conditions: [{ question: "recommend", operator: "at_most", value: 6 }, { question: "service", operator: "at_most", value: 2 }] }, asScore);
    expect(sortIntoSurveyCohort(unhappy, { answers: { recommend: answered(4), service: answered(1) }, asked: asRating })).toEqual({ member: true, reason: "service ≤ 2" });
    expect(sortIntoSurveyCohort(unhappy, { answers: { recommend: answered(4), service: answered(5) }, asked: asRating }).member).toBe(false);
  });

  it("counts a kept rule's days from the day of the response", () => {
    const soon = keepSurveyCohortRule({ match: "all", conditions: [{ question: "next_visit", operator: "within_days", value: 30 }] }, typesOf(survey.questions));
    expect(sortIntoSurveyCohort(soon, { answers: { next_visit: answered("2026-12-20") }, asked: typesOf(survey.questions) }, { today: "2026-12-01" }).member).toBe(true);
    expect(sortIntoSurveyCohort(soon, { answers: { next_visit: answered("2026-12-20") }, asked: typesOf(survey.questions) }).member).toBe(false);
  });

  it("no longer fits once a question it names changes its type or loses the choice it compares", () => {
    const rule = keepSurveyCohortRule({ match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 3 }, { question: "order", operator: "equals", value: "delivery" }] }, typesOf(survey.questions));
    expect(surveyCohortRuleFits(rule, survey)).toBe(true);
    // The comparison would still pass the check as a rating's, so only the kept type tells.
    expect(surveyCohortRuleFits(rule, { questions: survey.questions.map((question) => (question.key === "recommend" ? { ...question, type: "rating" as const } : question)) })).toBe(false);
    expect(surveyCohortRuleFits(rule, { questions: survey.questions.map((question) => (question.key === "order" ? { ...question, choices: question.choices!.filter((choice) => choice.key !== "delivery") } : question)) })).toBe(false);
    expect(surveyCohortRuleFits(rule, { questions: survey.questions.filter((question) => question.key !== "order") })).toBe(false);
  });

  it("writes each comparison in a few signs", () => {
    expect(surveyConditionText({ question: "order", operator: "not_equals", value: "delivery" })).toBe("order ≠ delivery");
    expect(surveyConditionText({ question: "liked", operator: "excludes", value: "food" })).toBe("liked excludes food");
    expect(surveyConditionText({ question: "why_low", operator: "not_answered" })).toBe("why_low not answered");
  });
});
