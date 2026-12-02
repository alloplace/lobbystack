import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { SurveyAnswerReader, SurveyReading } from "@lobbystack/agent-core";
import type { JobEnvelope } from "@lobbystack/contracts";
import { loadSurveyFillInput, recordAiGenerationEvent, saveCallSurveyFill, settleChatSurveyResponse, type CallSurveyFillInput } from "@lobbystack/domain";
import { emptySurveyDefinition, type SurveyDefinition, type SurveyFillProposal, type SurveyFillTurn } from "@lobbystack/shared";

vi.mock("@lobbystack/domain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lobbystack/domain")>();
  return {
    ...actual,
    loadSurveyFillInput: vi.fn(),
    recordAiGenerationEvent: vi.fn(),
    saveCallSurveyFill: vi.fn(),
    settleChatSurveyResponse: vi.fn(),
  };
});

import { handleJob } from "./handlers";

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const domain = { db: undefined as never };
const usage = { provider: "openai", model: "gpt-6-luna", latencyMs: 2_400, inputTokens: 1_250, outputTokens: 210, totalTokens: 1_460 };

/** A café's visit survey: a score, an open question, a follow-up after a low score, and a consent question. */
const definition: SurveyDefinition = {
  ...emptySurveyDefinition(),
  purpose: "How your visit went, so we can do better",
  opening: "Thanks for taking our short visit survey.",
  closing: "That's everything. Thank you for your time.",
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true },
    { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
    {
      key: "wrong",
      label: "What went wrong",
      ask: "What let you down the most?",
      type: "single_choice",
      required: false,
      keypad: true,
      onlyIf: { question: "recommend", operator: "at_most", value: 6 },
      choices: [
        { key: "price", label: "The price", synonyms: [] },
        { key: "wait", label: "The wait", synonyms: [] },
        { key: "other", label: "Something else", synonyms: [] },
      ],
    },
    { key: "call_back", label: "Call back", ask: "May the manager call you back about your visit?", type: "yes_no", required: false },
  ],
};

const said = (text: string): SurveyFillTurn => ({ respondent: true, text });
const asked = (text: string): SurveyFillTurn => ({ respondent: false, text });
/** An unhappy caller, who pressed the score and said the rest. */
const turns = [
  asked("Thanks for taking our short visit survey. Shall we start?"),
  said("Okay, sure."),
  asked("From 0 to 10, how likely are you to recommend us to a friend?"),
  said(" [pressed 4]"),
  asked("Four, thank you. What is the main reason for your score?"),
  said("Honestly, we waited forty minutes for two coffees."),
  asked("What let you down the most: the price, the wait, or something else?"),
  said("The wait, like I said."),
  asked("May the manager call you back about your visit?"),
  said("No, that's all right."),
];
/** What a careful model makes of that call. */
const proposals: SurveyFillProposal[] = [
  { key: "recommend", status: "answered", value: "4", quote: "[pressed 4]" },
  { key: "why", status: "answered", quote: "we waited forty minutes for two coffees" },
  { key: "wrong", status: "answered", value: "The wait", quote: "The wait, like I said." },
  { key: "call_back", status: "answered", value: "no", quote: "No, that's all right." },
];

function job(businessId: string, payload: Record<string, unknown>): JobEnvelope {
  return { jobId: randomUUID(), type: "survey.fill", queue: "default", businessId, payload, trace: {}, idempotencyKey: randomUUID(), scheduled: false };
}

function finishedCall(overrides: Partial<CallSurveyFillInput> = {}): CallSurveyFillInput {
  return { kind: "call", responseId: randomUUID(), callId: randomUUID(), conversationId: randomUUID(), definition, turns, callDay: "2026-12-01", ...overrides };
}

function reader(read: SurveyAnswerReader["read"]): SurveyAnswerReader {
  return { modelId: { provider: "openai", model: "gpt-6-luna" }, read: vi.fn(read) };
}

const reading = (change: Partial<SurveyReading> = {}): SurveyReading => ({ proposals, language: "en", usage, ...change });

/** The JSON lines the worker logged at one level. */
function lines(spy: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return spy.mock.calls.flatMap(([line]) => { try { return [JSON.parse(String(line)) as Record<string, unknown>]; } catch { return []; } });
}

