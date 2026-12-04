import { describe, expect, it } from "vitest";

import type { SurveyAnswerMap } from "./answers";
import { nextSurveyQuestion, surveyClosing, surveyConditionHolds, surveyFollowUpConsent, surveyProgress, surveyQuestionApplies } from "./flow";
import { visitSurvey } from "./testing";

const survey = visitSurvey();
const answered = (value: NonNullable<SurveyAnswerMap[string]>["value"]) => ({ status: "answered" as const, value });

describe("a condition", () => {
  it("compares numbers, yes or no and choices", () => {
    const answers: SurveyAnswerMap = { recommend: answered(6), first_visit: answered(true), order: answered("delivery"), liked: answered(["coffee", "staff"]) };
    expect(surveyConditionHolds({ question: "recommend", operator: "at_most", value: 6 }, answers)).toBe(true);
    expect(surveyConditionHolds({ question: "recommend", operator: "at_least", value: 7 }, answers)).toBe(false);
    expect(surveyConditionHolds({ question: "recommend", operator: "equals", value: 6 }, answers)).toBe(true);
    expect(surveyConditionHolds({ question: "recommend", operator: "not_equals", value: 6 }, answers)).toBe(false);
    expect(surveyConditionHolds({ question: "first_visit", operator: "equals", value: true }, answers)).toBe(true);
    expect(surveyConditionHolds({ question: "first_visit", operator: "not_equals", value: true }, answers)).toBe(false);
    expect(surveyConditionHolds({ question: "order", operator: "equals", value: "delivery" }, answers)).toBe(true);
    expect(surveyConditionHolds({ question: "order", operator: "not_equals", value: "eat_in" }, answers)).toBe(true);
    expect(surveyConditionHolds({ question: "liked", operator: "includes", value: "staff" }, answers)).toBe(true);
    expect(surveyConditionHolds({ question: "liked", operator: "includes", value: "food" }, answers)).toBe(false);
    expect(surveyConditionHolds({ question: "liked", operator: "excludes", value: "food" }, answers)).toBe(true);
    // A list is never equal to one choice, and a score never includes one.
    expect(surveyConditionHolds({ question: "liked", operator: "equals", value: "coffee" }, answers)).toBe(false);
    expect(surveyConditionHolds({ question: "recommend", operator: "includes", value: "6" }, answers)).toBe(false);
    // A number is never compared with text.
    expect(surveyConditionHolds({ question: "recommend", operator: "at_least", value: "5" }, answers)).toBe(false);
  });

  it("compares dates, and counts days from the day of the response", () => {
    const answers: SurveyAnswerMap = { next_visit: answered("2027-01-15") };
    expect(surveyConditionHolds({ question: "next_visit", operator: "at_least", value: "2027-01-15" }, answers)).toBe(true);
    expect(surveyConditionHolds({ question: "next_visit", operator: "at_most", value: "2026-12-31" }, answers)).toBe(false);
    expect(surveyConditionHolds({ question: "next_visit", operator: "within_days", value: 45 }, answers, { today: "2026-12-01" })).toBe(true);
    expect(surveyConditionHolds({ question: "next_visit", operator: "within_days", value: 44 }, answers, { today: "2026-12-01" })).toBe(false);
    // A date already past is not "within" any number of days, and without the day of the response nothing is.
    expect(surveyConditionHolds({ question: "next_visit", operator: "within_days", value: 400 }, answers, { today: "2027-01-16" })).toBe(false);
    expect(surveyConditionHolds({ question: "next_visit", operator: "within_days", value: 45 }, answers)).toBe(false);
  });

  it("holds only for an answered question, which is also what not_answered tells apart", () => {
    for (const answers of [{}, { recommend: { status: "declined" as const } }, { recommend: { status: "unclear" as const } }, { recommend: { status: "not_asked" as const } }, { recommend: { status: "answered" as const } }]) {
      expect(surveyConditionHolds({ question: "recommend", operator: "at_most", value: 10 }, answers)).toBe(false);
      expect(surveyConditionHolds({ question: "recommend", operator: "not_equals", value: 3 }, answers)).toBe(false);
      expect(surveyConditionHolds({ question: "recommend", operator: "answered" }, answers)).toBe(false);
      expect(surveyConditionHolds({ question: "recommend", operator: "not_answered" }, answers)).toBe(true);
    }
    expect(surveyConditionHolds({ question: "recommend", operator: "answered" }, { recommend: answered(0) })).toBe(true);
    expect(surveyConditionHolds({ question: "first_visit", operator: "answered" }, { first_visit: answered(false) })).toBe(true);
  });
});

