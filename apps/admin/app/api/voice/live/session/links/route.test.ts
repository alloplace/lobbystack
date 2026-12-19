import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.hoisted(() => vi.fn());
const addresses = vi.hoisted(() => vi.fn());

vi.mock("@/lib/live-prototype", () => ({ requireLivePrototype: vi.fn() }));
vi.mock("@/lib/domain-context", () => ({ createWorkerDomainContext: () => ({ db: {} }) }));
vi.mock("@lobbystack/domain", () => ({ listCallInfoPackageLinks: list }));
vi.mock("@/lib/call-web-addresses", () => ({ readCallWebAddresses: addresses }));

import { callLinksToken } from "@/lib/live-web-call";
import { POST } from "./route";

const businessId = "00000000-0000-4000-8000-000000000001";
const callId = "00000000-0000-4000-8000-000000000002";

function read(body: unknown) {
  return POST(new Request("https://internal.example/api/voice/live/session/links", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("INTERNAL_SERVICE_SECRET", "test-secret");
  vi.stubEnv("PACKAGES_ENABLED", "true");
  vi.stubEnv("APP_BASE_URL", "https://admin.lobbystack.test/");
  list.mockResolvedValue([]);
  addresses.mockResolvedValue([]);
});
afterEach(() => { vi.unstubAllEnvs(); });

// docs/features/info-packages.md#show-a-link-during-a-website-call
describe("POST /api/voice/live/session/links", () => {
  it("gives the chat window the links its call showed, on the deployment's own download page", async () => {
    list.mockResolvedValue([{ packageName: "Brochure", token: "AbCdEfGhIjKlMnOpQrStUvWxYz_-0123", expiresAt: new Date("2026-12-20T00:00:00Z") }]);
    const response = await read({ token: callLinksToken({ businessId, callId }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ links: [{ packageName: "Brochure", url: "https://admin.lobbystack.test/d/AbCdEfGhIjKlMnOpQrStUvWxYz_-0123" }], addresses: [] });
    expect(list).toHaveBeenCalledWith(expect.anything(), { businessId, callId });
  });

  // docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat
  it("gives the chat window the web addresses its call showed", async () => {
    addresses.mockResolvedValue([{ label: "Sign-up page", url: "https://example.com/signup" }]);
    const response = await read({ token: callLinksToken({ businessId, callId }) });
    await expect(response.json()).resolves.toEqual({ links: [], addresses: [{ label: "Sign-up page", url: "https://example.com/signup" }] });
    expect(addresses).toHaveBeenCalledWith(callId);
  });

  it("leaves the addresses out when Redis doesn't answer, so the window keeps those it shows", async () => {
    addresses.mockResolvedValue(undefined);
    const response = await read({ token: callLinksToken({ businessId, callId }) });
    await expect(response.json()).resolves.toEqual({ links: [] });
  });

  it("refuses a body without a token, and a token this deployment didn't sign", async () => {
    expect((await read({})).status).toBe(400);
    expect((await read({ token: 42 })).status).toBe(400);
    const token = callLinksToken({ businessId, callId });
    const response = await read({ token: token.replace(callId, "00000000-0000-4000-8000-000000000003") });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "forbidden" });
    expect(list).not.toHaveBeenCalled();
    expect(addresses).not.toHaveBeenCalled();
  });

  it("lists no package link while packages are switched off, and still the web addresses", async () => {
    vi.stubEnv("PACKAGES_ENABLED", "false");
    addresses.mockResolvedValue([{ label: "Docs", url: "https://example.com/docs" }]);
    const response = await read({ token: callLinksToken({ businessId, callId }) });
    await expect(response.json()).resolves.toEqual({ links: [], addresses: [{ label: "Docs", url: "https://example.com/docs" }] });
    expect(list).not.toHaveBeenCalled();
  });
});
