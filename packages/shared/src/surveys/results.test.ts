import { describe, expect, it } from "vitest";

import type { SurveyDefinition } from "./definition";
import { surveyAnswerModeOf, surveyQuestionResults, surveyResponseChannels, surveyResponseFigures, surveyTrend, type SurveyAnswerMode, type SurveyResultsVersion, type SurveyStatusCount, type SurveyValueCount } from "./results";
import { meanSummary, npsSummary } from "./stats";
import { visitSurvey } from "./testing";

const now = visitSurvey();
/**
 * The survey as it was first published. Since then the service question went
 * from a 0 to 10 score to a 1 to 5 rating, the order question dropped
 * "Drive-through", renamed "Takeaway" and gained "Delivery", and the question
 * about the weather was removed.
 */
const before: SurveyDefinition = {
  ...now,
  questions: [
    ...now.questions.map((question) => {
      if (question.key === "service") return { key: "service", label: "Service", ask: "How was the service, from 0 to 10?", type: "nps" as const, required: false };
      if (question.key === "order") return { ...question, choices: [{ key: "eat_in", label: "Eat in", synonyms: [] }, { key: "take_away", label: "Takeaway", synonyms: [] }, { key: "drive_through", label: "Drive-through", synonyms: [] }] };
      return question;
    }),
    { key: "weather", label: "Weather", ask: "How was the weather?", type: "text" as const, required: false },
  ],
};
const versions: SurveyResultsVersion[] = [{ id: "v1", version: 1, definition: before }, { id: "v2", version: 2, definition: now }];

const statuses = (questionKey: string, versionId: string, mode: SurveyAnswerMode, counts: Partial<Record<SurveyStatusCount["status"], number>>): SurveyStatusCount[] =>
  Object.entries(counts).map(([status, count]) => ({ versionId, questionKey, mode, status: status as SurveyStatusCount["status"], count }));
const values = (questionKey: string, versionId: string, mode: SurveyAnswerMode, counts: Array<[string | number | boolean, number]>): SurveyValueCount[] =>
  counts.map(([value, count]) => ({ versionId, questionKey, mode, value, count }));
const results = (statusCounts: SurveyStatusCount[], valueCounts: SurveyValueCount[] = [], currentVersionId: string | null = "v2") => surveyQuestionResults({ versions, currentVersionId, statusCounts, valueCounts });
const resultOf = (key: string, statusCounts: SurveyStatusCount[], valueCounts: SurveyValueCount[] = []) => results(statusCounts, valueCounts).find((question) => question.key === key)!;

describe("the questions a survey's results list", () => {
  it("are the current version's, in its order, then the ones only an earlier version asked", () => {
    const listed = results([]);
    expect(listed.map((question) => question.key)).toEqual([...now.questions.map((question) => question.key), "weather"]);
    expect(listed.filter((question) => !question.current).map((question) => question.key)).toEqual(["weather"]);
    // Nothing was answered: every count is zero, and nothing is computed.
    expect(listed.every((question) => question.answered === 0 && question.unclear === 0 && question.declined === 0 && question.otherType === 0 && question.small)).toBe(true);
  });

  it("are shown as the newest version that asks them has them", () => {
    const listed = results([]);
    expect(listed.find((question) => question.key === "service")).toMatchObject({ type: "rating", ask: "How would you rate the service, from 1 to 5?" });
    expect(listed.find((question) => question.key === "weather")).toMatchObject({ type: "text", label: "Weather", ask: "How was the weather?" });
  });

  it("take the newest version as the current one when none is named, and are none without a version", () => {
    expect(results([], [], null).map((question) => question.key)).toEqual(results([]).map((question) => question.key));
    expect(results([], [], "gone").filter((question) => question.current)).toHaveLength(now.questions.length);
    expect(surveyQuestionResults({ versions: [], statusCounts: [], valueCounts: [] })).toEqual([]);
  });
});