describe("the next question", () => {
  it("starts with the first and follows the survey's order", () => {
    expect(nextSurveyQuestion(survey, {})?.key).toBe("recommend");
    expect(nextSurveyQuestion(survey, { recommend: answered(9) })?.key).toBe("service");
    expect(nextSurveyQuestion(survey, { recommend: answered(9), service: { status: "declined" }, first_visit: { status: "unclear" } })?.key).toBe("order");
  });

  it("asks the follow-up only after a low score", () => {
    expect(nextSurveyQuestion(survey, { recommend: answered(4) })?.key).toBe("why_low");
    expect(nextSurveyQuestion(survey, { recommend: { status: "declined" } })?.key).toBe("service");
    expect(surveyQuestionApplies(survey.questions[1]!, { recommend: answered(6) })).toBe(true);
    expect(surveyQuestionApplies(survey.questions[1]!, { recommend: answered(7) })).toBe(false);
    expect(surveyQuestionApplies(survey.questions[0]!, {})).toBe(true);
  });

  it("comes back to a question marked not asked, and stops when all are done", () => {
    const all = Object.fromEntries(survey.questions.map((question) => [question.key, { status: "declined" as const }]));
    expect(nextSurveyQuestion(survey, all)).toBeUndefined();
    expect(nextSurveyQuestion(survey, { ...all, order: { status: "not_asked" } })?.key).toBe("order");
  });
});

describe("progress", () => {
  it("counts the questions that apply, the ones that came up and the ones answered", () => {
    expect(surveyProgress(survey, {})).toEqual({ applicable: 8, asked: 0, answered: 0, done: false });
    expect(surveyProgress(survey, { recommend: answered(3) })).toEqual({ applicable: 9, asked: 1, answered: 1, done: false });
    expect(surveyProgress(survey, { recommend: answered(9), service: { status: "declined" }, first_visit: { status: "not_asked" } })).toEqual({ applicable: 8, asked: 2, answered: 1, done: false });
  });

  it("is done once every question that applies has come up", () => {
    const answers = Object.fromEntries(survey.questions.filter((question) => question.key !== "why_low").map((question) => [question.key, { status: "unclear" as const }]));
    expect(surveyProgress(survey, { ...answers, recommend: answered(10) })).toEqual({ applicable: 8, asked: 8, answered: 1, done: true });
    // A low score brings the follow-up in, which has not come up yet.
    expect(surveyProgress(survey, { ...answers, recommend: answered(2) }).done).toBe(false);
    expect(surveyProgress({ ...survey, questions: [] }, {}).done).toBe(false);
  });
});

describe("the closing and the consent", () => {
  it("says the closing that fits the answers, or the usual one", () => {
    expect(surveyClosing(survey, { recommend: answered(2) })).toBe("I'm sorry we fell short. The manager reads every answer.");
    expect(surveyClosing(survey, { recommend: answered(8) })).toBe("That's everything. Thank you for your time.");
    expect(surveyClosing(survey, {})).toBe("That's everything. Thank you for your time.");
    const two = { ...survey, closings: [{ when: { question: "first_visit", operator: "equals" as const, value: true }, say: "Welcome, and come back soon." }, ...survey.closings] };
    expect(surveyClosing(two, { recommend: answered(2), first_visit: answered(true) })).toBe("Welcome, and come back soon.");
  });

  it("reads the respondent's yes or no to being followed up", () => {
    expect(surveyFollowUpConsent(survey, { follow_up: answered(true) })).toBe(true);
    expect(surveyFollowUpConsent(survey, { follow_up: answered(false) })).toBe(false);
    expect(surveyFollowUpConsent(survey, { follow_up: { status: "declined" } })).toBeUndefined();
    expect(surveyFollowUpConsent(survey, {})).toBeUndefined();
    expect(surveyFollowUpConsent({ ...survey, questions: survey.questions.filter((question) => !question.role) }, { follow_up: answered(true) })).toBeUndefined();
  });
});
