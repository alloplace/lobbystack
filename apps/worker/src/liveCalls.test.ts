import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";

import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  controllers: 0,
  blockLiveCaller: vi.fn(async () => undefined),
  controllerOptions: [] as Array<Record<string, (...args: never[]) => unknown>>,
  snapshot: vi.fn(),
  recordProductEvent: vi.fn(async (..._args: unknown[]) => "event_1"),
  recordAiGenerationEvent: vi.fn(async (..._args: unknown[]) => "event_2"),
  recordAiTrace: vi.fn(async (..._args: unknown[]) => "trace_1"),
  finishLiveCall: vi.fn(async (..._args: unknown[]) => false),
  createAgentModel: vi.fn((..._args: unknown[]) => ({})),
  callerIsDone: vi.fn(async (..._args: unknown[]) => true),
  createReceptionistAgent: vi.fn((..._args: unknown[]) => ({})),
  closeLiveSession: vi.fn(async (..._args: unknown[]) => undefined),
  controllers_: [] as Array<{ endSession: ReturnType<typeof vi.fn>; endAfterGoodbye: ReturnType<typeof vi.fn>; endWhenCallerDone: ReturnType<typeof vi.fn>; wrapUp: ReturnType<typeof vi.fn>; transferAfterAnnouncement: ReturnType<typeof vi.fn>; canTransfer: ReturnType<typeof vi.fn>; collectPasscode: ReturnType<typeof vi.fn>; callerTyped: ReturnType<typeof vi.fn>; detach: ReturnType<typeof vi.fn>; options: Record<string, unknown> }>,
  prepareLiveCallTransfer: vi.fn(async (..._args: unknown[]) => true),
  recordLiveCallTransferResult: vi.fn(async (..._args: unknown[]) => undefined),
  saveLiveCallTurn: vi.fn(async (..._args: unknown[]) => undefined),
  hangup: vi.fn(async (..._args: unknown[]) => undefined),
  lastLiveCallSequence: vi.fn(async (..._args: unknown[]) => 0),
  extendLiveCallReservation: vi.fn(async (..._args: unknown[]) => 300),
  recordGreeting: vi.fn(async (..._args: unknown[]) => ({ audio: "UklGRg==", tries: 1 })),
  businessSnapshot: vi.fn(async (..._args: unknown[]): Promise<Record<string, unknown> | null> => null),
  surveyCallSetup: vi.fn((..._args: unknown[]): Record<string, unknown> => ({})),
}));

vi.mock("@lobbystack/agent-core", () => ({
  callerIsDone: mocks.callerIsDone,
  createAgentModel: mocks.createAgentModel,
  createReceptionistAgent: mocks.createReceptionistAgent,
  receptionistInstructions: () => "Receptionist instructions",
  liveDelegationEnvironment: () => ({ AI_CHAT_REASONING_EFFORT: "low" }),
  liveLanguage: () => "English",
  closeLiveSession: mocks.closeLiveSession,
  surveyCallSetup: mocks.surveyCallSetup,
  agentModelId: () => ({ provider: "openai", model: "gpt-6-luna" }),
  describeAgentUsage: (usage: { inputTokens: number; outputTokens: number }, latencyMs: number) => ({ provider: "openai", model: "gpt-6-luna", latencyMs, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, totalCostUsd: 0.00021 }),
  WRAP_UP_MAX_MS: 40_000,
  GREETING_RECORDING_TTL_SECONDS: 604_800,
  LIVE_VOICE: "marin",
  LIVE_MODEL: "gpt-live-1.1",
  greetingRecordingKey: (greeting: string) => `recording:${greeting}`,
  greetingRecordingFailedKey: (key: string) => `${key}:failed`,
  greetingRecordingInProgressKey: (key: string) => `${key}:recording`,
  recordedGreetingEnabled: () => process.env.LIVE_RECORDED_GREETING !== "false",
  recordingMs: () => 2_400,
  recordGreeting: mocks.recordGreeting,
  LiveCallController: class {
    endSession = vi.fn();
    endAfterGoodbye = vi.fn();
    endWhenCallerDone = vi.fn((_onCancelled?: () => void) => undefined);
    wrapUp = vi.fn(async (_reason: string) => undefined);
    transferAfterAnnouncement = vi.fn((_targetUri: string) => true);
    canTransfer = vi.fn(() => true);
    collectPasscode = vi.fn((_check: unknown) => true);
    callerTyped = vi.fn((_text: string) => true);
    detach = vi.fn();
    constructor(options: Record<string, (...args: never[]) => unknown>) {
      mocks.controllers += 1;
      mocks.controllerOptions.push(options);
      mocks.controllers_.push({ endSession: this.endSession, endAfterGoodbye: this.endAfterGoodbye, endWhenCallerDone: this.endWhenCallerDone, wrapUp: this.wrapUp, transferAfterAnnouncement: this.transferAfterAnnouncement, canTransfer: this.canTransfer, collectPasscode: this.collectPasscode, callerTyped: this.callerTyped, detach: this.detach, options });
    }
    start() {}
  },
}));
vi.mock("@lobbystack/domain", async (importOriginal) => ({
  orphanedLiveCallSeconds: (await importOriginal<typeof import("@lobbystack/domain")>()).orphanedLiveCallSeconds,
  snapshotForReceptionist: (await importOriginal<typeof import("@lobbystack/domain")>()).snapshotForReceptionist,
  getCachedBusinessSnapshot: mocks.businessSnapshot,
  saveLiveCallTurn: mocks.saveLiveCallTurn,
  lastLiveCallSequence: mocks.lastLiveCallSequence,
  extendLiveCallReservation: mocks.extendLiveCallReservation,
  blockLiveCaller: mocks.blockLiveCaller,
  getCachedReceptionistSnapshot: mocks.snapshot,
  finishLiveCall: mocks.finishLiveCall,
  prepareLiveCallTransfer: mocks.prepareLiveCallTransfer,
  recordLiveCallTransferResult: mocks.recordLiveCallTransferResult,
  LIVE_CALL_PROVIDER: "openai_live",
  recordProductEvent: mocks.recordProductEvent,
  recordAiGenerationEvent: mocks.recordAiGenerationEvent,
  recordAiTrace: mocks.recordAiTrace,
}));
// The package gate's counters are the real ones, over a fake Redis.
vi.mock("@lobbystack/jobs", async (original) => ({ ...(await original<typeof import("@lobbystack/jobs")>()), renewVoicePresenceGateway: vi.fn(async () => undefined), updateVoicePresence: vi.fn(async () => undefined) }));
vi.mock("openai", () => ({ default: class { live = { sessions: { hangup: mocks.hangup } }; } }));

import { snapshotForReceptionist } from "@lobbystack/domain";

import { parseAttachRequest } from "./liveAttachRequest";
import { createLiveCallHandler, liveDrainTimeoutMs, providerSeconds, RELEASE_ATTACH_LOCK, RENEW_ATTACH_LOCK } from "./liveCalls";

/** The JSON lines a console spy received. */
function logLines(spy: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return spy.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

function attachRequest(body: Record<string, unknown>, url = "/internal/live/attach"): IncomingMessage {
  return Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { url, method: "POST", headers: { "x-internal-service-token": "token" } }) as unknown as IncomingMessage;
}

// A Redis-like lock shared by two worker instances. `eval` runs RENEW_ATTACH_LOCK or RELEASE_ATTACH_LOCK.
function sharedLock() {
  const keys = new Map<string, string>();
  return {
    keys,
    set: vi.fn(async (key: string, value: string) => { if (keys.has(key)) return null; keys.set(key, value); return "OK"; }),
    eval: vi.fn(async (script: string, _numKeys: number, ...args: Array<string | number>) => {
      expect([RENEW_ATTACH_LOCK, RELEASE_ATTACH_LOCK]).toContain(script);
      const [key, owner] = args.map(String) as [string, string];
      const holder = keys.get(key);
      if (script === RELEASE_ATTACH_LOCK) return holder === owner && keys.delete(key) ? 1 : 0;
      if (holder !== undefined && holder !== owner) return 0;
      keys.set(key, owner);
      return 1;
    }),
    del: vi.fn(async (key: string) => (keys.delete(key) ? 1 : 0)),
  };
}

function response(): ServerResponse {
  return { writeHead: vi.fn(), end: vi.fn() } as unknown as ServerResponse;
}

afterEach(() => { vi.unstubAllEnvs(); });

// What a call opens with for the snapshot most tests use: its greeting, then
// the notice that the call is with an AI and recorded.
const opening = "Hi You're speaking with an AI assistant, and this call is recorded and transcribed.";
// The business's default receptionist, which a call names unless another receptionist answered it.
const frontDesk = "00000000-0000-4000-8000-0000000000a1";

