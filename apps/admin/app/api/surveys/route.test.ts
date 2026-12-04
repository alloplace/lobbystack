import { beforeEach, describe, expect, it, vi } from "vitest";

// What the route reads and hands to the domain; the queries are covered by
// surveys.integration.test.ts.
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
  listSurveysInTransaction: fixture.list,
  createSurveyInTransaction: fixture.create,
}));
import { GET, POST } from "./route";

const survey = { id: "00000000-0000-4000-8000-0000000000d1", name: "Visit feedback", kind: "survey", status: "draft", questionCount: 0, currentVersion: null, unpublishedChanges: false, receptionistIds: [], repeatDays: 30 };
const list = (query = "") => GET(new Request(`http://localhost:3000/api/surveys${query}`));
const add = (body: unknown) => POST(new Request("http://localhost:3000/api/surveys", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  fixture.list.mockResolvedValue([survey]);
  fixture.create.mockResolvedValue(survey);
});

describe("the surveys list", () => {
  it("gives the surveys in use to anyone on the team", async () => {
    const response = await list();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ surveys: [survey] });
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", view: "current" });
    expect(fixture.options).toHaveBeenCalledWith(undefined);
  });

  it("gives the archived ones when asked", async () => {
    await list("?view=archived");
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", view: "archived" });
  });

  it("refuses a view that isn't one, before reading anything", async () => {
    const response = await list("?view=deleted");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "view must be current or archived.", code: "invalid_view" });
    expect(fixture.options).not.toHaveBeenCalled();
  });
});

describe("adding a survey", () => {
  it("adds a draft for an owner or admin, with its name tidied", async () => {
    const response = await add({ name: "  Visit   feedback " });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ survey });
    expect(fixture.create).toHaveBeenCalledWith(tx, { businessId: "business", actorUserId: "owner", survey: { name: "Visit feedback" } });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
  });

  it("hands on a first draft in the shape the editor saves", async () => {
    await add({ name: "Visit feedback", draft: { opening: " Hello ", questions: [{ label: "Recommend", type: "nps" }] } });
    expect(fixture.create.mock.calls[0]![1].survey.draft).toMatchObject({ format: 1, opening: "Hello", questions: [{ key: "", label: "Recommend", ask: "", type: "nps", required: false }] });
  });

  it.each([null, [], {}, { name: "" }, { name: 5 }, { name: "x".repeat(81) }, { name: "Visit", draft: "questions" }])("refuses %j before opening a transaction", async (body) => {
    expect((await add(body)).status).toBe(400);
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it("refuses a body that isn't JSON", async () => {
    const response = await POST(new Request("http://localhost:3000/api/surveys", { method: "POST", body: "{" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_json" });
  });

  it("says when the business keeps the most surveys it may", async () => {
    fixture.create.mockRejectedValue(Object.assign(new Error("A business can keep up to 50 surveys. Archive one to add another."), { status: 409, code: "survey_limit" }));
    const response = await add({ name: "One too many" });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "A business can keep up to 50 surveys. Archive one to add another.", code: "survey_limit" });
  });

  it("is for owners and admins", async () => {
    fixture.denied = true;
    expect((await add({ name: "Visit feedback" })).status).toBe(403);
    expect(fixture.create).not.toHaveBeenCalled();
  });
});
