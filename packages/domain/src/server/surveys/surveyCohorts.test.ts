import { describe, expect, it } from "vitest";

import { readSurveyCohortSortJob } from "./surveyCohorts";

describe("the payload of the job that sorts a survey's earlier responses", () => {
  const surveyId = "0b0f6f3e-3c0a-4a53-9f0e-2a1f1d6f7a11";
  const cohortId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
  const responseId = "3f0f8c3e-1f3a-4a9a-8f3e-1f3a4a9a8f3f";
  const chain = `survey-cohort:${cohortId}:sort:2`;
  const after = { at: "2026-11-03T18:05:00.123456Z", id: responseId };

  it("reads a first page, which names the survey and the job's run", () => {
    expect(readSurveyCohortSortJob({ surveyId, chain })).toEqual({ surveyId, chain });
  });

  it("reads a later page: the cohorts at the revisions the job started with, and the last response sorted", () => {
    expect(readSurveyCohortSortJob({ surveyId, chain, revisions: { [cohortId]: 2 }, after, extra: 1 })).toEqual({ surveyId, chain, step: { revisions: { [cohortId]: 2 }, after } });
  });

  it("reads nothing from a payload that is damaged, so a later page never starts the survey over", () => {
    for (const payload of [
      {},
      { surveyId },
      { surveyId: "nonsense", chain },
      { surveyId, chain: "" },
      { surveyId, chain: "x".repeat(121) },
      { surveyId, chain, revisions: { [cohortId]: 2 } },
      { surveyId, chain, after },
      { surveyId, chain, revisions: {}, after },
      { surveyId, chain, revisions: { nonsense: 2 }, after },
      { surveyId, chain, revisions: { [cohortId]: 0 }, after },
      { surveyId, chain, revisions: { [cohortId]: "2" }, after },
      { surveyId, chain, revisions: [2], after },
      { surveyId, chain, revisions: { [cohortId]: 2 }, after: { at: "2026-11-03T18:05:00Z", id: responseId } },
      { surveyId, chain, revisions: { [cohortId]: 2 }, after: { at: after.at, id: "nonsense" } },
      { surveyId, chain, revisions: { [cohortId]: 2 }, after: "2026-11-03" },
    ]) {
      expect(readSurveyCohortSortJob(payload)).toBeUndefined();
    }
  });
});
