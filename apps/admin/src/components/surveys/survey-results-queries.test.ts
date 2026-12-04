import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchSurveyResponse, fetchSurveyResponses, fetchSurveyResults, shiftSurveyDay, surveyCountedQueryKeys, surveyFiguresQueryKey, surveyPeriodRange, surveyResponseQueryKey, surveyResponsesQueryKey, surveyResultsPath, surveyResultsQuery, surveyResultsQueryKey, surveyViewIsNarrowed, SURVEY_RESULTS_EVERYTHING, type SurveyResultsPeriod, type SurveyResultsView } from "./survey-results-queries";
import { surveysQueryKey } from "./survey-queries";

afterEach(() => {
  vi.unstubAllGlobals();
});

const view = (values: Partial<SurveyResultsView> = {}): SurveyResultsView => ({ ...SURVEY_RESULTS_EVERYTHING, ...values });
const range = (period: SurveyResultsPeriod, today: string | undefined) => surveyPeriodRange({ period, custom: null }, today);

describe("a day counted from another", () => {
  it("crosses months, years and a leap day", () => {
    expect(shiftSurveyDay("2026-11-30", 1)).toBe("2026-12-01");
    expect(shiftSurveyDay("2026-01-01", -1)).toBe("2025-12-31");
    expect(shiftSurveyDay("2028-03-01", -1)).toBe("2028-02-29");
    expect(shiftSurveyDay("2026-11-30", 0)).toBe("2026-11-30");
  });

  it("is a day later on the days a clock is moved, too", () => {
    // Days are counted without a time zone, so none is an hour short or long.
    expect(shiftSurveyDay("2025-03-08", 1)).toBe("2025-03-09");
    expect(shiftSurveyDay("2025-03-09", 1)).toBe("2025-03-10");
    expect(shiftSurveyDay("2025-11-02", 1)).toBe("2025-11-03");
  });
});

