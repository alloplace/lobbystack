import { beforeEach, describe, expect, it, vi } from "vitest";

// What the route reads and hands to the domain; what the results hold is
// covered by surveyResults.integration.test.ts.
const fixture = vi.hoisted(() => ({ denied: false, options: vi.fn(), results: vi.fn() }));
const tx = vi.hoisted(() => ({ name: "tx" }));
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  withOperatorTransaction: async (_request: Request, callback: (input: unknown) => unknown, options: unknown) => {
    fixture.options(options);
    if (fixture.denied) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return await callback({ session: { user: { id: "viewer" } }, businessId: "business", tx });
  },
}));
vi.mock("@lobbystack/domain", async (original) => ({
  ...await original<typeof import("@lobbystack/domain")>(),
  getSurveyResultsInTransaction: fixture.results,
}));
import { GET } from "./route";

const SURVEY = "00000000-0000-4000-8000-0000000000d1";
const VISITS = "00000000-0000-4000-8000-0000000000b2";
const DOOR = "00000000-0000-4000-8000-0000000000c3";
const PROMOTERS = "00000000-0000-4000-8000-0000000000e4";
const params = { params: Promise.resolve({ surveyId: SURVEY }) };
const read = (query = "") => GET(new Request(`http://localhost:3000/api/surveys/${SURVEY}/results?businessId=business${query}`), params);
const results = { survey: { id: SURVEY, name: "Visit feedback" }, timezone: "America/Regina", today: "2026-12-01", responses: { total: 0 }, questions: [] };

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  fixture.results.mockResolvedValue(results);
});

describe("reading a survey's results", () => {
  it("gives every response but the team's tests to anyone on the team", async () => {
    const response = await read();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ results });
    expect(fixture.results).toHaveBeenCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: {} });
    // No minimum role: a viewer reads results as they read calls.
    expect(fixture.options).toHaveBeenCalledWith(undefined);
  });

  it("narrows the view by what the query says", async () => {
    await read(`&from=2026-11-01&to=2026-11-30&channel=voice&receptionist=${VISITS}&sign=${DOOR}&language=fr&tests=1`);
    expect(fixture.results).toHaveBeenCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: { from: "2026-11-01", to: "2026-11-30", channel: "voice", receptionistId: VISITS, signId: DOOR, language: "fr", includeTests: true } });
    await read("&sign=none&language=none");
    expect(fixture.results).toHaveBeenLastCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: { signId: "none", language: "none" } });
    // A cohort is one more choice, and adds to the others.
    await read(`&channel=web_chat&cohort=${PROMOTERS.toUpperCase()}`);
    expect(fixture.results).toHaveBeenLastCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: { channel: "web_chat", cohortId: PROMOTERS } });
    // Repeats are asked for apart from tests: a person's other responses within the days their survey counts them once.
    await read("&repeats=1&tests=0");
    expect(fixture.results).toHaveBeenLastCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: { includeRepeats: true } });
  });

  it.each([
    ["&from=soon", "invalid_period"],
    ["&from=2026-11-30&to=2026-11-01", "invalid_period"],
    ["&channel=fax", "invalid_channel"],
    ["&receptionist=visits", "invalid_receptionist"],
    ["&sign=door", "invalid_sign"],
    ["&language=klingon", "invalid_language"],
    ["&cohort=promoters", "invalid_cohort"],
    ["&cohort=none", "invalid_cohort"],
    ["&tests=maybe", "invalid_tests"],
    ["&repeats=maybe", "invalid_repeats"],
  ])("refuses %s before opening a transaction", async (query, code) => {
    const response = await read(query);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it("answers 404 for a survey the business doesn't have", async () => {
    fixture.results.mockResolvedValue(null);
    const response = await read();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Survey not found.", code: "survey_not_found" });
  });

  it("answers 403 for someone who isn't on the team", async () => {
    fixture.denied = true;
    expect((await read()).status).toBe(403);
    expect(fixture.results).not.toHaveBeenCalled();
  });
});