describe("what became of a question", () => {
  it("is counted over every version and both ways of answering", () => {
    const result = resultOf("recommend", [
      ...statuses("recommend", "v1", "spoken", { answered: 20, unclear: 2, declined: 1 }),
      ...statuses("recommend", "v2", "spoken", { answered: 10, unclear: 1 }),
      ...statuses("recommend", "v2", "typed", { answered: 5, declined: 3 }),
      ...statuses("service", "v2", "spoken", { answered: 99 }),
    ]);
    expect(result).toMatchObject({ answered: 35, unclear: 3, declined: 4, otherType: 0, small: false });
  });

  it("leaves out the answers given while the question had another type, and says how many", () => {
    const result = resultOf(
      "service",
      [...statuses("service", "v1", "spoken", { answered: 12, declined: 2 }), ...statuses("service", "v2", "spoken", { answered: 32 }), ...statuses("service", "v2", "typed", { answered: 8, unclear: 1 })],
      // The 0 to 10 scores of the first version would be ratings of 1 to 5 if they were mixed in.
      [...values("service", "v1", "spoken", [[5, 6], [10, 6]]), ...values("service", "v2", "spoken", [[5, 20], [4, 10], [1, 2]]), ...values("service", "v2", "typed", [[3, 8]])],
    );
    expect(result).toMatchObject({ answered: 40, unclear: 1, declined: 0, otherType: 14 });
    expect(result.figures).toMatchObject({ kind: "rating", distribution: [2, 0, 8, 10, 20] });
  });

  it("is small below 30 answers", () => {
    expect(resultOf("recommend", statuses("recommend", "v2", "spoken", { answered: 29, unclear: 40 })).small).toBe(true);
    expect(resultOf("recommend", statuses("recommend", "v2", "spoken", { answered: 30 })).small).toBe(false);
  });
});

describe("a 0 to 10 score's figures", () => {
  const counted = [
    ...values("recommend", "v1", "spoken", [[10, 20], [9, 5], [3, 5]]),
    ...values("recommend", "v2", "spoken", [[10, 10], [7, 5], [0, 5]]),
    ...values("recommend", "v2", "typed", [[8, 4], [2, 6]]),
  ];

  it("are how many gave each number and the recommend score", () => {
    const { figures } = resultOf("recommend", statuses("recommend", "v2", "spoken", { answered: 60 }), counted);
    expect(figures).toMatchObject({ kind: "nps", distribution: [5, 0, 6, 5, 0, 0, 0, 5, 4, 5, 30] });
    // 35 promote and 16 detract, of 60: 32 points.
    expect(figures).toMatchObject({ score: { ...npsSummary({ promoters: 35, passives: 9, detractors: 16 }), score: 32 } });
  });

  it("come apart for spoken and typed answers, each with a score only when it isn't a small group", () => {
    const { figures } = resultOf("recommend", statuses("recommend", "v2", "spoken", { answered: 60 }), counted);
    expect(figures).toMatchObject({
      byMode: {
        spoken: npsSummary({ promoters: 35, passives: 5, detractors: 10 }),
        typed: { promoters: 0, passives: 4, detractors: 6, responses: 10, score: null, marginOfError: null },
      },
    });
    // Only spoken answers: nothing to tell apart.
    expect(resultOf("recommend", [], values("recommend", "v2", "spoken", [[10, 40]])).figures).toMatchObject({ byMode: {} });
  });

  it("have no score for a small group, only its counts", () => {
    const { figures } = resultOf("recommend", [], values("recommend", "v2", "spoken", [[10, 20], [0, 9]]));
    expect(figures).toMatchObject({ distribution: [9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20], score: { promoters: 20, passives: 0, detractors: 9, responses: 29, score: null, marginOfError: null } });
  });
});

describe("a rating's figures", () => {
  it("are how many gave each number and the average, apart for spoken and typed answers", () => {
    const { figures } = resultOf("service", [], [...values("service", "v2", "spoken", [[5, 20], [4, 10], [1, 2]]), ...values("service", "v2", "typed", [[3, 8]])]);
    expect(figures).toEqual({
      kind: "rating",
      distribution: [2, 0, 8, 10, 20],
      average: meanSummary({ count: 40, sum: 166, sumOfSquares: 25 * 20 + 16 * 10 + 2 + 9 * 8 }),
      byMode: {
        spoken: meanSummary({ count: 32, sum: 142, sumOfSquares: 25 * 20 + 16 * 10 + 2 }),
        typed: { responses: 8, mean: null, marginOfError: null },
      },
    });
    expect(figures).toMatchObject({ average: { mean: 4.15 } });
  });

  it("have no average for a small group", () => {
    expect(resultOf("service", [], values("service", "v2", "spoken", [[5, 29]])).figures).toMatchObject({ distribution: [0, 0, 0, 0, 29], average: { responses: 29, mean: null, marginOfError: null }, byMode: {} });
  });
});

describe("a number's figures", () => {
  it("are the average and the lowest, the middle and the highest answer", () => {
    const { figures } = resultOf("party", [], [...values("party", "v1", "spoken", [[2, 20], [30, 1]]), ...values("party", "v2", "typed", [[4, 10], [1, 5]])]);
    expect(figures).toEqual({ kind: "number", average: meanSummary({ count: 36, sum: 115, sumOfSquares: 80 + 900 + 160 + 5 }), lowest: 1, middle: 2, highest: 30 });
  });

  it("are nothing but the count for a small group", () => {
    expect(resultOf("party", [], values("party", "v2", "spoken", [[2, 29]])).figures).toEqual({ kind: "number", average: { responses: 29, mean: null, marginOfError: null }, lowest: null, middle: null, highest: null });
    expect(resultOf("party", []).figures).toEqual({ kind: "number", average: { responses: 0, mean: null, marginOfError: null }, lowest: null, middle: null, highest: null });
  });
});

