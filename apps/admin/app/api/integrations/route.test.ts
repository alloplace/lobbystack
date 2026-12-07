import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  operator: vi.fn(),
  list: vi.fn(),
  staff: vi.fn(),
  discover: vi.fn(),
  select: vi.fn(),
  assign: vi.fn(),
  refresh: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock("@lobbystack/domain", () => ({
  listCalendarConnections: mocks.list,
  listCalendarStaff: mocks.staff,
  discoverCalendars: mocks.discover,
  selectCalendar: mocks.select,
  assignCalendarStaff: mocks.assign,
  refreshCalendar: mocks.refresh,
  disconnectCalendar: mocks.disconnect,
  resolveCalendarAccessToken: vi.fn(),
}));
vi.mock("@lobbystack/providers", () => ({ SecretBox: class { decrypt(value: string) { return value; } encrypt(value: string) { return value; } } }));
vi.mock("@/lib/api-helpers", () => ({
  requireApiSession: mocks.session,
  withOperatorTransaction: mocks.operator,
  businessIdFromRequest: (request: Request) => new URL(request.url).searchParams.get("businessId"),
  readJson: async (request: Request) => await request.json() as unknown,
  asApiResponse: (error: unknown) => error instanceof Response ? error : Response.json({ error: "Request failed." }, { status: 500 }),
  jsonError: (message: string, status = 400, code?: string) => Response.json({ error: message, ...(code ? { code } : {}) }, { status }),
}));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({}), createWorkerDomainContext: () => ({}) }));
vi.mock("@/lib/google-calendar-provider", () => ({ googleCalendarProvider: () => ({ refreshAccessToken: vi.fn(), listCalendars: vi.fn() }) }));

import { DELETE, GET, PATCH, POST } from "./route";

const connection = { id: "connection-1", provider: "google", externalAccountId: "account", staffId: null, selectedCalendarId: "calendar-1", status: "connected", lastSyncError: null, lastSyncedAt: null, createdAt: new Date(0), updatedAt: new Date(0) };
const url = "https://app.example.test/api/integrations?businessId=business-1";
const send = (method: "PATCH" | "POST", body: unknown) => new Request(url, { method, body: JSON.stringify(body) });
const setGoogle = (configured: boolean) => {
  vi.stubEnv("GOOGLE_CLIENT_ID", configured ? "client" : "");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", configured ? "secret" : "");
  vi.stubEnv("GOOGLE_REDIRECT_URI", "https://app.example.test/api/calendar/google/callback");
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ENCRYPTION_KEY", "calendar-test-key");
  mocks.session.mockResolvedValue({ user: { id: "user-1" } });
  mocks.operator.mockResolvedValue({ businessId: "business-1", billing: [], phones: [{ count: 0 }] });
  mocks.list.mockResolvedValue([connection]);
  mocks.staff.mockResolvedValue([]);
  mocks.discover.mockResolvedValue([{ id: "calendar-1", summary: "Bookings", primary: true, accessRole: "owner", selected: true }]);
});
afterEach(() => vi.unstubAllEnvs());

describe("a calendar connected before the Google variables went away", () => {
  it("is listed without asking Google, so the page shows it as not set up instead of a failure", async () => {
    setGoogle(false);
    const body = await (await GET(new Request(url))).json() as { calendarConnections: Array<{ id: string }>; calendarOptions: unknown[]; discoveryError: string | null };
    expect(body.calendarConnections.map((row) => row.id)).toEqual(["connection-1"]);
    expect(body.calendarOptions).toEqual([]);
    expect(body.discoveryError).toBeNull();
    expect(mocks.discover).not.toHaveBeenCalled();
  });

  it("still lists the calendars from Google where it is set up", async () => {
    setGoogle(true);
    const body = await (await GET(new Request(url))).json() as { calendarConnections: Array<{ selectedCalendarSummary: string | null }>; discoveryError: string | null };
    expect(mocks.discover).toHaveBeenCalledTimes(1);
    expect(body.calendarConnections[0]?.selectedCalendarSummary).toBe("Bookings");
    expect(body.discoveryError).toBeNull();
  });

  it("can't pick a calendar or sync, but can change its team member and be disconnected", async () => {
    setGoogle(false);
    const picked = await PATCH(send("PATCH", { connectionId: "connection-1", calendarId: "calendar-1" }));
    expect(picked.status).toBe(403);
    await expect(picked.json()).resolves.toEqual({ error: "Google Calendar isn't available on this deployment.", code: "google_calendar_unavailable" });
    expect(mocks.operator).toHaveBeenCalledWith(expect.any(Request), expect.any(Function), { minimumRole: "business_admin" });
    expect(mocks.discover).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();

    const refreshed = await POST(send("POST", { connectionId: "connection-1" }));
    expect(refreshed.status).toBe(403);
    expect(mocks.refresh).not.toHaveBeenCalled();

    expect((await PATCH(send("PATCH", { connectionId: "connection-1", staffId: null }))).status).toBe(200);
    expect(mocks.assign).toHaveBeenCalledWith({}, { userId: "user-1", businessId: "business-1", connectionId: "connection-1", staffId: null });
    expect((await DELETE(new Request(`${url}&connectionId=connection-1`, { method: "DELETE" }))).status).toBe(200);
    expect(mocks.disconnect).toHaveBeenCalledWith({}, { userId: "user-1", businessId: "business-1", connectionId: "connection-1" });
  });

  it("picks a calendar and syncs as before where Google is set up", async () => {
    setGoogle(true);
    expect((await PATCH(send("PATCH", { connectionId: "connection-1", calendarId: "calendar-1" }))).status).toBe(200);
    expect(mocks.select).toHaveBeenCalledWith({}, { userId: "user-1", businessId: "business-1", connectionId: "connection-1", calendarId: "calendar-1" });
    expect((await POST(send("POST", { connectionId: "connection-1" }))).status).toBe(200);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
});
