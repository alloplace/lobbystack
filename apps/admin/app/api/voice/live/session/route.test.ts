import { APIError } from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // Whether the brand's receptionists are listings: off unless a test turns it on.
  listings: { on: false },
  access: vi.fn(),
  rateLimit: vi.fn(),
  allowance: vi.fn(),
  snapshot: vi.fn(),
  viewInput: vi.fn(),
  startLiveWebCall: vi.fn(),
  startSurveyResponse: vi.fn(),
  finishLiveCall: vi.fn(),
  recordProspectDemoCallStarted: vi.fn(),
  recordProspectDemoCallError: vi.fn(),
  recordVoiceSnapshotLoaded: vi.fn(),
  attach: vi.fn(),
  create: vi.fn(),
  hangup: vi.fn(),
  openaiHangup: vi.fn(async () => undefined),
  sessionConfig: vi.fn((..._args: unknown[]) => ({ model: "gpt-live-1.1" })),
  recordedGreeting: vi.fn(async (..._args: unknown[]): Promise<{ text: string; play: boolean } | undefined> => undefined),
}));

vi.mock("@lobbystack/shared", async (importOriginal) => ({ ...(await importOriginal<typeof import("@lobbystack/shared")>()), receptionistsAreListings: () => mocks.listings.on }));

vi.mock("@lobbystack/domain", async () => ({
  finishLiveCall: mocks.finishLiveCall,
  recordAiTrace: vi.fn(async () => null),
  getWebVoiceBillingAllowance: mocks.allowance,
  recordProspectDemoCallError: mocks.recordProspectDemoCallError,
  recordProspectDemoCallStarted: mocks.recordProspectDemoCallStarted,
  recordVoiceSnapshotLoaded: mocks.recordVoiceSnapshotLoaded,
  startLiveWebCall: mocks.startLiveWebCall,
  startSurveyResponse: mocks.startSurveyResponse,
}));
vi.mock("@/lib/live-web-call", async (original) => ({ ...(await original<typeof import("@/lib/live-web-call")>()), resolveLiveWebCallAccess: mocks.access, liveSessionEndToken: (sessionId: string) => `token-for-${sessionId}` }));
vi.mock("@/lib/web-voice-policy", () => ({ enforceWebVoiceRateLimits: mocks.rateLimit }));
// The receptionist's view, cut from the snapshot a test gives, as for a business without stored views.
vi.mock("@/lib/business-snapshot", async () => {
  const { snapshotForReceptionist } = await import("../../../../../../../packages/domain/src/snapshot");
  return {
    loadValidReceptionistSnapshot: async (businessId: string, input: { receptionistId?: string | null; cameFromReceptionistId?: string | null } = {}) => {
      mocks.viewInput(businessId, input);
      const stored = await mocks.snapshot(businessId);
      return stored ? snapshotForReceptionist(stored as never, input.receptionistId, { cameFromReceptionistId: input.cameFromReceptionistId }) : null;
    },
  };
});
vi.mock("@/lib/domain-context", () => ({ createWorkerDomainContext: () => ({ db: {} }) }));
vi.mock("@/lib/live-prototype", () => ({
  requireLivePrototype: vi.fn(),
  attachWorkerToLiveSession: mocks.attach,
  endLiveBrowserSession: mocks.hangup,
  getLiveClient: () => ({ live: { create: mocks.create, sessions: { hangup: mocks.openaiHangup } } }),
}));
vi.mock("@lobbystack/agent-core/live/session", () => ({ buildBrowserSessionConfig: mocks.sessionConfig }));
vi.mock("@/lib/live-greeting", () => ({ recordedGreetingFor: mocks.recordedGreeting }));

import { readCallLinksToken, readCallTypingToken } from "@/lib/live-web-call";

import { POST } from "./route";

const snapshot = { businessId: "biz_1", greeting: "Hi", contactChannels: { phoneNumber: "+15815020392" } };