describe("createLiveCallHandler", () => {
  it("opens one sideband when two attaches for a session overlap", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    let release!: (value: unknown) => void;
    mocks.snapshot.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    const body = { sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "voice" };
    const first = handler.handle(attachRequest(body), response());
    const second = handler.handle(attachRequest(body), response());
    await new Promise((resolve) => setTimeout(resolve, 10));
    release({ businessId: "biz_1", greeting: "Hi" });
    await Promise.all([first, second]);
    expect(mocks.controllers).toBe(1);
    expect(handler.activeCalls()).toBe(1);
  });

  it("lets only one worker instance attach to a session", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const lock = sharedLock();
    const before = mocks.controllers;
    const first = createLiveCallHandler({ domain: { db: {} as never }, attachLock: lock });
    const second = createLiveCallHandler({ domain: { db: {} as never }, attachLock: lock });
    const body = { sessionId: "live_lock", businessId: "biz_1", callId: "call_1", channel: "voice" };
    await first.handle(attachRequest(body), response());
    await second.handle(attachRequest(body), response());
    expect(mocks.controllers - before).toBe(1);
    expect(second.activeCalls()).toBe(0);
  });

  it("attaches without the lock when Redis doesn't answer in time", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    // A disconnected Redis client queues the command and never answers.
    const stalled = { set: vi.fn(() => new Promise<string | null>(() => undefined)), eval: vi.fn(async () => 1), del: vi.fn(async () => 1) };
    const before = mocks.controllers;
    const handler = createLiveCallHandler({ domain: { db: {} as never }, attachLock: stalled });
    const reply = response();
    await handler.handle(attachRequest({ sessionId: "live_stalled", businessId: "biz_1", callId: "call_1", channel: "voice" }), reply);
    expect(mocks.controllers - before).toBe(1);
    expect(reply.writeHead).toHaveBeenCalledWith(202, expect.anything());
  });

  // The admin names the receptionist that answers the number or the widget;
  // the agent works from that receptionist's view of the business.
  it("works from the view of the receptionist the attach names", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    const kitsilano = "00000000-0000-4000-8000-0000000000a2";
    const view = { businessId: "biz_1", greeting: "Hi", receptionist: { id: kitsilano, name: "Kitsilano", description: "", isDefault: false } };
    mocks.snapshot.mockResolvedValue(view);
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_kits", businessId: "biz_1", callId: "call_1", channel: "voice", receptionistId: kitsilano }), response());
    expect(mocks.snapshot).toHaveBeenLastCalledWith(expect.anything(), { businessId: "biz_1", receptionistId: kitsilano });
    await (mocks.controllers_.at(-1)!.options.setup as Promise<unknown>);
    expect((mocks.createReceptionistAgent.mock.lastCall![0] as { context: { snapshot: unknown } }).context.snapshot).toBe(view);
    // An attach that names none answers as the default receptionist.
    await handler.handle(attachRequest({ sessionId: "live_default", businessId: "biz_1", callId: "call_2", channel: "voice" }), response());
    expect(mocks.snapshot).toHaveBeenLastCalledWith(expect.anything(), { businessId: "biz_1", receptionistId: undefined });
  });

  it("cuts the view with the paused or archived listing the call came for, as the admin's does", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    const frontDeskId = "00000000-0000-4000-8000-0000000000a1";
    const sold = "00000000-0000-4000-8000-0000000000dd";
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi", receptionist: { id: frontDeskId, name: "Front desk", description: "", isDefault: true } });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_sold", businessId: "biz_1", callId: "call_1", channel: "voice", receptionistId: frontDeskId, cameFromReceptionistId: sold }), response());
    expect(mocks.snapshot).toHaveBeenLastCalledWith(expect.anything(), { businessId: "biz_1", receptionistId: frontDeskId, cameFromReceptionistId: sold });
  });

  // The visitor's package emails count on the counters a website chat counts (infoPackageGate.ts).
  it("gives a website call's agent the visitor's package gate, and a phone call's none", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const packageLimits = { eval: vi.fn(async () => 0) };
    const handler = createLiveCallHandler({ domain: { db: {} as never }, packageLimits });
    await handler.handle(attachRequest({ sessionId: "live_site", businessId: "biz_1", callId: "call_1", channel: "web_voice", visitorId: "visitor_1", ipHash: "b".repeat(64) }), response());
    await (mocks.controllers_.at(-1)!.options.setup as Promise<unknown>);
    const context = (mocks.createReceptionistAgent.mock.lastCall![0] as { context: { infoPackages?: { gate: () => Promise<boolean> } } }).context;
    await expect(context.infoPackages!.gate()).resolves.toBe(true);
    expect(packageLimits.eval).toHaveBeenCalledWith(expect.any(String), 2, expect.stringContaining(":widget:package-visitor-hour:biz_1:visitor_1:"), expect.stringContaining(`:widget:package-ip-hour:biz_1:${"b".repeat(64)}:`), "5", "3601", "10", "3601");
    // Only a call from the website chat, whose chat window shows links, shares them.
    expect(context.infoPackages).not.toHaveProperty("onLinkShared");
    await handler.handle(attachRequest({ sessionId: "live_chat_call", businessId: "biz_1", callId: "call_3", channel: "web_voice", visitorId: "visitor_1", ipHash: "b".repeat(64), links: true }), response());
    await (mocks.controllers_.at(-1)!.options.setup as Promise<unknown>);
    const linked = (mocks.createReceptionistAgent.mock.lastCall![0] as { context: { infoPackages?: { onLinkShared?: unknown; linkGate?: () => Promise<boolean> } } }).context;
    expect(linked.infoPackages?.onLinkShared).toBeTypeOf("function");
    await expect(linked.infoPackages!.linkGate!()).resolves.toBe(true);
    // A web address shows only where the admin says the window reads them too, as one from before them doesn't.
    expect(linked).not.toHaveProperty("webAddresses");
    await handler.handle(attachRequest({ sessionId: "live_chat_web", businessId: "biz_1", callId: "call_4", channel: "web_voice", visitorId: "visitor_1", ipHash: "b".repeat(64), links: true, webLinks: true }), response());
    await (mocks.controllers_.at(-1)!.options.setup as Promise<unknown>);
    expect((mocks.createReceptionistAgent.mock.lastCall![0] as { context: { webAddresses?: { show: unknown } } }).context.webAddresses?.show).toBeTypeOf("function");
    await handler.handle(attachRequest({ sessionId: "live_phone", businessId: "biz_1", callId: "call_2", channel: "voice", callerPhone: "+14165550100" }), response());
    await (mocks.controllers_.at(-1)!.options.setup as Promise<unknown>);
    expect((mocks.createReceptionistAgent.mock.lastCall![0] as { context: object }).context).not.toHaveProperty("infoPackages");
  });

  it("ends a browser session over the sideband it holds, or over a new one", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_end", businessId: "biz_1", callId: "call_1", channel: "web_voice" }), response());
    await handler.handle(attachRequest({ sessionId: "live_end" }, "/internal/live/end"), response());
    expect(mocks.controllers_.at(-1)!.endSession).toHaveBeenCalled();
    await handler.handle(attachRequest({ sessionId: "live_elsewhere" }, "/internal/live/end"), response());
    expect(mocks.closeLiveSession).toHaveBeenCalledWith(expect.anything(), "live_elsewhere");
  });

  // The admin's /api/voice/live/session/text hands over what the caller typed in the website chat's window (agent-core's live/typedMessages.ts).
  describe("text the caller typed during a call from the website chat", () => {
    const status = (reply: ServerResponse) => (reply.writeHead as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    async function chatCall(sessionId: string, more: Record<string, unknown> = { typing: true }) {
      vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
      vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
      vi.stubEnv("OPENAI_API_KEY", "sk-test");
      mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
      const handler = createLiveCallHandler({ domain: { db: {} as never } });
      await handler.handle(attachRequest({ sessionId, businessId: "biz_1", callId: "call_1", channel: "web_voice", ...more }), response());
      return { handler, controller: mocks.controllers_.at(-1)! };
    }
    const typed = async (handler: ReturnType<typeof createLiveCallHandler>, body: Record<string, unknown>) => {
      const reply = response();
      expect(await handler.handle(attachRequest(body, "/internal/live/text"), reply)).toBe(true);
      return reply;
    };

    it("hands the text to the call, with its spaces tidied, and logs how long it was, never what it said", async () => {
      const { handler, controller } = await chatCall("live_typing");
      const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
      const reply = await typed(handler, { sessionId: "live_typing", text: "  jane@example.com \n " });
      expect(status(reply)).toBe(202);
      expect(controller.callerTyped).toHaveBeenCalledExactlyOnceWith("jane@example.com");
      expect(logLines(info).filter((line) => line.message === "live.caller_typed")).toEqual([{ level: "info", message: "live.caller_typed", sessionId: "live_typing", callId: "call_1", businessId: "biz_1", characters: 16, outcome: "told" }]);
      expect(JSON.stringify(info.mock.calls)).not.toContain("jane@example.com");
      info.mockRestore();
    });

    // Each copy of the worker holds its own calls, so the admin asks the next copy on a 404.
    it("answers 404 for a call another copy holds", async () => {
      const { handler, controller } = await chatCall("live_here");
      expect(status(await typed(handler, { sessionId: "live_elsewhere", text: "hello" }))).toBe(404);
      expect(controller.callerTyped).not.toHaveBeenCalled();
    });

    it("refuses text for a call that takes none, as a phone call or a call from elsewhere on the website", async () => {
      const { handler, controller } = await chatCall("live_talk", {});
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      expect(status(await typed(handler, { sessionId: "live_talk", text: "hello" }))).toBe(403);
      expect(controller.callerTyped).not.toHaveBeenCalled();
      expect(logLines(warn).find((line) => line.message === "live.caller_typed")).toMatchObject({ sessionId: "live_talk", outcome: "not_taken" });
      warn.mockRestore();
    });

    it("refuses an empty text, one longer than the chat's box takes, and a request without a session", async () => {
      const { handler, controller } = await chatCall("live_checks");
      for (const body of [{ sessionId: "live_checks", text: "   " }, { sessionId: "live_checks", text: "a".repeat(1_001) }, { sessionId: "live_checks", text: 7 }, { text: "hello" }]) {
        expect(status(await typed(handler, body))).toBe(400);
      }
      expect(controller.callerTyped).not.toHaveBeenCalled();
      expect(status(await typed(handler, { sessionId: "live_checks", text: "a".repeat(1_000) }))).toBe(202);
    });

    // A drain waits for its calls to end, and the callers are still on them.
    it("still hands text to its calls while the worker drains", async () => {
      const { handler, controller } = await chatCall("live_draining");
      const drain = handler.drain(60_000);
      expect(status(await typed(handler, { sessionId: "live_draining", text: "hello" }))).toBe(202);
      expect(controller.callerTyped).toHaveBeenCalledExactlyOnceWith("hello");
      (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_draining", durationMs: 1_000, delegations: [], usageConfirmed: true, billedSeconds: 1, lateAttach: false, outputAudio: { deltas: 0, coveredMs: 0, payloadBytes: 0 }, inputAudio: { chunks: 0, coveredMs: 0, loudMs: 0, payloadBytes: 0 } });
      await drain;
    });

    it("answers 429 once the call has typed more than any caller would", async () => {
      const { handler, controller } = await chatCall("live_flood");
      controller.callerTyped.mockReturnValue(false);
      const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
      expect(status(await typed(handler, { sessionId: "live_flood", text: "hello" }))).toBe(429);
      expect(logLines(info).find((line) => line.message === "live.caller_typed")).toMatchObject({ sessionId: "live_flood", outcome: "too_many" });
      info.mockRestore();
    });

    it("answers 500 and logs the failure in the call's context when the call can't take the text", async () => {
      const { handler, controller } = await chatCall("live_broken");
      controller.callerTyped.mockImplementation(() => { throw new Error("the controller broke"); });
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(status(await typed(handler, { sessionId: "live_broken", text: "hello" }))).toBe(500);
      expect(logLines(error).find((line) => line.message === "live.caller_typed_failed")).toMatchObject({ level: "error", sessionId: "live_broken", callId: "call_1", businessId: "biz_1" });
      error.mockRestore();
    });

    it("needs the worker's own token", async () => {
      const { handler, controller } = await chatCall("live_token");
      const request = attachRequest({ sessionId: "live_token", text: "hello" }, "/internal/live/text");
      request.headers["x-internal-service-token"] = "wrong";
      const reply = response();
      await handler.handle(request, reply);
      expect(status(reply)).toBe(401);
      expect(controller.callerTyped).not.toHaveBeenCalled();
    });
  });

  it("ends the call after the goodbye when the agent hangs up or a limit is reached", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_bye", businessId: "biz_1", callId: "call_1", channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    const context = (mocks.createReceptionistAgent.mock.lastCall![0] as { context: { callControl: { hangup: (reason: string) => Promise<void> } } }).context;
    await context.callControl.hangup("caller_finished");
    expect(controller.endWhenCallerDone).toHaveBeenCalled();
    expect(controller.endSession).not.toHaveBeenCalled();
    (controller.options.onTimeout as (reason: string) => void)("silence_timeout");
    expect(controller.wrapUp).toHaveBeenCalledWith("silence_timeout");
    expect(controller.endSession).not.toHaveBeenCalled();
    await expect((controller.options.setup as Promise<{ language: string }>)).resolves.toMatchObject({ greeting: opening });
  });

  // GPT-Live said goodbye and handed the call over; the agent's endCall hangs up once the goodbye has played.
  async function endedByAgent(sessionId: string, reason: "caller_finished" | "spam" | "abuse") {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId, businessId: "biz_1", callId: `call_${sessionId}`, channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    const context = (mocks.createReceptionistAgent.mock.lastCall![0] as { context: { callControl: { hangup: (reason: string) => Promise<void> } } }).context;
    await context.callControl.hangup(reason);
    // No session.closed before the finalization timeout, so the close reason alone would say connection_lost.
    const close = () => (controller.options.onClose as (summary: unknown) => void)({ sessionId, durationMs: 40_000, delegations: [], usageConfirmed: false, closeReason: "finalize_timeout" });
    return { controller, close };
  }

  it("records a call the agent ended for a caller who is done as caller_finished", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { controller, close } = await endedByAgent("live_done", "caller_finished");
    // The caller can still say more before the hangup, so it isn't the non-cancellable end.
    expect(controller.endWhenCallerDone).toHaveBeenCalledOnce();
    expect(controller.endAfterGoodbye).not.toHaveBeenCalled();
    close();
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ callId: "call_live_done", end: "caller_finished" })));
    const closed = JSON.parse(String(info.mock.calls.find((call) => String(call[0]).includes("\"live.closed\""))![0]));
    expect(closed).toMatchObject({ level: "info", message: "live.closed", sessionId: "live_done", callId: "call_live_done", end: "caller_finished" });
    expect(closed).not.toHaveProperty("autoHangup");
    info.mockRestore();
  });

  it("drops caller_finished when the caller keeps talking, so a later timeout records its own reason", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { controller, close } = await endedByAgent("live_more", "caller_finished");
    (controller.endWhenCallerDone.mock.lastCall![0] as () => void)();
    (controller.options.onTimeout as (reason: string) => void)("silence_timeout");
    expect(controller.wrapUp).toHaveBeenCalledWith("silence_timeout");
    close();
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ callId: "call_live_more", end: "silence_timeout" })));
    info.mockRestore();
  });

  it.each(["spam", "abuse"] as const)("ends a %s call once the goodbye has played, whatever the caller says", async (reason) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    mocks.blockLiveCaller.mockClear();
    const { controller, close } = await endedByAgent(`live_${reason}`, reason);
    expect(controller.endAfterGoodbye).toHaveBeenCalledOnce();
    expect(controller.endWhenCallerDone).not.toHaveBeenCalled();
    // An abusive caller's number is blocked, which the call's page says the receptionist did; a spam call's isn't.
    if (reason === "abuse") expect(mocks.blockLiveCaller).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId: "biz_1", callId: "call_live_abuse" }));
    else expect(mocks.blockLiveCaller).not.toHaveBeenCalled();
    close();
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ callId: `call_live_${reason}`, end: reason })));
    info.mockRestore();
  });

  it("ends a call within its reserved minutes, and never past 30 minutes", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    const limits: unknown[] = [];
    for (const [sessionId, maxDurationMs] of [["live_two", 120_000], ["live_long", 99 * 60_000], ["live_unlimited", undefined]] as const) {
      await handler.handle(attachRequest({ sessionId, businessId: "biz_1", callId: "call_1", channel: "voice", ...(maxDurationMs ? { maxDurationMs } : {}) }), response());
      limits.push(mocks.controllers_.at(-1)!.options.maxDurationMs);
    }
    expect(limits).toEqual([120_000, 30 * 60_000, 30 * 60_000]);
  });

  it("tops up a phone call's reservation, including a resumed one, but not on an unlimited plan or for a browser call", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    const topUps: unknown[] = [];
    for (const body of [
      { sessionId: "live_reserved", channel: "voice", maxDurationMs: 300_000 },
      { sessionId: "live_resumed", channel: "voice", maxDurationMs: 600_000, resume: true },
      { sessionId: "live_unlimited_plan", channel: "voice" },
      { sessionId: "live_browser", channel: "web_voice", maxDurationMs: 300_000 },
    ]) {
      await handler.handle(attachRequest({ businessId: "biz_1", callId: `call_${body.sessionId}`, ...body }), response());
      topUps.push(mocks.controllers_.at(-1)!.options.topUp);
    }
    expect(topUps.map((topUp) => typeof topUp)).toEqual(["function", "function", "undefined", "undefined"]);
    // The domain grants seconds; the controller extends the limit in milliseconds.
    mocks.extendLiveCallReservation.mockClear();
    await expect((topUps[0] as () => Promise<number>)()).resolves.toBe(300_000);
    expect(mocks.extendLiveCallReservation).toHaveBeenCalledWith(expect.anything(), { businessId: "biz_1", callId: "call_live_reserved" });
    mocks.extendLiveCallReservation.mockResolvedValueOnce(0);
    await expect((topUps[1] as () => Promise<number>)()).resolves.toBe(0);
  });

  it("takes keypad PINs on phone calls, and keeps keys out of the transcript when the business requires a PIN", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    const pinPolicy = { enabled: true, allowCancel: true, allowReschedule: true, verificationMode: "passcode_required" };
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi", appointmentChangePolicy: pinPolicy });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_pin", businessId: "biz_1", callId: "call_pin", channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    await expect(controller.options.setup as Promise<object>).resolves.toMatchObject({ maskKeypad: true });
    const context = (mocks.createReceptionistAgent.mock.lastCall![0] as { context: { callControl: { collectPasscode: (check: unknown) => Promise<boolean> } } }).context;
    const check = vi.fn();
    await expect(context.callControl.collectPasscode(check)).resolves.toBe(true);
    expect(controller.collectPasscode).toHaveBeenCalledWith(check);
    controller.collectPasscode.mockReturnValueOnce(false);
    await expect(context.callControl.collectPasscode(check)).resolves.toBe(false);

    // Other checks keep keys in the transcript, and a browser call has no keypad.
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi", appointmentChangePolicy: { ...pinPolicy, verificationMode: "otp_required" } });
    await handler.handle(attachRequest({ sessionId: "live_otp", businessId: "biz_1", callId: "call_otp", channel: "voice" }), response());
    expect(await (mocks.controllers_.at(-1)!.options.setup as Promise<object>)).not.toHaveProperty("maskKeypad");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi", appointmentChangePolicy: pinPolicy });
    await handler.handle(attachRequest({ sessionId: "live_pin_web", businessId: "biz_1", callId: "call_pin_web", channel: "web_voice" }), response());
    expect(await (mocks.controllers_.at(-1)!.options.setup as Promise<object>)).not.toHaveProperty("maskKeypad");
    expect((mocks.createReceptionistAgent.mock.lastCall![0] as { context: { callControl: object } }).context.callControl).not.toHaveProperty("collectPasscode");
  });

  // What a survey call needs is the agent core's to say (surveyCall.ts): the worker hands it over as it is.
  it("gives the controller what a survey call needs, by the receptionist's view and the call's channel", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    const snapshot = { businessId: "biz_1", greeting: "Hi", defaultLocale: "en", survey: { id: "survey_1", definition: { opening: "Thanks for taking our visit survey." } } };
    mocks.snapshot.mockResolvedValue(snapshot);
    const keypadAnswers = { mayContinue: () => false, notice: () => "pressed" };
    mocks.surveyCallSetup.mockReturnValueOnce({ lastWordsMaxMs: 38_000, keypadAnswers });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_survey", businessId: "biz_1", callId: "call_survey", channel: "voice" }), response());
    const setup = await (mocks.controllers_.at(-1)!.options.setup as Promise<Record<string, unknown>>);
    expect(mocks.surveyCallSetup).toHaveBeenLastCalledWith(snapshot, "voice");
    expect(setup.lastWordsMaxMs).toBe(38_000);
    expect(setup.keypadAnswers).toBe(keypadAnswers);
    // The opening the worker falls back on is the survey's, not the receptionist's greeting.
    expect(setup.greeting).toBe("Thanks for taking our visit survey. You're speaking with an AI assistant, and this call is recorded and transcribed. Shall we start?");

    // A call that runs no survey gets nothing more than before.
    await handler.handle(attachRequest({ sessionId: "live_plain", businessId: "biz_1", callId: "call_plain", channel: "web_voice" }), response());
    const plain = await (mocks.controllers_.at(-1)!.options.setup as Promise<Record<string, unknown>>);
    expect(mocks.surveyCallSetup).toHaveBeenLastCalledWith(snapshot, "web_voice");
    expect(Object.keys(plain).sort()).toEqual(["agent", "callerDone", "greeting"]);
  });

  it("refers a transfer after the announcement, and records it as referred until the destination answers", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    mocks.recordLiveCallTransferResult.mockClear();
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_transfer", businessId: "biz_1", callId: "call_t", channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    const context = (mocks.createReceptionistAgent.mock.lastCall![0] as { context: { callControl: { transfer: (destination: string) => Promise<boolean> } } }).context;
    await expect(context.callControl.transfer("+14165550199")).resolves.toBe(true);
    expect(controller.transferAfterAnnouncement).toHaveBeenCalledWith("tel:+14165550199");
    expect(mocks.recordLiveCallTransferResult).not.toHaveBeenCalled();
    const onTransfer = controller.options.onTransfer as (state: string) => void;
    onTransfer("referred");
    onTransfer("completed");
    await vi.waitFor(() => expect(mocks.recordLiveCallTransferResult.mock.calls.map((call) => (call[1] as { state: string }).state)).toEqual(["referred", "completed"]));
    (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_transfer", durationMs: 20_000, delegations: [], usageConfirmed: true, billedSeconds: 20, closeReason: "remote_hangup" });
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ callId: "call_t", end: "transferred" })));
  });

  it("doesn't count a failed transfer as transferred", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_transfer_failed", businessId: "biz_1", callId: "call_tf", channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    const onTransfer = controller.options.onTransfer as (state: string) => void;
    onTransfer("referred");
    onTransfer("failed");
    (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_transfer_failed", durationMs: 60_000, delegations: [], usageConfirmed: true, billedSeconds: 60, closeReason: "remote_hangup" });
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ callId: "call_tf", end: "caller_hung_up" })));
  });

  it("tells the agent a transfer didn't start when the controller skipped it", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_transfer_skipped", businessId: "biz_1", callId: "call_ts", channel: "voice" }), response());
    // A transfer is already under way, or the call is ending.
    mocks.controllers_.at(-1)!.transferAfterAnnouncement.mockReturnValueOnce(false);
    const context = (mocks.createReceptionistAgent.mock.lastCall![0] as { context: { callControl: { transfer: (destination: string) => Promise<boolean> } } }).context;
    await expect(context.callControl.transfer("+14165550199")).resolves.toBe(false);
  });

  it("reserves no transfer attempt while another transfer is under way or the call is ending", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_transfer_busy", businessId: "biz_1", callId: "call_tb", channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    controller.canTransfer.mockReturnValueOnce(false);
    mocks.prepareLiveCallTransfer.mockClear();
    const context = (mocks.createReceptionistAgent.mock.lastCall![0] as { context: { callControl: { transfer: (destination: string) => Promise<boolean> } } }).context;
    await expect(context.callControl.transfer("+14165550199")).resolves.toBe(false);
    expect(mocks.prepareLiveCallTransfer).not.toHaveBeenCalled();
    expect(controller.transferAfterAnnouncement).not.toHaveBeenCalled();
  });

  it("records a call as transferred once the REFER goes out, even when the session closes before OpenAI answers it", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    mocks.recordLiveCallTransferResult.mockClear();
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    for (const [sessionId, states, end] of [["live_refer_raced", ["referring"], "transferred"], ["live_refer_refused", ["referring", "failed"], "caller_hung_up"]] as const) {
      await handler.handle(attachRequest({ sessionId, businessId: "biz_1", callId: `call_${sessionId}`, channel: "voice" }), response());
      const controller = mocks.controllers_.at(-1)!;
      for (const state of states) (controller.options.onTransfer as (state: string) => void)(state);
      (controller.options.onClose as (summary: unknown) => void)({ sessionId, durationMs: 20_000, delegations: [], usageConfirmed: true, billedSeconds: 20, closeReason: "remote_hangup" });
      await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ callId: `call_${sessionId}`, end })));
    }
    // The REFER going out isn't a state of its own in the call record.
    await vi.waitFor(() => expect(mocks.recordLiveCallTransferResult.mock.calls.map((call) => (call[1] as { state: string }).state)).toEqual(["failed"]));
  });

  it("keeps the attach lock until the call record is finalized", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const lock = sharedLock();
    const handler = createLiveCallHandler({ domain: { db: {} as never }, attachLock: lock });
    await handler.handle(attachRequest({ sessionId: "live_finalizing", businessId: "biz_1", callId: "call_f", channel: "voice" }), response());
    let finalize!: () => void;
    mocks.finishLiveCall.mockImplementationOnce(() => new Promise((resolve) => { finalize = () => resolve(true); }));
    (mocks.controllers_.at(-1)!.options.onClose as (summary: unknown) => void)({ sessionId: "live_finalizing", durationMs: 20_000, delegations: [], usageConfirmed: true, billedSeconds: 20, closeReason: "remote_hangup" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    // A recovery job can't take the ending call and finalize it with estimated seconds.
    expect(lock.keys.has("live-attach:live_finalizing")).toBe(true);
    finalize();
    await vi.waitFor(() => expect(lock.keys.has("live-attach:live_finalizing")).toBe(false));
  });

  it("leaves the attach lock alone when another worker took it over before the call ended", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const lock = sharedLock();
    const handler = createLiveCallHandler({ domain: { db: {} as never }, attachLock: lock });
    await handler.handle(attachRequest({ sessionId: "live_taken_over", businessId: "biz_1", callId: "call_to", channel: "voice" }), response());
    lock.keys.set("live-attach:live_taken_over", "worker:other");
    (mocks.controllers_.at(-1)!.options.onClose as (summary: unknown) => void)({ sessionId: "live_taken_over", durationMs: 20_000, delegations: [], usageConfirmed: true, billedSeconds: 20, closeReason: "remote_hangup" });
    await vi.waitFor(() => expect(lock.eval).toHaveBeenCalledWith(RELEASE_ATTACH_LOCK, 1, "live-attach:live_taken_over", expect.any(String)));
    expect(lock.keys.get("live-attach:live_taken_over")).toBe("worker:other");
  });

  it("tries a failed transcript save or call finish once more", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_retry", businessId: "biz_1", callId: "call_retry", channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    mocks.saveLiveCallTurn.mockClear();
    mocks.finishLiveCall.mockClear();
    // A pool timeout under load, or a brief database failover.
    mocks.saveLiveCallTurn.mockRejectedValueOnce(new Error("timeout exceeded when trying to connect"));
    mocks.finishLiveCall.mockRejectedValueOnce(new Error("Connection terminated unexpectedly"));
    vi.useFakeTimers();
    try {
      (controller.options.onTurn as (turn: unknown) => void)({ sequence: 1, speaker: "caller", text: "Bye!" });
      (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_retry", durationMs: 20_000, delegations: [], usageConfirmed: true, billedSeconds: 20, closeReason: "remote_hangup" });
      // The turn's retry after a second, then the finish and its own retry.
      await vi.advanceTimersByTimeAsync(2_000);
    } finally {
      vi.useRealTimers();
      vi.mocked(console.info).mockRestore();
    }
    expect(mocks.saveLiveCallTurn).toHaveBeenCalledTimes(2);
    expect(mocks.finishLiveCall).toHaveBeenCalledTimes(2);
    expect(mocks.finishLiveCall).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ callId: "call_retry", seconds: 20, end: "caller_hung_up" }));
  });

  it("finishes the call only once its last turns are saved", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_last_turn", businessId: "biz_1", callId: "call_last_turn", channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    mocks.finishLiveCall.mockClear();
    // A slow write of the caller's last words, under load.
    let saved!: () => void;
    mocks.saveLiveCallTurn.mockImplementationOnce(() => new Promise((resolve) => { saved = () => resolve(undefined); }));
    (controller.options.onTurn as (turn: unknown) => void)({ sequence: 4, speaker: "caller", text: "Thanks, bye!" });
    (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_last_turn", durationMs: 20_000, delegations: [], usageConfirmed: true, billedSeconds: 20, closeReason: "remote_hangup" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Finishing queues the summary job, which would read the transcript without them.
    expect(mocks.finishLiveCall).not.toHaveBeenCalled();
    saved();
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ callId: "call_last_turn", end: "caller_hung_up" })));
  });

  it("finishes the call after 5 seconds when a turn's write hangs", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_hung_turn", businessId: "biz_1", callId: "call_hung_turn", channel: "voice" }), response());
    const controller = mocks.controllers_.at(-1)!;
    mocks.finishLiveCall.mockClear();
    mocks.saveLiveCallTurn.mockImplementationOnce(() => new Promise(() => undefined));
    vi.useFakeTimers();
    try {
      (controller.options.onTurn as (turn: unknown) => void)({ sequence: 2, speaker: "caller", text: "Hello?" });
      (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_hung_turn", durationMs: 20_000, delegations: [], usageConfirmed: true, billedSeconds: 20, closeReason: "remote_hangup" });
      await vi.advanceTimersByTimeAsync(4_900);
      expect(mocks.finishLiveCall).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ callId: "call_hung_turn" })));
    expect(logLines(warn)).toContainEqual(expect.objectContaining({ message: "live.transcript_save_slow", pending: 1 }));
    warn.mockRestore();
  });
});

