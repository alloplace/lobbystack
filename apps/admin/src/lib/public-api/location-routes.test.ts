import { beforeEach, describe, expect, it, vi } from "vitest";

const domain = vi.hoisted(() => ({
  resolveApiKey: vi.fn(),
  touchApiKeyLastUsed: vi.fn(async () => undefined),
  getReceptionistLocationForApi: vi.fn(),
  updateReceptionistLocationForApi: vi.fn(),
  deleteReceptionistLocationForApi: vi.fn(),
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

import { locationRoutes } from "./location-routes";

const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
const receptionistId = "7c1e0c52-6f0b-4a56-9d0e-2f5b8a1c3d4e";
const caller = { businessId, apiKeyId };
const authorization = "Bearer lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF";
const path = `/receptionists/${receptionistId}/location`;
const LOCATION = { unit_number: "1504", street_number: "100", street_name: "Sample Street", city: "Vancouver", state_or_province: "BC", postal_code: "V6C 0A1", country_code: "CA", summary: null, updated_at: "2026-12-16T08:00:00.000Z" };

const request = (method: string, body?: unknown) => new Request(`https://app.example.com/api/v1${path}`, { method, headers: { authorization, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const at = (id = receptionistId) => ({ params: Promise.resolve({ receptionist_id: id }) });

beforeEach(() => {
  vi.clearAllMocks();
  domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["business:read", "business:write"] });
});

describe("v1 receptionist locations", () => {
  it("reads a location with business:read, and changes or removes it only with business:write", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["business:read"] });
    domain.getReceptionistLocationForApi.mockResolvedValue(LOCATION);
    const read = await locationRoutes.getReceptionistLocation(request("GET"), at());
    expect(await read.json()).toEqual({ data: LOCATION });
    expect(domain.getReceptionistLocationForApi).toHaveBeenCalledWith(expect.anything(), caller, receptionistId);

    for (const response of [await locationRoutes.updateReceptionistLocation(request("PATCH", { city: "Burnaby" }), at()), await locationRoutes.deleteReceptionistLocation(request("DELETE"), at())]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("business:write") } });
    }
    expect(domain.updateReceptionistLocationForApi).not.toHaveBeenCalled();
    expect(domain.deleteReceptionistLocationForApi).not.toHaveBeenCalled();

    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["calls:read"] });
    expect((await locationRoutes.getReceptionistLocation(request("GET"), at())).status).toBe(403);
  });

  it("sends a change cleaned by the contract, and refuses a body the contract doesn't take before anything changes", async () => {
    domain.updateReceptionistLocationForApi.mockResolvedValue(LOCATION);
    const response = await locationRoutes.updateReceptionistLocation(request("PATCH", { street_name: "  Sample  Street ", unit_number: "", country_code: "ca" }), at(receptionistId.toUpperCase()));
    expect(await response.json()).toEqual({ data: LOCATION });
    // The domain finds the receptionist whatever the id's case.
    expect(domain.updateReceptionistLocationForApi).toHaveBeenCalledWith(expect.anything(), caller, receptionistId.toUpperCase(), { street_name: "Sample Street", unit_number: null, country_code: "CA" });

    for (const wrong of [{ street: "Sample Street" }, { country_code: "Canada" }, { summary: "x".repeat(2_001) }, ["city"]]) {
      const refused = await locationRoutes.updateReceptionistLocation(request("PATCH", wrong), at());
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { code: "invalid_request" } });
    }
    expect(domain.updateReceptionistLocationForApi).toHaveBeenCalledTimes(1);
  });

  it("removes a location, and checks the receptionist id is a UUID first", async () => {
    domain.deleteReceptionistLocationForApi.mockResolvedValue({ id: receptionistId, deleted: true });
    const removed = await locationRoutes.deleteReceptionistLocation(request("DELETE"), at());
    expect(await removed.json()).toEqual({ data: { id: receptionistId, deleted: true } });
    expect(domain.deleteReceptionistLocationForApi).toHaveBeenCalledWith(expect.anything(), caller, receptionistId);

    const bad = await locationRoutes.getReceptionistLocation(request("GET"), at("front-desk"));
    expect(await bad.json()).toEqual({ error: { code: "invalid_request", message: "receptionist_id must be a UUID.", details: [{ path: "receptionist_id", message: "Must be a UUID." }] } });
    expect(domain.getReceptionistLocationForApi).not.toHaveBeenCalled();
  });

  it("passes the API's refusals on with the field they name", async () => {
    const { PublicApiError } = await import("../../../../../packages/domain/src/server/publicApi/errors");
    domain.updateReceptionistLocationForApi.mockRejectedValue(new PublicApiError(400, "invalid_request", "Use a Canadian postal code, such as V6C 0A1.", [{ path: "postal_code", message: "Use a Canadian postal code, such as V6C 0A1.", code: "postal_code" }]));
    const refused = await locationRoutes.updateReceptionistLocation(request("PATCH", { postal_code: "12345" }), at());
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: { code: "invalid_request", message: "Use a Canadian postal code, such as V6C 0A1.", details: [{ path: "postal_code", message: "Use a Canadian postal code, such as V6C 0A1.", code: "postal_code" }] } });
  });
});
