import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What the Sent log's routes and the editor's test send read and hand to the
// domain; what each send does is covered by sending.integration.test.ts.
const fixture = vi.hoisted(() => ({ options: vi.fn(), list: vi.fn(), limits: vi.fn(), waiting: vi.fn(), resend: vi.fn(), turnOff: vi.fn(), send: vi.fn(), byHand: vi.fn(), dismiss: vi.fn() }));
const tx = vi.hoisted(() => ({ name: "tx" }));
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  withOperatorTransaction: async (_request: Request, callback: (input: unknown) => unknown, options: unknown) => {
    fixture.options(options);
    return await callback({ session: { user: { id: "owner", email: "robin@example.com", name: "Robin Owner" } }, businessId: "business", tx });
  },
}));
vi.mock("@lobbystack/domain", async (original) => ({
  ...await original<typeof import("@lobbystack/domain")>(),
  listInfoPackageDeliveriesInTransaction: fixture.list,
  loadInfoPackageLimits: fixture.limits,
  countInfoPackageRequestsInTransaction: fixture.waiting,
  sendInfoPackageByHandInTransaction: fixture.byHand,
  dismissInfoPackageRequestInTransaction: fixture.dismiss,
  resendInfoPackageDeliveryInTransaction: fixture.resend,
  turnOffInfoPackageLinkInTransaction: fixture.turnOff,
  requestInfoPackageSendInTransaction: fixture.send,
}));
import { POST as sendTest } from "../packages/[packageId]/test/route";
import { POST as act } from "./[deliveryId]/route";
import { GET, POST as sendByHand } from "./route";

const PACKAGE = "00000000-0000-4000-8000-0000000000a1";
const DELIVERY = "00000000-0000-4000-8000-0000000000d1";
const CONTACT = "00000000-0000-4000-8000-0000000000c1";
const page = { deliveries: [{ id: DELIVERY, packageName: "Move-in package", status: "sent" }], nextCursor: "next" };
const post = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(`http://localhost:3000${path}`, { method: "POST", body: JSON.stringify(body), headers });