describe("a yes or no question's figures", () => {
  it("are how many said each, and the share of yes", () => {
    expect(resultOf("first_visit", [], [...values("first_visit", "v1", "spoken", [[true, 10], [false, 20]]), ...values("first_visit", "v2", "typed", [[true, 2], [false, 8]])]).figures).toEqual({ kind: "yes_no", yes: 12, no: 28, yesShare: 30 });
    expect(resultOf("first_visit", [], values("first_visit", "v2", "spoken", [[true, 20], [false, 9]])).figures).toEqual({ kind: "yes_no", yes: 20, no: 9, yesShare: null });
  });
});

describe("a choice question's figures", () => {
  it("list the choices the newest version offers, in its order, then the ones only earlier answers picked", () => {
    const { figures } = resultOf(
      "order",
      [...statuses("order", "v1", "spoken", { answered: 10 }), ...statuses("order", "v2", "spoken", { answered: 30 })],
      [...values("order", "v1", "spoken", [["eat_in", 3], ["take_away", 4], ["drive_through", 3]]), ...values("order", "v2", "spoken", [["take_away", 16], ["delivery", 14]])],
    );
    expect(figures).toEqual({
      kind: "choices",
      several: false,
      choices: [
        { key: "eat_in", label: "Eat in", count: 3, share: 8, offered: true },
        // Under the name it has now, whatever it was called when it was picked.
        { key: "take_away", label: "Take away", count: 20, share: 50, offered: true },
        { key: "delivery", label: "Delivery", count: 14, share: 35, offered: true },
        { key: "drive_through", label: "Drive-through", count: 3, share: 8, offered: false },
      ],
    });
  });

  it("show a choice no version names under its key, and one nobody picked with a zero", () => {
    const { figures } = resultOf("order", statuses("order", "v2", "typed", { answered: 2 }), values("order", "v2", "typed", [["curbside", 2]]));
    expect(figures).toMatchObject({ choices: [{ key: "eat_in", count: 0, share: null }, { key: "take_away", count: 0 }, { key: "delivery", count: 0 }, { key: "curbside", label: "curbside", count: 2, share: null, offered: false }] });
  });

  it("give each choice's share of the people who answered when several can be picked", () => {
    const { figures } = resultOf("liked", statuses("liked", "v2", "spoken", { answered: 40 }), values("liked", "v2", "spoken", [["coffee", 30], ["food", 20], ["staff", 10]]));
    // 60 picks by 40 people.
    expect(figures).toEqual({
      kind: "choices",
      several: true,
      choices: [
        { key: "coffee", label: "Coffee", count: 30, share: 75, offered: true },
        { key: "food", label: "Food", count: 20, share: 50, offered: true },
        { key: "staff", label: "Staff", count: 10, share: 25, offered: true },
      ],
    });
  });
});

describe("a date's and an open question's figures", () => {
  it("count a date's answers by month, in order", () => {
    expect(resultOf("next_visit", [], [...values("next_visit", "v2", "spoken", [["2027-01-02", 1], ["2026-12-04", 3]]), ...values("next_visit", "v1", "typed", [["2026-12-20", 2], ["soon", 9]])]).figures).toEqual({ kind: "date", months: [{ month: "2026-12", count: 5 }, { month: "2027-01", count: 1 }] });
  });

  it("count an open question's answers and leave their words to be read", () => {
    const result = resultOf("weather", statuses("weather", "v1", "spoken", { answered: 4, declined: 1 }));
    expect(result).toMatchObject({ current: false, answered: 4, declined: 1, figures: { kind: "text" } });
  });
});

describe("how far the responses got", () => {
  it("is how many took part and how many of those finished", () => {
    expect(surveyResponseFigures({ completed: 40, partial: 10, declined: 50, started: 3 })).toEqual({ completed: 40, partial: 10, declined: 50, started: 3, total: 103, tookPart: 50, tookPartShare: 50, completedShare: 80 });
  });

  it("has no share for a small group, and none without responses", () => {
    expect(surveyResponseFigures({ completed: 5, partial: 1, declined: 2, started: 0 })).toMatchObject({ total: 8, tookPart: 6, tookPartShare: null, completedShare: null });
    // 31 are over, so the share that took part is given; 29 took part, too few to say how many of them finished.
    expect(surveyResponseFigures({ completed: 20, partial: 9, declined: 2, started: 0 })).toMatchObject({ tookPartShare: 94, completedShare: null });
    expect(surveyResponseFigures({ completed: 0, partial: 0, declined: 0, started: 0 })).toEqual({ completed: 0, partial: 0, declined: 0, started: 0, total: 0, tookPart: 0, tookPartShare: null, completedShare: null });
  });
});