describe("re-attaching after a retried webhook delivery", () => {
  async function attach(body: Record<string, unknown>) {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    mocks.saveLiveCallTurn.mockClear();
    mocks.lastLiveCallSequence.mockClear();
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ businessId: "biz_1", callId: "call_resume", channel: "voice", ...body }), response());
    const controller = mocks.controllers_.at(-1)!;
    (controller.options.onTurn as (turn: unknown) => void)({ sequence: 1, speaker: "caller", text: "Hello?" });
    await vi.waitFor(() => expect(mocks.saveLiveCallTurn).toHaveBeenCalledOnce());
    return { setup: await (controller.options.setup as Promise<{ greeting?: string }>), sequence: (mocks.saveLiveCallTurn.mock.calls[0]![1] as { sequence: number }).sequence };
  }

  it("numbers turns after the saved ones, and skips the greeting when a transcript exists", async () => {
    mocks.lastLiveCallSequence.mockResolvedValueOnce(5);
    const { setup, sequence } = await attach({ sessionId: "live_resume", resume: true });
    expect(mocks.lastLiveCallSequence).toHaveBeenCalledWith(expect.anything(), { businessId: "biz_1", callId: "call_resume" });
    expect(sequence).toBe(6);
    expect(setup).not.toHaveProperty("greeting");
  });

  it("still greets a resumed call with no transcript yet", async () => {
    mocks.lastLiveCallSequence.mockResolvedValueOnce(0);
    const { setup, sequence } = await attach({ sessionId: "live_resume_new", resume: true });
    expect(sequence).toBe(1);
    expect(setup).toMatchObject({ greeting: opening });
  });

  it("makes no extra read on a first attach", async () => {
    const { setup, sequence } = await attach({ sessionId: "live_first" });
    expect(mocks.lastLiveCallSequence).not.toHaveBeenCalled();
    expect(sequence).toBe(1);
    expect(setup).toMatchObject({ greeting: opening });
  });
});