function start(widgetId: string, extra: Record<string, string> = {}) {
  return POST(new Request("https://admin.lobbystack.test/api/voice/live/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sdp: "v=0\r\n", widgetId, ...extra }) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listings.on = false;
  mocks.rateLimit.mockResolvedValue({ allowed: true });
  mocks.allowance.mockResolvedValue({ allowed: true });
  mocks.snapshot.mockResolvedValue(snapshot);
  mocks.create.mockResolvedValue({ session: { id: "live_1" }, transport: { sdp: "answer" } });
  mocks.startLiveWebCall.mockResolvedValue({ callId: "call_1", maxDurationMs: 120_000 });
  mocks.hangup.mockResolvedValue(undefined);
  mocks.finishLiveCall.mockResolvedValue(true);
  mocks.recordProspectDemoCallError.mockResolvedValue(undefined);
  mocks.recordProspectDemoCallStarted.mockResolvedValue(undefined);
  mocks.attach.mockResolvedValue(undefined);
  mocks.recordedGreeting.mockResolvedValue(undefined);
  mocks.startSurveyResponse.mockResolvedValue("response_1");
});

const widget = { businessId: "biz_1", origin: "https://client.example", widgetId: "lobbystack-widget", dashboardTestCall: false };

describe("POST /api/voice/live/session", () => {
  it("records a prospect demo call as intake-only and unbilled", async () => {
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-prospect-demo", prospectDemoId: "demo_1", dashboardTestCall: false });
    const response = await start("lobbystack-prospect-demo", { businessSlug: "acme", prospectDemoToken: "secret" });
    expect(response.status).toBe(201);
    expect(mocks.allowance).not.toHaveBeenCalled();
    expect(mocks.startLiveWebCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ sessionId: "live_1", billable: false, sessionPurpose: "prospect_demo", prospectDemoId: "demo_1" }));
    expect(mocks.recordProspectDemoCallStarted).toHaveBeenCalledWith(expect.anything(), { businessId: "biz_1", prospectDemoId: "demo_1", callId: "call_1", channel: "web_voice", provider: "openai_live" });
    expect(mocks.attach).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "live_1", callId: "call_1", channel: "web_voice", intakeOnly: true, maxDurationMs: 120_000, model: "gpt-live-1.1" }));
    // Its receptionist offers no info package, so GPT-Live isn't told of any.
    expect(mocks.sessionConfig).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ intakeOnly: true }));
  });

  // The worker counts a website call's package emails on the counters a chat counts.
  it("names a website call's visitor and IP address digest to the worker, and a test call's or demo's neither", async () => {
    vi.stubEnv("TRUSTED_CLIENT_IP_HEADER", "x-real-ip");
    const call = (widgetId: string, extra: Record<string, string> = {}) => POST(new Request("https://admin.lobbystack.test/api/voice/live/session", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "203.0.113.10" }, body: JSON.stringify({ sdp: "v=0\r\n", widgetId, ...extra }) }));
    mocks.access.mockResolvedValue({ ...widget, visitorId: "visitor_1" });
    expect((await call("lobbystack-widget")).status).toBe(201);
    expect(mocks.attach).toHaveBeenLastCalledWith(expect.objectContaining({ visitorId: "visitor_1", ipHash: expect.stringMatching(/^[0-9a-f]{64}$/) }));
    expect(mocks.sessionConfig.mock.lastCall![1]).not.toHaveProperty("intakeOnly");
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true, visitorId: "visitor_1" });
    expect((await call("lobbystack-dashboard-test-call")).status).toBe(201);
    expect(mocks.attach.mock.lastCall![0]).not.toHaveProperty("visitorId");
    expect(mocks.attach.mock.lastCall![0]).not.toHaveProperty("ipHash");
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-prospect-demo", prospectDemoId: "demo_1", dashboardTestCall: false, visitorId: "visitor_1" });
    expect((await call("lobbystack-prospect-demo", { businessSlug: "acme", prospectDemoToken: "secret" })).status).toBe(201);
    expect(mocks.attach.mock.lastCall![0]).not.toHaveProperty("visitorId");
    expect(mocks.attach.mock.lastCall![0]).not.toHaveProperty("ipHash");
    vi.unstubAllEnvs();
  });

  it("stops before creating a session when the plan is out of minutes", async () => {
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true });
    mocks.allowance.mockResolvedValue({ allowed: false, errorCode: "voice_limit_reached" });
    const response = await start("lobbystack-dashboard-test-call");
    expect(response.status).toBe(402);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("keeps rate-limited callers away from the database", async () => {
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://client.example", widgetId: "lobbystack-widget", dashboardTestCall: false });
    mocks.rateLimit.mockResolvedValue({ allowed: false, status: 429, code: "web_voice_rate_limited" });
    const response = await start("lobbystack-widget");
    expect(response.status).toBe(429);
    expect(mocks.allowance).not.toHaveBeenCalled();
    expect(mocks.snapshot).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("logs which count refused a call, and keeps it from the browser", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.access.mockResolvedValue(widget);
    mocks.rateLimit.mockResolvedValue({ allowed: false, status: 429, code: "web_voice_rate_limited", reason: "rate_limit_ip_day" });
    const response = await start("lobbystack-widget");
    const lines = warn.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(lines).toContainEqual(expect.objectContaining({ message: "live.browser_refused", businessId: "biz_1", widgetId: "lobbystack-widget", status: 429, code: "web_voice_rate_limited", reason: "rate_limit_ip_day" }));
    await expect(response.json()).resolves.toEqual({ code: "web_voice_rate_limited", error: "The call couldn't start." });
    warn.mockRestore();
  });

  it("logs every other refusal with the code the browser got", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.access.mockResolvedValue(widget);
    mocks.snapshot.mockResolvedValue(null);
    const response = await start("lobbystack-widget");
    expect(response.status).toBe(409);
    const lines = warn.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(lines).toContainEqual(expect.objectContaining({ message: "live.browser_refused", businessId: "biz_1", status: 409, code: "snapshot_missing" }));
    warn.mockRestore();
  });

  // Like a test call, a website call is answered in the browser, so a business without a number takes them too.
  it("starts a website call for a business without a phone number", async () => {
    mocks.access.mockResolvedValue(widget);
    mocks.snapshot.mockResolvedValue({ ...snapshot, contactChannels: {} });
    const response = await start("lobbystack-widget");
    expect(response.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.startLiveWebCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId: "biz_1", widgetId: "lobbystack-widget", billable: true }));
  });

  it("closes the session and records OpenAI's setup charge when the worker can't take it", async () => {
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-prospect-demo", prospectDemoId: "demo_1", dashboardTestCall: false });
    mocks.attach.mockRejectedValue(new Error("Worker attach failed with status 500."));
    const response = await start("lobbystack-prospect-demo", { businessSlug: "acme", prospectDemoToken: "secret" });
    expect(response.status).toBe(500);
    expect(mocks.hangup).toHaveBeenCalledWith("live_1");
    expect(mocks.openaiHangup).not.toHaveBeenCalled();
    // OpenAI bills 15 seconds for creating the WebRTC session; the caller heard nothing.
    expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ callId: "call_1", seconds: 15, measuredSeconds: 0, end: "setup_failed", channel: "web_voice", model: "gpt-live-1.1" }));
    expect(mocks.recordProspectDemoCallError).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ prospectDemoId: "demo_1", callId: "call_1", reason: "web_call_start_failed" }));
  });

  it("reports a failed start with the call's IDs", async () => {
    for (const key of ["POSTHOG_KEY", "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "POSTHOG_API_KEY"]) vi.stubEnv(key, undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true });
    mocks.attach.mockRejectedValue(new Error("Worker attach failed with status 500."));
    const response = await start("lobbystack-dashboard-test-call");
    expect(response.status).toBe(500);
    const lines = () => error.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    await vi.waitFor(() => expect(lines()).toContainEqual(expect.objectContaining({ message: expect.stringMatching(/^\[admin\] exception: /), operation: "api_response", errorId: response.headers.get("x-error-id"), businessId: "biz_1", sessionId: "live_1", callId: "call_1" })));
    error.mockRestore();
    vi.unstubAllEnvs();
  });

  // A 429 out of credit would otherwise read as our own call limit.
  it("reports OpenAI refusing the session, and answers 502 instead of OpenAI's status", async () => {
    for (const key of ["POSTHOG_KEY", "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "POSTHOG_API_KEY"]) vi.stubEnv(key, undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.access.mockResolvedValue(widget);
    mocks.create.mockRejectedValue(APIError.generate(429, { error: { message: "You exceeded your current quota.", type: "insufficient_quota", code: "insufficient_quota" } }, undefined, new Headers()));
    const response = await start("lobbystack-widget");
    expect(response.status).toBe(502);
    // No credit holds for every model, so it isn't tried on gpt-live-1.
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.startLiveWebCall).not.toHaveBeenCalled();
    const lines = () => error.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    await vi.waitFor(() => expect(lines()).toContainEqual(expect.objectContaining({ message: "[admin] exception: OpenAI refused to create the live session (insufficient_quota): 429 You exceeded your current quota.", errorId: response.headers.get("x-error-id"), businessId: "biz_1" })));
    error.mockRestore();
    vi.unstubAllEnvs();
  });

  // A project without gpt-live-1.1, or that model's own concurrent-session limit full.
  it("starts the call on gpt-live-1 when OpenAI refuses gpt-live-1.1, and says so", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.access.mockResolvedValue(widget);
    mocks.create
      .mockRejectedValueOnce(APIError.generate(403, { error: { message: "The model gpt-live-1.1 does not exist or you do not have access to it.", type: "invalid_request_error", code: "model_not_found" } }, undefined, new Headers()))
      .mockResolvedValueOnce({ session: { id: "live_1" }, transport: { sdp: "answer" } });
    const response = await start("lobbystack-widget");
    expect(response.status).toBe(201);
    expect(mocks.create.mock.calls.map(([request]) => (request as { session: { model: string } }).session.model)).toEqual(["gpt-live-1.1", "gpt-live-1"]);
    const warnings = warn.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(warnings).toContainEqual(expect.objectContaining({ level: "warn", message: "live.model_fallback", businessId: "biz_1", channel: "web_voice", widgetId: "lobbystack-widget", status: 403, code: "model_not_found", model: "gpt-live-1.1", fallbackModel: "gpt-live-1" }));
    // The worker records the call's cost on the model it ran on.
    expect(mocks.attach).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "live_1", callId: "call_1", model: "gpt-live-1" }));
    const lines = info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(lines).toContainEqual(expect.objectContaining({ message: "live.browser_start", sessionId: "live_1", model: "gpt-live-1" }));
    info.mockRestore();
    warn.mockRestore();
  });

  it("falls back to OpenAI's hangup when the worker can't close the session either", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-prospect-demo", prospectDemoId: "demo_1", dashboardTestCall: false });
    mocks.attach.mockRejectedValue(new Error("Worker attach failed with status 500."));
    mocks.hangup.mockRejectedValue(new Error("Worker end failed with status 500."));
    const response = await start("lobbystack-prospect-demo", { businessSlug: "acme", prospectDemoToken: "secret" });
    expect(response.status).toBe(500);
    expect(mocks.openaiHangup).toHaveBeenCalledWith("live_1");
  });

  it("passes the WebRTC offer to OpenAI unchanged", async () => {
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true });
    await start("lobbystack-dashboard-test-call");
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ transport: { type: "webrtc", sdp: "v=0\r\n" } }));
  });

  it("returns the end token only the starting browser gets", async () => {
    mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true });
    const response = await start("lobbystack-dashboard-test-call");
    await expect(response.json()).resolves.toMatchObject({ sessionId: "live_1", endToken: "token-for-live_1", sdp: "answer" });
  });

  // GPT-Live hears the greeting as already said, and the worker plays its recording.
  it("opens the call with the greeting's recording once the worker has made one", async () => {
    mocks.access.mockResolvedValue(widget);
    mocks.recordedGreeting.mockResolvedValue({ text: "Hi", play: true });
    const response = await start("lobbystack-widget");
    expect(response.status).toBe(201);
    expect(mocks.recordedGreeting).toHaveBeenCalledWith(snapshot);
    expect(mocks.sessionConfig).toHaveBeenCalledWith(snapshot, { greetingRecorded: true });
    expect(mocks.attach).toHaveBeenCalledWith(expect.objectContaining({ recordedGreeting: { text: "Hi", play: true } }));
    // GPT-Live writes no transcript for the recording, so the browser's captions get its words here.
    await expect(response.json()).resolves.toMatchObject({ sessionId: "live_1", greeting: "Hi" });
  });

  it("opens the call as before when LIVE_RECORDED_GREETING is false or the recording isn't made yet", async () => {
    mocks.access.mockResolvedValue(widget);
    const off = await start("lobbystack-widget");
    expect(mocks.sessionConfig).toHaveBeenLastCalledWith(snapshot, { greetingRecorded: false });
    expect(mocks.attach.mock.lastCall![0]).not.toHaveProperty("recordedGreeting");
    expect(await off.json()).not.toHaveProperty("greeting");
    // The worker records it for the next call.
    mocks.recordedGreeting.mockResolvedValue({ text: "Hi", play: false });
    const unrecorded = await start("lobbystack-widget");
    expect(mocks.sessionConfig).toHaveBeenLastCalledWith(snapshot, { greetingRecorded: false });
    expect(mocks.attach).toHaveBeenLastCalledWith(expect.objectContaining({ recordedGreeting: { text: "Hi", play: false } }));
    // GPT-Live says the greeting itself, so its own transcript captions it.
    expect(await unrecorded.json()).not.toHaveProperty("greeting");
  });

  // The Server-Timing header only reaches the caller's browser.
  it("logs how long each stage of the start took", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    mocks.access.mockResolvedValue(widget);
    mocks.recordedGreeting.mockResolvedValue({ text: "Hi", play: true });
    const response = await start("lobbystack-widget");
    const lines = info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    const stage = expect.any(Number);
    expect(lines).toContainEqual(expect.objectContaining({ message: "live.browser_start", businessId: "biz_1", sessionId: "live_1", callId: "call_1", widgetId: "lobbystack-widget", model: "gpt-live-1.1", accessMs: stage, checksMs: stage, greetingMs: stage, openaiMs: stage, recordMs: stage, attachMs: stage, greetingRecording: true }));
    expect(response.headers.get("server-timing")).toMatch(/^access;dur=[\d.]+, checks;dur=[\d.]+, greeting;dur=[\d.]+, openai;dur=[\d.]+, record;dur=[\d.]+, attach;dur=[\d.]+$/);
    info.mockRestore();
  });

  describe("a call for one receptionist", () => {
    const frontDeskId = "00000000-0000-4000-8000-0000000000a1";
    const kitsilanoId = "00000000-0000-4000-8000-0000000000a2";
    const receptionist = (id: string, overrides: Record<string, unknown> = {}) => ({
      id, name: id === frontDeskId ? "Front desk" : "Kitsilano", description: id === frontDeskId ? "Everything about the shop." : "The Kitsilano store.",
      isDefault: id === frontDeskId, status: "active", listed: true, order: id === frontDeskId ? 0 : 1, knowledgeScope: "all",
      greeting: id === frontDeskId ? "Hi, the shop." : "Hi, Kitsilano store.", voiceInstructions: "", smsInstructions: "", chatInstructions: "",
      bookingPolicy: "", bookingMode: "direct", transferPolicy: { mode: "never" }, snippetIds: [], ...overrides,
    });
    const stored = (kitsilano: Record<string, unknown> = {}) => ({ ...snapshot, greeting: "Hi, the shop.", knowledgeSnippets: [], receptionists: [receptionist(frontDeskId), receptionist(kitsilanoId, kitsilano)] });

    it("answers as the receptionist the call is for, in its view of the business", async () => {
      mocks.access.mockResolvedValue({ ...widget, receptionistId: kitsilanoId });
      mocks.snapshot.mockResolvedValue(stored());
      expect((await start("lobbystack-widget")).status).toBe(201);
      const view = mocks.sessionConfig.mock.calls[0]![0] as Record<string, unknown>;
      expect(view).toMatchObject({ greeting: "Hi, Kitsilano store.", receptionist: { id: kitsilanoId, name: "Kitsilano", isDefault: false } });
      expect(view).not.toHaveProperty("receptionists");
      // Only that receptionist's view is read, with the call's own receptionist as where it came from.
      expect(mocks.viewInput).toHaveBeenCalledExactlyOnceWith("biz_1", { receptionistId: kitsilanoId, cameFromReceptionistId: kitsilanoId });
      expect(mocks.recordedGreeting).toHaveBeenCalledWith(view);
      expect(mocks.startLiveWebCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ receptionistId: kitsilanoId }));
      expect(mocks.attach).toHaveBeenCalledWith(expect.objectContaining({ callId: "call_1", receptionistId: kitsilanoId }));
    });

    it("answers a paused receptionist's call as the default one, and records it as the default's", async () => {
      mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true, receptionistId: kitsilanoId });
      mocks.snapshot.mockResolvedValue(stored({ status: "paused" }));
      expect((await start("lobbystack-dashboard-test-call", { receptionistId: kitsilanoId })).status).toBe(201);
      expect(mocks.sessionConfig.mock.calls[0]![0]).toMatchObject({ greeting: "Hi, the shop.", receptionist: { id: frontDeskId, isDefault: true } });
      expect(mocks.startLiveWebCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ receptionistId: frontDeskId }));
      expect(mocks.attach).toHaveBeenCalledWith(expect.objectContaining({ receptionistId: frontDeskId }));
    });

    it("names the paused listing the call came for where receptionists are listings, in its view and the worker's", async () => {
      mocks.listings.on = true;
      mocks.snapshot.mockResolvedValue(stored({ status: "paused" }));
      // The widget's own listing is paused.
      mocks.access.mockResolvedValue({ ...widget, receptionistId: kitsilanoId });
      expect((await start("lobbystack-widget")).status).toBe(201);
      expect(mocks.sessionConfig.mock.calls[0]![0]).toMatchObject({ listing: true, receptionist: { id: frontDeskId }, inactiveListing: { name: "Kitsilano" } });
      expect(mocks.attach).toHaveBeenLastCalledWith(expect.objectContaining({ receptionistId: frontDeskId, cameFromReceptionistId: kitsilanoId }));
      // The business page a paused listing's sign or old address opened signed that listing.
      mocks.access.mockResolvedValue({ ...widget, receptionistId: frontDeskId, cameFromReceptionistId: kitsilanoId });
      expect((await start("lobbystack-widget")).status).toBe(201);
      expect(mocks.sessionConfig.mock.calls[1]![0]).toMatchObject({ receptionist: { id: frontDeskId }, inactiveListing: { name: "Kitsilano" } });
      expect(mocks.attach).toHaveBeenLastCalledWith(expect.objectContaining({ receptionistId: frontDeskId, cameFromReceptionistId: kitsilanoId }));
      // A call its own receptionist answers names none.
      mocks.access.mockResolvedValue({ ...widget, receptionistId: frontDeskId });
      await start("lobbystack-widget");
      expect(mocks.sessionConfig.mock.calls[2]![0]).not.toHaveProperty("inactiveListing");
      expect(mocks.attach.mock.calls[2]![0]).not.toHaveProperty("cameFromReceptionistId");
    });

    it("answers as the default receptionist when the call names none", async () => {
      mocks.access.mockResolvedValue(widget);
      mocks.snapshot.mockResolvedValue(stored());
      await start("lobbystack-widget");
      expect(mocks.startLiveWebCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ receptionistId: frontDeskId }));
    });

    it("answers as before with a snapshot from before receptionists", async () => {
      mocks.access.mockResolvedValue({ ...widget, receptionistId: kitsilanoId });
      await start("lobbystack-widget");
      expect(mocks.sessionConfig).toHaveBeenCalledWith(snapshot, { greetingRecorded: false });
      // The record fills in the default receptionist itself.
      expect(mocks.startLiveWebCall.mock.calls[0]![1]).not.toHaveProperty("receptionistId");
      expect(mocks.attach.mock.calls[0]![0]).not.toHaveProperty("receptionistId");
    });

    // The response names the version the caller is asked, for the answers read from the call afterwards.
    describe("that runs a survey", () => {
      const survey = { id: "00000000-0000-4000-8000-0000000000b1", versionId: "00000000-0000-4000-8000-0000000000b2", version: 3, definition: { opening: "Thanks for taking our visit survey.", questions: [] } };
      const running = () => ({ ...stored({ surveyId: survey.id }), surveys: [survey] });
      const response = { businessId: "biz_1", surveyId: survey.id, surveyVersionId: survey.versionId, receptionistId: kitsilanoId, channel: "web_voice", callId: "call_1" };

      beforeEach(() => { mocks.snapshot.mockResolvedValue(running()); });

      it("starts the call's response once the worker has the call, with the survey's version from the view the call opens with", async () => {
        mocks.access.mockResolvedValue({ ...widget, receptionistId: kitsilanoId });
        expect((await start("lobbystack-widget")).status).toBe(201);
        expect(mocks.sessionConfig).toHaveBeenCalledWith(expect.objectContaining({ survey }), expect.anything());
        expect(mocks.startSurveyResponse).toHaveBeenCalledExactlyOnceWith(expect.anything(), { ...response, test: false });
      });

      it("names the QR sign that brought the caller to the page, when the widget's session has one", async () => {
        const entryLinkId = "00000000-0000-4000-8000-0000000000c1";
        mocks.access.mockResolvedValue({ ...widget, receptionistId: kitsilanoId, entryLinkId });
        expect((await start("lobbystack-widget")).status).toBe(201);
        expect(mocks.startSurveyResponse).toHaveBeenCalledExactlyOnceWith(expect.anything(), { ...response, test: false, entryLinkId });
      });

      // With it, a response of someone whose earlier one still counts is told from a new person's.
      it("names the browser the caller is on, as the widget's session knows it", async () => {
        const visitorId = "00000000-0000-4000-8000-0000000000d1";
        mocks.access.mockResolvedValue({ ...widget, receptionistId: kitsilanoId, visitorId });
        expect((await start("lobbystack-widget")).status).toBe(201);
        expect(mocks.startSurveyResponse).toHaveBeenCalledExactlyOnceWith(expect.anything(), { ...response, test: false, visitorId });
      });

      it("marks the response of a call from the dashboard as the team's own try", async () => {
        mocks.access.mockResolvedValue({ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true, receptionistId: kitsilanoId });
        expect((await start("lobbystack-dashboard-test-call", { receptionistId: kitsilanoId })).status).toBe(201);
        expect(mocks.startSurveyResponse).toHaveBeenCalledExactlyOnceWith(expect.anything(), { ...response, test: true });
      });

      it("starts none for a call another receptionist answers, or one the worker couldn't take", async () => {
        mocks.access.mockResolvedValue(widget);
        expect((await start("lobbystack-widget")).status).toBe(201);
        mocks.access.mockResolvedValue({ ...widget, receptionistId: kitsilanoId });
        mocks.attach.mockRejectedValue(new Error("Worker attach failed with status 500."));
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect((await start("lobbystack-widget")).status).toBe(500);
        expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ callId: "call_1", end: "setup_failed" }));
        expect(mocks.startSurveyResponse).not.toHaveBeenCalled();
      });

      it("starts the call all the same when the response can't be started, and reports it", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        mocks.access.mockResolvedValue({ ...widget, receptionistId: kitsilanoId });
        mocks.startSurveyResponse.mockRejectedValue(new Error("the database is away"));
        expect((await start("lobbystack-widget")).status).toBe(201);
        await vi.waitFor(() => expect(error.mock.calls.flat().join(" ")).toContain("survey.response_start"));
        expect(mocks.finishLiveCall).not.toHaveBeenCalled();
      });
    });

    it("passes the receptionist a test call names on to the access check", async () => {
      mocks.access.mockResolvedValue({ status: 400, code: "invalid_receptionist" });
      const response = await start("lobbystack-dashboard-test-call", { receptionistId: "kitsilano" });
      expect(mocks.access).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ receptionistId: "kitsilano" }));
      expect(response.status).toBe(400);
      expect(mocks.create).not.toHaveBeenCalled();
    });
  });

  // docs/features/info-packages.md#show-a-link-during-a-website-call
  describe("a call from the website chat's call button", () => {
    const brochure = { id: "00000000-0000-4000-8000-0000000000b1", name: "Brochure", offerWhen: "Someone asks about prices", contents: ["Price list"] };
    // The stored snapshot keeps the packages; the receptionist names the ones it offers.
    const frontDesk = {
      id: "00000000-0000-4000-8000-0000000000a1", name: "Front desk", description: "", isDefault: true, status: "active", listed: true, order: 0, knowledgeScope: "all",
      greeting: "Hi", voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "direct", transferPolicy: { mode: "never" }, snippetIds: [], infoPackageIds: [brochure.id],
    };
    const withPackages = (entry: Record<string, unknown> = brochure) => ({ ...snapshot, knowledgeSnippets: [], infoPackages: [entry], receptionists: [frontDesk] });
    const chatWidget = { ...widget, visitorId: "visitor_1", widgetSession: true };

    beforeEach(() => {
      vi.stubEnv("PACKAGES_ENABLED", "true");
      vi.stubEnv("INTERNAL_SERVICE_SECRET", "a-secret-for-the-tests");
      mocks.snapshot.mockResolvedValue(withPackages());
      mocks.startLiveWebCall.mockResolvedValue({ callId: "call_1", conversationId: "conversation_1", maxDurationMs: 120_000 });
    });
    afterEach(() => { vi.unstubAllEnvs(); });

    it("tells GPT-Live and the worker the call can show links, and gives the chat window the call's links token", async () => {
      const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
      mocks.access.mockResolvedValue(chatWidget);
      const response = await start("lobbystack-widget", { links: "chat" });
      expect(response.status).toBe(201);
      expect(mocks.sessionConfig).toHaveBeenCalledWith(expect.objectContaining({ packagesOffered: [brochure] }), { greetingRecorded: false, links: true, typing: true });
      expect(mocks.attach).toHaveBeenCalledWith(expect.objectContaining({ callId: "call_1", channel: "web_voice", visitorId: "visitor_1", links: true, webLinks: true }));
      const body = await response.json() as { linksToken?: string };
      expect(readCallLinksToken(body.linksToken ?? "")).toEqual({ businessId: "biz_1", callId: "call_1" });
      expect(info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>)).toContainEqual(expect.objectContaining({ message: "live.browser_start", webLinks: true, packageLinks: true }));
      info.mockRestore();
    });

    function expectNoLinks(response: Response, body: Record<string, unknown>) {
      expect(response.status).toBe(201);
      expect(mocks.sessionConfig.mock.lastCall![1]).not.toHaveProperty("links");
      expect(mocks.attach.mock.lastCall![0]).not.toHaveProperty("links");
      expect(mocks.attach.mock.lastCall![0]).not.toHaveProperty("webLinks");
      expect(body).not.toHaveProperty("linksToken");
    }

    it("shows none on a call from the Talk button, which has no chat window", async () => {
      mocks.access.mockResolvedValue(chatWidget);
      const response = await start("lobbystack-widget");
      expectNoLinks(response, await response.json() as Record<string, unknown>);
    });

    it("shows none on a call that didn't come with the widget's session, a test call or a demo", async () => {
      for (const access of [
        { ...widget, visitorId: "visitor_1" },
        { businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true, visitorId: "visitor_1" },
        { businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-prospect-demo", prospectDemoId: "demo_1", dashboardTestCall: false, visitorId: "visitor_1" },
      ]) {
        mocks.access.mockResolvedValue(access);
        const response = await start(access.widgetId, { links: "chat", businessSlug: "acme", prospectDemoToken: "secret" });
        expectNoLinks(response, await response.json() as Record<string, unknown>);
      }
    });

    // Its chat window still shows a web address the business gave
    // (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
    it("still shows web links when every package goes by email only, or packages are switched off", async () => {
      const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
      mocks.access.mockResolvedValue(chatWidget);
      mocks.snapshot.mockResolvedValue(withPackages({ ...brochure, chatLink: false }));
      let response = await start("lobbystack-widget", { links: "chat" });
      expect(await response.json()).toHaveProperty("linksToken");
      mocks.snapshot.mockResolvedValue(withPackages());
      vi.stubEnv("PACKAGES_ENABLED", "false");
      response = await start("lobbystack-widget", { links: "chat" });
      expect(await response.json()).toHaveProperty("linksToken");
      expect(mocks.sessionConfig.mock.lastCall![1]).toMatchObject({ links: true });
      expect(mocks.attach.mock.lastCall![0]).toMatchObject({ links: true, webLinks: true });
      const starts = info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>).filter((line) => line.message === "live.browser_start");
      expect(starts).toHaveLength(2);
      for (const line of starts) {
        expect(line).toMatchObject({ webLinks: true });
        expect(line).not.toHaveProperty("packageLinks");
      }
      info.mockRestore();
    });

    // The worker counts a call's links per visitor and IP address, so a call it can't count shows none.
    it("shows none on a call with neither a visitor nor an IP address to count its links", async () => {
      mocks.access.mockResolvedValue({ ...widget, widgetSession: true });
      const response = await start("lobbystack-widget", { links: "chat" });
      expectNoLinks(response, await response.json() as Record<string, unknown>);
    });

    it("refuses a request whose links name anything but the chat", async () => {
      mocks.access.mockResolvedValue(chatWidget);
      const response = await start("lobbystack-widget", { links: "everywhere" });
      expectNoLinks(response, await response.json() as Record<string, unknown>);
    });
  });

  // docs/features/website-widget.md#type-into-a-call-from-the-chat
  describe("typing during a call from the website chat", () => {
    const chatWidget = { ...widget, visitorId: "visitor_1", widgetSession: true };

    beforeEach(() => { vi.stubEnv("INTERNAL_SERVICE_SECRET", "a-secret-for-the-tests"); });
    afterEach(() => { vi.unstubAllEnvs(); });

    it("tells GPT-Live and the worker the caller can type, and gives the chat window the call's typing token", async () => {
      const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
      mocks.access.mockResolvedValue(chatWidget);
      const response = await start("lobbystack-widget", { links: "chat" });
      expect(response.status).toBe(201);
      expect(info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>)).toContainEqual(expect.objectContaining({ message: "live.browser_start", sessionId: "live_1", typing: true }));
      info.mockRestore();
      // No package to link, but its window still shows a web link, and the caller can type.
      expect(mocks.sessionConfig).toHaveBeenCalledWith(expect.anything(), { greetingRecorded: false, links: true, typing: true });
      expect(mocks.attach).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "live_1", channel: "web_voice", links: true, webLinks: true, typing: true }));
      const body = await response.json() as { typingToken?: string; linksToken?: string };
      expect(readCallTypingToken(body.typingToken ?? "")).toBe("live_1");
      expect(body).toHaveProperty("linksToken");
    });

    // Typed text isn't counted per visitor or IP address, as a call's links are.
    it("lets the caller type on a call with neither a visitor nor an IP address", async () => {
      mocks.access.mockResolvedValue({ ...widget, widgetSession: true });
      const response = await start("lobbystack-widget", { links: "chat" });
      expect(await response.json()).toHaveProperty("typingToken");
      expect(mocks.attach.mock.lastCall![0]).toMatchObject({ typing: true });
    });

    it("doesn't on a call from the Talk button, a call without the widget's session, a test call or a demo", async () => {
      const calls: Array<[Record<string, unknown>, Record<string, string>]> = [
        [chatWidget, {}],
        [{ ...widget, visitorId: "visitor_1" }, { links: "chat" }],
        [{ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-dashboard-test-call", dashboardTestCall: true, visitorId: "visitor_1" }, { links: "chat" }],
        [{ businessId: "biz_1", origin: "https://admin.lobbystack.test", widgetId: "lobbystack-prospect-demo", prospectDemoId: "demo_1", dashboardTestCall: false, visitorId: "visitor_1" }, { links: "chat", businessSlug: "acme", prospectDemoToken: "secret" }],
      ];
      for (const [access, extra] of calls) {
        mocks.access.mockResolvedValue(access);
        const response = await start(access.widgetId as string, extra);
        expect(response.status).toBe(201);
        expect(mocks.sessionConfig.mock.lastCall![1]).not.toHaveProperty("typing");
        expect(mocks.attach.mock.lastCall![0]).not.toHaveProperty("typing");
        expect(await response.json()).not.toHaveProperty("typingToken");
      }
    });
  });

  it("rejects unknown callers", async () => {
    const response = await start("somebody-else");
    expect(response.status).toBe(400);
    expect(mocks.access).not.toHaveBeenCalled();
  });
});
