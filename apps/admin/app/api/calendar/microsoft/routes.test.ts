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

vi.mock("@lobbystack/domain", () => ({ connectCalendar: mocks.connect, switchWorkspace: mocks.switchWorkspace }));
vi.mock("@lobbystack/providers", () => ({
  MicrosoftCalendarProvider: class {
    constructor(readonly config: { tenant?: string }) {}
    buildAuthorizationUrl({ state }: { state: string }) { return `https://login.microsoftonline.test/${this.config.tenant ?? "common"}/authorize?state=${state}`; }
    exchangeCode = mocks.exchange;
    async getAccount() { return { id: "outlook-account", email: "owner@example.invalid" }; }
  },
  SecretBox: class { encrypt(token: string) { return `encrypted:${token}`; } },
}));
vi.mock("@/lib/api-helpers", () => ({
  withOperatorTransaction: mocks.membership,
  requireApiSession: mocks.session,
  asApiResponse: (error: unknown) => error instanceof Response ? error : Response.json({ error: "Request failed." }, { status: 500 }),
  jsonError: (message: string, status = 400, code?: string) => Response.json({ error: message, ...(code ? { code } : {}) }, { status }),
}));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({}) }));
vi.mock("@/lib/google-calendar-oauth-store", () => ({ storeCalendarOAuthState: mocks.store, consumeCalendarOAuthState: mocks.consume }));
vi.mock("@/lib/google-calendar-oauth-limit", () => ({ enforceCalendarOAuthRateLimits: mocks.rate }));
vi.mock("@/lib/trusted-client-ip", () => ({ trustedClientIp: () => "203.0.113.10" }));

import { createCalendarConnectLink, createCalendarOAuthState, verifyCalendarOAuthState } from "@/lib/google-calendar-oauth";
import { GET as callback } from "./callback/route";
import { GET as connect } from "./connect/route";
import { GET as start } from "./start/route";

const businessId = "8d1f3c2a-5b6e-4f70-9a81-b2c3d4e5f607";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("BETTER_AUTH_SECRET", "microsoft-routes-secret");
  vi.stubEnv("ENCRYPTION_KEY", "encryption-secret");
  vi.stubEnv("APP_BASE_URL", "https://app.example.test");
  vi.stubEnv("MICROSOFT_CLIENT_ID", "client");
  vi.stubEnv("MICROSOFT_CLIENT_SECRET", "secret");
  vi.stubEnv("MICROSOFT_REDIRECT_URI", "https://app.example.test/api/calendar/microsoft/callback");
  mocks.membership.mockImplementation(async (_request: Request, run: (input: unknown) => unknown) => await run({ session: { user: { id: "user-1" } }, businessId, tx: {} }));
  mocks.session.mockResolvedValue({ user: { id: "user-1" } });
  mocks.store.mockResolvedValue(undefined);
  mocks.consume.mockResolvedValue(true);
  mocks.rate.mockResolvedValue({ allowed: true });
  mocks.exchange.mockResolvedValue({ accessToken: "access", refreshToken: "refresh", expiresIn: 3600 });
  mocks.switchWorkspace.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("start", () => {
  const request = () => new Request(`https://app.example.test/api/calendar/microsoft/start?businessId=${businessId}`);

  it("signs the owner in at Microsoft with a state made for Outlook", async () => {
    const response = await start(request());
    expect(response.status).toBe(200);
    const { url } = await response.json() as { url: string };
    expect(url).toContain("login.microsoftonline.test/common/authorize");
    const state = new URL(url).searchParams.get("state")!;
    expect(mocks.store).toHaveBeenCalledWith(state);
    expect(verifyCalendarOAuthState(state, "microsoft")).toMatchObject({ userId: "user-1", businessId, provider: "microsoft" });
    // A state made for Outlook never passes at Google's callback.
    expect(verifyCalendarOAuthState(state)).toBeNull();
  });

  it("uses the tenant the deployment names", async () => {
    vi.stubEnv("MICROSOFT_TENANT_ID", "contoso.onmicrosoft.com");
    const { url } = await (await start(request())).json() as { url: string };
    expect(url).toContain("/contoso.onmicrosoft.com/authorize");
  });

  it("refuses without the Microsoft variables, before any quota or state", async () => {
    vi.stubEnv("MICROSOFT_REDIRECT_URI", "");
    const response = await start(request());
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "Outlook Calendar isn't available on this deployment.", code: "outlook_calendar_unavailable" });
    expect(mocks.rate).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
  });
});

describe("connect", () => {
  const open = (link: string) => connect(new Request(link));

  it("sends an owner who opens an Outlook link to Microsoft", async () => {
    const link = createCalendarConnectLink({ origin: "https://app.example.test", businessId, provider: "microsoft" });
    const response = await open(link.url);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("login.microsoftonline.test");
    expect(mocks.store).toHaveBeenCalledTimes(1);
  });

  it("refuses a Google link", async () => {
    const google = new URL(createCalendarConnectLink({ origin: "https://app.example.test", businessId }).url);
    google.pathname = "/api/calendar/microsoft/connect";
    const response = await open(google.toString());
    expect(response.headers.get("location")).toBe("https://app.example.test/integrations?calendar=microsoft&status=error");
    expect(mocks.membership).not.toHaveBeenCalled();
  });

  it("sends the owner to the integrations page without the variables", async () => {
    vi.stubEnv("MICROSOFT_CLIENT_ID", "");
    const link = createCalendarConnectLink({ origin: "https://app.example.test", businessId, provider: "microsoft" });
    const response = await open(link.url);
    expect(response.headers.get("location")).toBe("https://app.example.test/integrations?calendar=microsoft&status=unavailable");
    expect(mocks.membership).not.toHaveBeenCalled();
  });
});

describe("callback", () => {
  const back = (state: string, query = "code=code") => callback(new Request(`https://app.example.test/api/calendar/microsoft/callback?state=${encodeURIComponent(state)}&${query}`));

  it("connects the Outlook account and opens the business", async () => {
    const response = await back(createCalendarOAuthState({ userId: "user-1", businessId, provider: "microsoft" }));
    expect(response.headers.get("location")).toBe("https://app.example.test/integrations?calendar=microsoft&status=success");
    expect(mocks.connect).toHaveBeenCalledWith({}, expect.objectContaining({
      userId: "user-1",
      businessId,
      provider: "microsoft",
      externalAccountId: "outlook-account",
      encryptedAccessToken: "encrypted:access",
      encryptedRefreshToken: "encrypted:refresh",
    }));
    expect(mocks.switchWorkspace).toHaveBeenCalledWith({}, { userId: "user-1", businessId });
  });

  it("refuses a Google state before the session or the code exchange", async () => {
    const response = await back(createCalendarOAuthState({ userId: "user-1", businessId }));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Microsoft OAuth state is invalid or expired." });
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it("consumes a denied sign-in without calling Microsoft", async () => {
    const response = await back(createCalendarOAuthState({ userId: "user-1", businessId, provider: "microsoft" }), "error=access_denied");
    expect(response.headers.get("location")).toContain("status=error");
    expect(mocks.consume).toHaveBeenCalledTimes(1);
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it("sends a sign-in begun before the variables went away to the integrations page", async () => {
    const state = createCalendarOAuthState({ userId: "user-1", businessId, provider: "microsoft" });
    vi.stubEnv("MICROSOFT_CLIENT_SECRET", "");
    const response = await back(state);
    expect(response.headers.get("location")).toBe("https://app.example.test/integrations?calendar=microsoft&status=unavailable");
    expect(mocks.consume).not.toHaveBeenCalled();
  });
});