describe("what a call opens with", () => {
  async function openingFor(sessionId: string, snapshot: Record<string, unknown>) {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", ...snapshot });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId, businessId: "biz_1", callId: "call_opening", channel: "voice" }), response());
    return (await (mocks.controllers_.at(-1)!.options.setup as Promise<{ greeting?: string }>)).greeting;
  }

  it("is the greeting, then the notice in the language the call opens in", async () => {
    await expect(openingFor("live_opening_fr", { greeting: "Bonjour, ici Plomberie Nord.", defaultLocale: "fr" })).resolves.toBe("Bonjour, ici Plomberie Nord. Vous parlez avec un assistant IA, et cet appel est enregistré et transcrit.");
  });

  it("is the greeting alone once the business turns the notice off", async () => {
    await expect(openingFor("live_opening_off", { greeting: "Thanks for calling.", defaultLocale: "en", recordingNotice: false })).resolves.toBe("Thanks for calling.");
  });
});

describe("greeting recordings", () => {
  // Redis with the recording of "Thanks for calling." when `audio` is given.
  function recordingStore(audio?: string) {
    return { get: vi.fn(async (_key: string): Promise<string | null> => audio ?? null), set: vi.fn(async (..._args: unknown[]) => "OK"), expire: vi.fn(async () => 1), incr: vi.fn(async () => 1), exists: vi.fn(async () => (audio ? 1 : 0)) };
  }

  async function attach(body: Record<string, unknown>, store: ReturnType<typeof recordingStore>, reply = response()) {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    mocks.recordGreeting.mockClear();
    const handler = createLiveCallHandler({ domain: { db: {} as never }, greetingRecordings: store });
    await handler.handle(attachRequest({ businessId: "biz_1", callId: "call_recording", channel: "web_voice", ...body }), reply);
    return { setup: mocks.controllers_.at(-1)!.options.setup as Promise<Record<string, unknown>> };
  }

  // The admin's words win over a snapshot this worker cached before the greeting changed.
  it("plays the recording the admin opened the call with", async () => {
    const store = recordingStore("UklGRg==");
    const { setup } = await attach({ sessionId: "live_recorded", recordedGreeting: { text: "Thanks for calling.", play: true } }, store);
    await expect(setup).resolves.toMatchObject({ greeting: "Thanks for calling.", greetingRecording: { audio: "UklGRg==" } });
    expect(store.get).toHaveBeenCalledWith("recording:Thanks for calling.");
    expect(mocks.recordGreeting).not.toHaveBeenCalled();
  });

  it("plays the recording a phone call opened with", async () => {
    const store = recordingStore("UklGRg==");
    const { setup } = await attach({ sessionId: "live_phone_recorded", channel: "voice", callerPhone: "+14165550134", recordedGreeting: { text: "Thanks for calling.", play: true } }, store);
    await expect(setup).resolves.toMatchObject({ greeting: "Thanks for calling.", greetingRecording: { audio: "UklGRg==" } });
    expect(mocks.controllers_.at(-1)!.options).toMatchObject({ phone: true });
  });

  it("records the greeting for the next call when the call opened without a recording", async () => {
    const store = recordingStore();
    const setup = await (await attach({ sessionId: "live_unrecorded", recordedGreeting: { text: "Thanks for calling.", play: false } }, store)).setup;
    expect(setup).toMatchObject({ greeting: "Thanks for calling." });
    expect(setup).not.toHaveProperty("greetingRecording");
    await vi.waitFor(() => expect(store.set).toHaveBeenCalledWith("recording:Thanks for calling.", "UklGRg==", "EX", 604_800));
    // In a session with the instructions of the business the call is for.
    expect(mocks.recordGreeting).toHaveBeenCalledWith(expect.anything(), { greeting: "Thanks for calling.", voice: "marin", snapshot: expect.objectContaining({ businessId: "biz_1" }) }, expect.anything());
  });

  // The call opened with the greeting as already said, so the command must go out at once.
  it("has no audio to play when the recording is gone", async () => {
    const setup = await (await attach({ sessionId: "live_recording_gone", recordedGreeting: { text: "Thanks for calling.", play: true } }, recordingStore())).setup;
    expect(setup.greetingRecording).toEqual({});
  });

  it("answers the attach before the recording has loaded", async () => {
    const store = recordingStore();
    store.get.mockReturnValue(new Promise(() => undefined));
    const reply = response();
    const { setup } = await attach({ sessionId: "live_recording_slow", recordedGreeting: { text: "Thanks for calling.", play: true } }, store, reply);
    expect(reply.writeHead).toHaveBeenCalledWith(202, expect.anything());
    let loaded = false;
    void setup.then(() => { loaded = true; });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(loaded).toBe(false);
    // Past a second, the call opens with the greeting command.
    expect((await setup).greetingRecording).toEqual({});
  });

  it("plays nothing on a call already under way", async () => {
    const store = recordingStore("UklGRg==");
    mocks.lastLiveCallSequence.mockResolvedValueOnce(3);
    const setup = await (await attach({ sessionId: "live_recording_resume", resume: true, recordedGreeting: { text: "Thanks for calling.", play: true } }, store)).setup;
    expect(setup).not.toHaveProperty("greeting");
    expect(setup).not.toHaveProperty("greetingRecording");
    expect(store.get).not.toHaveBeenCalled();
  });
});

