import { beforeEach, describe, expect, it, vi } from "vitest";

// What the route reads and hands to the domain; what adding a cohort does is
// covered by surveyCohorts.integration.test.ts. The body is read by the
// domain's own reader.
const fixture = vi.hoisted(() => ({ denied: false, options: vi.fn(), list: vi.fn(), create: vi.fn() }));
const tx = vi.hoisted(() => ({ name: "tx" }));
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  withOperatorTransaction: async (_request: Request, callback: (input: unknown) => unknown, options: unknown) => {
    fixture.options(options);
    if (fixture.denied) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return await callback({ session: { user: { id: "owner" } }, businessId: "business", tx });
  },
}));
vi.mock("@lobbystack/domain", async (original) => ({
  ...await original<typeof import("@lobbystack/domain")>(),
  listSurveyCohortsInTransaction: fixture.list,
  createSurveyCohortInTransaction: fixture.create,
}));
import { GET, POST } from "./route";

const SURVEY = "00000000-0000-4000-8000-0000000000d1";
const params = { params: Promise.resolve({ surveyId: SURVEY }) };
const url = `http://localhost:3000/api/surveys/${SURVEY}/cohorts?businessId=business`;
const send = (method: string, body?: unknown) => new Request(url, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const rule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };
const cohort = { id: "00000000-0000-4000-8000-0000000000e5", name: "Detractors", description: "", rule, alert: "none", fits: true, sorting: true, createdAt: "2026-12-01T18:00:00.000Z", updatedAt: "2026-12-01T18:00:00.000Z" };
const questions = [{ key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true }];

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  fixture.list.mockResolvedValue({ cohorts: [cohort], questions });
  fixture.create.mockResolvedValue(cohort);
});

describe("reading a survey's cohorts", () => {
  it("gives them with the questions a rule may name to anyone on the team", async () => {
    const response = await GET(send("GET"), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ cohorts: [cohort], questions });
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", surveyId: SURVEY });
    // No minimum role: a viewer reads cohorts as they read the results.
    expect(fixture.options).toHaveBeenCalledWith(undefined);
  });

  it("answers 404 for a survey the business doesn't have", async () => {
    fixture.list.mockResolvedValue(null);
    const response = await GET(send("GET"), params);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Survey not found.", code: "survey_not_found" });
  });

  it("answers 403 for someone who isn't on the team", async () => {
    fixture.denied = true;
    expect((await GET(send("GET"), params)).status).toBe(403);
    expect(fixture.list).not.toHaveBeenCalled();
  });
});

describe("adding a cohort", () => {
  it("adds one with its name tidied, for owners and admins, and answers 201", async () => {
    const response = await POST(send("POST", { name: "  Detractors ", description: " Gave 0 to 6 ", rule, alert: "team" }), params);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ cohort });
    expect(fixture.create).toHaveBeenCalledWith(tx, { businessId: "business", actorUserId: "owner", surveyId: SURVEY, cohort: { name: "Detractors", description: "Gave 0 to 6", rule, alert: "team" } });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
  });

  it("starts one without a description that tells nobody, unless the body says otherwise", async () => {
    await POST(send("POST", { name: "Detractors", rule }), params);
    expect(fixture.create).toHaveBeenCalledWith(tx, expect.objectContaining({ cohort: { name: "Detractors", description: "", rule, alert: "none" } }));
  });

  it.each([
    [null, "invalid_body"],
    [{ rule }, "invalid_name"],
    [{ name: " ", rule }, "invalid_name"],
    [{ name: "x".repeat(61), rule }, "invalid_name"],
    [{ name: "Detractors", description: 5, rule }, "invalid_description"],
    [{ name: "Detractors" }, "invalid_rule"],
    [{ name: "Detractors", rule: { match: "most", conditions: [] } }, "invalid_rule"],
    [{ name: "Detractors", rule: { match: "all", conditions: [{ question: "recommend", operator: "roughly", value: 6 }] } }, "invalid_rule"],
    [{ name: "Detractors", rule, alert: "everyone" }, "invalid_alert"],
  ])("refuses %j before opening a transaction", async (body, code) => {
    const response = await POST(send("POST", body), params);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it.each([
    [409, "survey_not_published", "Publish the survey before giving it cohorts."],
    [409, "cohort_limit", "A survey can have up to 20 cohorts. Remove one to add another."],
    [409, "cohort_name_taken", "Another cohort of this survey has that name."],
    [422, "cohort_rule_invalid", "The rule doesn't fit the survey's questions. Fix what the editor marks first."],
    [404, "survey_not_found", "Survey not found."],
  ])("answers %i %s as the survey says it", async (status, code, message) => {
    fixture.create.mockRejectedValue(Object.assign(new Error(message), { status, code }));
    const response = await POST(send("POST", { name: "Detractors", rule }), params);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: message, code });
  });

  it("is for owners and admins", async () => {
    fixture.denied = true;
    expect((await POST(send("POST", { name: "Detractors", rule }), params)).status).toBe(403);
    expect(fixture.create).not.toHaveBeenCalled();
  });
});
