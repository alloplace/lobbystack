import { describe, expect, it } from "vitest";

import type { SurveyAnswerMap } from "./answers";
import { SURVEY_COHORT_MAX_CONDITIONS, readSurveyCohortRule, surveyCohortMembership, surveyConditionText, validateSurveyCohortRule, type SurveyCohortRule } from "./cohorts";
import { visitSurvey } from "./testing";

const survey = visitSurvey();
const answered = (value: NonNullable<SurveyAnswerMap[string]>["value"]) => ({ status: "answered" as const, value });
const detractors: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };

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

  it("writes each comparison in a few signs", () => {
    expect(surveyConditionText({ question: "order", operator: "not_equals", value: "delivery" })).toBe("order ≠ delivery");
    expect(surveyConditionText({ question: "liked", operator: "excludes", value: "food" })).toBe("liked excludes food");
    expect(surveyConditionText({ question: "why_low", operator: "not_answered" })).toBe("why_low not answered");
  });
});
