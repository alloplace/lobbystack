import { beforeEach, describe, expect, it, vi } from "vitest";

const domain = vi.hoisted(() => ({
  resolveApiKey: vi.fn(),
  touchApiKeyLastUsed: vi.fn(async () => undefined),
  listSurveysForApi: vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []),
  getSurveyForApi: vi.fn(),
  listSurveyResponsesForApi: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ data: [], next_cursor: null, has_more: false })),
  getSurveyResponseForApi: vi.fn(),
  createSurveyForApi: vi.fn(),
  updateSurveyForApi: vi.fn(),
  publishSurveyForApi: vi.fn(),
  changeSurveyForApi: vi.fn(),
  deleteSurveyForApi: vi.fn(async (..._args: unknown[]): Promise<void> => undefined),
}));

vi.mock("../domain-context", () => ({ createWorkerDomainContext: () => ({ db: {} }) }));
vi.mock("../error-reporting", () => ({ reportServerError: vi.fn() }));
// CI runs these tests with a real Redis, where every file's requests share one key's per-minute budget; the limiter has its own tests.
vi.mock("./rate-limit", async (importOriginal) => ({ ...(await importOriginal<typeof import("./rate-limit")>()), enforceApiRateLimit: vi.fn(async () => ({ allowed: true, limit: 120, remaining: 119, resetAt: Math.ceil(Date.now() / 60_000) * 60 })) }));
vi.mock("@lobbystack/domain", async () => {
  const surveys = await import("../../../../../packages/domain/src/server/publicApi/surveys");
  return {
    ...(await import("../../../../../packages/domain/src/server/publicApi/errors")),
    ...(await import("../../../../../packages/domain/src/server/publicApi/idempotency")),
    ...(await import("../../../../../packages/domain/src/server/publicApi/platformKeys")),
    bearerToken: (await import("../../../../../packages/domain/src/server/publicApi/apiKeys")).bearerToken,
    // The real readers, so a request's query is checked as a real request's is.
    readSurveysApiQuery: surveys.readSurveysApiQuery,
    readSurveyResponsesApiFilter: surveys.readSurveyResponsesApiFilter,
    ...domain,
  };
});

import { conflict, notFound, PublicApiError } from "@lobbystack/domain";

import { surveyRoutes } from "./survey-routes";

const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
const surveyId = "7c1e0c52-6f0b-4a56-9d0e-2f5b8a1c3d4e";
const responseId = "9a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const caller = { businessId, apiKeyId };

const authorization = "Bearer lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF";

