import { describe, expect, it } from "vitest";

import { SURVEY_RESPONSES_MAX_PAGE_SIZE, SURVEY_RESULTS_MAX_DAYS } from "@lobbystack/shared";

import { readSurveyResponsesPage, readSurveyResultsFilter } from "./surveyResults";

const filter = (query: string) => readSurveyResultsFilter(new URLSearchParams(query));
const refused = (read: () => unknown) => {
  try {
    read();
  } catch (error) {
    return error;
  }
  return null;
};

describe("a results filter read from a request", () => {
  it("is empty without a query, which is every response but the team's tests", () => {
    expect(filter("")).toEqual({});
    // An empty value is no choice, as a form that sends every field makes it.
    expect(filter("from=&to=&channel=&receptionist=&sign=&language=&cohort=&tests=&repeats=")).toEqual({});
    expect(filter("tests=0")).toEqual({});
    expect(filter("repeats=0")).toEqual({});
    // What the list's own page takes is none of the filter's business.
    expect(filter("cursor=abc&limit=20&businessId=1")).toEqual({});
  });

  it("takes a period, a channel, a receptionist, a sign, a language and the tests", () => {
    expect(filter("from=2026-11-01&to=2026-11-30&channel=web_chat&receptionist=0F9B2C4E-1A2B-4C3D-8E9F-001122334455&sign=0a9b2c4e-1a2b-4c3d-8e9f-001122334455&language=fr&tests=1")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
      channel: "web_chat",
      receptionistId: "0f9b2c4e-1a2b-4c3d-8e9f-001122334455",
      signId: "0a9b2c4e-1a2b-4c3d-8e9f-001122334455",
      language: "fr",
      includeTests: true,
    });
    expect(filter("from=2026-11-01")).toEqual({ from: "2026-11-01" });
    expect(filter("to=2026-11-01")).toEqual({ to: "2026-11-01" });
    expect(filter("from=2026-11-01&to=2026-11-01")).toEqual({ from: "2026-11-01", to: "2026-11-01" });
  });

  it("takes none for the responses without a sign, or without a known language", () => {
    expect(filter("sign=none&language=NONE")).toEqual({ signId: "none", language: "none" });
  });

  it("takes the repeats, with the tests or without", () => {
    expect(filter("repeats=1")).toEqual({ includeRepeats: true });
    expect(filter("tests=1&repeats=1&channel=voice")).toEqual({ channel: "voice", includeTests: true, includeRepeats: true });
    expect(filter("tests=1&repeats=0")).toEqual({ includeTests: true });
  });

  it("takes a cohort, which narrows the view to the responses in it", () => {
    expect(filter("cohort=0C9B2C4E-1A2B-4C3D-8E9F-001122334455&channel=voice")).toEqual({ channel: "voice", cohortId: "0c9b2c4e-1a2b-4c3d-8e9f-001122334455" });
  });

  it("reads a language as calls record it: its primary code, in lower case", () => {
    expect(filter("language=PT-br")).toEqual({ language: "pt" });
    expect(filter("language=%20es%20")).toEqual({ language: "es" });
  });

  it("refuses a period that isn't one", () => {
    for (const query of ["from=yesterday", "to=2026-02-30", "from=2026-11-1", "from=2026-11-02&to=2026-11-01", "from=11/01/2026"]) {
      expect(refused(() => filter(query))).toMatchObject({ status: 400, code: "invalid_period" });
    }
    // Ten years of days are the most a period names.
    expect(filter("from=2016-11-23&to=2026-11-30")).toEqual({ from: "2016-11-23", to: "2026-11-30" });
    expect(refused(() => filter("from=2016-11-22&to=2026-11-30"))).toMatchObject({ status: 400, code: "invalid_period", message: `A period can be up to ${SURVEY_RESULTS_MAX_DAYS} days.` });
  });

  it("refuses what isn't a channel, an id, a language or a yes or no", () => {
    expect(refused(() => filter("channel=sms"))).toMatchObject({ status: 400, code: "invalid_channel" });
    expect(refused(() => filter("receptionist=front-desk"))).toMatchObject({ status: 400, code: "invalid_receptionist" });
    expect(refused(() => filter("receptionist=none"))).toMatchObject({ status: 400, code: "invalid_receptionist" });
    expect(refused(() => filter("sign=door"))).toMatchObject({ status: 400, code: "invalid_sign" });
    expect(refused(() => filter("language=french"))).toMatchObject({ status: 400, code: "invalid_language" });
    expect(refused(() => filter("language=und"))).toMatchObject({ status: 400, code: "invalid_language" });
    expect(refused(() => filter("cohort=detractors"))).toMatchObject({ status: 400, code: "invalid_cohort" });
    // Every response is in no cohort or in some: there is no "none" to choose.
    expect(refused(() => filter("cohort=none"))).toMatchObject({ status: 400, code: "invalid_cohort" });
    expect(refused(() => filter("tests=yes"))).toMatchObject({ status: 400, code: "invalid_tests" });
    expect(refused(() => filter("repeats=true"))).toMatchObject({ status: 400, code: "invalid_repeats", message: "repeats must be 1 or 0." });
  });
});