describe("survey.fill for a call", () => {
  it("reads the finished call, saves what the checks keep and closes the response, recording the request and logging only counts", async () => {
    const businessId = randomUUID();
    const call = finishedCall();
    const { responseId, callId, conversationId } = call;
    vi.mocked(loadSurveyFillInput).mockResolvedValue(call);
    vi.mocked(saveCallSurveyFill).mockResolvedValue(true);
    vi.mocked(recordAiGenerationEvent).mockResolvedValue("event");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const surveyAnswerReader = reader(async () => reading());

    await expect(handleJob(job(businessId, { responseId, callId }), { domain, surveyAnswerReader })).resolves.toEqual({ status: "completed", entityId: responseId });

    expect(loadSurveyFillInput).toHaveBeenCalledWith(domain, { businessId, responseId });
    expect(surveyAnswerReader.read).toHaveBeenCalledWith({ definition, turns, callDay: "2026-12-01" });
    expect(saveCallSurveyFill).toHaveBeenCalledWith(domain, {
      businessId,
      responseId,
      entries: [
        // The pressed key is read by the code, and every quote is the transcript's own stretch.
        { key: "recommend", status: "answered", value: 4, quote: "[pressed 4]", source: "keypad" },
        { key: "why", status: "answered", value: "we waited forty minutes for two coffees", quote: "we waited forty minutes for two coffees", source: "voice" },
        { key: "wrong", status: "answered", value: "wait", quote: "The wait, like I said", source: "voice" },
        { key: "call_back", status: "answered", value: false, quote: "No, that's all right", source: "voice" },
      ],
      status: "completed",
      language: "en",
    });
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, { ...usage, businessId, callId, conversationId, operation: "survey.fill" });
    expect(lines(info)).toEqual([{ level: "info", message: "survey.fill_completed", businessId, callId, conversationId, responseId, kind: "call", status: "completed", read: true, answered: 4, unclear: 0, declined: 0, unfit: 0, unverified: 0, notApplicable: 0, unknown: 0 }]);
    // Nothing the caller said or answered is logged.
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/forty|wait|pressed/);
  });

  it("keeps nothing the caller didn't say, and counts what it threw away", async () => {
    const businessId = randomUUID();
    const call = finishedCall();
    vi.mocked(loadSurveyFillInput).mockResolvedValue(call);
    vi.mocked(saveCallSurveyFill).mockResolvedValue(true);
    vi.mocked(recordAiGenerationEvent).mockResolvedValue("event");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    // The model made up a score's words, proposed a choice the question doesn't have, and added a question of its own.
    const surveyAnswerReader = reader(async () => reading({
      proposals: [
        { key: "recommend", status: "answered", value: "9", quote: "I'd give it a nine" },
        { key: "why", status: "answered", quote: "we waited forty minutes for two coffees" },
        { key: "wrong", status: "answered", value: "The parking", quote: "The wait, like I said." },
        { key: "tip", status: "answered", value: "yes", quote: "Okay, sure." },
      ],
      language: null,
    }));

    await expect(handleJob(job(businessId, { responseId: call.responseId }), { domain, surveyAnswerReader })).resolves.toEqual({ status: "completed", entityId: call.responseId });

    expect(saveCallSurveyFill).toHaveBeenCalledWith(domain, {
      businessId,
      responseId: call.responseId,
      // No score was kept, so the question asked only after a low score doesn't apply.
      entries: [{ key: "why", status: "answered", value: "we waited forty minutes for two coffees", quote: "we waited forty minutes for two coffees", source: "voice" }],
      status: "partial",
      language: null,
    });
    expect(lines(info)).toEqual([expect.objectContaining({ message: "survey.fill_completed", status: "partial", read: true, answered: 1, unverified: 1, notApplicable: 1, unknown: 1 })]);
  });

  it("closes the response of a caller who said and pressed nothing as declined, without asking a model", async () => {
    const businessId = randomUUID();
    const call = finishedCall({ conversationId: null, turns: [asked("Thanks for taking our short visit survey. Shall we start?"), said("  ")] });
    vi.mocked(loadSurveyFillInput).mockResolvedValue(call);
    vi.mocked(saveCallSurveyFill).mockResolvedValue(true);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const surveyAnswerReader = reader(async () => reading());

    await expect(handleJob(job(businessId, { responseId: call.responseId }), { domain, surveyAnswerReader })).resolves.toEqual({ status: "completed", entityId: call.responseId });

    expect(surveyAnswerReader.read).not.toHaveBeenCalled();
    expect(recordAiGenerationEvent).not.toHaveBeenCalled();
    expect(saveCallSurveyFill).toHaveBeenCalledWith(domain, { businessId, responseId: call.responseId, entries: [], status: "declined" });
    expect(lines(info)).toEqual([{ level: "info", message: "survey.fill_completed", businessId, callId: call.callId, responseId: call.responseId, kind: "call", status: "declined", read: false }]);
    // The same holds without a model: nothing is there to read.
    await expect(handleJob(job(businessId, { responseId: call.responseId }), { domain })).resolves.toEqual({ status: "completed", entityId: call.responseId });
  });

  it("fails without what was said when the model does, so the job tries again, and saves nothing", async () => {
    const businessId = randomUUID();
    const call = finishedCall();
    const { responseId, callId, conversationId } = call;
    vi.mocked(loadSurveyFillInput).mockResolvedValue(call);
    vi.mocked(recordAiGenerationEvent).mockRejectedValue(new Error("analytics down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const run = (error: Error) => handleJob(job(businessId, { responseId }), { domain, surveyAnswerReader: reader(async () => { throw error; }) });

    await expect(run(new Error("provider echoed: we waited forty minutes"))).rejects.toThrow("Reading the survey call's answers failed (generation_failed).");
    await expect(run(Object.assign(new Error("The operation timed out."), { name: "TimeoutError" }))).rejects.toThrow("Reading the survey call's answers failed (generation_timeout).");
    await expect(run(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }))).rejects.toThrow("(generation_timeout)");

    expect(saveCallSurveyFill).not.toHaveBeenCalled();
    expect(lines(warn)).toEqual(["generation_failed", "generation_timeout", "generation_timeout"].map((error) => ({ level: "warn", message: "survey.fill_failed", businessId, callId, conversationId, responseId, error })));
    expect(recordAiGenerationEvent).toHaveBeenCalledTimes(3);
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, { provider: "openai", model: "gpt-6-luna", businessId, callId, conversationId, operation: "survey.fill", latencyMs: expect.any(Number), isError: true, error: "generation_failed" });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("forty");
  });

  it("saves nothing and fails, so the job tries again, when a reading found answers and quoted none as the caller said it", async () => {
    const businessId = randomUUID();
    const call = finishedCall();
    const { responseId, callId, conversationId } = call;
    vi.mocked(loadSurveyFillInput).mockResolvedValue(call);
    vi.mocked(saveCallSurveyFill).mockResolvedValue(true);
    vi.mocked(recordAiGenerationEvent).mockResolvedValue("event");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    // The caller answered every question, and the model put each quote in words of its own. Saved, the response would be one whose caller declined.
    const reworded = reader(async () => reading({
      proposals: [
        { key: "recommend", status: "answered", value: "4", quote: "The caller gave a four" },
        { key: "why", status: "answered", quote: "They waited 40 minutes for their coffees" },
        { key: "wrong", status: "answered", value: "The wait", quote: "The wait was the problem" },
        { key: "call_back", status: "answered", value: "no", quote: "No call back wanted" },
      ],
    }));

    await expect(handleJob(job(businessId, { responseId }), { domain, surveyAnswerReader: reworded })).rejects.toThrow("Reading the survey call's answers failed (nothing_verified).");

    expect(saveCallSurveyFill).not.toHaveBeenCalled();
    // The request was made, so it is recorded as any reading's is.
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, { ...usage, businessId, callId, conversationId, operation: "survey.fill" });
    expect(lines(warn)).toEqual([{ level: "warn", message: "survey.fill_failed", businessId, callId, conversationId, responseId, error: "nothing_verified", answered: 0, unclear: 0, declined: 0, unfit: 0, unverified: 3, notApplicable: 1, unknown: 0 }]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/coffees|problem|wanted/);

    // A reading that found no answer is saved as it is, whatever it quoted: its caller answered nothing.
    const refused = reader(async () => reading({ proposals: [{ key: "recommend", status: "declined", quote: "The caller did not want to say" }], language: null }));
    await expect(handleJob(job(businessId, { responseId }), { domain, surveyAnswerReader: refused })).resolves.toEqual({ status: "completed", entityId: responseId });
    expect(saveCallSurveyFill).toHaveBeenCalledExactlyOnceWith(domain, { businessId, responseId, entries: [], status: "declined", language: null });
  });

  it("saves the reading even when its request can't be recorded", async () => {
    const businessId = randomUUID();
    const call = finishedCall();
    vi.mocked(loadSurveyFillInput).mockResolvedValue(call);
    vi.mocked(saveCallSurveyFill).mockResolvedValue(true);
    vi.mocked(recordAiGenerationEvent).mockRejectedValue(new Error("analytics down"));
    vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(handleJob(job(businessId, { responseId: call.responseId }), { domain, surveyAnswerReader: reader(async () => reading()) })).resolves.toEqual({ status: "completed", entityId: call.responseId });
    expect(saveCallSurveyFill).toHaveBeenCalledWith(domain, expect.objectContaining({ status: "completed" }));
  });

  it("leaves a call unread without a text model, and says so", async () => {
    const businessId = randomUUID();
    const call = finishedCall();
    vi.mocked(loadSurveyFillInput).mockResolvedValue(call);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await expect(handleJob(job(businessId, { responseId: call.responseId }), { domain })).resolves.toEqual({ status: "skipped", entityId: call.responseId });

    expect(saveCallSurveyFill).not.toHaveBeenCalled();
    expect(lines(warn)).toEqual([{ level: "warn", message: "survey.fill_skipped", businessId, callId: call.callId, conversationId: call.conversationId, responseId: call.responseId, reason: "no_model" }]);
  });

  it("reads a response once: a job delivered twice asks no model, and a reading that came second isn't reported as saved", async () => {
    const businessId = randomUUID();
    const call = finishedCall();
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const surveyAnswerReader = reader(async () => reading());

    // The response was settled before this delivery looked.
    vi.mocked(loadSurveyFillInput).mockResolvedValueOnce(undefined);
    await expect(handleJob(job(businessId, { responseId: call.responseId }), { domain, surveyAnswerReader })).resolves.toEqual({ status: "skipped", entityId: call.responseId });
    expect(surveyAnswerReader.read).not.toHaveBeenCalled();

    // Two deliveries read it at the same moment: the second finds it saved.
    vi.mocked(loadSurveyFillInput).mockResolvedValueOnce(call);
    vi.mocked(saveCallSurveyFill).mockResolvedValueOnce(false);
    vi.mocked(recordAiGenerationEvent).mockResolvedValue("event");
    await expect(handleJob(job(businessId, { responseId: call.responseId }), { domain, surveyAnswerReader })).resolves.toEqual({ status: "skipped", entityId: call.responseId });
    // Its request was still made, so it is still recorded.
    expect(recordAiGenerationEvent).toHaveBeenCalledTimes(1);
    expect(lines(info)).toEqual([]);
  });

  it("skips a job that names no response, without looking for one", async () => {
    const businessId = randomUUID();
    for (const payload of [{}, { responseId: "" }, { responseId: "not-a-response" }, { responseId: 42 }, { callId: randomUUID() }]) {
      await expect(handleJob(job(businessId, payload), { domain, surveyAnswerReader: reader(async () => reading()) })).resolves.toEqual({ status: "skipped" });
    }
    expect(loadSurveyFillInput).not.toHaveBeenCalled();
  });
});