function call(path: string) {
  return new Request(`https://app.example.com/api/v1${path}`, { headers: { authorization } });
}
/** A request that changes something: its body as JSON, or as the text given, or none. */
function send(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) {
  return new Request(`https://app.example.com/api/v1${path}`, {
    method,
    headers: { authorization, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
}
const at = <T extends string>(params: Record<T, string>) => ({ params: Promise.resolve(params) });

/** A draft as a request sends one. */
const draft = {
  purpose: "How your visit went",
  opening: "Thanks for taking our short visit survey.",
  audience: "The manager",
  closing: "Thank you.",
  closings: [],
  questions: [{ key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true }],
  max_minutes: 2,
};
const writes = [domain.createSurveyForApi, domain.updateSurveyForApi, domain.publishSurveyForApi, domain.changeSurveyForApi, domain.deleteSurveyForApi];
const actions = ["pause", "resume", "archive", "restore"] as const;

beforeEach(() => {
  vi.clearAllMocks();
  domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["surveys:read"] });
});

describe("v1 surveys", () => {
  it("needs surveys:read on every operation", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["calls:read", "contacts:read", "business:read"] });
    const responses = [
      await surveyRoutes.listSurveys(call("/surveys")),
      await surveyRoutes.getSurvey(call(`/surveys/${surveyId}`), at({ survey_id: surveyId })),
      await surveyRoutes.listSurveyResponses(call(`/surveys/${surveyId}/responses`), at({ survey_id: surveyId })),
      await surveyRoutes.getSurveyResponse(call(`/surveys/${surveyId}/responses/${responseId}`), at({ survey_id: surveyId, response_id: responseId })),
    ];
    for (const response of responses) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("surveys:read") } });
    }
    for (const read of [domain.listSurveysForApi, domain.getSurveyForApi, domain.listSurveyResponsesForApi, domain.getSurveyResponseForApi]) expect(read).not.toHaveBeenCalled();
  });

  it("lists the surveys in use in one page, or the archived ones", async () => {
    domain.listSurveysForApi.mockResolvedValue([{ id: surveyId, name: "Visit feedback" }]);
    const response = await surveyRoutes.listSurveys(call("/surveys"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [{ id: surveyId, name: "Visit feedback" }], next_cursor: null, has_more: false });
    expect(domain.listSurveysForApi).toHaveBeenCalledWith(expect.anything(), caller, { archived: false });

    await surveyRoutes.listSurveys(call("/surveys?archived=true"));
    expect(domain.listSurveysForApi).toHaveBeenLastCalledWith(expect.anything(), caller, { archived: true });
  });

  it("refuses an archived that is neither true nor false before reading anything", async () => {
    const response = await surveyRoutes.listSurveys(call("/surveys?archived=yes"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "invalid_request", message: "archived must be true or false.", details: [{ path: "archived", message: "Must be true or false." }] } });
    expect(domain.listSurveysForApi).not.toHaveBeenCalled();
  });

  it("gives one survey, and a 400 for an id that is no UUID", async () => {
    domain.getSurveyForApi.mockResolvedValue({ id: surveyId, draft_revision: 3 });
    const response = await surveyRoutes.getSurvey(call(`/surveys/${surveyId}`), at({ survey_id: surveyId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: surveyId, draft_revision: 3 } });
    expect(domain.getSurveyForApi).toHaveBeenCalledWith(expect.anything(), caller, surveyId);

    const bad = await surveyRoutes.getSurvey(call("/surveys/visit-feedback"), at({ survey_id: "visit-feedback" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: { code: "invalid_request", message: "survey_id must be a UUID.", details: [{ path: "survey_id", message: "Must be a UUID." }] } });
    expect(domain.getSurveyForApi).toHaveBeenCalledTimes(1);
  });

  it("lists a survey's responses with the page and the filters its query names", async () => {
    domain.listSurveyResponsesForApi.mockResolvedValue({ data: [{ id: responseId }], next_cursor: "next", has_more: true });
    const response = await surveyRoutes.listSurveyResponses(
      call(`/surveys/${surveyId}/responses?limit=10&cursor=abc&start_date=2026-11-01&end_date=2026-11-30&channel=voice&receptionist_id=0F9B2C4E-1A2B-4C3D-8E9F-001122334455&qr_link_id=none&language=es&cohort_id=1a9b2c4e-1a2b-4c3d-8e9f-001122334455&include_tests=true`),
      at({ survey_id: surveyId }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [{ id: responseId }], next_cursor: "next", has_more: true });
    expect(domain.listSurveyResponsesForApi).toHaveBeenCalledWith(expect.anything(), caller, surveyId, {
      limit: 10,
      cursor: "abc",
      filter: { from: "2026-11-01", to: "2026-11-30", channel: "voice", receptionistId: "0f9b2c4e-1a2b-4c3d-8e9f-001122334455", signId: "none", language: "es", cohortId: "1a9b2c4e-1a2b-4c3d-8e9f-001122334455", includeTests: true },
    });

    // Without a query, the list is the one the results page starts with.
    await surveyRoutes.listSurveyResponses(call(`/surveys/${surveyId}/responses`), at({ survey_id: surveyId }));
    expect(domain.listSurveyResponsesForApi).toHaveBeenLastCalledWith(expect.anything(), caller, surveyId, { filter: {} });
  });

  it.each([
    ["channel=phone", "channel must be one of: voice, web_voice, web_chat.", "channel"],
    ["start_date=2026-12-01&end_date=2026-11-30", "end_date must be on or after start_date.", "end_date"],
    ["include_repeats=1", "include_repeats must be true or false.", "include_repeats"],
    ["cohort_id=detractors", "cohort_id must be a UUID.", "cohort_id"],
  ])("refuses the responses query %s with a 400 that names the parameter", async (query, message, path) => {
    const response = await surveyRoutes.listSurveyResponses(call(`/surveys/${surveyId}/responses?${query}`), at({ survey_id: surveyId }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request", message, details: [{ path }] } });
    expect(domain.listSurveyResponsesForApi).not.toHaveBeenCalled();
  });

  it("refuses a limit that is no number, and a survey id that is no UUID, for the responses", async () => {
    const limit = await surveyRoutes.listSurveyResponses(call(`/surveys/${surveyId}/responses?limit=many`), at({ survey_id: surveyId }));
    expect(limit.status).toBe(400);
    expect(await limit.json()).toMatchObject({ error: { code: "invalid_request", message: "limit must be a whole number." } });
    const id = await surveyRoutes.listSurveyResponses(call("/surveys/x/responses"), at({ survey_id: "x" }));
    expect(id.status).toBe(400);
    expect(await id.json()).toMatchObject({ error: { code: "invalid_request", message: "survey_id must be a UUID." } });
    expect(domain.listSurveyResponsesForApi).not.toHaveBeenCalled();
  });

  it("gives one response, a 400 for an id that is no UUID, and the domain's 404", async () => {
    domain.getSurveyResponseForApi.mockResolvedValue({ id: responseId, survey_id: surveyId });
    const response = await surveyRoutes.getSurveyResponse(call(`/surveys/${surveyId}/responses/${responseId}`), at({ survey_id: surveyId, response_id: responseId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: responseId, survey_id: surveyId } });
    expect(domain.getSurveyResponseForApi).toHaveBeenCalledWith(expect.anything(), caller, surveyId, responseId);

    const bad = await surveyRoutes.getSurveyResponse(call(`/surveys/${surveyId}/responses/latest`), at({ survey_id: surveyId, response_id: "latest" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: { code: "invalid_request", message: "response_id must be a UUID.", details: [{ path: "response_id", message: "Must be a UUID." }] } });

    domain.getSurveyResponseForApi.mockRejectedValue(notFound("Survey response"));
    const missing = await surveyRoutes.getSurveyResponse(call(`/surveys/${surveyId}/responses/${responseId}`), at({ survey_id: surveyId, response_id: responseId }));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: { code: "not_found", message: "Survey response not found." } });
  });
});