describe("a page of responses read from a request", () => {
  const page = (query: string) => readSurveyResponsesPage(new URLSearchParams(query));
  const cursor = Buffer.from(JSON.stringify({ t: "2026-11-06T20:00:00.000001Z", i: "0f9b2c4e-1a2b-4c3d-8e9f-001122334455" })).toString("base64url");

  it("is the first page at the usual size without a query", () => {
    expect(page("")).toEqual({});
    expect(page("cursor=&limit=")).toEqual({});
  });

  it("takes a size up to the most a page holds, and the cursor of the page before", () => {
    expect(page(`limit=${SURVEY_RESPONSES_MAX_PAGE_SIZE}&cursor=${cursor}`)).toEqual({ limit: SURVEY_RESPONSES_MAX_PAGE_SIZE, cursor });
    expect(page("limit=1")).toEqual({ limit: 1 });
  });

  it("takes the id of the one response a link names, and refuses anything else", () => {
    expect(page("response=0F9B2C4E-1A2B-4C3D-8E9F-001122334455")).toEqual({ only: "0f9b2c4e-1a2b-4c3d-8e9f-001122334455" });
    expect(page("response=%200f9b2c4e-1a2b-4c3d-8e9f-001122334455&limit=5")).toEqual({ only: "0f9b2c4e-1a2b-4c3d-8e9f-001122334455", limit: 5 });
    expect(page("response=")).toEqual({});
    for (const query of ["response=latest", "response=0f9b2c4e", "response=0f9b2c4e-1a2b-4c3d-8e9f-001122334455%27--"]) {
      expect(refused(() => page(query))).toMatchObject({ status: 400, code: "invalid_response" });
    }
  });

  it("refuses a size or a cursor that isn't one", () => {
    for (const query of ["limit=0", `limit=${SURVEY_RESPONSES_MAX_PAGE_SIZE + 1}`, "limit=ten", "limit=-5", "limit=1.5", "limit=1000"]) {
      expect(refused(() => page(query))).toMatchObject({ status: 400, code: "invalid_limit" });
    }
    expect(refused(() => page("cursor=nonsense"))).toMatchObject({ status: 400, code: "invalid_cursor" });
    // A cursor to the millisecond is another list's.
    const coarse = Buffer.from(JSON.stringify({ t: "2026-11-06T20:00:00.000Z", i: "0f9b2c4e-1a2b-4c3d-8e9f-001122334455" })).toString("base64url");
    expect(refused(() => page(`cursor=${coarse}`))).toMatchObject({ status: 400, code: "invalid_cursor" });
  });
});