describe("survey.fill for a chat", () => {
  it("closes the response of a visitor who left, and reads nothing: a chat's answers are saved as they are given", async () => {
    const businessId = randomUUID();
    const responseId = randomUUID();
    vi.mocked(loadSurveyFillInput).mockResolvedValue({ kind: "chat", responseId });
    vi.mocked(settleChatSurveyResponse).mockResolvedValue({ outcome: "settled", status: "partial", changed: true });
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const surveyAnswerReader = reader(async () => reading());

    await expect(handleJob(job(businessId, { responseId }), { domain, surveyAnswerReader })).resolves.toEqual({ status: "completed", entityId: responseId });

    expect(settleChatSurveyResponse).toHaveBeenCalledWith(domain, { businessId, responseId });
    expect(surveyAnswerReader.read).not.toHaveBeenCalled();
    expect(saveCallSurveyFill).not.toHaveBeenCalled();
    expect(recordAiGenerationEvent).not.toHaveBeenCalled();
    expect(lines(info)).toEqual([{ level: "info", message: "survey.fill_completed", businessId, responseId, kind: "chat", status: "partial" }]);
    // No text model is needed to settle a chat.
    await expect(handleJob(job(businessId, { responseId }), { domain })).resolves.toEqual({ status: "completed", entityId: responseId });
  });

  it("leaves a chat that can still go on, one its visitor settled, and one that is gone", async () => {
    const businessId = randomUUID();
    const responseId = randomUUID();
    vi.mocked(loadSurveyFillInput).mockResolvedValue({ kind: "chat", responseId });
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

    // The domain queued the next look itself.
    vi.mocked(settleChatSurveyResponse).mockResolvedValueOnce({ outcome: "waiting", lookAt: new Date("2026-12-02T19:00:00.000Z") });
    await expect(handleJob(job(businessId, { responseId }), { domain })).resolves.toEqual({ status: "skipped", entityId: responseId });
    vi.mocked(settleChatSurveyResponse).mockResolvedValueOnce({ outcome: "settled", status: "completed", changed: false });
    await expect(handleJob(job(businessId, { responseId }), { domain })).resolves.toEqual({ status: "skipped", entityId: responseId });
    vi.mocked(settleChatSurveyResponse).mockResolvedValueOnce(undefined);
    await expect(handleJob(job(businessId, { responseId }), { domain })).resolves.toEqual({ status: "skipped", entityId: responseId });

    expect(lines(info)).toEqual([]);
  });
});