describe("recording a test call's opening", () => {
  const businessId = "00000000-0000-4000-8000-0000000000c1";
  const second = "00000000-0000-4000-8000-0000000000c2";
  // Redis without any recording yet.
  const emptyStore = () => ({ get: vi.fn(async (_key: string): Promise<string | null> => null), set: vi.fn(async (..._args: unknown[]) => "OK"), expire: vi.fn(async () => 0), exists: vi.fn(async () => 0), incr: vi.fn(async () => 1) });
  const business = {
    businessId, greeting: "Thanks for calling.", defaultLocale: "en", recordingNotice: false, contactChannels: {},
    receptionists: [
      { id: frontDesk, name: "Front desk", description: "", isDefault: true, status: "active", listed: true, order: 0, knowledgeScope: "all", greeting: "Thanks for calling.", voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "instant", transferPolicy: { mode: "never" }, snippetIds: [] },
      { id: second, name: "Second desk", description: "", isDefault: false, status: "active", listed: true, order: 1, knowledgeScope: "all", greeting: "Hi, this is the second desk.", voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "instant", transferPolicy: { mode: "never" }, snippetIds: [] },
    ],
  };
  const greetingRequest = (body: Record<string, unknown>) => attachRequest(body, "/internal/live/greeting");

  function setUp(options: { redis?: boolean } = {}) {
    const store = options.redis === false ? undefined : emptyStore();
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.recordGreeting.mockClear();
    mocks.businessSnapshot.mockReset().mockResolvedValue(business);
    // The receptionist's own view the opening is recorded from, or the default's.
    mocks.snapshot.mockReset().mockImplementation(async (_domain: unknown, input: { receptionistId?: string }) => snapshotForReceptionist(business as never, input.receptionistId));
    return { store, handler: createLiveCallHandler({ domain: { db: {} as never }, ...(store ? { greetingRecordings: store } : {}) }) };
  }
  afterEach(() => { mocks.snapshot.mockReset(); });

  it("starts recording the chosen receptionist's opening and answers at once", async () => {
    const { store, handler } = setUp();
    let finish: (value: { audio: string; tries: number }) => void = () => undefined;
    mocks.recordGreeting.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const reply = response();
    await expect(handler.handle(greetingRequest({ businessId, receptionistId: second }), reply)).resolves.toBe(true);
    expect(reply.writeHead).toHaveBeenCalledWith(202, expect.anything());
    expect(reply.end).toHaveBeenCalledWith(JSON.stringify({ recording: true }));
    await vi.waitFor(() => expect(mocks.recordGreeting).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ greeting: "Hi, this is the second desk.", snapshot: expect.objectContaining({ receptionist: expect.objectContaining({ id: second }) }) }), expect.anything()));
    expect(store!.set).toHaveBeenCalledWith("recording:Hi, this is the second desk.:recording", "1", "EX", 120, "NX");
    finish({ audio: "UklGRg==", tries: 1 });
    await vi.waitFor(() => expect(store!.set).toHaveBeenCalledWith("recording:Hi, this is the second desk.", "UklGRg==", "EX", 604_800));
    // Without a receptionist, the default one's.
    await handler.handle(greetingRequest({ businessId }), response());
    await vi.waitFor(() => expect(mocks.recordGreeting).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ greeting: "Thanks for calling." }), expect.anything()));
  });

  it("records nothing with LIVE_RECORDED_GREETING=false, without Redis, or for a business it can't load", async () => {
    const { handler } = setUp();
    vi.stubEnv("LIVE_RECORDED_GREETING", "false");
    const off = response();
    await handler.handle(greetingRequest({ businessId }), off);
    expect(off.end).toHaveBeenCalledWith(JSON.stringify({ recording: false }));
    vi.stubEnv("LIVE_RECORDED_GREETING", undefined);
    const withoutRedis = setUp({ redis: false }).handler;
    const noRedis = response();
    await withoutRedis.handle(greetingRequest({ businessId }), noRedis);
    expect(noRedis.end).toHaveBeenCalledWith(JSON.stringify({ recording: false }));
    const missing = response();
    mocks.snapshot.mockResolvedValueOnce(null);
    await handler.handle(greetingRequest({ businessId }), missing);
    expect(missing.end).toHaveBeenCalledWith(JSON.stringify({ recording: false }));
    expect(mocks.recordGreeting).not.toHaveBeenCalled();
  });

  it("refuses a request without a business, with a receptionist that isn't an ID, or without the service token", async () => {
    const { handler } = setUp();
    for (const body of [{}, { businessId: "biz_1" }, { businessId, receptionistId: "front desk" }, { businessId, receptionistId: 7 }]) {
      const reply = response();
      await handler.handle(greetingRequest(body), reply);
      expect(reply.writeHead).toHaveBeenCalledWith(400, expect.anything());
    }
    const unauthorized = response();
    await handler.handle(Object.assign(greetingRequest({ businessId }), { headers: { "x-internal-service-token": "wrong" } }), unauthorized);
    expect(unauthorized.writeHead).toHaveBeenCalledWith(401, expect.anything());
    expect(mocks.businessSnapshot).not.toHaveBeenCalled();
  });

  // The drain waits for calls, not recordings, so the dashboard opens its call without waiting.
  it("records nothing while the worker shuts down", async () => {
    const { handler } = setUp();
    await handler.drain(0);
    const reply = response();
    await handler.handle(greetingRequest({ businessId }), reply);
    expect(reply.writeHead).toHaveBeenCalledWith(503, { "content-type": "application/json", connection: "close" });
    expect(mocks.businessSnapshot).not.toHaveBeenCalled();
    expect(mocks.recordGreeting).not.toHaveBeenCalled();
  });
});

describe("worker shutdown drain", () => {
  const summary = (sessionId: string) => ({ sessionId, durationMs: 1_000, delegations: [], usageConfirmed: true, billedSeconds: 1, lateAttach: false, outputAudio: { deltas: 0, coveredMs: 0, payloadBytes: 0 }, inputAudio: { chunks: 0, coveredMs: 0, loudMs: 0, payloadBytes: 0 } });

  async function startCall(sessionId: string) {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId, businessId: "biz_1", callId: `call_${sessionId}`, channel: "voice" }), response());
    return { handler, controller: mocks.controllers_.at(-1)! };
  }

  it("answers new attaches with 503 while draining, so the admin retries them elsewhere", async () => {
    const { handler, controller } = await startCall("live_drain_busy");
    const drain = handler.drain(60_000);
    const reply = response();
    await handler.handle(attachRequest({ sessionId: "live_drain_new", businessId: "biz_1", callId: "call_new", channel: "voice" }), reply);
    // So the admin's retry doesn't reuse a kept-alive connection to this instance.
    expect(reply.writeHead).toHaveBeenCalledWith(503, { "content-type": "application/json", connection: "close" });
    expect(handler.activeCalls()).toBe(1);
    (controller.options.onClose as (summary: unknown) => void)(summary("live_drain_busy"));
    await drain;
  });

  it("refuses an attach still reading its body when a drain starts", async () => {
    const { handler, controller } = await startCall("live_drain_reading");
    const before = mocks.controllers;
    const reply = response();
    const attached = handler.handle(attachRequest({ sessionId: "live_drain_late_body", businessId: "biz_1", callId: "call_late_body", channel: "voice" }), reply);
    const drain = handler.drain(60_000);
    await attached;
    expect(reply.writeHead).toHaveBeenCalledWith(503, expect.anything());
    expect(mocks.controllers - before).toBe(0);
    (controller.options.onClose as (summary: unknown) => void)(summary("live_drain_reading"));
    await drain;
  });

  it("lets a call end on its own without hanging it up", async () => {
    const { handler, controller } = await startCall("live_drain_own");
    let drained = false;
    const drain = handler.drain(60_000).then(() => { drained = true; });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(drained).toBe(false);
    (controller.options.onClose as (summary: unknown) => void)(summary("live_drain_own"));
    await drain;
    expect(controller.wrapUp).not.toHaveBeenCalled();
    expect(controller.endSession).not.toHaveBeenCalled();
  });

  it("asks a call still running at the timeout to say goodbye, and resolves only once its record is finalized", async () => {
    const { handler, controller } = await startCall("live_drain_late");
    let finalize!: () => void;
    mocks.finishLiveCall.mockImplementationOnce(() => new Promise((resolve) => { finalize = () => resolve(false); }));
    // The goodbye plays, the call hangs up and OpenAI confirms the close.
    controller.wrapUp.mockImplementation(async () => { (controller.options.onClose as (summary: unknown) => void)(summary("live_drain_late")); });
    let drained = false;
    const drain = handler.drain(20).then(() => { drained = true; });
    await vi.waitFor(() => expect(controller.wrapUp).toHaveBeenCalledWith("service_restart"));
    // The call record says why it ended, instead of OpenAI's close reason.
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ callId: "call_live_drain_late", end: "service_restart" })));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(drained).toBe(false);
    finalize();
    await drain;
    expect(drained).toBe(true);
  });

  it("wraps up a call that becomes active after the timeout, from an attach still taking its lock", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    const slowLock = { ...sharedLock(), set: vi.fn(() => new Promise<string | null>((resolve) => setTimeout(() => resolve("OK"), 100))) };
    const handler = createLiveCallHandler({ domain: { db: {} as never }, attachLock: slowLock });
    const before = mocks.controllers;
    const attached = handler.handle(attachRequest({ sessionId: "live_drain_starting", businessId: "biz_1", callId: "call_starting", channel: "voice" }), response());
    // The attach has read its body and is waiting for the lock.
    await new Promise((resolve) => setTimeout(resolve, 10));
    let drained = false;
    const drain = handler.drain(20).then(() => { drained = true; });
    await vi.waitFor(() => expect(mocks.controllers - before).toBe(1));
    const controller = mocks.controllers_.at(-1)!;
    await vi.waitFor(() => expect(controller.wrapUp).toHaveBeenCalledWith("service_restart"));
    expect(drained).toBe(false);
    (controller.options.onClose as (summary: unknown) => void)(summary("live_drain_starting"));
    await Promise.all([attached, drain]);
    expect(handler.activeCalls()).toBe(0);
  });

  it("leaves a call to the next deployment when a drain starts while its recovery waits for the lock", async () => {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    const lock = sharedLock();
    const slowLock = { ...lock, set: vi.fn((key: string, value: string) => new Promise<string | null>((resolve) => setTimeout(() => resolve(lock.set(key, value)), 100))) };
    const handler = createLiveCallHandler({ domain: { db: {} as never }, attachLock: slowLock });
    const before = mocks.controllers;
    const now = Date.now();
    const recovered = handler.recover({ businessId: "biz_1", callId: "call_drain_recover", sessionId: "live_drain_recover", channel: "voice", intakeOnly: false, startedAt: new Date(now - 120_000), reservedSeconds: 600, slicedReservation: true, lastActivityAt: new Date(now - 60_000), lastSequence: 0, receptionistId: frontDesk });
    await handler.drain(0);
    await expect(recovered).resolves.toBe("skipped");
    expect(mocks.controllers - before).toBe(0);
    expect(lock.keys.has("live-attach:live_drain_recover")).toBe(false);
  });
});

