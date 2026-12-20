import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const domain = vi.hoisted(() => ({
  resolveApiKey: vi.fn(),
  touchApiKeyLastUsed: vi.fn(async () => undefined),
  getTextReplySettingsForApi: vi.fn(),
  updateTextReplySettingsForApi: vi.fn(),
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

import { textReplyRoutes } from "./text-reply-routes";

const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
const caller = { businessId, apiKeyId };
const authorization = "Bearer lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF";

const get = () => new Request("https://app.example.com/api/v1/text-reply-settings", { headers: { authorization } });
const patch = (body: unknown) => new Request("https://app.example.com/api/v1/text-reply-settings", { method: "PATCH", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
  domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["business:read", "business:write"] });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("v1 Answer texts", () => {
  it("answers 404 at both while the deployment doesn't answer texts, and reads nothing", async () => {
    vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "");
    for (const response of [await textReplyRoutes.getTextReplySettings(get()), await textReplyRoutes.updateTextReplySettings(patch({ mode: "always" }))]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { code: "not_found", message: "AI replies to texts are off on this deployment." } });
    }
    expect(domain.getTextReplySettingsForApi).not.toHaveBeenCalled();
    expect(domain.updateTextReplySettingsForApi).not.toHaveBeenCalled();
  });

  it("needs business:read to read and business:write to change", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["calls:read"] });
    expect(await (await textReplyRoutes.getTextReplySettings(get())).json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("business:read") } });
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["business:read"] });
    const refused = await textReplyRoutes.updateTextReplySettings(patch({ mode: "always" }));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("business:write") } });
    expect(domain.updateTextReplySettingsForApi).not.toHaveBeenCalled();
  });

  it("reads the setting, and changes it with the body checked", async () => {
    domain.getTextReplySettingsForApi.mockResolvedValue({ mode: "off", canadian_number: true });
    expect(await (await textReplyRoutes.getTextReplySettings(get())).json()).toEqual({ data: { mode: "off", canadian_number: true } });
    expect(domain.getTextReplySettingsForApi).toHaveBeenCalledWith(expect.anything(), caller);

    domain.updateTextReplySettingsForApi.mockResolvedValue({ mode: "always", canadian_number: true, kept_with_team: 2 });
    const changed = await textReplyRoutes.updateTextReplySettings(patch({ mode: "always" }));
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ data: { mode: "always", canadian_number: true, kept_with_team: 2 } });
    expect(domain.updateTextReplySettingsForApi).toHaveBeenCalledWith(expect.anything(), caller, { mode: "always" });

    // A mode the setting doesn't have, a field it doesn't take, or nothing at all is refused before anything changes.
    for (const wrong of [{ mode: "outside_hours" }, { mode: "always", receptionist_id: businessId }, {}]) {
      const response = await textReplyRoutes.updateTextReplySettings(patch(wrong));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "invalid_request" } });
    }
    expect(domain.updateTextReplySettingsForApi).toHaveBeenCalledTimes(1);
  });

  it("switches receptionists' texts, alone or with the mode, and refuses a list it can't apply as sent", async () => {
    const kitsilano = "3c9a2f61-8d4e-4b7a-9c10-2e5f6a7b8c9d";
    const frontDesk = "7e1d0c2b-4a5f-4e6d-8b9c-0a1b2c3d4e5f";
    domain.updateTextReplySettingsForApi.mockResolvedValue({ mode: "always", canadian_number: true, receptionists: [], kept_with_team: 1 });
    for (const body of [{ receptionists: [{ receptionist_id: kitsilano, answers: false }] }, { mode: "always", receptionists: [{ receptionist_id: kitsilano, answers: true }, { receptionist_id: frontDesk, answers: false }] }]) {
      const response = await textReplyRoutes.updateTextReplySettings(patch(body));
      expect(response.status).toBe(200);
      expect(domain.updateTextReplySettingsForApi).toHaveBeenLastCalledWith(expect.anything(), caller, body);
    }

    // More than a business can have.
    const many = Array.from({ length: 501 }, (_, index) => ({ receptionist_id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, answers: true }));
    for (const wrong of [
      { receptionists: [] },
      { receptionists: [{ receptionist_id: kitsilano, answers: true }, { receptionist_id: kitsilano, answers: false }] },
      { receptionists: [{ receptionist_id: "kitsilano", answers: true }] },
      { receptionists: [{ receptionist_id: kitsilano, answers: "no" }] },
      { receptionists: [{ receptionist_id: kitsilano }] },
      { receptionists: [{ receptionist_id: kitsilano, answers: true, name: "Kitsilano" }] },
      { receptionists: many },
    ]) {
      const response = await textReplyRoutes.updateTextReplySettings(patch(wrong));
      expect(response.status, JSON.stringify(wrong).slice(0, 80)).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "invalid_request" } });
    }
    expect(domain.updateTextReplySettingsForApi).toHaveBeenCalledTimes(2);
  });
});
