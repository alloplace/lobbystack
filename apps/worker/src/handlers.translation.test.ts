import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { ConversationTranslator } from "@lobbystack/agent-core";
import type { JobEnvelope } from "@lobbystack/contracts";
import { finalizeConversationSession, loadCallTranslationInput, loadConversationTranslationInput, recordAiGenerationEvent, saveCallTranslations, saveMessageTranslations, type PendingCallTranslations, type PendingConversationTranslations } from "@lobbystack/domain";

vi.mock("@lobbystack/domain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lobbystack/domain")>();
  return {
    ...actual,
    finalizeConversationSession: vi.fn(),
    loadCallSummaryInput: vi.fn(),
    loadCallTranslationInput: vi.fn(),
    loadConversationTranslationInput: vi.fn(),
    recordAiGenerationEvent: vi.fn(),
    saveCallTranslations: vi.fn(),
    saveMessageTranslations: vi.fn(),
  };
});

import { AFTER_CALL_TRANSLATION_MS } from "./conversationTranslations";
import { handleJob } from "./handlers";

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const domain = { db: undefined as never };
const usage = { provider: "openai", model: "gpt-6-luna", latencyMs: 700, inputTokens: 380, outputTokens: 60, totalTokens: 440 };

function job(type: "conversation.finalizeSession" | "conversation.translate", businessId: string, payload: Record<string, unknown>): JobEnvelope {
  return { jobId: randomUUID(), type, queue: "default", businessId, payload, trace: {}, idempotencyKey: randomUUID(), scheduled: false };
}

function translator(translate: ConversationTranslator["translate"]): ConversationTranslator {
  return { modelId: { provider: "openai", model: "gpt-6-luna" }, translate: vi.fn(translate) };
}

function pendingCall(overrides: Partial<PendingCallTranslations> = {}): PendingCallTranslations {
  return {
    callId: randomUUID(),
    conversationId: randomUUID(),
    targetLocale: "en",
    turns: [
      { id: "t1", speaker: "business", text: "Gracias por llamar, ¿en qué puedo ayudarle?", revision: 3 },
      { id: "t2", speaker: "customer", text: "Quisiera una cita para el viernes.", revision: 1 },
    ],
    context: [],
    ...overrides,
  };
}

/** The JSON lines the worker logged as warnings. */
function warnings(warn: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return warn.mock.calls.flatMap(([line]) => { try { return [JSON.parse(String(line)) as Record<string, unknown>]; } catch { return []; } });
}