describe("recovering a call whose worker died", () => {
  const now = Date.now();
  // Started two minutes ago with ten minutes reserved, answered by the default receptionist; its last turn was saved a minute ago.
  const orphan = (sessionId: string, overrides: Record<string, unknown> = {}) => ({
    businessId: "biz_1", callId: `call_${sessionId}`, sessionId, channel: "voice" as const, conversationId: "conv_1", callerPhone: "+14165550100", intakeOnly: false,
    startedAt: new Date(now - 120_000), reservedSeconds: 600, slicedReservation: true, lastActivityAt: new Date(now - 60_000), lastSequence: 7, receptionistId: frontDesk,
    ...overrides,
  });

  function recoveringWorker(lock = sharedLock()) {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    return createLiveCallHandler({ domain: { db: {} as never }, attachLock: lock });
  }

  it("re-attaches an orphaned call with no lock for the rest of its reserved minutes", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const lock = sharedLock();
    const before = mocks.controllers;
    await expect(recoveringWorker(lock).recover(orphan("live_orphan"))).resolves.toBe("attached");
    expect(mocks.controllers - before).toBe(1);
    expect(lock.set).toHaveBeenCalledWith("live-attach:live_orphan", expect.stringMatching(/^worker:/), "PX", 30_000, "NX");
    const controller = mocks.controllers_.at(-1)!;
    expect(controller.options).toMatchObject({ sessionId: "live_orphan", phone: true, firstEventTimeoutMs: 5_000 });
    // Ten minutes reserved, two used when the fixture was made.
    expect(controller.options.maxDurationMs as number).toBeGreaterThan(480_000 - (Date.now() - now) - 1_000);
    expect(controller.options.maxDurationMs as number).toBeLessThanOrEqual(480_000);
    // The call is under way, so no greeting fallback.
    await expect(controller.options.setup as Promise<{ greeting?: string }>).resolves.not.toHaveProperty("greeting");
    expect(mocks.createReceptionistAgent).toHaveBeenLastCalledWith(expect.objectContaining({ context: expect.objectContaining({ callId: "call_live_orphan", conversationId: "conv_1", callerPhone: "+14165550100", channel: "voice" }) }));
    // New turns follow the seven its first worker saved.
    (controller.options.onTurn as (turn: unknown) => void)({ sequence: 1, speaker: "caller", text: "Hello? Are you still there?" });
    await vi.waitFor(() => expect(mocks.saveLiveCallTurn).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ callId: "call_live_orphan", sequence: 8 })));
    // The sequence came with the orphan, so nothing more was read.
    expect(mocks.lastLiveCallSequence).not.toHaveBeenCalled();

    (controller.options.onFirstEvent as () => void)();
    const recovered = JSON.parse(String(info.mock.calls.find((call) => String(call[0]).includes("live.recovered"))![0]));
    expect(recovered).toMatchObject({ level: "info", message: "live.recovered", sessionId: "live_orphan", callId: "call_live_orphan", channel: "voice", note: "Delegations during the gap went unanswered." });
    expect(recovered.gapMs).toBeGreaterThanOrEqual(60_000);

    // OpenAI's usage covers the whole session; our own measurement runs from the call's original start.
    mocks.finishLiveCall.mockClear();
    (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_orphan", durationMs: 30_000, delegations: [], usageConfirmed: true, billedSeconds: 150, closeReason: "remote_hangup" });
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalledOnce());
    const finished = mocks.finishLiveCall.mock.calls[0]![1] as { seconds: number; measuredSeconds: number; end: string; recording: unknown };
    expect(finished).toMatchObject({ callId: "call_live_orphan", seconds: 150, end: "caller_hung_up", recording: { sessionId: "live_orphan", durationMs: expect.any(Number) } });
    expect(finished.measuredSeconds).toBeGreaterThanOrEqual(120);
    info.mockRestore();
  });

  it("measures a recovered call from its original start when OpenAI never confirms the usage", async () => {
    const handler = recoveringWorker();
    await handler.recover(orphan("live_orphan_unconfirmed"));
    const controller = mocks.controllers_.at(-1)!;
    (controller.options.onFirstEvent as () => void)();
    mocks.finishLiveCall.mockClear();
    (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_orphan_unconfirmed", durationMs: 10_000, delegations: [], usageConfirmed: false, billedSeconds: 30, closeReason: "sideband_closed" });
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalledOnce());
    expect((mocks.finishLiveCall.mock.calls[0]![1] as { seconds: number }).seconds).toBeGreaterThanOrEqual(120);
  });

  it("leaves a call that saved a turn in the last 45 seconds to its worker, even without a lock", async () => {
    const lock = sharedLock();
    await expect(recoveringWorker(lock).recover(orphan("live_busy", { lastActivityAt: new Date(Date.now() - 10_000) }))).resolves.toBe("owned");
    expect(lock.set).not.toHaveBeenCalled();
  });

  it("leaves a call whose sideband can't connect for the next run, without hanging up or finishing it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const lock = sharedLock();
    const handler = recoveringWorker(lock);
    await handler.recover(orphan("live_unreachable"));
    const controller = mocks.controllers_.at(-1)!;
    mocks.finishLiveCall.mockClear();
    mocks.hangup.mockClear();
    (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_unreachable", durationMs: 2_000, delegations: [], usageConfirmed: false, closeReason: "sideband_closed" });
    await vi.waitFor(() => expect(lock.keys.has("live-attach:live_unreachable")).toBe(false));
    expect(mocks.hangup).not.toHaveBeenCalled();
    expect(mocks.finishLiveCall).not.toHaveBeenCalled();
    expect(logLines(warn)).toContainEqual(expect.objectContaining({ level: "warn", message: "live.recovery_deferred", sessionId: "live_unreachable", callId: "call_live_unreachable", businessId: "biz_1" }));
    // The next run takes it again.
    await expect(handler.recover(orphan("live_unreachable"))).resolves.toBe("attached");
    warn.mockRestore();
  });

  it("finishes a silent re-attach only once its hangup goes through", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const lock = sharedLock();
    await recoveringWorker(lock).recover(orphan("live_hangup_failed"));
    const controller = mocks.controllers_.at(-1)!;
    mocks.finishLiveCall.mockClear();
    mocks.hangup.mockClear();
    mocks.hangup.mockRejectedValueOnce(new Error("Request timed out."));
    (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_hangup_failed", durationMs: 5_000, delegations: [], usageConfirmed: false, closeReason: "no_session_events" });
    await vi.waitFor(() => expect(lock.keys.has("live-attach:live_hangup_failed")).toBe(false));
    expect(mocks.hangup).toHaveBeenCalledWith("live_hangup_failed", { timeout: 5_000 });
    expect(mocks.finishLiveCall).not.toHaveBeenCalled();
    vi.mocked(console.warn).mockRestore();
    vi.mocked(console.error).mockRestore();
  });

  it("lets a call go when another worker took its lock, without hanging up or finishing it", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      vi.stubEnv("REDIS_URL", "redis://localhost:6379");
      vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
      const lock = sharedLock();
      const handler = recoveringWorker(lock);
      await handler.handle(attachRequest({ sessionId: "live_taken", businessId: "biz_1", callId: "call_taken", channel: "voice" }), response());
      const controller = mocks.controllers_.at(-1)!;
      // Redis lost this worker for longer than the lock lasts, and a recovery took the call.
      lock.keys.set("live-attach:live_taken", "worker:recovering");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(controller.detach).toHaveBeenCalledOnce();
      // Logged in the call's context, though the lock renewal runs outside it.
      expect(logLines(warn)).toContainEqual(expect.objectContaining({ level: "warn", message: "live.detached", sessionId: "live_taken", callId: "call_taken", businessId: "biz_1" }));
      // The controller closes its sideband and reports the detach.
      mocks.finishLiveCall.mockClear();
      (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_taken", durationMs: 50_000, delegations: [], usageConfirmed: false, closeReason: "detached" });
      await vi.advanceTimersByTimeAsync(0);
      expect(handler.activeCalls()).toBe(0);
      expect(mocks.finishLiveCall).not.toHaveBeenCalled();
      expect(lock.keys.get("live-attach:live_taken")).toBe("worker:recovering");
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("leaves a call alone while its owner renews the lock", async () => {
    const lock = sharedLock();
    await lock.set("live-attach:live_owned", "worker:alive");
    const before = mocks.controllers;
    mocks.finishLiveCall.mockClear();
    mocks.hangup.mockClear();
    await expect(recoveringWorker(lock).recover(orphan("live_owned"))).resolves.toBe("owned");
    expect(mocks.controllers - before).toBe(0);
    expect(mocks.finishLiveCall).not.toHaveBeenCalled();
    expect(mocks.hangup).not.toHaveBeenCalled();
  });

  // The chat window still sends what its caller types to a call another copy took over.
  it("lets a recovered browser call take what its caller types, but not a phone call or a prospect demo", async () => {
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    const handler = recoveringWorker();
    const typed = async (sessionId: string) => {
      const reply = response();
      await handler.handle(attachRequest({ sessionId, text: "jane@example.com" }, "/internal/live/text"), reply);
      return (reply.writeHead as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const [sessionId, overrides, answer] of [["live_recovered_chat", { channel: "web_voice", slicedReservation: false, callerPhone: undefined }, 202], ["live_recovered_phone", {}, 403], ["live_recovered_demo", { channel: "web_voice", slicedReservation: false, callerPhone: undefined, intakeOnly: true }, 403]] as const) {
      await expect(handler.recover(orphan(sessionId, overrides))).resolves.toBe("attached");
      expect(await typed(sessionId)).toBe(answer);
      expect(mocks.controllers_.at(-1)!.callerTyped).toHaveBeenCalledTimes(answer === 202 ? 1 : 0);
    }
    warn.mockRestore();
  });

  it("re-attaches an orphan as the receptionist that answered it", async () => {
    const kitsilano = "00000000-0000-4000-8000-0000000000a2";
    await expect(recoveringWorker().recover(orphan("live_orphan_kits", { receptionistId: kitsilano }))).resolves.toBe("attached");
    expect(mocks.snapshot).toHaveBeenLastCalledWith(expect.anything(), { businessId: "biz_1", receptionistId: kitsilano });
    await expect(recoveringWorker().recover(orphan("live_orphan_default"))).resolves.toBe("attached");
    expect(mocks.snapshot).toHaveBeenLastCalledWith(expect.anything(), { businessId: "biz_1", receptionistId: frontDesk });
  });

  it("finishes an orphan whose session is gone with its best known length", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    await recoveringWorker().recover(orphan("live_gone"));
    const controller = mocks.controllers_.at(-1)!;
    mocks.finishLiveCall.mockClear();
    mocks.hangup.mockClear();
    mocks.finishLiveCall.mockResolvedValueOnce(true);
    // The controller hung up after hearing nothing (see sideband.test.ts in agent-core).
    (controller.options.onClose as (summary: unknown) => void)({ sessionId: "live_gone", durationMs: 5_000, delegations: [], usageConfirmed: false, closeReason: "no_session_events" });
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalledOnce());
    // The worker hung up first, and only finishes because that went through.
    expect(mocks.hangup).toHaveBeenCalledWith("live_gone", { timeout: 5_000 });
    // From the start to the last saved turn, 60 seconds.
    expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), {
      businessId: "biz_1", callId: "call_live_gone", seconds: 60, measuredSeconds: 60, end: "connection_lost", endedAt: new Date(now - 60_000), channel: "voice",
      recording: { sessionId: "live_gone", durationMs: 60_000 },
    });
    await vi.waitFor(() => expect(logLines(info)).toContainEqual({ level: "info", message: "live.orphan_finished", sessionId: "live_gone", callId: "call_live_gone", businessId: "biz_1", channel: "voice", reason: "session_gone", measuredSeconds: 60, completed: true }));
    info.mockRestore();
  });

  it("hangs up an orphan past its reserved length and bills no more than it reserved", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const lock = sharedLock();
    const before = mocks.controllers;
    mocks.finishLiveCall.mockClear();
    mocks.hangup.mockClear();
    // Ten minutes reserved, started almost twelve minutes ago, a turn saved eleven minutes in.
    const late = orphan("live_late", { startedAt: new Date(now - 700_000), lastActivityAt: new Date(now - 60_000) });
    // The plan has no minutes left for another slice.
    mocks.extendLiveCallReservation.mockClear();
    mocks.extendLiveCallReservation.mockResolvedValueOnce(0);
    await expect(recoveringWorker(lock).recover(late)).resolves.toBe("finished");
    expect(mocks.extendLiveCallReservation).toHaveBeenCalledWith(expect.anything(), { businessId: "biz_1", callId: "call_live_late" });
    expect(mocks.controllers - before).toBe(0);
    // A hanging OpenAI can't hold up the job.
    expect(mocks.hangup).toHaveBeenCalledWith("live_late", { timeout: 5_000 });
    expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ callId: "call_live_late", seconds: 600, measuredSeconds: 600, end: "connection_lost" }));
    expect(lock.keys.has("live-attach:live_late")).toBe(false);
    expect(info).toHaveBeenCalledWith(expect.stringContaining("\"reason\":\"past_reservation\""));
    info.mockRestore();
  });

  it("closes a browser orphan past its reserved length over a new sideband", async () => {
    mocks.closeLiveSession.mockClear();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    await expect(recoveringWorker().recover(orphan("live_late_web", { channel: "web_voice", slicedReservation: false, startedAt: new Date(now - 700_000) }))).resolves.toBe("finished");
    expect(mocks.closeLiveSession).toHaveBeenCalledWith(expect.anything(), "live_late_web", 5_000);
    vi.mocked(console.info).mockRestore();
  });

  it("re-attaches an orphan that ran past its reservation when one more slice covers the gap", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const before = mocks.controllers;
    mocks.extendLiveCallReservation.mockClear();
    mocks.extendLiveCallReservation.mockResolvedValueOnce(300);
    // Ten minutes reserved, almost twelve gone: the slice leaves about three.
    await expect(recoveringWorker().recover(orphan("live_late_topped_up", { startedAt: new Date(now - 700_000) }))).resolves.toBe("attached");
    expect(mocks.extendLiveCallReservation).toHaveBeenCalledOnce();
    expect(mocks.controllers - before).toBe(1);
    const controller = mocks.controllers_.at(-1)!;
    expect(controller.options.maxDurationMs as number).toBeGreaterThan(200_000 - (Date.now() - now) - 1_000);
    expect(controller.options.maxDurationMs as number).toBeLessThanOrEqual(200_000);
    vi.mocked(console.info).mockRestore();
  });

  it("tops up a recovered phone call's reservation, but not on an unlimited plan or for a browser call", async () => {
    mocks.extendLiveCallReservation.mockClear();
    const handler = recoveringWorker();
    const topUps: unknown[] = [];
    for (const [sessionId, overrides] of [["live_recovered_reserved", {}], ["live_recovered_unlimited", { slicedReservation: false }], ["live_recovered_web", { channel: "web_voice", slicedReservation: false }]] as const) {
      await expect(handler.recover(orphan(sessionId, overrides))).resolves.toBe("attached");
      topUps.push(mocks.controllers_.at(-1)!.options.topUp);
    }
    expect(topUps.map((topUp) => typeof topUp)).toEqual(["function", "undefined", "undefined"]);
    // None of them was past its reservation, so recovery itself asked for nothing.
    expect(mocks.extendLiveCallReservation).not.toHaveBeenCalled();
    await expect((topUps[0] as () => Promise<number>)()).resolves.toBe(300_000);
    expect(mocks.extendLiveCallReservation).toHaveBeenCalledWith(expect.anything(), { businessId: "biz_1", callId: "call_live_recovered_reserved" });
  });

  it("attaches once when two workers recover the same call at once", async () => {
    const lock = sharedLock();
    const before = mocks.controllers;
    const [first, second] = [recoveringWorker(lock), recoveringWorker(lock)];
    const outcomes = await Promise.all([first.recover(orphan("live_race")), second.recover(orphan("live_race"))]);
    expect(outcomes.sort()).toEqual(["attached", "owned"]);
    expect(mocks.controllers - before).toBe(1);
    expect(first.activeCalls() + second.activeCalls()).toBe(1);
  });

  it("never recovers without Redis to lock with", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stalled = { set: vi.fn(() => new Promise<string | null>(() => undefined)), eval: vi.fn(async () => 1), del: vi.fn(async () => 1) };
    const before = mocks.controllers;
    await expect(recoveringWorker(stalled as never).recover(orphan("live_no_redis"))).resolves.toBe("skipped");
    expect(mocks.controllers - before).toBe(0);
  });

  it("takes back an attach lock that expired, so the recovery job doesn't read the call as orphaned", async () => {
    vi.useFakeTimers();
    try {
      vi.stubEnv("REDIS_URL", "redis://localhost:6379");
      vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
      const lock = sharedLock();
      const handler = recoveringWorker(lock);
      await handler.handle(attachRequest({ sessionId: "live_renew", businessId: "biz_1", callId: "call_renew", channel: "voice" }), response());
      const owner = lock.keys.get("live-attach:live_renew");
      // Redis lost the key, say after a restart.
      await lock.del("live-attach:live_renew");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(lock.eval).toHaveBeenCalledWith(RENEW_ATTACH_LOCK, 1, "live-attach:live_renew", owner, 30_000);
      expect(lock.keys.get("live-attach:live_renew")).toBe(owner);
      expect(mocks.controllers_.at(-1)!.detach).not.toHaveBeenCalled();
      await expect(handler.recover(orphan("live_renew"))).resolves.toBe("owned");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("liveDrainTimeoutMs", () => {
  it("leaves room before Railway's SIGKILL for the goodbye and finalization", () => {
    expect(liveDrainTimeoutMs({ RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "1860" })).toBe(1_815_000);
    expect(liveDrainTimeoutMs({ RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "20" })).toBe(0);
  });

  it("wraps calls up at once when the platform gives no time, unless LIVE_DRAIN_TIMEOUT_MS says otherwise", () => {
    expect(liveDrainTimeoutMs({})).toBe(0);
    expect(liveDrainTimeoutMs({ RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "", LIVE_DRAIN_TIMEOUT_MS: "" })).toBe(0);
    expect(liveDrainTimeoutMs({ RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "1860", LIVE_DRAIN_TIMEOUT_MS: "60000" })).toBe(60_000);
    expect(liveDrainTimeoutMs({ LIVE_DRAIN_TIMEOUT_MS: "0" })).toBe(0);
  });
});

describe("live call latency telemetry", () => {
  async function startCall(attach: Record<string, unknown> = {}) {
    vi.stubEnv("LIVE_PROTOTYPE_ENABLED", "true");
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "token");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
    mocks.snapshot.mockResolvedValue({ businessId: "biz_1", greeting: "Hi" });
    mocks.recordProductEvent.mockClear();
    const handler = createLiveCallHandler({ domain: { db: {} as never } });
    await handler.handle(attachRequest({ sessionId: "live_2", businessId: "biz_1", callId: "call_2", channel: "web_voice", conversationId: "conv_2", callerPhone: "+14165550100", ...attach }), response());
    return mocks.controllerOptions.at(-1)!;
  }

  const delegation = { delegationId: "del_1", offsetMs: 4_000, transcriptWaitMs: 12, queueMs: 0, superseded: false, agentMs: 1_800, totalMs: 1_812, tools: ["getBusinessHours", "getBusinessHours"], modelSteps: 1, directAnswer: true, stepMs: [1_800], toolMs: 40, answer: "We're open until 5.", failed: false };

  it("answers delegations on the delegation model and speaks direct tool answers", async () => {
    await startCall();
    expect(mocks.createAgentModel).toHaveBeenLastCalledWith({ AI_CHAT_REASONING_EFFORT: "low" });
    expect(mocks.createReceptionistAgent).toHaveBeenLastCalledWith(expect.objectContaining({ directToolAnswers: true }));
  });

  it("logs live.delegation with timings, tools, model steps and per-step times", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const options = await startCall();
    options.onDelegation!(delegation as never);
    expect(logLines(info)).toContainEqual({ level: "info", message: "live.delegation", sessionId: "live_2", callId: "call_2", businessId: "biz_1", delegationId: "del_1", agentMs: 1_800, totalMs: 1_812, queueMs: 0, tools: ["getBusinessHours", "getBusinessHours"], modelSteps: 1, directAnswer: true, stepMs: [1_800], toolMs: 40, failed: false, superseded: false });
    info.mockRestore();
  });

  it("saves each delegation's prompt, steps and result as an AI debug trace, not in the logs", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const options = await startCall();
    await vi.waitFor(() => expect(mocks.createReceptionistAgent).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const steps = [{ toolCalls: [{ toolName: "searchKnowledge", input: { query: "council" } }], toolResults: [{ toolName: "searchKnowledge", output: { outcome: "found" } }] }];
    options.onDelegationTrace!({ delegationId: "del_9", prompt: "Conversation so far: who is the president?", steps, sent: "Facts: President Richard Anderson.", directAnswer: true, failed: false, superseded: false, endedCall: false, agentMs: 900, usage: { inputTokens: 120, outputTokens: 0 } } as never);
    expect(mocks.recordAiTrace).toHaveBeenLastCalledWith({ db: {} }, expect.objectContaining({
      businessId: "biz_1", kind: "voice_delegation", channel: "web_voice", callId: "call_2", conversationId: "conv_2", delegationId: "del_9",
      instructions: "Receptionist instructions", snapshot: { businessId: "biz_1", greeting: "Hi" },
      input: "Conversation so far: who is the president?", steps, output: "Facts: President Richard Anderson.", directAnswer: true, failed: false,
      usage: { inputTokens: 120, outputTokens: 0 }, durationMs: 900,
    }));
    expect(JSON.stringify(info.mock.calls)).not.toContain("Richard Anderson");
    info.mockRestore();
  });

  it("records voice.delegation_completed with timings and tool names only", async () => {
    const options = await startCall();
    options.onDelegation!(delegation as never);

    expect(mocks.recordProductEvent).toHaveBeenCalledWith({ db: {} }, {
      name: "voice.delegation_completed",
      businessId: "biz_1",
      distinctId: "system:business:biz_1",
      actorType: "worker",
      properties: { callId: "call_2", channel: "web_voice", provider: "openai_live", liveModel: "gpt-live-1.1", conversationId: "conv_2", agentMs: 1_800, totalMs: 1_812, tools: ["getBusinessHours"], toolCount: 2, modelSteps: 1, directAnswer: true, toolMs: 40, modelMs: 1_760, failed: false },
    });
    expect(JSON.stringify(mocks.recordProductEvent.mock.calls)).not.toMatch(/open until|4165550100/);
  });

  it("records one voice.call_latency_recorded summary when the call closes", async () => {
    mocks.finishLiveCall.mockResolvedValueOnce(true);
    const options = await startCall();
    options.onClose!({
      sessionId: "live_2",
      durationMs: 60_000,
      delegations: [delegation, { ...delegation, delegationId: "del_2", totalMs: 3_000, failed: true }, { ...delegation, delegationId: "del_3", totalMs: 900 }],
      latency: { firstSpeechMs: 1_100, greetedFirst: true, answerGapsMs: [700, 400, 2_500, 900], speechSource: "transcript" },
    } as never);
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.recordProductEvent).toHaveBeenCalledWith({ db: {} }, expect.objectContaining({
      name: "voice.call_latency_recorded",
      businessId: "biz_1",
      properties: {
        callId: "call_2",
        channel: "web_voice",
        provider: "openai_live",
        liveModel: "gpt-live-1.1",
        conversationId: "conv_2",
        greetingMs: 1_100,
        firstSpeechMs: 1_100,
        greetedFirst: true,
        speechTimingSource: "transcript",
        answerCount: 4,
        answerP50Ms: 700,
        answerP90Ms: 2_500,
        answerMaxMs: 2_500,
        delegationCount: 3,
        delegationFailedCount: 1,
        delegationP50TotalMs: 1_812,
        delegationMaxTotalMs: 3_000,
        durationMs: 60_000,
      },
    }));
  });

  it("skips the latency summary when a late re-attach finds the call already finished", async () => {
    mocks.finishLiveCall.mockResolvedValueOnce(false);
    const options = await startCall();
    options.onClose!({ sessionId: "live_2", durationMs: 1_000, delegations: [] } as never);
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.recordProductEvent).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "voice.call_latency_recorded" }));
  });

  it("records the GPT-Live model the admin started the session on, LIVE_MODEL's without one", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    // OpenAI refused gpt-live-1.1, so the admin started the session on gpt-live-1.
    mocks.finishLiveCall.mockClear();
    mocks.finishLiveCall.mockResolvedValueOnce(true);
    const fellBack = await startCall({ model: "gpt-live-1" });
    fellBack.onDelegation!(delegation as never);
    fellBack.onClose!({ sessionId: "live_2", durationMs: 30_000, delegations: [delegation] } as never);
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ callId: "call_2", model: "gpt-live-1" })));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(logLines(info).find((line) => line.message === "live.closed")).toMatchObject({ sessionId: "live_2", model: "gpt-live-1" });
    expect(mocks.recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "voice.delegation_completed", properties: expect.objectContaining({ liveModel: "gpt-live-1" }) }));
    expect(mocks.recordProductEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "voice.call_latency_recorded", properties: expect.objectContaining({ liveModel: "gpt-live-1" }) }));

    info.mockClear();
    mocks.finishLiveCall.mockClear();
    const configured = await startCall({ sessionId: "live_3" });
    configured.onClose!({ sessionId: "live_3", durationMs: 30_000, delegations: [] } as never);
    await vi.waitFor(() => expect(mocks.finishLiveCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ callId: "call_2", model: "gpt-live-1.1" })));
    expect(logLines(info).find((line) => line.message === "live.closed")).toMatchObject({ sessionId: "live_3", model: "gpt-live-1.1" });
    info.mockRestore();
  });

  it("records the delegation's model usage and cost as a voice.delegation generation", async () => {
    const options = await startCall();
    mocks.recordAiGenerationEvent.mockClear();
    options.onDelegation!({ ...delegation, usage: { inputTokens: 1_400, outputTokens: 60 } } as never);
    expect(mocks.recordAiGenerationEvent).toHaveBeenCalledWith({ db: {} }, {
      provider: "openai",
      model: "gpt-6-luna",
      latencyMs: 1_800,
      inputTokens: 1_400,
      outputTokens: 60,
      totalCostUsd: 0.00021,
      businessId: "biz_1",
      operation: "voice.delegation",
      callId: "call_2",
      conversationId: "conv_2",
      financialEventKey: "voice_delegation:call_2:del_1",
    });
  });

  it("records a failed delegation as an errored generation with no cost", async () => {
    const options = await startCall();
    mocks.recordAiGenerationEvent.mockClear();
    options.onDelegation!({ ...delegation, failed: true } as never);
    expect(mocks.recordAiGenerationEvent).toHaveBeenCalledWith({ db: {} }, expect.objectContaining({ operation: "voice.delegation", isError: true, error: "generation_failed", model: "gpt-6-luna" }));
    expect(mocks.recordAiGenerationEvent.mock.calls[0]![1]).not.toHaveProperty("totalCostUsd");
  });

  it("checks a caller who spoke after the call was ended on the delegation model, and logs live.caller_done_check", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const options = await startCall();
    const setup = await (options.setup as unknown as Promise<{ callerDone: (conversation: string, abortSignal: AbortSignal) => Promise<boolean> }>);
    const signal = new AbortController().signal;
    await expect(setup.callerDone("Caller: Bye!", signal)).resolves.toBe(true);
    expect(mocks.callerIsDone).toHaveBeenCalledWith(mocks.createAgentModel.mock.results.at(-1)!.value, "Caller: Bye!", signal);
    expect(logLines(info)).toContainEqual({ level: "info", message: "live.caller_done_check", sessionId: "live_2", callId: "call_2", businessId: "biz_1", done: true, ms: expect.any(Number) });
    info.mockRestore();
  });

  it("logs each greeting step as live.greeting, with the caller audio received so far", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const options = await startCall();
    options.onGreeting!({ step: "sent", attempt: 2, trigger: "retry", sinceAttachMs: 9_200, inputAudioMs: 8_100 } as never);
    expect(logLines(info)).toContainEqual({ level: "info", message: "live.greeting", sessionId: "live_2", callId: "call_2", businessId: "biz_1", step: "sent", attempt: 2, trigger: "retry", sinceAttachMs: 9_200, inputAudioMs: 8_100 });
    info.mockRestore();
  });

  it("logs the reflected caller audio on live.closed", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const options = await startCall();
    options.onClose!({ sessionId: "live_2", durationMs: 12_000, delegations: [], usageConfirmed: true, lateAttach: false, outputAudio: { deltas: 55, coveredMs: 11_000, payloadBytes: 704_000 }, inputAudio: { chunks: 550, coveredMs: 11_000, loudMs: 1_400, payloadBytes: 704_000 } } as never);
    const closed = JSON.parse(String(info.mock.calls.find((call) => String(call[0]).includes("\"live.closed\""))![0]));
    expect(closed.inputAudio).toEqual({ chunks: 550, coveredMs: 11_000, loudMs: 1_400, payloadBytes: 704_000 });
    info.mockRestore();
  });

  it("logs the time limit warning and how the wrap-up went on live.closed", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const options = await startCall();
    const wrapUp = { reason: "duration_limit", pauseWaitMs: 2_600, commands: 2, spoken: true, hangup: "goodbye_played" };
    options.onClose!({ sessionId: "live_2", durationMs: 300_000, delegations: [], usageConfirmed: true, lateAttach: false, outputAudio: { deltas: 0, coveredMs: 0, payloadBytes: 0 }, inputAudio: { chunks: 0, coveredMs: 0, loudMs: 0, payloadBytes: 0 }, limitWarningMs: 210_400, wrapUp } as never);
    const closed = JSON.parse(String(info.mock.calls.find((call) => String(call[0]).includes("\"live.closed\""))![0]));
    expect(closed).toMatchObject({ limitWarningMs: 210_400, wrapUp });
    info.mockRestore();
  });

  it("never lets a telemetry failure reach the call", async () => {
    mocks.finishLiveCall.mockResolvedValueOnce(true);
    const options = await startCall();
    mocks.recordProductEvent.mockRejectedValueOnce(new Error("database unavailable"));
    mocks.recordProductEvent.mockImplementationOnce(() => { throw new Error("database unavailable"); });
    expect(() => options.onDelegation!(delegation as never)).not.toThrow();
    expect(() => options.onClose!({ sessionId: "live_2", durationMs: 1_000, delegations: [] } as never)).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});

