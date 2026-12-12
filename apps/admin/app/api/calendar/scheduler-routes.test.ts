import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  membership: vi.fn(),
  session: vi.fn(),
  store: vi.fn(),
  consume: vi.fn(),
  rate: vi.fn(),
  exchange: vi.fn(),
  connect: vi.fn(),
  switchWorkspace: vi.fn(),
}));

vi.mock("@lobbystack/domain", () => ({ connectScheduler: mocks.connect, switchWorkspace: mocks.switchWorkspace }));
// The real clients build the sign-in pages; only the code exchange stays here.
vi.mock("@lobbystack/providers/schedulers/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lobbystack/providers/schedulers/access")>();
  return {
    ...actual,
    createSchedulerClients: () => {
      const clients = actual.createSchedulerClients();
      for (const client of Object.values(clients)) client.exchangeCode = mocks.exchange;
      return clients;
    },
  };
});
vi.mock("@/lib/api-helpers", () => ({
  withOperatorTransaction: mocks.membership,
  requireApiSession: mocks.session,
  asApiResponse: (error: unknown) => error instanceof Response ? error : Response.json({ error: "Request failed." }, { status: 500 }),
  jsonError: (message: string, status = 400, code?: string) => Response.json({ error: message, ...(code ? { code } : {}) }, { status }),
}));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({ role: "app" }), createSchedulerDomainContext: () => ({ role: "dashboard" }) }));
vi.mock("@/lib/google-calendar-oauth-store", () => ({ storeCalendarOAuthState: mocks.store, consumeCalendarOAuthState: mocks.consume }));
vi.mock("@/lib/google-calendar-oauth-limit", () => ({ enforceCalendarOAuthRateLimits: mocks.rate }));
vi.mock("@/lib/trusted-client-ip", () => ({ trustedClientIp: () => "203.0.113.10" }));

import { calendarPkceChallenge, calendarPkceVerifier, createCalendarOAuthState, verifyCalendarOAuthState } from "@/lib/google-calendar-oauth";
import { GET as calcomCallback } from "./calcom/callback/route";
import { GET as calcomStart } from "./calcom/start/route";
import { GET as calendlyCallback } from "./calendly/callback/route";
import { GET as calendlyStart } from "./calendly/start/route";

const businessId = "8d1f3c2a-5b6e-4f70-9a81-b2c3d4e5f607";
const origin = "https://app.example.test";
const tokens = { accessToken: "access", refreshToken: "refresh", expiresIn: 7200 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("BETTER_AUTH_SECRET", "scheduler-routes-secret");
  vi.stubEnv("ENCRYPTION_KEY", "encryption-secret");
  vi.stubEnv("APP_BASE_URL", origin);
  vi.stubEnv("CALCOM_CLIENT_ID", "calcom-client");
  vi.stubEnv("CALCOM_CLIENT_SECRET", "calcom-secret");
  vi.stubEnv("CALCOM_REDIRECT_URI", `${origin}/api/calendar/calcom/callback`);
  vi.stubEnv("CALENDLY_CLIENT_ID", "calendly-client");
  vi.stubEnv("CALENDLY_CLIENT_SECRET", "calendly-secret");
  vi.stubEnv("CALENDLY_REDIRECT_URI", `${origin}/api/calendar/calendly/callback`);
  mocks.membership.mockImplementation(async (_request: Request, run: (input: unknown) => unknown) => await run({ session: { user: { id: "user-1" } }, businessId, tx: {} }));
  mocks.session.mockResolvedValue({ user: { id: "user-1" } });
  mocks.store.mockResolvedValue(undefined);
  mocks.consume.mockResolvedValue(true);
  mocks.rate.mockResolvedValue({ allowed: true });
  mocks.exchange.mockResolvedValue(tokens);
  mocks.connect.mockResolvedValue("connection-1");
  mocks.switchWorkspace.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

const startRequest = (provider: string) => new Request(`${origin}/api/calendar/${provider}/start?businessId=${businessId}`);
const backRequest = (provider: string, state: string, query = "code=code") => new Request(`${origin}/api/calendar/${provider}/callback?state=${encodeURIComponent(state)}&${query}`);

describe("start", () => {
  it("signs the owner in at Cal.com with a state made for Cal.com", async () => {
    const response = await calcomStart(startRequest("calcom"));
    expect(response.status).toBe(200);
    const url = new URL((await response.json() as { url: string }).url);
    expect(`${url.origin}${url.pathname}`).toBe("https://app.cal.com/auth/oauth2/authorize");
    expect(url.searchParams.get("client_id")).toBe("calcom-client");
    expect(url.searchParams.has("code_challenge")).toBe(false);
    const state = url.searchParams.get("state")!;
    expect(mocks.store).toHaveBeenCalledWith(state);
    expect(verifyCalendarOAuthState(state, "calcom")).toMatchObject({ userId: "user-1", businessId, provider: "calcom" });
    // A Cal.com state passes at no other callback.
    expect(verifyCalendarOAuthState(state, "calendly")).toBeNull();
    expect(verifyCalendarOAuthState(state)).toBeNull();
  });

  it("gives Calendly a PKCE challenge made from the state", async () => {
    const url = new URL((await (await calendlyStart(startRequest("calendly"))).json() as { url: string }).url);
    expect(`${url.origin}${url.pathname}`).toBe("https://auth.calendly.com/oauth/authorize");
    const state = url.searchParams.get("state")!;
    expect(verifyCalendarOAuthState(state, "calendly")).toMatchObject({ businessId, provider: "calendly" });
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(calendarPkceChallenge(state));
    // The verifier itself never leaves the server.
    expect(url.toString()).not.toContain(calendarPkceVerifier(state));
  });

  it.each([
    ["calcom", calcomStart, "CALCOM_CLIENT_SECRET", "Cal.com isn't available on this deployment.", "calcom_unavailable"],
    ["calendly", calendlyStart, "CALENDLY_REDIRECT_URI", "Calendly isn't available on this deployment.", "calendly_unavailable"],
  ] as const)("refuses %s without its variables, before any quota or state", async (provider, start, variable, error, code) => {
    vi.stubEnv(variable, " ");
    const response = await start(startRequest(provider));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error, code });
    expect(mocks.rate).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
  });
});

