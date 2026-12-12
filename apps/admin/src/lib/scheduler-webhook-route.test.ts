import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ receive: vi.fn(), report: vi.fn() }));

vi.mock("@lobbystack/domain", () => ({ receiveSchedulerWebhook: mocks.receive }));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({ role: "app" }) }));
vi.mock("@/lib/error-reporting", () => ({ reportServerError: mocks.report }));

import { POST as calcom } from "../../app/api/webhooks/calcom/[businessId]/[connectionId]/route";
import { POST as calendly } from "../../app/api/webhooks/calendly/[businessId]/[connectionId]/route";

const businessId = "8d1f3c2a-5b6e-4f70-9a81-b2c3d4e5f607";
const connectionId = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
const body = JSON.stringify({ triggerEvent: "BOOKING_CANCELLED", payload: { uid: "booking-1" } });
const params = (ids: { businessId: string; connectionId: string } = { businessId, connectionId }) => ({ params: Promise.resolve(ids) });
const delivery = (provider: string, text = body, headers: Record<string, string> = {}) =>
  new Request(`https://app.example.test/api/webhooks/${provider}/${businessId}/${connectionId}`, { method: "POST", body: text, headers: { "content-type": "application/json", "x-cal-signature-256": "signature", ...headers } });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.receive.mockResolvedValue("queued");
  mocks.report.mockResolvedValue(undefined);
});

describe("scheduler webhooks", () => {
  it("hands a delivery to its connection with the raw body and headers, from the dashboard's role", async () => {
    const response = await calcom(delivery("calcom"), params());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ accepted: true, queued: true });
    expect(mocks.receive).toHaveBeenCalledWith({ role: "app" }, { provider: "calcom", businessId, connectionId, rawBody: body, headers: expect.any(Headers) });
    expect((mocks.receive.mock.calls[0]![1] as { headers: Headers }).headers.get("x-cal-signature-256")).toBe("signature");
  });

  it("answers 200 to a signed delivery about bookings LobbyStack didn't make, so the scheduler stops sending it", async () => {
    mocks.receive.mockResolvedValue("ignored");
    const response = await calendly(delivery("calendly"), params());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ accepted: true, queued: false });
    expect(mocks.receive).toHaveBeenCalledWith({ role: "app" }, expect.objectContaining({ provider: "calendly" }));
  });

  it("refuses a signature or connection that doesn't match", async () => {
    mocks.receive.mockResolvedValue("invalid");
    const response = await calcom(delivery("calcom"), params());
    expect(response.status).toBe(401);
  });

  it("answers 404 to an address that names no connection, without reading it", async () => {
    expect((await calcom(delivery("calcom"), params({ businessId: "not-a-business", connectionId }))).status).toBe(404);
    expect((await calendly(delivery("calendly"), params({ businessId, connectionId: "1' or 1=1" }))).status).toBe(404);
    expect(mocks.receive).not.toHaveBeenCalled();
  });

  it("refuses a body too large to be a delivery, whatever its length header says", async () => {
    expect((await calcom(delivery("calcom", body, { "content-length": String(300 * 1024) }), params())).status).toBe(413);
    expect((await calcom(delivery("calcom", "x".repeat(257 * 1024)), params())).status).toBe(413);
    expect(mocks.receive).not.toHaveBeenCalled();
  });

  it("answers 500 with an error ID the report carries, so the scheduler sends it again", async () => {
    const failure = new Error("database unavailable");
    mocks.receive.mockRejectedValue(failure);
    const response = await calendly(delivery("calendly"), params());
    expect(response.status).toBe(500);
    const answer = await response.json() as { error: string; errorId: string };
    expect(answer).toEqual({ error: "Webhook processing failed.", errorId: expect.any(String) });
    expect(response.headers.get("x-error-id")).toBe(answer.errorId);
    await vi.waitFor(() => expect(mocks.report).toHaveBeenCalledWith(failure, { operation: "calendly.webhook", errorId: answer.errorId, route: "/api/webhooks/calendly/[businessId]/[connectionId]" }));
  });
});