describe("providerSeconds", () => {
  it("uses the seconds OpenAI confirmed in session.closed", () => {
    expect(providerSeconds({ billedSeconds: 42, durationMs: 41_000, usageConfirmed: true }, "web_voice")).toBe(42);
    expect(providerSeconds({ billedSeconds: 15, durationMs: 800, usageConfirmed: true }, "web_voice")).toBe(15);
  });

  it("takes the larger of the latest usage and our measurement when the close wasn't confirmed", () => {
    expect(providerSeconds({ billedSeconds: 30, durationMs: 34_000, usageConfirmed: false }, "voice")).toBe(34);
    expect(providerSeconds({ billedSeconds: 40, durationMs: 34_000, usageConfirmed: false }, "voice")).toBe(40);
  });

  it("assumes OpenAI's 15-second WebRTC minimum when no usage arrived", () => {
    expect(providerSeconds({ durationMs: 5_472, usageConfirmed: false }, "web_voice")).toBe(15);
    expect(providerSeconds({ durationMs: 90_000, usageConfirmed: false }, "web_voice")).toBe(90);
  });

  it("uses the measured length for a phone call without any usage", () => {
    expect(providerSeconds({ durationMs: 5_472, usageConfirmed: false }, "voice")).toBe(5.472);
  });
});

