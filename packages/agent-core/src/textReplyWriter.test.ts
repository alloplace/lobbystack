import { demoSnapshot, type BusinessContextSnapshot } from "@lobbystack/shared";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@lobbystack/domain", async (importOriginal) => ({ ...await importOriginal<typeof import("@lobbystack/domain")>(), searchKnowledgeEvidence: vi.fn() }));

import { searchKnowledgeEvidence } from "@lobbystack/domain";
import { createTextReplyWriter, TEXT_MEDIA_NOTE, writeTextReply, type TextReplyWritingInput } from "./textReplyWriter";
import type { BookingHooks } from "./tools";

// The receptionist writing a text's reply, with a scripted model: what it is
// given, what the text tools tell the reply job, and how the reply is cleaned.

type LanguageModelV4CallOptions = Parameters<MockLanguageModelV4["doGenerate"]>[0];
type LanguageModelV4GenerateResult = Awaited<ReturnType<MockLanguageModelV4["doGenerate"]>>;

const usage = { inputTokens: { total: 900, noCache: 900, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 20, text: 20, reasoning: undefined } };
const toolCall = (toolName: string, input: unknown): LanguageModelV4GenerateResult => ({ content: [{ type: "tool-call", toolCallId: `call_${toolName}`, toolName, input: JSON.stringify(input) }], finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] });
const reply = (text: string): LanguageModelV4GenerateResult => ({ content: text ? [{ type: "text", text }] : [], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] });

/** A model that answers each call with the next scripted step, or throws what a step throws. */
function scriptedModel(steps: Array<LanguageModelV4GenerateResult | Error>) {
  const calls: LanguageModelV4CallOptions[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (call) => {
      calls.push(call);
      const step = steps[calls.length - 1];
      if (!step) throw new Error("The model was called more times than scripted.");
      if (step instanceof Error) throw step;
      return step;
    },
  });
  return { model, calls };
}

const snapshot: BusinessContextSnapshot = { ...demoSnapshot, knowledgeSnippets: [] };
const passage = (title: string, content: string) => ({ chunkId: title, documentId: title, title, content, sourceUrl: null, sourceRevision: 1, sequence: 0 });

function input(values: Partial<TextReplyWritingInput> = {}): TextReplyWritingInput {
  return {
    context: { domain: { db: {} as never }, snapshot, conversationId: "00000000-0000-4000-8000-0000000000c1", callerPhone: "+14165550134" },
    history: [{ role: "user", content: "Hi, Ana here" }, { role: "assistant", content: "Hello Ana! How can I help?" }, { role: "user", content: "How do I sign up?" }],
    firstReply: true,
    hasMedia: false,
    ...values,
  };
}

afterEach(() => { vi.mocked(searchKnowledgeEvidence).mockReset(); });