beforeEach(() => {
  vi.stubEnv("PACKAGES_ENABLED", "true");
  fixture.list.mockResolvedValue(page);
  fixture.limits.mockResolvedValue({ retentionDays: 365 });
  fixture.waiting.mockResolvedValue(2);
  fixture.byHand.mockResolvedValue({ status: "queued", deliveryId: "hand", packageName: "Move-in package", to: "j•••@example.com" });
  fixture.dismiss.mockResolvedValue(undefined);
  fixture.resend.mockResolvedValue({ status: "queued", deliveryId: "new", packageName: "Move-in package", to: "j•••@example.com" });
  fixture.turnOff.mockResolvedValue({ id: DELIVERY, linkState: "off" });
  fixture.send.mockResolvedValue({ status: "queued", deliveryId: "test", packageName: "Move-in package", to: "r•••@example.com" });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("the Sent log", () => {
  it("lists a page of the business's package emails to anyone on the team, with how long they're kept and how many requests wait", async () => {
    const response = await GET(new Request(`http://localhost:3000/api/package-deliveries?cursor=abc&packageId=${PACKAGE}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...page, retentionDays: 365, waiting: 2 });
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", cursor: "abc", packageId: PACKAGE });
    expect(fixture.options).toHaveBeenCalledWith(undefined);
  });

  it("keeps one contact's rows, or the requests only, as few as asked", async () => {
    await GET(new Request(`http://localhost:3000/api/package-deliveries?contactId=${CONTACT}&status=requested&limit=1`));
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", contactId: CONTACT, status: "requested", limit: 1 });
  });

  it("refuses a filter that isn't an ID or a status, and answers 404 while packages are off", async () => {
    expect((await GET(new Request("http://localhost:3000/api/package-deliveries?packageId=1"))).status).toBe(400);
    expect((await (await GET(new Request("http://localhost:3000/api/package-deliveries?contactId=1"))).json()).code).toBe("invalid_contact");
    expect((await (await GET(new Request("http://localhost:3000/api/package-deliveries?status=lost"))).json()).code).toBe("invalid_status");
    expect((await (await GET(new Request("http://localhost:3000/api/package-deliveries?limit=500"))).json()).code).toBe("invalid_limit");
    vi.stubEnv("PACKAGES_ENABLED", "false");
    expect((await GET(new Request("http://localhost:3000/api/package-deliveries"))).status).toBe(404);
    expect(fixture.list).not.toHaveBeenCalled();
  });

  it("sends a package again, or turns a link off, for everyone on the team but viewers", async () => {
    const params = { params: Promise.resolve({ deliveryId: DELIVERY }) };
    const again = await act(post(`/api/package-deliveries/${DELIVERY}`, { action: "resend" }), params);
    expect(await again.json()).toEqual({ sentTo: "j•••@example.com", deliveryId: "new" });
    expect(fixture.resend).toHaveBeenCalledWith(tx, { businessId: "business", actorUserId: "owner", deliveryId: DELIVERY });
    const off = await act(post(`/api/package-deliveries/${DELIVERY}`, { action: "turnLinkOff" }), params);
    expect(await off.json()).toEqual({ delivery: { id: DELIVERY, linkState: "off" } });
    expect(fixture.options.mock.calls).toEqual([[{ minimumRole: "scheduler" }], [{ minimumRole: "scheduler" }]]);
    expect((await act(post(`/api/package-deliveries/${DELIVERY}`, { action: "delete" }), params)).status).toBe(400);
  });

  it("dismisses a request that wasn't sent, for everyone on the team but viewers", async () => {
    const params = { params: Promise.resolve({ deliveryId: DELIVERY }) };
    const response = await act(post(`/api/package-deliveries/${DELIVERY}`, { action: "dismiss" }), params);
    expect(await response.json()).toEqual({ dismissed: true });
    expect(fixture.dismiss).toHaveBeenCalledWith(tx, { businessId: "business", actorUserId: "owner", deliveryId: DELIVERY });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "scheduler" });
  });

  it("says why a send again was refused, by a code the page translates", async () => {
    const params = { params: Promise.resolve({ deliveryId: DELIVERY }) };
    for (const [reason, status, code] of [["unsubscribed", 409, "info_package_unsubscribed"], ["recipient_limit", 429, "info_package_rate_limited"], ["monthly_limit", 429, "info_package_monthly_limit"], ["sending_paused", 409, "info_package_paused"]] as const) {
      fixture.resend.mockResolvedValueOnce({ status: "refused", reason });
      const response = await act(post(`/api/package-deliveries/${DELIVERY}`, { action: "resend" }), params);
      expect(response.status, reason).toBe(status);
      expect((await response.json()).code, reason).toBe(code);
    }
  });
});

describe("a test from a package's editor", () => {
  const params = { params: Promise.resolve({ packageId: PACKAGE }) };

  it("goes to the signed-in owner or admin, in their dashboard's language, and says where", async () => {
    const response = await sendTest(post(`/api/packages/${PACKAGE}/test`, {}, { "x-lobbystack-locale": "fr", "x-lobbystack-locale-source": "header" }), params);
    expect(await response.json()).toEqual({ sentTo: "r•••@example.com", deliveryId: "test" });
    expect(fixture.send).toHaveBeenCalledWith(tx, { businessId: "business", packageId: PACKAGE, email: "robin@example.com", firstName: "Robin", channel: "dashboard", request: "test", requestedByUserId: "owner", locale: "fr" });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
  });

  it("goes in the language the editor previews when it names one, and refuses one the email can't speak", async () => {
    await sendTest(post(`/api/packages/${PACKAGE}/test`, { locale: "es" }, { "x-lobbystack-locale": "fr", "x-lobbystack-locale-source": "header" }), params);
    expect(fixture.send).toHaveBeenCalledWith(tx, expect.objectContaining({ locale: "es" }));
    const refused = await sendTest(post(`/api/packages/${PACKAGE}/test`, { locale: "de" }), params);
    expect(refused.status).toBe(400);
    expect((await refused.json()).code).toBe("invalid_locale");
    expect(fixture.send).toHaveBeenCalledTimes(1);
  });

  it("says why a test was refused, and finds no package by an ID that isn't one", async () => {
    fixture.send.mockResolvedValueOnce({ status: "refused", reason: "test_limit" });
    const limited = await sendTest(post(`/api/packages/${PACKAGE}/test`, {}), params);
    expect(limited.status).toBe(429);
    expect((await limited.json()).code).toBe("info_package_test_limit");
    fixture.send.mockResolvedValueOnce({ status: "refused", reason: "not_ready" });
    expect((await (await sendTest(post(`/api/packages/${PACKAGE}/test`, {}), params)).json()).code).toBe("info_package_not_ready");
    const missing = await sendTest(post("/api/packages/1/test", {}), { params: Promise.resolve({ packageId: "1" }) });
    expect(missing.status).toBe(404);
  });
});

describe("the team's Send a package", () => {
  it("sends a package to the address the team typed, for everyone on the team but viewers", async () => {
    const response = await sendByHand(post("/api/package-deliveries", { packageId: PACKAGE, email: " jo@example.com ", firstName: "Jo", contactId: CONTACT }));
    expect(await response.json()).toEqual({ sentTo: "j•••@example.com", deliveryId: "hand" });
    expect(fixture.byHand).toHaveBeenCalledWith(tx, { businessId: "business", actorUserId: "owner", email: "jo@example.com", firstName: "Jo", packageId: PACKAGE, contactId: CONTACT });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "scheduler" });
  });

  it("sends a request that wasn't sent, and says why a send was refused", async () => {
    await sendByHand(post("/api/package-deliveries", { requestId: DELIVERY, email: "jo@example.com" }));
    expect(fixture.byHand).toHaveBeenCalledWith(tx, { businessId: "business", actorUserId: "owner", email: "jo@example.com", requestId: DELIVERY });
    fixture.byHand.mockResolvedValueOnce({ status: "refused", reason: "sending_paused" });
    const paused = await sendByHand(post("/api/package-deliveries", { requestId: DELIVERY, email: "jo@example.com" }));
    expect(paused.status).toBe(409);
    expect((await paused.json()).code).toBe("info_package_paused");
  });

  it("refuses a body without an address or a package before asking the database", async () => {
    expect((await (await sendByHand(post("/api/package-deliveries", { packageId: PACKAGE, email: "jo at example" }))).json()).code).toBe("invalid_email");
    expect((await (await sendByHand(post("/api/package-deliveries", { email: "jo@example.com" }))).json()).code).toBe("invalid_package");
    expect(fixture.byHand).not.toHaveBeenCalled();
  });
});
