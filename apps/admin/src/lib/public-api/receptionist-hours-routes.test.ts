import { beforeEach, describe, expect, it, vi } from "vitest";

const domain = vi.hoisted(() => ({
  resolveApiKey: vi.fn(),
  touchApiKeyLastUsed: vi.fn(async () => undefined),
  getReceptionistHoursForApi: vi.fn(),
  replaceReceptionistHoursForApi: vi.fn(),
  deleteReceptionistHoursForApi: vi.fn(),
}));

vi.mock("../domain-context", () => ({ createWorkerDomainContext: () => ({ db: {} }) }));
vi.mock("../error-reporting", () => ({ reportServerError: vi.fn() }));
// CI runs these tests with a real Redis, where every file's requests share one key's per-minute budget; the limiter has its own tests.
vi.mock("./rate-limit", async (importOriginal) => ({ ...(await importOriginal<typeof import("./rate-limit")>()), enforceApiRateLimit: vi.fn(async () => ({ allowed: true, limit: 120, remaining: 119, resetAt: Math.ceil(Date.now() / 60_000) * 60 })) }));
vi.mock("@lobbystack/domain", async () => ({
  ...(await import("../../../../../packages/domain/src/server/publicApi/errors")),
  ...(await import("../../../../../packages/domain/src/server/publicApi/idempotency")),
  ...(await import("../../../../../packages/domain/src/server/publicApi/platformKeys")),
  bearerToken: (await import("../../../../../packages/domain/src/server/publicApi/apiKeys")).bearerToken,
  ...domain,
}));

import { receptionistHoursRoutes } from "./receptionist-hours-routes";

const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
const receptionistId = "7c1e0c52-6f0b-4a56-9d0e-2f5b8a1c3d4e";
const caller = { businessId, apiKeyId };
const authorization = "Bearer lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF";
const path = `/receptionists/${receptionistId}/hours`;
const saturday = { day: "saturday", open: "10:00", close: "14:00" };
const HOURS = { own: true, hours: [saturday] };

const request = (method: string, body?: unknown) => new Request(`https://app.example.com/api/v1${path}`, { method, headers: { authorization, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const at = (id = receptionistId) => ({ params: Promise.resolve({ receptionist_id: id }) });

beforeEach(() => {
  vi.clearAllMocks();
  domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["business:read", "business:write"] });
});

describe("v1 receptionist opening hours", () => {
  it("reads a receptionist's week with business:read, and replaces or removes it only with business:write", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["business:read"] });
    domain.getReceptionistHoursForApi.mockResolvedValue(HOURS);
    const read = await receptionistHoursRoutes.getReceptionistHours(request("GET"), at());
    expect(await read.json()).toEqual({ data: HOURS });
    expect(domain.getReceptionistHoursForApi).toHaveBeenCalledWith(expect.anything(), caller, receptionistId);

    for (const response of [await receptionistHoursRoutes.replaceReceptionistHours(request("PATCH", { hours: [saturday] }), at()), await receptionistHoursRoutes.deleteReceptionistHours(request("DELETE"), at())]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("business:write") } });
    }
    expect(domain.replaceReceptionistHoursForApi).not.toHaveBeenCalled();
    expect(domain.deleteReceptionistHoursForApi).not.toHaveBeenCalled();

    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["calls:read"] });
    expect((await receptionistHoursRoutes.getReceptionistHours(request("GET"), at())).status).toBe(403);
  });

  it("sends a week the contract takes, and refuses one it doesn't before anything changes", async () => {
    domain.replaceReceptionistHoursForApi.mockResolvedValue(HOURS);
    const response = await receptionistHoursRoutes.replaceReceptionistHours(request("PATCH", { hours: [saturday] }), at(receptionistId.toUpperCase()));
    expect(await response.json()).toEqual({ data: HOURS });
    // The domain finds the receptionist whatever the id's case.
    expect(domain.replaceReceptionistHoursForApi).toHaveBeenCalledWith(expect.anything(), caller, receptionistId.toUpperCase(), { hours: [saturday] });

    // An empty week is a DELETE, not a PATCH; a day by number, a time past midnight, a field it doesn't know and a bare list are refused.
    for (const wrong of [{ hours: [] }, { hours: [{ ...saturday, day: 6 }] }, { hours: [{ ...saturday, close: "25:00" }] }, { hours: [saturday], own: true }, [saturday]]) {
      const refused = await receptionistHoursRoutes.replaceReceptionistHours(request("PATCH", wrong), at());
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { code: "invalid_request" } });
    }
    expect(domain.replaceReceptionistHoursForApi).toHaveBeenCalledTimes(1);
  });

  it("removes a receptionist's own week, and checks the receptionist id is a UUID first", async () => {
    domain.deleteReceptionistHoursForApi.mockResolvedValue({ id: receptionistId, deleted: true });
    const removed = await receptionistHoursRoutes.deleteReceptionistHours(request("DELETE"), at());
    expect(await removed.json()).toEqual({ data: { id: receptionistId, deleted: true } });
    expect(domain.deleteReceptionistHoursForApi).toHaveBeenCalledWith(expect.anything(), caller, receptionistId);

    const bad = await receptionistHoursRoutes.getReceptionistHours(request("GET"), at("front-desk"));
    expect(await bad.json()).toEqual({ error: { code: "invalid_request", message: "receptionist_id must be a UUID.", details: [{ path: "receptionist_id", message: "Must be a UUID." }] } });
    expect(domain.getReceptionistHoursForApi).not.toHaveBeenCalled();
  });

  it("passes the API's refusals on as they come", async () => {
    const { PublicApiError } = await import("../../../../../packages/domain/src/server/publicApi/errors");
    const message = "The default receptionist answers for the business, so it keeps the business's opening hours. Change those in Basic settings.";
    domain.replaceReceptionistHoursForApi.mockRejectedValue(new PublicApiError(409, "conflict", message));
    const refused = await receptionistHoursRoutes.replaceReceptionistHours(request("PATCH", { hours: [saturday] }), at());
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: { code: "conflict", message } });
  });
});
