import { describe, expect, it } from "vitest";

import { SURVEY_COHORT_ALERT_KIND, readSurveyCohortAlertKey, readSurveyResultsLink, surveyCohortAlertKey, surveyResultsPath } from "./links";

const surveyId = "11111111-1111-4111-8111-111111111111";
const cohortId = "22222222-2222-4222-8222-222222222222";
const responseId = "33333333-3333-4333-8333-333333333333";

describe("a link to a survey's results", () => {
  it("is the page by itself, or with the cohort and the response it opens at", () => {
    expect(surveyResultsPath(surveyId)).toBe(`/agent/surveys/${surveyId}/results`);
    expect(surveyResultsPath(surveyId, { cohortId })).toBe(`/agent/surveys/${surveyId}/results?cohort=${cohortId}`);
    expect(surveyResultsPath(surveyId, { responseId })).toBe(`/agent/surveys/${surveyId}/results?response=${responseId}`);
    expect(surveyResultsPath(surveyId, { cohortId, responseId })).toBe(`/agent/surveys/${surveyId}/results?cohort=${cohortId}&response=${responseId}`);
  });

  it("is read back from the page's address", () => {
    const address = new URL(surveyResultsPath(surveyId, { cohortId, responseId }), "https://app.example.test");
    expect(readSurveyResultsLink(address.searchParams)).toEqual({ cohortId, responseId });
    expect(readSurveyResultsLink(new URLSearchParams(`response=%20${responseId.toUpperCase()}%20`))).toEqual({ responseId });
    expect(readSurveyResultsLink(new URLSearchParams())).toEqual({});
  });

  it("reads anything but an id as not asked", () => {
    expect(readSurveyResultsLink(new URLSearchParams("cohort=detractors&response=1"))).toEqual({});
    expect(readSurveyResultsLink(new URLSearchParams(`cohort=${cohortId}'--&response=`))).toEqual({});
  });
});

describe("the key of the alert for a response that joins a cohort", () => {
  it("starts with the alert's kind and names the survey, the cohort and the response", () => {
    expect(surveyCohortAlertKey({ surveyId, cohortId, responseId })).toBe(`${SURVEY_COHORT_ALERT_KIND}:${surveyId}:${cohortId}:${responseId}`);
    expect(SURVEY_COHORT_ALERT_KIND).toBe("surveyCohort");
  });

  it("differs for another response and for another cohort", () => {
    const key = surveyCohortAlertKey({ surveyId, cohortId, responseId });
    expect(surveyCohortAlertKey({ surveyId, cohortId, responseId: cohortId })).not.toBe(key);
    expect(surveyCohortAlertKey({ surveyId, cohortId: responseId, responseId })).not.toBe(key);
  });

  it("is read back, and fits the 255 characters an alert's key may have", () => {
    const key = surveyCohortAlertKey({ surveyId, cohortId, responseId });
    expect(readSurveyCohortAlertKey(key)).toEqual({ surveyId, cohortId, responseId });
    expect(key.length).toBeLessThanOrEqual(255);
  });

  it("reads the key of another alert, or a damaged one, as nothing", () => {
    for (const key of [undefined, null, "", "voice:1", `widgetChat:${surveyId}:${cohortId}:${responseId}`, `surveyCohort:${cohortId}:${responseId}`, `surveyCohort:${surveyId}:${cohortId}:${responseId}:more`, `surveyCohort:${surveyId}:${cohortId}:../../settings`]) {
      expect(readSurveyCohortAlertKey(key)).toBeUndefined();
    }
  });
});