describe("the days a period covers", () => {
  it("are none for all time", () => {
    expect(range("all", "2026-11-30")).toBeNull();
  });

  it("count back from today at the business, today included", () => {
    expect(range("today", "2026-11-30")).toEqual({ from: "2026-11-30", to: "2026-11-30" });
    expect(range("last7", "2026-11-30")).toEqual({ from: "2026-11-24", to: "2026-11-30" });
    expect(range("last30", "2026-11-30")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(range("last90", "2026-11-30")).toEqual({ from: "2026-09-02", to: "2026-11-30" });
  });

  it("run from the first of the month or the year to today", () => {
    expect(range("thisMonth", "2026-11-18")).toEqual({ from: "2026-11-01", to: "2026-11-18" });
    expect(range("thisMonth", "2026-11-01")).toEqual({ from: "2026-11-01", to: "2026-11-01" });
    expect(range("thisYear", "2026-11-18")).toEqual({ from: "2026-01-01", to: "2026-11-18" });
  });

  it("are the whole month before for last month, across a year and in a leap year", () => {
    expect(range("lastMonth", "2026-11-18")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(range("lastMonth", "2026-01-05")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(range("lastMonth", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });

  it("are the two days picked for a custom period, whatever today is", () => {
    const custom = { from: "2026-10-05", to: "2026-10-09" };
    expect(surveyPeriodRange({ period: "custom", custom }, "2026-11-30")).toEqual(custom);
    expect(surveyPeriodRange({ period: "custom", custom }, undefined)).toEqual(custom);
    expect(surveyPeriodRange({ period: "custom", custom: null }, "2026-11-30")).toBeNull();
  });

  it("are none until the server has said which day today is", () => {
    expect(range("last7", undefined)).toBeNull();
    expect(range("thisMonth", "")).toBeNull();
    expect(range("last30", "30/11/2026")).toBeNull();
  });
});

describe("the query a view asks the routes with", () => {
  it("is empty for every response", () => {
    expect(surveyResultsQuery(SURVEY_RESULTS_EVERYTHING, "2026-11-30").toString()).toBe("");
  });

  it("names the period's days and each choice", () => {
    const query = surveyResultsQuery(view({ period: "last7", channel: "web_chat", receptionistId: "r-1", signId: "none", language: "fr", cohortId: "c-1", includeTests: true }), "2026-11-30");
    expect(Object.fromEntries(query)).toEqual({ from: "2026-11-24", to: "2026-11-30", channel: "web_chat", receptionist: "r-1", sign: "none", language: "fr", cohort: "c-1", tests: "1" });
  });

  it("asks for the team's tests and for repeats apart, each only when it counts them", () => {
    expect(surveyResultsQuery(view({ includeRepeats: true }), "2026-11-30").toString()).toBe("repeats=1");
    expect(surveyResultsQuery(view({ includeTests: true }), "2026-11-30").toString()).toBe("tests=1");
    expect(Object.fromEntries(surveyResultsQuery(view({ includeTests: true, includeRepeats: true }), "2026-11-30"))).toEqual({ tests: "1", repeats: "1" });
  });

  it("names no days for a period that can't be worked out yet", () => {
    expect(surveyResultsQuery(view({ period: "last7", channel: "voice" }), undefined).toString()).toBe("channel=voice");
  });
});

describe("whether a view leaves responses out", () => {
  it("is no for everything, with or without the team's tests and the repeats", () => {
    expect(surveyViewIsNarrowed(SURVEY_RESULTS_EVERYTHING)).toBe(false);
    expect(surveyViewIsNarrowed(view({ includeTests: true }))).toBe(false);
    expect(surveyViewIsNarrowed(view({ includeRepeats: true }))).toBe(false);
    expect(surveyViewIsNarrowed(view({ includeTests: true, includeRepeats: true }))).toBe(false);
  });

  it("is yes for a period or any choice", () => {
    expect(surveyViewIsNarrowed(view({ period: "today" }))).toBe(true);
    expect(surveyViewIsNarrowed(view({ period: "custom", custom: { from: "2026-11-01", to: "2026-11-02" } }))).toBe(true);
    expect(surveyViewIsNarrowed(view({ channel: "voice" }))).toBe(true);
    expect(surveyViewIsNarrowed(view({ receptionistId: "r-1" }))).toBe(true);
    expect(surveyViewIsNarrowed(view({ signId: "none" }))).toBe(true);
    expect(surveyViewIsNarrowed(view({ language: "en" }))).toBe(true);
    expect(surveyViewIsNarrowed(view({ cohortId: "c-1" }))).toBe(true);
  });
});

describe("the keys results are kept under", () => {
  it("sit under the business's surveys, so a change to a survey refreshes its results", () => {
    const query = new URLSearchParams({ channel: "voice" });
    const all = surveyResultsQueryKey("business", "survey-1");
    expect(all.slice(0, surveysQueryKey("business").length)).toEqual([...surveysQueryKey("business")]);
    expect(surveyFiguresQueryKey("business", "survey-1", query).slice(0, all.length)).toEqual([...all]);
    expect(surveyResponsesQueryKey("business", "survey-1", query).slice(0, all.length)).toEqual([...all]);
  });

  it("differ by the view, and between the figures and the list", () => {
    const one = new URLSearchParams({ channel: "voice" });
    const other = new URLSearchParams({ channel: "web_chat" });
    expect(surveyFiguresQueryKey("business", "survey-1", one)).not.toEqual(surveyFiguresQueryKey("business", "survey-1", other));
    expect(surveyFiguresQueryKey("business", "survey-1", one)).not.toEqual(surveyResponsesQueryKey("business", "survey-1", one));
    expect(surveyFiguresQueryKey("business", "survey-1", one)).toEqual(surveyFiguresQueryKey("business", "survey-1", new URLSearchParams({ channel: "voice" })));
  });

  it("name what was counted, in every view: the figures, the lists of responses and a response read by its id, and nothing else of the survey's", () => {
    const [figures, responses, response] = surveyCountedQueryKeys("business", "survey-1");
    for (const query of [new URLSearchParams(), new URLSearchParams({ channel: "voice", cohort: "c-1" })]) {
      expect(surveyFiguresQueryKey("business", "survey-1", query).slice(0, figures.length)).toEqual([...figures]);
      expect(surveyResponsesQueryKey("business", "survey-1", query).slice(0, responses.length)).toEqual([...responses]);
    }
    // A response read by its id names its cohorts as the lists do, and is kept apart from them.
    const one = surveyResponseQueryKey("business", "survey-1", "response-1");
    expect(one.slice(0, response.length)).toEqual([...response]);
    expect(one.slice(0, responses.length)).not.toEqual([...responses]);
    expect(one).not.toEqual(surveyResponseQueryKey("business", "survey-1", "response-2"));
    // Longer than the survey's own key, so reading the counts again reads nothing else kept under it.
    const all = surveyResultsQueryKey("business", "survey-1");
    expect(figures.length).toBeGreaterThan(all.length);
    expect(responses.length).toBeGreaterThan(all.length);
    expect(response.length).toBeGreaterThan(all.length);
    expect(figures).not.toEqual(responses);
    expect(surveyCountedQueryKeys("business", "survey-2")[0]).not.toEqual(figures);
  });
});

describe("reading results", () => {
  function answerWith(body: unknown) {
    const fetchMock = vi.fn(async (_url: string) => Response.json(body));
    vi.stubGlobal("fetch", fetchMock);
    return () => new URL(fetchMock.mock.calls.at(-1)![0], "https://admin.example.invalid");
  }

  it("asks for the survey's results with the view and the business", async () => {
    const asked = answerWith({ results: { today: "2026-11-30" } });
    const results = await fetchSurveyResults("business", "survey/1", new URLSearchParams({ channel: "voice" }));
    expect(results).toEqual({ today: "2026-11-30" });
    expect(asked().pathname).toBe("/api/surveys/survey%2F1/results");
    expect(Object.fromEntries(asked().searchParams)).toEqual({ channel: "voice", businessId: "business" });
  });

  it("asks for a page of responses from a cursor, without changing the view it was given", async () => {
    const asked = answerWith({ responses: [], versions: [], nextCursor: null });
    const query = new URLSearchParams({ from: "2026-11-01", to: "2026-11-30" });
    await fetchSurveyResponses("business", "survey-1", query, { cursor: "next", limit: 200 });
    expect(asked().pathname).toBe("/api/surveys/survey-1/responses");
    expect(Object.fromEntries(asked().searchParams)).toEqual({ from: "2026-11-01", to: "2026-11-30", cursor: "next", limit: "200", businessId: "business" });
    expect(query.toString()).toBe("from=2026-11-01&to=2026-11-30");

    await fetchSurveyResponses("business", "survey-1", query);
    expect(Object.fromEntries(asked().searchParams)).toEqual({ from: "2026-11-01", to: "2026-11-30", businessId: "business" });
  });

  it("asks for one response by its id and no view, and gives it with the version it answered", async () => {
    const asked = answerWith({ responses: [{ id: "response-1", versionId: "version-2" }], versions: [{ id: "version-1", version: 1 }, { id: "version-2", version: 2 }], nextCursor: null });
    expect(await fetchSurveyResponse("business", "survey/1", "response-1")).toEqual({ response: { id: "response-1", versionId: "version-2" }, version: { id: "version-2", version: 2 } });
    expect(asked().pathname).toBe("/api/surveys/survey%2F1/responses");
    expect(Object.fromEntries(asked().searchParams)).toEqual({ response: "response-1", businessId: "business" });
  });

  it("gives nothing for a response the survey doesn't have, which the route answers with an empty page", async () => {
    answerWith({ responses: [], versions: [], nextCursor: null });
    expect(await fetchSurveyResponse("business", "survey-1", "response-1")).toBeNull();
  });
});

describe("the results page's address", () => {
  it("is under the survey, and can name a cohort and a response for the page to open at", () => {
    expect(surveyResultsPath("00000000-0000-4000-8000-0000000000b1")).toBe("/agent/surveys/00000000-0000-4000-8000-0000000000b1/results");
    expect(surveyResultsPath("00000000-0000-4000-8000-0000000000b1", { cohortId: "00000000-0000-4000-8000-0000000000c1", responseId: "00000000-0000-4000-8000-0000000000a1" }))
      .toBe("/agent/surveys/00000000-0000-4000-8000-0000000000b1/results?cohort=00000000-0000-4000-8000-0000000000c1&response=00000000-0000-4000-8000-0000000000a1");
  });
});