describe("callback", () => {
  it("connects the Calendly account with the verifier made from the state, then opens the business", async () => {
    const state = createCalendarOAuthState({ userId: "user-1", businessId, provider: "calendly" });
    const response = await calendlyCallback(backRequest("calendly", state));
    expect(response.headers.get("location")).toBe(`${origin}/integrations?calendar=calendly&status=success`);
    expect(mocks.exchange).toHaveBeenCalledWith({ code: "code", codeVerifier: calendarPkceVerifier(state) });
    // The dashboard's context, which hands the webhook and token work to the worker's role.
    expect(mocks.connect).toHaveBeenCalledWith({ role: "dashboard" }, { userId: "user-1", businessId, provider: "calendly", tokens });
    expect(mocks.switchWorkspace).toHaveBeenCalledWith({ role: "app" }, { userId: "user-1", businessId });
  });

  it("connects a Cal.com account without a verifier", async () => {
    const response = await calcomCallback(backRequest("calcom", createCalendarOAuthState({ userId: "user-1", businessId, provider: "calcom" })));
    expect(response.headers.get("location")).toBe(`${origin}/integrations?calendar=calcom&status=success`);
    expect(mocks.exchange).toHaveBeenCalledWith({ code: "code" });
    expect(mocks.connect).toHaveBeenCalledWith({ role: "dashboard" }, expect.objectContaining({ provider: "calcom", tokens }));
  });

  it("refuses a Cal.com state at Calendly's callback before the session or the code exchange", async () => {
    const response = await calendlyCallback(backRequest("calendly", createCalendarOAuthState({ userId: "user-1", businessId, provider: "calcom" })));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Calendly OAuth state is invalid or expired." });
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it("sends the owner back as unavailable once the variables are gone", async () => {
    vi.stubEnv("CALCOM_CLIENT_ID", "");
    const response = await calcomCallback(backRequest("calcom", createCalendarOAuthState({ userId: "user-1", businessId, provider: "calcom" })));
    expect(response.headers.get("location")).toBe(`${origin}/integrations?calendar=calcom&status=unavailable`);
    expect(mocks.consume).not.toHaveBeenCalled();
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it("sends the owner back with an error when the connection can't be kept", async () => {
    mocks.connect.mockRejectedValue(new Error("Calendly refused the account."));
    const response = await calendlyCallback(backRequest("calendly", createCalendarOAuthState({ userId: "user-1", businessId, provider: "calendly" })));
    expect(response.headers.get("location")).toBe(`${origin}/integrations?calendar=calendly&status=error`);
    expect(mocks.switchWorkspace).not.toHaveBeenCalled();
  });
});
