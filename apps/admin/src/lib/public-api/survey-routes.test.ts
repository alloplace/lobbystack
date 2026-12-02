import { beforeEach, describe, expect, it, vi } from "vitest";

const domain = vi.hoisted(() => ({
  resolveApiKey: vi.fn(),
  touchApiKeyLastUsed: vi.fn(async () => undefined),
  listSurveysForApi: vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []),
  getSurveyForApi: vi.fn(),
  listSurveyResponsesForApi: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ data: [], next_cursor: null, has_more: false })),
  getSurveyResponseForApi: vi.fn(),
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

import { notFound } from "@lobbystack/domain";

import { surveyRoutes } from "./survey-routes";

const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
const surveyId = "7c1e0c52-6f0b-4a56-9d0e-2f5b8a1c3d4e";
const responseId = "9a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const caller = { businessId, apiKeyId };

function call(path: string) {
  return new Request(`https://app.example.com/api/v1${path}`, { headers: { authorization: "Bearer lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF" } });
}
const at = <T extends string>(params: Record<T, string>) => ({ params: Promise.resolve(params) });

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
