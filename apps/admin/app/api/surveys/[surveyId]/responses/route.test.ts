import { beforeEach, describe, expect, it, vi } from "vitest";

// What the route reads and hands to the domain; what a page holds is covered
// by surveyResults.integration.test.ts.
const fixture = vi.hoisted(() => ({ denied: false, options: vi.fn(), list: vi.fn() }));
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
  listSurveyResponsesInTransaction: fixture.list,
}));
import { GET } from "./route";

const SURVEY = "00000000-0000-4000-8000-0000000000d1";
const params = { params: Promise.resolve({ surveyId: SURVEY }) };
const read = (query = "") => GET(new Request(`http://localhost:3000/api/surveys/${SURVEY}/responses?businessId=business${query}`), params);
const DETRACTORS = "00000000-0000-4000-8000-0000000000e5";
const cursor = Buffer.from(JSON.stringify({ t: "2026-11-06T20:00:00.000001Z", i: "00000000-0000-4000-8000-0000000000f1" })).toString("base64url");
const page = { responses: [{ id: "00000000-0000-4000-8000-0000000000f2", status: "completed", answers: [] }], versions: [], nextCursor: cursor };

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  fixture.list.mockResolvedValue(page);
});

describe("listing a survey's responses", () => {
  it("gives the first page to anyone on the team", async () => {
    const response = await read();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(page);
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: {} });
    expect(fixture.options).toHaveBeenCalledWith(undefined);
  });

  it("takes the results' filter, a page size and the cursor of the page before", async () => {
    await read(`&channel=web_chat&tests=1&limit=200&cursor=${cursor}`);
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: { channel: "web_chat", includeTests: true }, limit: 200, cursor });
    await read(`&cohort=${DETRACTORS}&limit=50`);
    expect(fixture.list).toHaveBeenLastCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: { cohortId: DETRACTORS }, limit: 50 });
    await read("&repeats=1");
    expect(fixture.list).toHaveBeenLastCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: { includeRepeats: true } });
  });

  it("takes the id of the one response a link opens", async () => {
    const one = "00000000-0000-4000-8000-0000000000F2";
    await read(`&response=${one}`);
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", surveyId: SURVEY, filter: {}, only: one.toLowerCase() });
  });

  it.each([
    ["&limit=0", "invalid_limit"],
    ["&limit=201", "invalid_limit"],
    ["&cursor=nonsense", "invalid_cursor"],
    ["&channel=fax", "invalid_channel"],
    ["&cohort=detractors", "invalid_cohort"],
    ["&response=12", "invalid_response"],
    ["&repeats=yes", "invalid_repeats"],
    ["&to=2026-13-01", "invalid_period"],
  ])("refuses %s before opening a transaction", async (query, code) => {
    const response = await read(query);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it("answers 404 for a survey the business doesn't have", async () => {
    fixture.list.mockResolvedValue(null);
    const response = await read();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Survey not found.", code: "survey_not_found" });
  });

  it("answers 403 for someone who isn't on the team", async () => {
    fixture.denied = true;
    expect((await read()).status).toBe(403);
    expect(fixture.list).not.toHaveBeenCalled();
  });
});