describe("parseAttachRequest", () => {
  it("keeps only the fields the worker trusts", () => {
    expect(parseAttachRequest(JSON.stringify({ sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "web_voice", intakeOnly: "yes", maxDurationMs: -1, resume: "yes" })))
      .toEqual({ sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "web_voice" });
  });

  it("keeps the receptionist answering only when it is an id", () => {
    const call = { sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "voice" };
    const kitsilano = "00000000-0000-4000-8000-0000000000a2";
    expect(parseAttachRequest(JSON.stringify({ ...call, receptionistId: kitsilano }))).toEqual({ ...call, receptionistId: kitsilano });
    expect(parseAttachRequest(JSON.stringify({ ...call, receptionistId: "kitsilano" }))).toEqual(call);
    expect(parseAttachRequest(JSON.stringify({ ...call, receptionistId: 7 }))).toEqual(call);
  });

  it("keeps the listing a call came for only when it is an id", () => {
    const call = { sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "voice" };
    const sold = "00000000-0000-4000-8000-0000000000dd";
    expect(parseAttachRequest(JSON.stringify({ ...call, cameFromReceptionistId: sold }))).toEqual({ ...call, cameFromReceptionistId: sold });
    expect(parseAttachRequest(JSON.stringify({ ...call, cameFromReceptionistId: "sold-listing" }))).toEqual(call);
    expect(parseAttachRequest(JSON.stringify({ ...call, cameFromReceptionistId: null }))).toEqual(call);
  });

  it("keeps a website call's links only for a call from the website chat that asked for them", () => {
    const call = { sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "web_voice" };
    expect(parseAttachRequest(JSON.stringify({ ...call, links: true }))).toEqual({ ...call, links: true });
    expect(parseAttachRequest(JSON.stringify({ ...call, links: "yes" }))).toEqual(call);
    expect(parseAttachRequest(JSON.stringify({ ...call, channel: "voice", links: true }))).toEqual({ ...call, channel: "voice" });
    expect(parseAttachRequest(JSON.stringify({ ...call, links: true, webLinks: true }))).toEqual({ ...call, links: true, webLinks: true });
    expect(parseAttachRequest(JSON.stringify({ ...call, webLinks: "yes" }))).toEqual(call);
    expect(parseAttachRequest(JSON.stringify({ ...call, channel: "voice", webLinks: true }))).toEqual({ ...call, channel: "voice" });
    // Only a browser call has the website chat's window to type in.
    expect(parseAttachRequest(JSON.stringify({ ...call, typing: true }))).toEqual({ ...call, typing: true });
    expect(parseAttachRequest(JSON.stringify({ ...call, typing: "yes" }))).toEqual(call);
    expect(parseAttachRequest(JSON.stringify({ ...call, channel: "voice", typing: true }))).toEqual({ ...call, channel: "voice" });
  });

  it("keeps the session's GPT-Live model only when it is one the worker knows", () => {
    const call = { sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "voice" };
    expect(parseAttachRequest(JSON.stringify({ ...call, model: "gpt-live-1" }))).toEqual({ ...call, model: "gpt-live-1" });
    expect(parseAttachRequest(JSON.stringify({ ...call, model: "gpt-live-1.1" }))).toEqual({ ...call, model: "gpt-live-1.1" });
    expect(parseAttachRequest(JSON.stringify({ ...call, model: "gpt-realtime-2.1" }))).toEqual(call);
    expect(parseAttachRequest(JSON.stringify({ ...call, model: 1.1 }))).toEqual(call);
  });

  it("keeps a website call's visitor and IP address digest only when they look like them", () => {
    const call = { sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "web_voice" };
    const ipHash = "a".repeat(64);
    expect(parseAttachRequest(JSON.stringify({ ...call, visitorId: "visitor_1", ipHash }))).toEqual({ ...call, visitorId: "visitor_1", ipHash });
    expect(parseAttachRequest(JSON.stringify({ ...call, visitorId: "", ipHash: "203.0.113.10" }))).toEqual(call);
    expect(parseAttachRequest(JSON.stringify({ ...call, visitorId: "v".repeat(129), ipHash: ipHash.toUpperCase() }))).toEqual(call);
    expect(parseAttachRequest(JSON.stringify({ ...call, visitorId: 7, ipHash: 7 }))).toEqual(call);
  });

  it("marks a retried delivery's attach as a resume", () => {
    expect(parseAttachRequest(JSON.stringify({ sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "voice", resume: true }))).toMatchObject({ resume: true });
  });

  it("keeps the greeting a browser call opened with, and whether its recording plays", () => {
    const call = { sessionId: "live_1", businessId: "biz_1", callId: "call_1", channel: "web_voice" };
    expect(parseAttachRequest(JSON.stringify({ ...call, recordedGreeting: { text: " Thanks for calling. ", play: true } }))).toMatchObject({ recordedGreeting: { text: "Thanks for calling.", play: true } });
    expect(parseAttachRequest(JSON.stringify({ ...call, recordedGreeting: { text: "Thanks for calling.", play: "yes" } }))).toMatchObject({ recordedGreeting: { text: "Thanks for calling.", play: false } });
    expect(parseAttachRequest(JSON.stringify({ ...call, recordedGreeting: { text: " " } }))).not.toHaveProperty("recordedGreeting");
    expect(parseAttachRequest(JSON.stringify({ ...call, recordedGreeting: "Thanks for calling." }))).not.toHaveProperty("recordedGreeting");
  });
});
