import { describe, expect, it } from "vitest";

import { PublicApiError } from "./errors";
import { readSurveyResponsesApiFilter, readSurveysApiQuery } from "./surveys";

const filter = (query: string) => readSurveyResponsesApiFilter(new URLSearchParams(query));

/** What a reader refuses a query with: the v1 error, or null when it took it. */
function refused(read: () => unknown): { status: number; code: string; message: string; details: unknown } | null {
  try {
    read();
  } catch (error) {
    if (!(error instanceof PublicApiError)) throw error;
    return { status: error.status, code: error.code, message: error.message, details: error.details };
  }
  return null;
}

describe("the query of GET /surveys", () => {
  it("lists the surveys in use unless archived is true", () => {
    expect(readSurveysApiQuery(new URLSearchParams(""))).toEqual({ archived: false });
    expect(readSurveysApiQuery(new URLSearchParams("archived=false"))).toEqual({ archived: false });
    expect(readSurveysApiQuery(new URLSearchParams("archived="))).toEqual({ archived: false });
    expect(readSurveysApiQuery(new URLSearchParams("archived=true"))).toEqual({ archived: true });
  });

  it("refuses anything else for archived", () => {
    expect(refused(() => readSurveysApiQuery(new URLSearchParams("archived=1")))).toEqual({ status: 400, code: "invalid_request", message: "archived must be true or false.", details: [{ path: "archived", message: "Must be true or false." }] });
  });
});

describe("the filters of GET /surveys/{survey_id}/responses", () => {
  it("are none without a query, which leaves out test conversations and repeats", () => {
    expect(filter("")).toEqual({});
    expect(filter("start_date=&end_date=&channel=&receptionist_id=&qr_link_id=&language=&cohort_id=&include_tests=&include_repeats=")).toEqual({});
    expect(filter("include_tests=false&include_repeats=false")).toEqual({});
    // The page is read apart, and the dashboard's own names mean nothing here.
    expect(filter("limit=10&cursor=abc&from=2026-11-01&tests=1&sign=none")).toEqual({});
  });

  it("are the results page's filters under the API's names", () => {
    expect(filter("start_date=2026-11-01&end_date=2026-11-30&channel=web_chat&receptionist_id=0F9B2C4E-1A2B-4C3D-8E9F-001122334455&qr_link_id=0A9B2C4E-1A2B-4C3D-8E9F-001122334455&language=fr-CA&cohort_id=1A9B2C4E-1A2B-4C3D-8E9F-001122334455&include_tests=true&include_repeats=true")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
      channel: "web_chat",
      receptionistId: "0f9b2c4e-1a2b-4c3d-8e9f-001122334455",
      signId: "0a9b2c4e-1a2b-4c3d-8e9f-001122334455",
      language: "fr",
      cohortId: "1a9b2c4e-1a2b-4c3d-8e9f-001122334455",
      includeTests: true,
      includeRepeats: true,
    });
    // One day is a period, and either end can stand alone.
    expect(filter("start_date=2026-11-30&end_date=2026-11-30")).toEqual({ from: "2026-11-30", to: "2026-11-30" });
    expect(filter("end_date=2026-11-30")).toEqual({ to: "2026-11-30" });
  });

  it("take none for the responses no QR link brought, and for those whose language isn't known", () => {
    expect(filter("qr_link_id=none&language=None")).toEqual({ signId: "none", language: "none" });
  });

  it.each([
    ["start_date=2026-02-30", "start_date must be a date as YYYY-MM-DD.", [{ path: "start_date", message: "Use YYYY-MM-DD." }]],
    ["end_date=30-11-2026", "end_date must be a date as YYYY-MM-DD.", [{ path: "end_date", message: "Use YYYY-MM-DD." }]],
    ["start_date=2026-12-01&end_date=2026-11-30", "end_date must be on or after start_date.", [{ path: "end_date", message: "Must be on or after start_date." }]],
    ["channel=phone", "channel must be one of: voice, web_voice, web_chat.", [{ path: "channel", message: "Must be one of: voice, web_voice, web_chat." }]],
    ["receptionist_id=front-desk", "receptionist_id must be a UUID.", [{ path: "receptionist_id", message: "Must be a UUID." }]],
    ["qr_link_id=front-door", "qr_link_id must be a UUID, or none.", [{ path: "qr_link_id", message: "Must be a UUID, or none." }]],
    ["language=english", "language must be a language code such as en, or none.", [{ path: "language", message: "Use a code such as en, or none." }]],
    ["cohort_id=none", "cohort_id must be a UUID.", [{ path: "cohort_id", message: "Must be a UUID." }]],
    ["include_tests=1", "include_tests must be true or false.", [{ path: "include_tests", message: "Must be true or false." }]],
    ["include_repeats=yes", "include_repeats must be true or false.", [{ path: "include_repeats", message: "Must be true or false." }]],
  ])("refuse %s with a 400 that names the parameter", (query, message, details) => {
    expect(refused(() => filter(query))).toEqual({ status: 400, code: "invalid_request", message, details });
  });
});