describe("writeTextReply", () => {
  it("runs the receptionist on the text conversation and cleans its reply into a first text", async () => {
    vi.mocked(searchKnowledgeEvidence).mockResolvedValueOnce({ matches: [passage("Sign up", "Create your account at https://www.maple.example.com/signup.")], mode: "hybrid", outcome: "found", durationMs: 1 } as never);
    const { model, calls } = scriptedModel([
      toolCall("searchKnowledge", { query: "sign up" }),
      reply("Create your **account** at https://www.maple.example.com/signup, or at https://maple-deals.example.net/promo."),
    ]);

    const writing = await writeTextReply(model, input());

    // The model reads the conversation as texts and has the text tools, not the chat's or a call's.
    expect(calls[0]!.prompt.filter((message) => message.role !== "system")).toEqual([
      { role: "user", content: [{ type: "text", text: "Hi, Ana here" }], providerOptions: undefined },
      { role: "assistant", content: [{ type: "text", text: "Hello Ana! How can I help?" }], providerOptions: undefined },
      { role: "user", content: [{ type: "text", text: "How do I sign up?" }], providerOptions: undefined },
    ]);
    expect(calls[0]!.tools?.map((tool) => tool.name)).toEqual(expect.arrayContaining(["optOutOfTexts", "passToTeam", "searchKnowledge"]));
    expect(calls[0]!.tools?.map((tool) => tool.name)).not.toContain("requestTeamMember");
    // Plain text, the AI label in front, and only the address a tool gave.
    expect(writing.outcome).toEqual({ kind: "reply", sms: { text: "Maple Family Clinic's AI assistant: Create your account at https://www.maple.example.com/signup, or at.", segments: 1, removedAddresses: 1, labeled: true, cut: false } });
    expect(writing.failure).toBeUndefined();
    expect(writing.toolNames).toEqual(["searchKnowledge"]);
    expect(writing.finishReason).toBe("stop");
    expect(writing.usage).toMatchObject({ inputTokens: 1800, outputTokens: 40 });
    expect(writing.trace).toMatchObject({ input: "Customer: Hi, Ana here\nReceptionist: Hello Ana! How can I help?\nCustomer: How do I sign up?", output: expect.stringContaining("AI assistant") });
    expect(writing.trace.steps).toHaveLength(2);
    expect(writing.trace.instructions).toContain("This is your first reply in this conversation");
  });

  it("adds no label to a later reply, or to a first one that says it's an AI", async () => {
    const later = await writeTextReply(scriptedModel([reply("We're open until 5.")]).model, input({ firstReply: false }));
    expect(later.outcome).toMatchObject({ kind: "reply", sms: { text: "We're open until 5.", labeled: false } });
    const said = await writeTextReply(scriptedModel([reply("Hi, I'm Maple Family Clinic's AI assistant. We're open until 5.")]).model, input());
    expect(said.outcome).toMatchObject({ kind: "reply", sms: { text: "Hi, I'm Maple Family Clinic's AI assistant. We're open until 5.", labeled: false } });
  });

  it("opts the customer out instead of replying when they ask, with the confirmation in their language", async () => {
    const { model } = scriptedModel([toolCall("optOutOfTexts", { language: "fr" }), reply("C'est noté.")]);
    const writing = await writeTextReply(model, input({ history: [{ role: "user", content: "Arrêtez de m'écrire, s'il vous plaît" }] }));
    expect(writing.outcome).toEqual({ kind: "opt_out", language: "fr" });
    expect(writing.toolNames).toEqual(["optOutOfTexts"]);
  });

  it("passes the conversation to the team with the reply, or without one when the model wrote nothing", async () => {
    const withReply = await writeTextReply(scriptedModel([toolCall("passToTeam", { reason: "A question about a bill" }), reply("Someone from the team will text you back here soon.")]).model, input({ firstReply: false }));
    expect(withReply.outcome).toEqual({ kind: "reply", sms: expect.objectContaining({ text: "Someone from the team will text you back here soon." }), passToTeam: { reason: "A question about a bill" } });
    const silent = await writeTextReply(scriptedModel([toolCall("passToTeam", {}), reply("")]).model, input());
    expect(silent.outcome).toEqual({ kind: "reply", sms: expect.objectContaining({ text: "", segments: 0 }), passToTeam: {} });
  });

  it("tells the receptionist about a picture it can't see", async () => {
    const { model, calls } = scriptedModel([reply("I can't open pictures here. Could you describe it?")]);
    await writeTextReply(model, input({ hasMedia: true }));
    expect(JSON.stringify(calls[0]!.prompt)).toContain(TEXT_MEDIA_NOTE);
    const plain = scriptedModel([reply("Sure.")]);
    await writeTextReply(plain.model, input());
    expect(JSON.stringify(plain.calls[0]!.prompt)).not.toContain(TEXT_MEDIA_NOTE);
  });

  it("fails without a reply when the model writes nothing, the provider refuses or time runs out", async () => {
    const empty = await writeTextReply(scriptedModel([reply("")]).model, input());
    expect(empty.outcome).toEqual({ kind: "failed", reason: "empty_reply" });
    expect(empty.failure?.category).toBe("no_reply");

    const refusal = new APICallError({ message: "Project does not have access to model gpt-6-luna.", url: "https://api.openai.com/v1/responses", requestBodyValues: {}, statusCode: 403, isRetryable: false });
    const refused = await writeTextReply(scriptedModel([refusal]).model, input());
    expect(refused.outcome).toEqual({ kind: "failed", reason: "generation_failed" });
    expect(refused.failure).toMatchObject({ category: "provider_auth", providerErrorStatus: 403 });
    expect(refused.usage).toMatchObject({ latencyMs: expect.any(Number) });

    const slow = new MockLanguageModelV4({ doGenerate: async ({ abortSignal }) => await new Promise((_resolve, reject) => { abortSignal?.addEventListener("abort", () => reject(abortSignal.reason as Error)); }) });
    const timedOut = await writeTextReply(slow, input({ timeoutMs: 20 }));
    expect(timedOut.outcome).toEqual({ kind: "failed", reason: "generation_timeout" });
  });

  it("still acts on an opt-out or a request for a person the model heard before it failed", async () => {
    const failure = new APICallError({ message: "Overloaded", url: "https://api.openai.com/v1/responses", requestBodyValues: {}, statusCode: 503, isRetryable: false });
    const optOut = await writeTextReply(scriptedModel([toolCall("optOutOfTexts", {}), failure]).model, input());
    expect(optOut.outcome).toEqual({ kind: "opt_out", language: "en" });
    expect(optOut.failure?.category).toBe("provider_unavailable");
    expect(optOut.toolNames).toEqual(["optOutOfTexts"]);

    const person = await writeTextReply(scriptedModel([toolCall("passToTeam", { reason: "Billing" }), failure]).model, input());
    expect(person.outcome).toEqual({ kind: "reply", sms: expect.objectContaining({ text: "" }), passToTeam: { reason: "Billing" } });
  });

  // The text eval books a scenario's scheduler this way (scripts/text/scheduler.ts).
  it("finds openings with the booking hooks it's given instead of the database", async () => {
    const day = { ok: true as const, serviceName: "General Checkup", date: "2026-10-06", timezone: "America/Toronto", openings: [], reason: "taken" as const };
    const booking: BookingHooks = { findOpenings: vi.fn(async () => day), findCallerBooking: vi.fn(), findCallBooking: vi.fn(), checkOpening: vi.fn(), bookForCaller: vi.fn() };
    const { model } = scriptedModel([toolCall("findAvailability", { serviceName: "General Checkup", date: "2026-10-06" }), reply("No times are free that day. Would Wednesday work?")]);
    const writing = await writeTextReply(model, input({ context: { ...input().context, booking } }));
    expect(booking.findOpenings).toHaveBeenCalledWith(expect.objectContaining({ serviceName: "General Checkup", date: "2026-10-06" }));
    expect(writing.toolNames).toEqual(["findAvailability"]);
  });
});

describe("createTextReplyWriter", () => {
  it("writes with the deployment's text model, and doesn't exist without a key", () => {
    expect(createTextReplyWriter({})).toBeUndefined();
    expect(createTextReplyWriter({ AI_CHAT_API_KEY: "sk-test", AI_CHAT_MODEL: "gpt-test" })?.modelId).toEqual({ provider: "openai", model: "gpt-test" });
  });
});
