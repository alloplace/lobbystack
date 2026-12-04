import { describe, expect, it } from "vitest";

import { SURVEY_BURST_ALERT_KIND, SURVEY_COHORT_ALERT_KIND, readSurveyBurstAlertKey, readSurveyCohortAlertKey, readSurveyResultsLink, surveyBurstAlertKey, surveyCohortAlertKey, surveyResultsPath } from "./links";

const surveyId = "11111111-1111-4111-8111-111111111111";
const cohortId = "22222222-2222-4222-8222-222222222222";
const responseId = "33333333-3333-4333-8333-333333333333";
const signId = "44444444-4444-4444-8444-444444444444";

describe("a link to a survey's results", () => {
  it("is the page by itself, or with the cohort and the response it opens at", () => {
    expect(surveyResultsPath(surveyId)).toBe(`/agent/surveys/${surveyId}/results`);
    expect(surveyResultsPath(surveyId, { cohortId })).toBe(`/agent/surveys/${surveyId}/results?cohort=${cohortId}`);
    expect(surveyResultsPath(surveyId, { responseId })).toBe(`/agent/surveys/${surveyId}/results?response=${responseId}`);
    expect(surveyResultsPath(surveyId, { cohortId, responseId })).toBe(`/agent/surveys/${surveyId}/results?cohort=${cohortId}&response=${responseId}`);
  });

  it("is the page narrowed to the responses one QR sign brought", () => {
    expect(surveyResultsPath(surveyId, { signId })).toBe(`/agent/surveys/${surveyId}/results?sign=${signId}`);
    expect(surveyResultsPath(surveyId, { cohortId, signId, responseId })).toBe(`/agent/surveys/${surveyId}/results?cohort=${cohortId}&sign=${signId}&response=${responseId}`);
  });

  it("is read back from the page's address", () => {
    const address = new URL(surveyResultsPath(surveyId, { cohortId, responseId }), "https://app.example.test");
    expect(readSurveyResultsLink(address.searchParams)).toEqual({ cohortId, responseId });
    expect(readSurveyResultsLink(new URLSearchParams(`response=%20${responseId.toUpperCase()}%20`))).toEqual({ responseId });
    expect(readSurveyResultsLink(new URL(surveyResultsPath(surveyId, { signId }), "https://app.example.test").searchParams)).toEqual({ signId });
    expect(readSurveyResultsLink(new URLSearchParams())).toEqual({});
  });

  it("reads anything but an id as not asked", () => {
    expect(readSurveyResultsLink(new URLSearchParams("cohort=detractors&response=1"))).toEqual({});
    expect(readSurveyResultsLink(new URLSearchParams(`cohort=${cohortId}'--&response=`))).toEqual({});
    // The responses no sign brought are a choice on the page, not one an address asks for.
    expect(readSurveyResultsLink(new URLSearchParams("sign=none"))).toEqual({});
    expect(readSurveyResultsLink(new URLSearchParams("sign=wait1"))).toEqual({});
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

describe("the key of the alert for many responses from one QR sign", () => {
  const day = "2026-11-30";

  it("starts with the alert's kind and names the survey, the sign and the day", () => {
    expect(surveyBurstAlertKey({ surveyId, signId, day })).toBe(`${SURVEY_BURST_ALERT_KIND}:${surveyId}:${signId}:${day}`);
    expect(SURVEY_BURST_ALERT_KIND).toBe("surveyBurst");
  });

  it("is the same for a sign and a survey all day, and differs the day after, for another sign and for another survey", () => {
    const key = surveyBurstAlertKey({ surveyId, signId, day });
    expect(surveyBurstAlertKey({ surveyId, signId, day })).toBe(key);
    expect(surveyBurstAlertKey({ surveyId, signId, day: "2026-12-01" })).not.toBe(key);
    expect(surveyBurstAlertKey({ surveyId, signId: cohortId, day })).not.toBe(key);
    expect(surveyBurstAlertKey({ surveyId: cohortId, signId, day })).not.toBe(key);
  });

  it("is read back, and fits the 255 characters an alert's key may have", () => {
    const key = surveyBurstAlertKey({ surveyId, signId, day });
    expect(readSurveyBurstAlertKey(key)).toEqual({ surveyId, signId, day });
    expect(key.length).toBeLessThanOrEqual(255);
  });

  it("reads the key of another alert, or a damaged one, as nothing", () => {
    for (const key of [undefined, null, "", "voice:1", surveyCohortAlertKey({ surveyId, cohortId, responseId }), `surveyBurst:${surveyId}:${signId}`, `surveyBurst:${surveyId}:${signId}:${day}:more`, `surveyBurst:${surveyId}:${signId}:today`, `surveyBurst:${surveyId}:wait1:${day}`, `surveyBurst:${surveyId}:${signId}:../../settings`]) {
      expect(readSurveyBurstAlertKey(key)).toBeUndefined();
    }
    // Neither alert's key reads as the other's.
    expect(readSurveyCohortAlertKey(surveyBurstAlertKey({ surveyId, signId, day }))).toBeUndefined();
  });
});
