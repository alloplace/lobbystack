import { describe, expect, it } from "vitest";

import { SURVEY_SMALL_GROUP, meanSummary, npsChange, npsCounts, npsGroup, npsSummary, surveyGroupIsSmall, surveyShare } from "./stats";

describe("the recommend score", () => {
  it("sorts 0 to 10 into detractors, passives and promoters", () => {
    expect([0, 6, 7, 8, 9, 10].map(npsGroup)).toEqual(["detractor", "detractor", "passive", "passive", "promoter", "promoter"]);
    expect(npsCounts([10, 9, 9, 8, 7, 6, 0])).toEqual({ promoters: 3, passives: 2, detractors: 2 });
    expect(npsCounts([])).toEqual({ promoters: 0, passives: 0, detractors: 0 });
  });

  it("is promoters minus detractors as a share of everyone, with how far off it could be", () => {
    // 50 of 100 promote and 20 detract: 30 points; each response scores 1, 0 or -1, with variance 0.7 - 0.09.
    expect(npsSummary({ promoters: 50, passives: 30, detractors: 20 })).toEqual({ promoters: 50, passives: 30, detractors: 20, responses: 100, score: 30, marginOfError: 15.3 });
    expect(npsSummary({ promoters: 40, passives: 0, detractors: 0 })).toMatchObject({ score: 100, marginOfError: 0 });
    expect(npsSummary({ promoters: 0, passives: 0, detractors: 12 })).toMatchObject({ score: -100, marginOfError: 0 });
    expect(npsSummary({ promoters: 1, passives: 1, detractors: 1 })).toMatchObject({ responses: 3, score: 0 });
  });

  it("has no score without responses", () => {
    expect(npsSummary({ promoters: 0, passives: 0, detractors: 0 })).toEqual({ promoters: 0, passives: 0, detractors: 0, responses: 0, score: null, marginOfError: null });
  });

  it("calls a difference a change only when chance alone rarely makes one that big", () => {
    const before = { promoters: 50, passives: 30, detractors: 20 };
    // Up 4 points on 100 responses each: well inside what two samples differ by.
    expect(npsChange(before, { promoters: 52, passives: 30, detractors: 18 })).toBe("within_chance");
    // Up 40 points.
    expect(npsChange(before, { promoters: 75, passives: 20, detractors: 5 })).toBe("changed");
    expect(npsChange(before, before)).toBe("within_chance");
    // The same shares on 20 times the responses: now 4 points is a real move.
    expect(npsChange({ promoters: 1000, passives: 600, detractors: 400 }, { promoters: 1080, passives: 560, detractors: 360 })).toBe("changed");
  });

  it("compares nothing when either side is a small group", () => {
    expect(npsChange({ promoters: 20, passives: 5, detractors: 4 }, { promoters: 0, passives: 0, detractors: 100 })).toBe("too_few");
    expect(npsChange({ promoters: 100, passives: 0, detractors: 0 }, { promoters: 0, passives: 0, detractors: 0 })).toBe("too_few");
  });
});

describe("averages and shares", () => {
  it("averages answers from their count, sum and sum of squares", () => {
    // 4, 4, 5, 3, 4: the mean is 4 and the sample deviation is the root of 0.5.
    const summary = meanSummary({ count: 5, sum: 20, sumOfSquares: 82 });
    expect(summary.responses).toBe(5);
    expect(summary.mean).toBe(4);
    expect(summary.marginOfError).toBeCloseTo(1.96 * Math.sqrt(0.5 / 5), 10);
  });

  it("gives no margin for one answer, no average for none, and never a negative spread", () => {
    expect(meanSummary({ count: 1, sum: 3, sumOfSquares: 9 })).toEqual({ responses: 1, mean: 3, marginOfError: null });
    expect(meanSummary({ count: 0, sum: 0, sumOfSquares: 0 })).toEqual({ responses: 0, mean: null, marginOfError: null });
    expect(meanSummary({ count: 3, sum: 0.3, sumOfSquares: 0.03 }).marginOfError).toBeCloseTo(0, 6);
    expect(meanSummary({ count: 4, sum: 20, sumOfSquares: 99.99999 }).marginOfError).toBe(0);
  });

  it("computes nothing from a group under thirty", () => {
    expect(SURVEY_SMALL_GROUP).toBe(30);
    expect(surveyGroupIsSmall(29)).toBe(true);
    expect(surveyGroupIsSmall(30)).toBe(false);
    expect(surveyShare(10, 29)).toBeNull();
    expect(surveyShare(10, 30)).toBe(33);
    expect(surveyShare(0, 0)).toBeNull();
    expect(surveyShare(45, 60)).toBe(75);
  });
});