describe("v1 surveys: changing one", () => {
  beforeEach(() => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["surveys:write"] });
  });

  it("needs surveys:write on every operation, which surveys:read doesn't give", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["surveys:read", "business:write", "calls:read"] });
    const one = at({ survey_id: surveyId });
    const responses = [
      await surveyRoutes.createSurvey(send("POST", "/surveys", { name: "Visit feedback" })),
      await surveyRoutes.updateSurvey(send("PATCH", `/surveys/${surveyId}`, { name: "Visits" }), one),
      await surveyRoutes.deleteSurvey(send("DELETE", `/surveys/${surveyId}`), one),
      await surveyRoutes.publishSurvey(send("POST", `/surveys/${surveyId}/publish`, { draft_revision: 1 }), one),
      await surveyRoutes.pauseSurvey(send("POST", `/surveys/${surveyId}/pause`), one),
      await surveyRoutes.resumeSurvey(send("POST", `/surveys/${surveyId}/resume`), one),
      await surveyRoutes.archiveSurvey(send("POST", `/surveys/${surveyId}/archive`), one),
      await surveyRoutes.restoreSurvey(send("POST", `/surveys/${surveyId}/restore`), one),
    ];
    for (const response of responses) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("surveys:write") } });
    }
    for (const write of writes) expect(write).not.toHaveBeenCalled();
  });

  it("doesn't read with surveys:write alone", async () => {
    const response = await surveyRoutes.getSurvey(call(`/surveys/${surveyId}`), at({ survey_id: surveyId }));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("surveys:read") } });
    expect(domain.getSurveyForApi).not.toHaveBeenCalled();
  });

  it("adds a survey from the body sent and answers 201 with it", async () => {
    domain.createSurveyForApi.mockResolvedValue({ id: surveyId, name: "Visit feedback", status: "draft" });
    const response = await surveyRoutes.createSurvey(send("POST", "/surveys", { name: " Visit feedback ", draft }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: { id: surveyId, name: "Visit feedback", status: "draft" } });
    expect(domain.createSurveyForApi).toHaveBeenCalledWith(expect.anything(), caller, { name: "Visit feedback", draft });

    await surveyRoutes.createSurvey(send("POST", "/surveys", { name: "No questions yet" }));
    expect(domain.createSurveyForApi).toHaveBeenLastCalledWith(expect.anything(), caller, { name: "No questions yet" });
  });

  it("refuses a body that can't be a survey, and names what is wrong, before anything is added", async () => {
    const none = await surveyRoutes.createSurvey(send("POST", "/surveys"));
    expect(none.status).toBe(400);
    expect(await none.json()).toEqual({ error: { code: "invalid_request", message: "A JSON request body is required." } });
    const broken = await surveyRoutes.createSurvey(send("POST", "/surveys", "{ name: "));
    expect(broken.status).toBe(400);
    expect(await broken.json()).toEqual({ error: { code: "invalid_request", message: "The request body is not valid JSON." } });
    const nameless = await surveyRoutes.createSurvey(send("POST", "/surveys", { draft }));
    expect(nameless.status).toBe(400);
    expect(await nameless.json()).toEqual({ error: { code: "invalid_request", message: "The request body is invalid.", details: [{ path: "name", message: "Invalid input: expected string, received undefined" }] } });
    // The editor's own names are not the API's.
    const camel = await surveyRoutes.createSurvey(send("POST", "/surveys", { name: "Visit feedback", draft: { ...draft, max_minutes: undefined, maxMinutes: 2 } }));
    expect(camel.status).toBe(400);
    expect(await camel.json()).toEqual({ error: { code: "invalid_request", message: "The request body is invalid.", details: [{ path: "draft.max_minutes", message: "Invalid input: expected number, received undefined" }, { path: "draft", message: "Unrecognized key: \"maxMinutes\"" }] } });
    const typed = await surveyRoutes.createSurvey(send("POST", "/surveys", { name: "Visit feedback", draft: { ...draft, questions: [{ ...draft.questions[0], type: "stars" }] } }));
    expect(typed.status).toBe(400);
    expect(await typed.json()).toMatchObject({ error: { code: "invalid_request", details: [{ path: "draft.questions.0.type" }] } });
    expect(domain.createSurveyForApi).not.toHaveBeenCalled();
  });

  it("changes a survey with the fields sent", async () => {
    domain.updateSurveyForApi.mockResolvedValue({ id: surveyId, name: "Visits", draft_revision: 4 });
    const receptionistId = "0f9b2c4e-1a2b-4c3d-8e9f-001122334455";
    const body = { name: "Visits", repeat_days: 7, draft, draft_revision: 3, receptionist_ids: [receptionistId] };
    const response = await surveyRoutes.updateSurvey(send("PATCH", `/surveys/${surveyId}`, body), at({ survey_id: surveyId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: surveyId, name: "Visits", draft_revision: 4 } });
    expect(domain.updateSurveyForApi).toHaveBeenCalledWith(expect.anything(), caller, surveyId, body);

    await surveyRoutes.updateSurvey(send("PATCH", `/surveys/${surveyId}`, { receptionist_ids: [] }), at({ survey_id: surveyId }));
    expect(domain.updateSurveyForApi).toHaveBeenLastCalledWith(expect.anything(), caller, surveyId, { receptionist_ids: [] });
  });

  it("refuses a change it can't read: a draft without its revision, a field it doesn't know, an id that is no UUID", async () => {
    const one = at({ survey_id: surveyId });
    const unrevised = await surveyRoutes.updateSurvey(send("PATCH", `/surveys/${surveyId}`, { draft }), one);
    expect(unrevised.status).toBe(400);
    expect(await unrevised.json()).toEqual({ error: { code: "invalid_request", message: "The request body is invalid.", details: [{ path: "draft_revision", message: "Send the survey's draft_revision with draft." }] } });
    const status = await surveyRoutes.updateSurvey(send("PATCH", `/surveys/${surveyId}`, { status: "paused" }), one);
    expect(status.status).toBe(400);
    expect(await status.json()).toEqual({ error: { code: "invalid_request", message: "The request body is invalid.", details: [{ path: "(body)", message: "Unrecognized key: \"status\"" }] } });
    const window = await surveyRoutes.updateSurvey(send("PATCH", `/surveys/${surveyId}`, { repeat_days: 366 }), one);
    expect(window.status).toBe(400);
    expect(await window.json()).toMatchObject({ error: { code: "invalid_request", details: [{ path: "repeat_days" }] } });
    const id = await surveyRoutes.updateSurvey(send("PATCH", "/surveys/visit-feedback", { name: "Visits" }), at({ survey_id: "visit-feedback" }));
    expect(id.status).toBe(400);
    expect(await id.json()).toEqual({ error: { code: "invalid_request", message: "survey_id must be a UUID.", details: [{ path: "survey_id", message: "Must be a UUID." }] } });
    expect(domain.updateSurveyForApi).not.toHaveBeenCalled();
  });

  it("publishes the draft at the revision sent", async () => {
    domain.publishSurveyForApi.mockResolvedValue({ id: surveyId, status: "active", current_version: { version: 1 } });
    const response = await surveyRoutes.publishSurvey(send("POST", `/surveys/${surveyId}/publish`, { draft_revision: 3 }), at({ survey_id: surveyId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: surveyId, status: "active", current_version: { version: 1 } } });
    expect(domain.publishSurveyForApi).toHaveBeenCalledWith(expect.anything(), caller, surveyId, { draft_revision: 3 });

    const none = await surveyRoutes.publishSurvey(send("POST", `/surveys/${surveyId}/publish`), at({ survey_id: surveyId }));
    expect(none.status).toBe(400);
    expect(await none.json()).toEqual({ error: { code: "invalid_request", message: "A JSON request body is required." } });
    const unrevised = await surveyRoutes.publishSurvey(send("POST", `/surveys/${surveyId}/publish`, {}), at({ survey_id: surveyId }));
    expect(unrevised.status).toBe(400);
    expect(await unrevised.json()).toMatchObject({ error: { code: "invalid_request", details: [{ path: "draft_revision" }] } });
    expect(domain.publishSurveyForApi).toHaveBeenCalledTimes(1);
  });

  it("answers an unfinished draft with a 409 whose details say what it lacks", async () => {
    const details = [{ path: "purpose", message: "Required.", code: "required" }, { path: "questions.0.low_label", message: "Too long: up to 60 characters.", code: "too_long" }];
    domain.publishSurveyForApi.mockRejectedValue(new PublicApiError(409, "conflict", "The draft can't be published yet. The details name each thing it lacks, as the survey's draft_issues do.", details));
    const response = await surveyRoutes.publishSurvey(send("POST", `/surveys/${surveyId}/publish`, { draft_revision: 3 }), at({ survey_id: surveyId }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: "conflict", message: "The draft can't be published yet. The details name each thing it lacks, as the survey's draft_issues do.", details } });
  });

  it.each(actions)("lets a key %s a survey, with no body", async (action) => {
    domain.changeSurveyForApi.mockResolvedValue({ id: surveyId, status: "paused" });
    const response = await surveyRoutes[`${action}Survey`](send("POST", `/surveys/${surveyId}/${action}`), at({ survey_id: surveyId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: surveyId, status: "paused" } });
    expect(domain.changeSurveyForApi).toHaveBeenCalledWith(expect.anything(), caller, surveyId, action);

    const bad = await surveyRoutes[`${action}Survey`](send("POST", `/surveys/x/${action}`), at({ survey_id: "x" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { code: "invalid_request", message: "survey_id must be a UUID." } });
    expect(domain.changeSurveyForApi).toHaveBeenCalledTimes(1);
  });

  it("gives the domain's refusal of a change as it is", async () => {
    domain.changeSurveyForApi.mockRejectedValue(conflict("Publish the survey before it can run."));
    const refused = await surveyRoutes.pauseSurvey(send("POST", `/surveys/${surveyId}/pause`), at({ survey_id: surveyId }));
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: { code: "conflict", message: "Publish the survey before it can run." } });
    domain.changeSurveyForApi.mockRejectedValue(notFound("Survey"));
    const missing = await surveyRoutes.archiveSurvey(send("POST", `/surveys/${surveyId}/archive`), at({ survey_id: surveyId }));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: { code: "not_found", message: "Survey not found." } });
  });

  it("deletes a survey and says so, or gives the domain's refusal", async () => {
    const response = await surveyRoutes.deleteSurvey(send("DELETE", `/surveys/${surveyId}`), at({ survey_id: surveyId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { id: surveyId, deleted: true } });
    expect(domain.deleteSurveyForApi).toHaveBeenCalledWith(expect.anything(), caller, surveyId);

    domain.deleteSurveyForApi.mockRejectedValue(conflict("A published survey is archived, not deleted, so its responses are kept."));
    const kept = await surveyRoutes.deleteSurvey(send("DELETE", `/surveys/${surveyId}`), at({ survey_id: surveyId }));
    expect(kept.status).toBe(409);
    expect(await kept.json()).toEqual({ error: { code: "conflict", message: "A published survey is archived, not deleted, so its responses are kept." } });
    const bad = await surveyRoutes.deleteSurvey(send("DELETE", "/surveys/x"), at({ survey_id: "x" }));
    expect(bad.status).toBe(400);
    expect(domain.deleteSurveyForApi).toHaveBeenCalledTimes(2);
  });
});
