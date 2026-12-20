import { beforeEach, describe, expect, it, vi } from "vitest";

const domain = vi.hoisted(() => ({
  resolveApiKey: vi.fn(),
  touchApiKeyLastUsed: vi.fn(async () => undefined),
  getTextForApi: vi.fn(),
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

import { notFound } from "../../../../../packages/domain/src/server/publicApi/errors";
import { textRoutes } from "./text-routes";

const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
const textId = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const authorization = "Bearer lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF";

const get = (id: string) => textRoutes.getText(new Request(`https://app.example.com/api/v1/texts/${id}`, { headers: { authorization } }), { params: Promise.resolve({ text_id: id }) });

const text = { id: textId, conversation_id: "1b2c3d4e-5f60-4a71-8b82-9c03d14e25f6", contact_id: null, contact_phone: null, receptionist_id: "2c3d4e5f-6071-4b82-9c93-ad14e25f3607", direction: "inbound", sent_by: "customer", body: "Are you open Saturday?", status: "received", created_at: "2026-12-20T01:00:00.000Z" };

beforeEach(() => {
  vi.clearAllMocks();
  domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["texts:read"] });
});

describe("v1 texts", () => {
  it("reads one text under texts:read, whatever the deployment's AI replies", async () => {
    domain.getTextForApi.mockResolvedValue(text);
    const response = await get(textId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: text });
    expect(domain.getTextForApi).toHaveBeenCalledWith({ db: {} }, expect.objectContaining({ businessId, apiKeyId }), textId);
  });

  it("needs texts:read: messages:read is for the messages the receptionist took", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["messages:read"] });
    const response = await get(textId);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("texts:read") } });
    expect(domain.getTextForApi).not.toHaveBeenCalled();
  });

  it("refuses an id that isn't one before reading, and passes on a text that isn't there", async () => {
    const bad = await get("not-a-text");
    expect(bad.status).toBe(400);
    expect(domain.getTextForApi).not.toHaveBeenCalled();
    domain.getTextForApi.mockRejectedValue(notFound("Text"));
    const missing = await get(textId);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "not_found" } });
  });
});