describe("how a channel's answers are given", () => {
  it("is typed in a website chat and spoken on either kind of call", () => {
    expect(surveyResponseChannels.map(surveyAnswerModeOf)).toEqual(["spoken", "spoken", "typed"]);
  });
});

describe("the responses over time", () => {
  const days = [
    { day: "2026-11-03", spoken: 2, typed: 1 },
    { day: "2026-11-05", spoken: 0, typed: 4 },
  ];

  it("has a point for every day in view, with zeros where nothing came in", () => {
    expect(surveyTrend(days, { from: "2026-11-02", to: "2026-11-06" })).toEqual({
      step: "day",
      points: [
        { start: "2026-11-02", spoken: 0, typed: 0 },
        { start: "2026-11-03", spoken: 2, typed: 1 },
        { start: "2026-11-04", spoken: 0, typed: 0 },
        { start: "2026-11-05", spoken: 0, typed: 4 },
        { start: "2026-11-06", spoken: 0, typed: 0 },
      ],
    });
  });

  it("leaves out a day outside the days in view", () => {
    expect(surveyTrend(days, { from: "2026-11-04", to: "2026-11-05" }).points).toEqual([
      { start: "2026-11-04", spoken: 0, typed: 0 },
      { start: "2026-11-05", spoken: 0, typed: 4 },
    ]);
  });

  it("is one point for a single day, and for an end before the start", () => {
    expect(surveyTrend(days, { from: "2026-11-03", to: "2026-11-03" }).points).toEqual([{ start: "2026-11-03", spoken: 2, typed: 1 }]);
    expect(surveyTrend(days, { from: "2026-11-03", to: "2026-11-01" }).points).toEqual([{ start: "2026-11-03", spoken: 2, typed: 1 }]);
  });

  it("draws up to 92 days day by day, and a longer stretch week by week from each Sunday", () => {
    expect(surveyTrend([], { from: "2026-08-01", to: "2026-10-31" })).toMatchObject({ step: "day", points: { length: 92 } });
    // The first of November 2026 is a Sunday.
    const weeks = surveyTrend([{ day: "2026-08-01", spoken: 1, typed: 0 }, { day: "2026-11-01", spoken: 0, typed: 2 }, { day: "2026-11-07", spoken: 3, typed: 0 }, { day: "2026-11-08", spoken: 5, typed: 0 }], { from: "2026-08-01", to: "2026-11-08" });
    expect(weeks.step).toBe("week");
    // The first of August was a Saturday, so its week started on the Sunday before, outside the days in view.
    expect(weeks.points[0]).toEqual({ start: "2026-07-26", spoken: 1, typed: 0 });
    expect(weeks.points.slice(-2)).toEqual([{ start: "2026-11-01", spoken: 3, typed: 2 }, { start: "2026-11-08", spoken: 5, typed: 0 }]);
    expect(weeks.points).toHaveLength(16);
  });

  it("draws more than 104 weeks month by month", () => {
    expect(surveyTrend([], { from: "2024-11-10", to: "2026-11-07" }).step).toBe("week");
    const months = surveyTrend([{ day: "2024-11-09", spoken: 1, typed: 0 }, { day: "2024-11-30", spoken: 1, typed: 1 }, { day: "2026-02-28", spoken: 0, typed: 7 }], { from: "2024-11-09", to: "2026-11-07" });
    expect(months.step).toBe("month");
    expect(months.points).toHaveLength(25);
    expect(months.points[0]).toEqual({ start: "2024-11-01", spoken: 2, typed: 1 });
    expect(months.points.find((point) => point.start === "2026-02-01")).toEqual({ start: "2026-02-01", spoken: 0, typed: 7 });
    expect(months.points.at(-1)).toEqual({ start: "2026-11-01", spoken: 0, typed: 0 });
  });

  it("crosses a leap day and a year's end", () => {
    expect(surveyTrend([], { from: "2027-12-30", to: "2028-01-02" }).points.map((point) => point.start)).toEqual(["2027-12-30", "2027-12-31", "2028-01-01", "2028-01-02"]);
    expect(surveyTrend([], { from: "2028-02-28", to: "2028-03-01" }).points.map((point) => point.start)).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
  });

  it("is empty for a day that isn't one", () => {
    expect(surveyTrend(days, { from: "soon", to: "2026-11-05" })).toEqual({ step: "day", points: [] });
    expect(surveyTrend([{ day: "", spoken: 1, typed: 1 }], { from: "2026-11-05", to: "2026-11-05" }).points).toEqual([{ start: "2026-11-05", spoken: 0, typed: 0 }]);
  });
});
