import { beforeEach, describe, expect, it, vi } from "vitest";
import { SchedulerError } from "@lobbystack/providers/schedulers/types";

const mocks = vi.hoisted(() => ({ membership: vi.fn(), list: vi.fn(), disconnect: vi.fn(), options: vi.fn(), save: vi.fn() }));

vi.mock("@lobbystack/domain", () => ({ listSchedulerConnections: mocks.list, disconnectScheduler: mocks.disconnect, schedulerLinkOptions: mocks.options, saveSchedulerLinks: mocks.save }));
vi.mock("@/lib/api-helpers", () => ({
  withOperatorTransaction: mocks.membership,
  asApiResponse: (error: unknown) => error instanceof Response ? error : Response.json({ error: "Request failed." }, { status: 500 }),
  jsonError: (message: string, status = 400, code?: string) => Response.json({ error: message, ...(code ? { code } : {}) }, { status }),
}));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({ role: "app" }), createSchedulerDomainContext: () => ({ role: "dashboard" }) }));

import { GET as list } from "./route";
import { DELETE as disconnect } from "./[connectionId]/route";
import { GET as linkOptions, PUT as saveLinks } from "./[connectionId]/links/route";

const businessId = "8d1f3c2a-5b6e-4f70-9a81-b2c3d4e5f607";
const connectionId = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
const serviceId = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const operator = { userId: "user-1", businessId };
const params = (id = connectionId) => ({ params: Promise.resolve({ connectionId: id }) });
const request = (path: string, init?: RequestInit) => new Request(`https://app.example.test${path}?businessId=${businessId}`, init);
const put = (payload: unknown) => request(`/api/schedulers/${connectionId}/links`, { method: "PUT", body: JSON.stringify(payload), headers: { "content-type": "application/json" } });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.membership.mockImplementation(async (_request: Request, run: (input: unknown) => unknown) => await run({ session: { user: { id: "user-1" } }, businessId, tx: {} }));
  mocks.list.mockResolvedValue([{ id: connectionId, provider: "calcom" }]);
  mocks.disconnect.mockResolvedValue(undefined);
  mocks.options.mockResolvedValue({ eventTypes: [], services: [] });
  mocks.save.mockResolvedValue(undefined);
});

describe("the dashboard's scheduler routes", () => {
  it("lists the business's schedulers for an owner or admin", async () => {
    const response = await list(request("/api/schedulers"));
    await expect(response.json()).resolves.toEqual({ connections: [{ id: connectionId, provider: "calcom" }] });
    expect(mocks.membership).toHaveBeenCalledWith(expect.any(Request), expect.any(Function), { minimumRole: "business_admin" });
    expect(mocks.list).toHaveBeenCalledWith({ role: "app" }, operator);
  });

  it("disconnects with the dashboard context that hands the webhook to the worker's role", async () => {
    const response = await disconnect(request(`/api/schedulers/${connectionId}`, { method: "DELETE" }), params());
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(mocks.membership).toHaveBeenCalledWith(expect.any(Request), expect.any(Function), { minimumRole: "business_admin" });
    expect(mocks.disconnect).toHaveBeenCalledWith({ role: "dashboard" }, { ...operator, connectionId });
  });

  it("answers 404 to an id that can't be a connection, before any membership check", async () => {
    for (const response of [
      await disconnect(request("/api/schedulers/x", { method: "DELETE" }), params("x")),
      await linkOptions(request("/api/schedulers/x/links"), params("x")),
    ]) {
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toEqual({ error: "Scheduler connection not found.", code: "not_found" });
    }
    expect(mocks.membership).not.toHaveBeenCalled();
  });

  it("reads the event types and services, and saves the links an owner chose", async () => {
    await expect((await linkOptions(request(`/api/schedulers/${connectionId}/links`), params())).json()).resolves.toEqual({ eventTypes: [], services: [] });
    expect(mocks.options).toHaveBeenCalledWith({ role: "dashboard" }, { ...operator, connectionId });
    const links = [{ serviceId, eventTypeId: "event-1" }, { serviceId: "5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9", eventTypeId: null }];
    const response = await saveLinks(put({ links }), params());
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(mocks.save).toHaveBeenCalledWith({ role: "dashboard" }, { ...operator, connectionId, links });
  });

  it("refuses links it can't read, naming the field", async () => {
    const empty = await saveLinks(put({ links: [] }), params());
    expect(empty.status).toBe(400);
    const notAService = await saveLinks(put({ links: [{ serviceId: "service", eventTypeId: "event-1" }] }), params());
    expect(notAService.status).toBe(400);
    await expect(notAService.json()).resolves.toMatchObject({ code: "invalid_request", error: expect.stringContaining("links.0.serviceId") });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each([
    ["unavailable", 503, "Cal.com isn't available on this deployment."],
    ["reconnect", 409, "Calendly needs to be connected again."],
    ["limit", 429, "Cal.com is limiting requests. Try again shortly."],
    ["rejected", 400, "LobbyStack can't book \"Paid session\": it takes a payment."],
  ] as const)("answers a scheduler's %s refusal with its own status and code", async (kind, status, message) => {
    mocks.options.mockRejectedValue(new SchedulerError(kind, message));
    const response = await linkOptions(request(`/api/schedulers/${connectionId}/links`), params());
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: message, code: `scheduler_${kind}` });
  });
});
