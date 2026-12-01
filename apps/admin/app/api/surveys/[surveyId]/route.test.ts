import { beforeEach, describe, expect, it, vi } from "vitest";

// What the route reads and hands to the domain; what each change does is
// covered by surveys.integration.test.ts.
const fixture = vi.hoisted(() => ({
  denied: false,
  options: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
  publish: vi.fn(),
  setStatus: vi.fn(),
  archive: vi.fn(),
  restore: vi.fn(),
  remove: vi.fn(),
}));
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
  getSurveyInTransaction: fixture.get,
  updateSurveyInTransaction: fixture.update,
  publishSurveyInTransaction: fixture.publish,
  setSurveyStatusInTransaction: fixture.setStatus,
  archiveSurveyInTransaction: fixture.archive,
  restoreSurveyInTransaction: fixture.restore,
  deleteSurveyInTransaction: fixture.remove,
}));
import { DELETE, GET, PATCH, POST } from "./route";

const SURVEY = "00000000-0000-4000-8000-0000000000d1";
const VISITS = "00000000-0000-4000-8000-0000000000b2";
const survey = { id: SURVEY, name: "Visit feedback", kind: "survey", status: "active", questionCount: 2, currentVersion: { id: "00000000-0000-4000-8000-0000000000e1", version: 1, publishedAt: "2026-12-01T07:00:00.000Z" }, unpublishedChanges: false, receptionistIds: [VISITS], repeatDays: 30, draftRevision: 1, draftIssues: [] };
const params = { params: Promise.resolve({ surveyId: SURVEY }) };
const url = `http://localhost:3000/api/surveys/${SURVEY}`;
const send = (method: string, body?: unknown) => new Request(url, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const actor = { businessId: "business", actorUserId: "owner", surveyId: SURVEY };

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  for (const call of [fixture.get, fixture.update, fixture.publish, fixture.setStatus, fixture.archive, fixture.restore]) call.mockResolvedValue(survey);
  fixture.remove.mockResolvedValue(undefined);
});

describe("reading a survey", () => {
  it("gives it with its draft to anyone on the team", async () => {
    const response = await GET(send("GET"), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ survey });
    expect(fixture.get).toHaveBeenCalledWith(tx, { businessId: "business", surveyId: SURVEY });
    expect(fixture.options).toHaveBeenCalledWith(undefined);
  });

  it("answers 404 for one the business doesn't have", async () => {
    fixture.get.mockResolvedValue(null);
    const response = await GET(send("GET"), params);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Survey not found.", code: "survey_not_found" });
  });
});

describe("changing a survey", () => {
  it("saves the name, the repeat window, the draft at its revision and the receptionists, for owners and admins", async () => {
    const response = await PATCH(send("PATCH", { name: " Winter visits ", repeatDays: 14, draft: { purpose: "Visits" }, draftRevision: 3, receptionistIds: [VISITS.toUpperCase()] }), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ survey });
    expect(fixture.update).toHaveBeenCalledWith(tx, {
      ...actor,
      patch: { name: "Winter visits", repeatDays: 14, draft: { definition: expect.objectContaining({ purpose: "Visits", questions: [] }), revision: 3 }, receptionistIds: [VISITS] },
    });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
  });

  it.each([null, {}, { name: "" }, { repeatDays: 400 }, { draft: {} }, { draft: {}, draftRevision: 0 }, { receptionistIds: ["visits"] }])("refuses %j before opening a transaction", async (body) => {
    expect((await PATCH(send("PATCH", body), params)).status).toBe(400);
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it("says when someone else changed the draft meanwhile", async () => {
    fixture.update.mockRejectedValue(Object.assign(new Error("Someone else changed this survey's draft. Reload it to see their changes."), { status: 409, code: "survey_draft_conflict" }));
    const response = await PATCH(send("PATCH", { draft: {}, draftRevision: 2 }), params);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "survey_draft_conflict" });
  });
});

describe("a survey's actions", () => {
  it("publishes the draft its owner was looking at", async () => {
    const response = await POST(send("POST", { action: "publish", draftRevision: 4 }), params);
    expect(await response.json()).toEqual({ survey });
    expect(fixture.publish).toHaveBeenCalledWith(tx, { ...actor, draftRevision: 4 });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
  });

  it("refuses to publish without the draft's revision, before opening a transaction", async () => {
    const response = await POST(send("POST", { action: "publish" }), params);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_draft_revision" });
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it("pauses, resumes, archives and restores", async () => {
    await POST(send("POST", { action: "pause" }), params);
    expect(fixture.setStatus).toHaveBeenLastCalledWith(tx, { ...actor, status: "paused" });
    await POST(send("POST", { action: "resume" }), params);
    expect(fixture.setStatus).toHaveBeenLastCalledWith(tx, { ...actor, status: "active" });
    await POST(send("POST", { action: "archive" }), params);
    expect(fixture.archive).toHaveBeenCalledWith(tx, actor);
    await POST(send("POST", { action: "restore" }), params);
    expect(fixture.restore).toHaveBeenCalledWith(tx, actor);
    expect(fixture.publish).not.toHaveBeenCalled();
  });

  it.each([null, {}, { action: "delete" }, { action: 1 }])("refuses %j as an action", async (body) => {
    const response = await POST(send("POST", body), params);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "action must be publish, pause, resume, archive or restore.", code: "invalid_action" });
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it("says what keeps a draft from being published", async () => {
    fixture.publish.mockRejectedValue(Object.assign(new Error("The survey can't be published yet. Fix what the editor marks first."), { status: 422, code: "survey_incomplete" }));
    const response = await POST(send("POST", { action: "publish", draftRevision: 1 }), params);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "The survey can't be published yet. Fix what the editor marks first.", code: "survey_incomplete" });
  });

  it("is for owners and admins", async () => {
    fixture.denied = true;
    expect((await POST(send("POST", { action: "pause" }), params)).status).toBe(403);
    expect(fixture.setStatus).not.toHaveBeenCalled();
  });
});

describe("deleting a survey", () => {
  it("deletes one that was never published, for owners and admins", async () => {
    const response = await DELETE(send("DELETE"), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(fixture.remove).toHaveBeenCalledWith(tx, actor);
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
  });

  it("keeps a published one, which is archived instead", async () => {
    fixture.remove.mockRejectedValue(Object.assign(new Error("A published survey is archived, not deleted, so its responses are kept."), { status: 409, code: "survey_published" }));
    const response = await DELETE(send("DELETE"), params);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "survey_published" });
  });
});