describe("conversation.finalizeSession translations", () => {
  it("translates the call beside its summary and saves the translations with it, recording each request", async () => {
    const businessId = randomUUID();
    const pending = pendingCall();
    const callId = pending.callId;
    vi.mocked(loadCallTranslationInput).mockResolvedValue(pending);
    vi.mocked(finalizeConversationSession).mockResolvedValue({ sessionId: "session", finalized: true });
    vi.mocked(recordAiGenerationEvent).mockResolvedValue("event");
    const conversationTranslator = translator(async () => ({
      turns: [
        { id: "t1", language: "es", translation: "Thanks for calling, how can I help you?" },
        { id: "t2", language: "es", translation: "I'd like an appointment for Friday." },
      ],
      usage: [usage],
    }));

    await expect(handleJob(job("conversation.finalizeSession", businessId, { callId }), { domain, conversationTranslator })).resolves.toEqual({ status: "completed", entityId: "session" });

    expect(loadCallTranslationInput).toHaveBeenCalledWith(domain, { businessId, callId, unlessFinalized: true });
    expect(conversationTranslator.translate).toHaveBeenCalledWith({
      turns: [
        { id: "t1", speaker: "business", text: "Gracias por llamar, ¿en qué puedo ayudarle?" },
        { id: "t2", speaker: "customer", text: "Quisiera una cita para el viernes." },
      ],
      context: [],
      targetLocale: "en",
      timeoutMs: AFTER_CALL_TRANSLATION_MS,
      abortSignal: expect.any(AbortSignal),
    });
    expect(finalizeConversationSession).toHaveBeenCalledWith(domain, {
      businessId,
      callId,
      translations: {
        targetLocale: "en",
        turns: [
          { id: "t1", language: "es", translation: "Thanks for calling, how can I help you?", revision: 3 },
          { id: "t2", language: "es", translation: "I'd like an appointment for Friday.", revision: 1 },
        ],
      },
    });
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, { ...usage, businessId, operation: "conversation.translation", callId, conversationId: pending.conversationId });
  });

  it("saves what came back and leaves the rest to a follow-up job when a request fails, logging only why", async () => {
    const businessId = randomUUID();
    const pending = pendingCall();
    const callId = pending.callId;
    vi.mocked(loadCallTranslationInput).mockResolvedValue(pending);
    vi.mocked(finalizeConversationSession).mockResolvedValue({ sessionId: "session", finalized: true });
    vi.mocked(recordAiGenerationEvent).mockRejectedValue(new Error("analytics down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const conversationTranslator = translator(async () => ({ turns: [{ id: "t1", language: "es", translation: "Thanks for calling." }], usage: [usage], failure: "generation_timeout" }));

    await expect(handleJob(job("conversation.finalizeSession", businessId, { callId }), { domain, conversationTranslator })).resolves.toEqual({ status: "completed", entityId: "session" });

    expect(finalizeConversationSession).toHaveBeenCalledWith(domain, {
      businessId,
      callId,
      translations: { targetLocale: "en", turns: [{ id: "t1", language: "es", translation: "Thanks for calling.", revision: 3 }] },
      translateLater: true,
    });
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, expect.objectContaining({ operation: "conversation.translation", isError: true, error: "generation_timeout", provider: "openai", model: "gpt-6-luna", callId }));
    expect(warnings(warn)).toEqual([{ level: "warn", message: "conversation.translation_failed", businessId, callId, conversationId: pending.conversationId, error: "generation_timeout" }]);
  });

  it("still saves the call when its translation throws or can't be read, and leaves it to a follow-up job", async () => {
    const businessId = randomUUID();
    const callId = randomUUID();
    vi.mocked(finalizeConversationSession).mockResolvedValue({ sessionId: "session", finalized: true });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    vi.mocked(loadCallTranslationInput).mockResolvedValueOnce(pendingCall({ callId }));
    await handleJob(job("conversation.finalizeSession", businessId, { callId }), { domain, conversationTranslator: translator(async () => { throw new Error("provider echoed: Quisiera una cita"); }) });
    expect(finalizeConversationSession).toHaveBeenLastCalledWith(domain, { businessId, callId, translateLater: true });

    vi.mocked(loadCallTranslationInput).mockRejectedValueOnce(new Error("database down"));
    await handleJob(job("conversation.finalizeSession", businessId, { callId }), { domain, conversationTranslator: translator(async () => ({ turns: [], usage: [] })) });
    expect(finalizeConversationSession).toHaveBeenLastCalledWith(domain, { businessId, callId, translateLater: true });

    expect(warnings(warn).map((line) => line.error)).toEqual(["generation_failed", "load_failed"]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("Quisiera");
  });

  it("passes nothing about translation when there's nothing to translate", async () => {
    const businessId = randomUUID();
    const callId = randomUUID();
    vi.mocked(loadCallTranslationInput).mockResolvedValue(undefined);
    vi.mocked(finalizeConversationSession).mockResolvedValue({ sessionId: "session", finalized: true });
    const conversationTranslator = translator(async () => ({ turns: [], usage: [] }));

    await handleJob(job("conversation.finalizeSession", businessId, { callId }), { domain, conversationTranslator });

    expect(conversationTranslator.translate).not.toHaveBeenCalled();
    expect(finalizeConversationSession).toHaveBeenCalledWith(domain, { businessId, callId });
  });

  it("doesn't read anything to translate without a translator", async () => {
    vi.mocked(finalizeConversationSession).mockResolvedValue({ sessionId: "session", finalized: true });

    await handleJob(job("conversation.finalizeSession", randomUUID(), { callId: randomUUID() }), { domain });

    expect(loadCallTranslationInput).not.toHaveBeenCalled();
  });
});

describe("conversation.translate", () => {
  it("translates a call's waiting turns and saves them for the revision each was read at", async () => {
    const businessId = randomUUID();
    const pending = pendingCall({ context: [{ id: "t0", speaker: "business", text: "Hola.", revision: 1 }] });
    const callId = pending.callId;
    vi.mocked(loadCallTranslationInput).mockResolvedValue(pending);
    vi.mocked(saveCallTranslations).mockResolvedValue(2);
    const conversationTranslator = translator(async () => ({
      turns: [
        { id: "t1", language: "es", translation: "Thanks for calling." },
        { id: "t2", language: "es", translation: "I'd like an appointment for Friday." },
        // One the job didn't ask about is never saved.
        { id: "t9", language: "es", translation: "Something else." },
      ],
      usage: [usage],
    }));

    await expect(handleJob(job("conversation.translate", businessId, { callId }), { domain, conversationTranslator })).resolves.toEqual({ status: "completed", entityId: callId });

    expect(loadCallTranslationInput).toHaveBeenCalledWith(domain, { businessId, callId });
    expect(conversationTranslator.translate).toHaveBeenCalledWith(expect.objectContaining({ context: [{ id: "t0", speaker: "business", text: "Hola." }], timeoutMs: 60_000 }));
    expect(saveCallTranslations).toHaveBeenCalledWith(domain, {
      businessId,
      callId,
      targetLocale: "en",
      turns: [
        { id: "t1", language: "es", translation: "Thanks for calling.", revision: 3 },
        { id: "t2", language: "es", translation: "I'd like an appointment for Friday.", revision: 1 },
      ],
    });
  });

  it("saves what came back for a call, then fails without what was said, so the job tries again", async () => {
    const businessId = randomUUID();
    const pending = pendingCall();
    vi.mocked(loadCallTranslationInput).mockResolvedValue(pending);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const conversationTranslator = translator(async () => ({ turns: [{ id: "t2", language: "es", translation: "I'd like an appointment for Friday." }], usage: [usage], failure: "generation_failed" }));

    const run = handleJob(job("conversation.translate", businessId, { callId: pending.callId }), { domain, conversationTranslator });

    await expect(run).rejects.toThrow("The call's translation failed (generation_failed).");
    expect(saveCallTranslations).toHaveBeenCalledWith(domain, expect.objectContaining({ turns: [{ id: "t2", language: "es", translation: "I'd like an appointment for Friday.", revision: 1 }] }));
  });

  it("translates a conversation's waiting messages, and leaves a failure to its next message", async () => {
    const businessId = randomUUID();
    const conversationId = randomUUID();
    const pending: PendingConversationTranslations = {
      conversationId,
      targetLocale: "en",
      turns: [{ id: "m2", speaker: "customer", text: "¿Abren el sábado?" }, { id: "m3", speaker: "business", text: "Sí, de 9 a 1." }],
      context: [{ id: "m1", speaker: "customer", text: "Hola" }],
    };
    vi.mocked(loadConversationTranslationInput).mockResolvedValue(pending);
    vi.mocked(saveMessageTranslations).mockResolvedValue(1);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const conversationTranslator = translator(async () => ({ turns: [{ id: "m2", language: "es", translation: "Are you open on Saturday?" }], usage: [usage], failure: "generation_failed" }));

    await expect(handleJob(job("conversation.translate", businessId, { conversationId }), { domain, conversationTranslator })).resolves.toEqual({ status: "completed", entityId: conversationId });

    expect(loadConversationTranslationInput).toHaveBeenCalledWith(domain, { businessId, conversationId });
    expect(saveMessageTranslations).toHaveBeenCalledWith(domain, { businessId, conversationId, targetLocale: "en", turns: [{ id: "m2", language: "es", translation: "Are you open on Saturday?" }] });
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, { ...usage, businessId, operation: "conversation.translation", conversationId });
    expect(warnings(warn)).toEqual([{ level: "warn", message: "conversation.translation_failed", businessId, conversationId, error: "generation_failed" }]);
  });

  it("skips without a translator, with nothing waiting, or without a call or conversation to translate", async () => {
    const businessId = randomUUID();
    const callId = randomUUID();
    const conversationTranslator = translator(async () => ({ turns: [], usage: [] }));

    await expect(handleJob(job("conversation.translate", businessId, { callId }), { domain })).resolves.toEqual({ status: "skipped", entityId: callId });
    vi.mocked(loadCallTranslationInput).mockResolvedValue(undefined);
    await expect(handleJob(job("conversation.translate", businessId, { callId }), { domain, conversationTranslator })).resolves.toEqual({ status: "skipped", entityId: callId });
    vi.mocked(loadConversationTranslationInput).mockResolvedValue(undefined);
    await expect(handleJob(job("conversation.translate", businessId, { conversationId: callId }), { domain, conversationTranslator })).resolves.toEqual({ status: "skipped", entityId: callId });
    await expect(handleJob(job("conversation.translate", businessId, { callId: "call-1" }), { domain, conversationTranslator })).resolves.toEqual({ status: "skipped" });

    expect(conversationTranslator.translate).not.toHaveBeenCalled();
    expect(saveCallTranslations).not.toHaveBeenCalled();
    expect(saveMessageTranslations).not.toHaveBeenCalled();
  });
});
