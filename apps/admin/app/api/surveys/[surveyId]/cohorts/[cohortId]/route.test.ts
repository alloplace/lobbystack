import { beforeEach, describe, expect, it, vi } from "vitest";

// What the route reads and hands to the domain; what each change does is
// covered by surveyCohorts.integration.test.ts. The body is read by the
// domain's own reader.
const fixture = vi.hoisted(() => ({ denied: false, options: vi.fn(), update: vi.fn(), remove: vi.fn() }));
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
  updateSurveyCohortInTransaction: fixture.update,
  deleteSurveyCohortInTransaction: fixture.remove,
}));
import { DELETE, PATCH } from "./route";

const SURVEY = "00000000-0000-4000-8000-0000000000d1";
const COHORT = "00000000-0000-4000-8000-0000000000e5";
const params = { params: Promise.resolve({ surveyId: SURVEY, cohortId: COHORT }) };
const url = `http://localhost:3000/api/surveys/${SURVEY}/cohorts/${COHORT}?businessId=business`;
const send = (method: string, body?: unknown) => new Request(url, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const rule = { match: "any", conditions: [{ question: "recommend", operator: "at_most", value: 6 }, { question: "waited", operator: "equals", value: true }] };
const cohort = { id: COHORT, name: "Unhappy", description: "", rule, alert: "team", fits: true, sorting: true, createdAt: "2026-12-01T18:00:00.000Z", updatedAt: "2026-12-01T18:05:00.000Z" };
const actor = { businessId: "business", actorUserId: "owner", surveyId: SURVEY, cohortId: COHORT };

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  fixture.update.mockResolvedValue(cohort);
  fixture.remove.mockResolvedValue(undefined);
});

describe("changing a cohort", () => {
  it("saves a new name, description, rule and alert, for owners and admins", async () => {
    const response = await PATCH(send("PATCH", { name: " Unhappy ", description: "", rule, alert: "team" }), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ cohort });
    expect(fixture.update).toHaveBeenCalledWith(tx, { ...actor, patch: { name: "Unhappy", description: "", rule, alert: "team" } });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
  });

  it("hands over only what the body names", async () => {
    await PATCH(send("PATCH", { alert: "none" }), params);
    expect(fixture.update).toHaveBeenCalledWith(tx, { ...actor, patch: { alert: "none" } });
  });

  it.each([
    [null, "invalid_body"],
    [{}, "invalid_body"],
    [{ colour: "red" }, "invalid_body"],
    [{ name: "" }, "invalid_name"],
    [{ description: "x".repeat(201) }, "invalid_description"],
    [{ rule: { match: "all" } }, "invalid_rule"],
    [{ rule: { match: "all", conditions: [{ operator: "at_most", value: 6 }] } }, "invalid_rule"],
    [{ alert: "sms" }, "invalid_alert"],
  ])("refuses %j before opening a transaction", async (body, code) => {
    const response = await PATCH(send("PATCH", body), params);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it.each([
    [404, "cohort_not_found", "Cohort not found."],
    [409, "cohort_name_taken", "Another cohort of this survey has that name."],
    [422, "cohort_rule_invalid", "The rule doesn't fit the survey's questions. Fix what the editor marks first."],
  ])("answers %i %s as the survey says it", async (status, code, message) => {
    fixture.update.mockRejectedValue(Object.assign(new Error(message), { status, code }));
    const response = await PATCH(send("PATCH", { rule }), params);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: message, code });
  });

  it("is for owners and admins", async () => {
    fixture.denied = true;
    expect((await PATCH(send("PATCH", { alert: "team" }), params)).status).toBe(403);
    expect(fixture.update).not.toHaveBeenCalled();
  });
});

describe("removing a cohort", () => {
  it("removes it, for owners and admins", async () => {
    const response = await DELETE(send("DELETE"), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(fixture.remove).toHaveBeenCalledWith(tx, actor);
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
  });

  it("answers 404 for a cohort the survey doesn't have", async () => {
    fixture.remove.mockRejectedValue(Object.assign(new Error("Cohort not found."), { status: 404, code: "cohort_not_found" }));
    const response = await DELETE(send("DELETE"), params);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Cohort not found.", code: "cohort_not_found" });
  });

  it("is for owners and admins", async () => {
    fixture.denied = true;
    expect((await DELETE(send("DELETE"), params)).status).toBe(403);
    expect(fixture.remove).not.toHaveBeenCalled();
  });
});
