import { demoSnapshot, surveyChatNote, surveyChatOpening, type SurveyAnswerMap } from "@lobbystack/shared";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A website chat that runs its receptionist's survey: what its agent is told
// and the two tools it gets, with the domain's saving stubbed. The words are
// tested with the shared package's surveys/chat.ts, and the saving against
// PostgreSQL in the domain's surveys.integration.test.ts.

const domain = vi.hoisted(() => ({ saveChatSurveyAnswers: vi.fn(), finishChatSurveyResponse: vi.fn() }));

vi.mock("@lobbystack/domain", async () => ({
  countKnowledgeTokens: (await import("../../domain/src/knowledgeRanking")).countKnowledgeTokens,
  knowledgeToolResult: (await import("../../domain/src/receptionistKnowledge")).knowledgeToolResult,
  matchKnowledgeSnippets: (await import("../../domain/src/receptionistKnowledge")).matchKnowledgeSnippets,
  ...domain,
}));

import { createReceptionistAgent, receptionistInstructions } from "./agent";
import type { SurveyChat } from "./surveyChat";
import { surveyCallView, visitSurvey } from "./surveyTesting";
import { createReceptionistTools, type AgentToolContext } from "./tools";

type Execute = (input: object, options: object) => Promise<Record<string, unknown>>;
type LanguageModelV4CallOptions = Parameters<MockLanguageModelV4["doGenerate"]>[0];
type LanguageModelV4GenerateResult = Awaited<ReturnType<MockLanguageModelV4["doGenerate"]>>;

const definition = visitSurvey();
// The receptionist's view of the business, as a chat of a receptionist that runs the survey gets it.
const view = surveyCallView(demoSnapshot, definition);
const opening = surveyChatOpening(definition, "en");
const responseId = "00000000-0000-4000-8000-0000000000d1";
const answered = (value: NonNullable<SurveyAnswerMap[string]>["value"]) => ({ status: "answered" as const, value });
const surveyChat = (change: Partial<SurveyChat> = {}): SurveyChat => ({ responseId, definition, status: "started", answers: {}, opening, rotation: 2, today: "2026-12-01", ...change });
const chat = (change: Partial<SurveyChat> = {}): AgentToolContext => ({ domain: { db: {} as never }, snapshot: view, channel: "web_chat", conversationId: "conv_1", surveyChat: surveyChat(change) });
const ordinary = (): AgentToolContext => ({ domain: { db: {} as never }, snapshot: view, channel: "web_chat", conversationId: "conv_1" });
const options = { toolCallId: "1", messages: [] };
const run = (context: AgentToolContext, name: "saveSurveyAnswers" | "finishSurvey", input: object = {}) => (createReceptionistTools(context)[name]!.execute! as Execute)(input, options);
const gone = { ok: false, reason: "The survey can't take answers in this chat any more. Don't ask its questions, and help the visitor as in any chat." };

beforeEach(() => {
  vi.clearAllMocks();
  // The instructions say the time at the business, to the minute.
  vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  vi.useRealTimers();
});

describe("what a website chat that runs a survey is told", () => {
  it("ends with the survey as this message finds it, after everything an ordinary chat is told", () => {
    const language = "Reply in English until the visitor writes in another language.";
    const answers = { recommend: answered(9) };
    const told = receptionistInstructions({ context: chat({ answers }), extraInstructions: language });
    const plain = receptionistInstructions({ context: ordinary(), extraInstructions: language });
    const note = surveyChatNote(definition, { status: "started", answers }, { displayName: demoSnapshot.displayName, rotation: 2, today: "2026-12-01", opening });
    expect(told).toBe(`${plain}\n\n${note}`);
    expect(plain.endsWith(language)).toBe(true);
    expect(note).toContain(`This chat is a survey for ${demoSnapshot.displayName}, not a chat for help.`);
    expect(note).toContain("Next question:\n- Key: why\n");
  });

  it("is nothing when the chat has no response to the survey: it is an ordinary chat of that receptionist", () => {
    const { survey: _survey, ...noSurvey } = view;
    const plain = receptionistInstructions({ context: ordinary() });
    expect(plain).toBe(receptionistInstructions({ context: { ...ordinary(), snapshot: noSurvey } }));
    expect(plain).not.toMatch(/saveSurveyAnswers|finishSurvey|Next question/);
  });

  it("follows the response's status: a visitor who stopped is helped as usual, and one who finished isn't asked again", () => {
    const stopped = receptionistInstructions({ context: chat({ status: "partial", answers: { recommend: answered(9) } }) });
    expect(stopped).toContain("and the visitor stopped before the end. Don't ask its questions, and help as in any chat.");
    const done = receptionistInstructions({ context: chat({ status: "completed", answers: { recommend: answered(9), why: { status: "declined" }, call_back: answered(false) } }) });
    expect(done).toContain("and the visitor has answered it. Don't ask its questions again, and help as in any chat.");
    expect(done).not.toContain("Next question");
  });

  it("is told to a chat only: a call of the same receptionist runs the survey from its script", () => {
    for (const channel of ["voice", "web_voice"] as const) {
      const context = { ...chat(), channel };
      expect(receptionistInstructions({ context })).toBe(receptionistInstructions({ context: { ...ordinary(), channel } }));
      expect(Object.keys(createReceptionistTools(context))).toEqual(Object.keys(createReceptionistTools({ ...ordinary(), channel })));
    }
  });
});

describe("the tools of a website chat that runs a survey", () => {
  it("are the two that save an answer and end the survey, beside every tool an ordinary chat has", () => {
    const names = (context: AgentToolContext) => Object.keys(createReceptionistTools(context));
    expect(names(chat()).filter((name) => !names(ordinary()).includes(name))).toEqual(["saveSurveyAnswers", "finishSurvey"]);
    expect(names(ordinary()).filter((name) => !names(chat()).includes(name))).toEqual([]);
  });

  it("save an answer under its question's key, against the version the chat started with, and return the next question", async () => {
    domain.saveChatSurveyAnswers.mockResolvedValue({ saved: ["recommend"], refused: [], answers: { recommend: answered(9) }, status: "started" });
    const context = chat();

    const result = await run(context, "saveSurveyAnswers", { answers: [{ key: "recommend", status: "answered", value: "9" }] });

    expect(domain.saveChatSurveyAnswers).toHaveBeenCalledWith(context.domain, { businessId: demoSnapshot.businessId, responseId, definition, context: { today: "2026-12-01" }, answers: [{ key: "recommend", status: "answered", value: "9" }] });
    expect(result).toEqual({
      ok: true,
      saved: ["recommend"],
      instruction: "Saved. Acknowledge it in a few neutral words, then ask the next question in its own words.",
      next: { key: "why", ask: "What is the main reason for your score?", takes: "Takes the visitor's own words, as they wrote them. Don't ask them to explain or add more. Save their words as the value." },
    });
  });

  it("pass on several choices, the visitor's own words and a skipped or unclear answer as they were given", async () => {
    domain.saveChatSurveyAnswers.mockResolvedValue({ saved: [], refused: [], answers: {}, status: "started" });

    await run(chat(), "saveSurveyAnswers", { answers: [
      { key: "wrong", status: "answered", value: "The wait", values: ["The wait", "The price"], words: "  the wait, and the price too  " },
      { key: "why", status: "declined", value: "left over from an earlier try" },
      { key: "call_back", status: "unclear", words: "depends who calls" },
      { key: "recommend", status: "answered", value: "8", words: "   " },
    ] });

    expect(domain.saveChatSurveyAnswers.mock.calls[0]![1].answers).toEqual([
      // The domain decides whether several choices fit the question: nothing is picked for it here.
      { key: "wrong", status: "answered", value: ["The wait", "The price"], quote: "  the wait, and the price too  " },
      // Only an answered question has a value.
      { key: "why", status: "declined" },
      { key: "call_back", status: "unclear", quote: "depends who calls" },
      { key: "recommend", status: "answered", value: "8" },
    ]);
  });

  it("say why an answer wasn't saved, and still name the question to ask", async () => {
    domain.saveChatSurveyAnswers.mockResolvedValue({ saved: [], refused: [{ key: "recommend", reason: "does_not_fit" }], answers: {}, status: "started" });

    expect(await run(chat(), "saveSurveyAnswers", { answers: [{ key: "recommend", status: "answered", value: "eleven" }] })).toEqual({
      ok: false,
      saved: [],
      notSaved: [{ key: "recommend", why: "That isn't an answer this question takes. Takes a whole number from 0 to 10. Save the number as the value. Required." }],
      instruction: "Nothing was saved: notSaved says why.",
      next: { key: "recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", takes: "Takes a whole number from 0 to 10. Save the number as the value. Required." },
    });
  });

  it("list a question's choices in the chat's own order, in the note and in every result", async () => {
    const low = { recommend: answered(3), why: { status: "declined" as const } };
    domain.saveChatSurveyAnswers.mockResolvedValue({ saved: ["why"], refused: [], answers: low, status: "started" });
    const next = (await run(chat(), "saveSurveyAnswers", { answers: [{ key: "why", status: "declined" }] })).next as { key: string; takes: string };
    expect(next.key).toBe("wrong");
    // The third question, on a chat whose rotation is 2: it starts 16 places on, which is where it began.
    expect(next.takes).toBe("Takes one of these choices. List them in this order: \"The price\", \"The wait\", \"The food or drinks\", \"Something else\". Save the choice as the value, written as it is here whatever language the chat is in.");
    expect(receptionistInstructions({ context: chat({ answers: low }) })).toContain(`- ${next.takes}`);
    const other = (await run(chat({ rotation: 3 }), "saveSurveyAnswers", { answers: [{ key: "why", status: "declined" }] })).next as { takes: string };
    expect(other.takes).toContain("List them in this order: \"The wait\", \"The food or drinks\", \"Something else\", \"The price\".");
  });

  it("give the closing once: an answer changed after the survey is complete is only confirmed", async () => {
    const done = { recommend: answered(9), why: { status: "declined" as const }, call_back: answered(true) };
    domain.saveChatSurveyAnswers.mockResolvedValue({ saved: ["call_back"], refused: [], answers: done, status: "completed" });
    const save = createReceptionistTools(chat({ answers: { recommend: answered(9), why: { status: "declined" } } })).saveSurveyAnswers!.execute! as Execute;
    const input = { answers: [{ key: "call_back", status: "answered", value: "yes" }] };

    expect(await save(input, options)).toEqual({ ok: true, saved: ["call_back"], instruction: "Saved, and the survey is complete. Reply with the closing, once, and ask nothing more.", closing: "That's everything. Thank you for your time." });
    // The same reply saving once more, as a model that repeats its call does.
    expect(await save(input, options)).toEqual({ ok: true, saved: ["call_back"], instruction: "Saved. The survey was complete already: tell the visitor their answer is changed, and don't say the closing again." });
    // A later message finds the survey complete, and starts from there.
    expect(await run(chat({ status: "completed", answers: done }), "saveSurveyAnswers", input)).not.toHaveProperty("closing");
  });

  it("end the survey when the visitor stops, keeping what they answered", async () => {
    domain.finishChatSurveyResponse.mockResolvedValue({ status: "partial", answers: { recommend: answered(7) } });
    const context = chat({ answers: { recommend: answered(7) } });

    expect(await run(context, "finishSurvey")).toEqual({ ok: true, status: "partial", instruction: "The survey is over, and the answers given so far are kept. Thank the visitor in one sentence and ask nothing more." });
    expect(domain.finishChatSurveyResponse).toHaveBeenCalledWith(context.domain, { businessId: demoSnapshot.businessId, responseId, definition, context: { today: "2026-12-01" } });

    domain.finishChatSurveyResponse.mockResolvedValue({ status: "declined", answers: {} });
    expect(await run(chat(), "finishSurvey")).toEqual({ ok: true, status: "declined", instruction: "The survey is over. Thank the visitor in one sentence and ask nothing more." });
    expect(domain.saveChatSurveyAnswers).not.toHaveBeenCalled();
  });

  it("say that the survey can't take answers when the chat's response is gone", async () => {
    domain.saveChatSurveyAnswers.mockResolvedValue(null);
    domain.finishChatSurveyResponse.mockResolvedValue(null);

    expect(await run(chat(), "saveSurveyAnswers", { answers: [{ key: "recommend", status: "answered", value: "9" }] })).toEqual(gone);
    expect(await run(chat(), "finishSurvey")).toEqual(gone);
  });

  it("log how each call went, and never an answer or the visitor's words", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const lines = (spy: typeof info) => spy.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    domain.saveChatSurveyAnswers.mockResolvedValue({ saved: ["why"], refused: [{ key: "recommend", reason: "does_not_fit" }, { key: "visit", reason: "unknown_question" }, { key: "score", reason: "unknown_question" }], answers: { why: answered("About forty minutes at the counter") }, status: "started" });
    domain.finishChatSurveyResponse.mockResolvedValue({ status: "partial", answers: {} });
    await run(chat(), "saveSurveyAnswers", { answers: [{ key: "why", status: "answered", value: "About forty minutes at the counter", words: "we waited forty minutes" }] });
    await run(chat(), "finishSurvey");

    expect(lines(info)).toEqual([
      expect.objectContaining({ level: "info", message: "survey.chat_saved", businessId: demoSnapshot.businessId, conversationId: "conv_1", responseId, outcome: "started", saved: 1, refused: 3, reasons: "does_not_fit,unknown_question" }),
      expect.objectContaining({ level: "info", message: "survey.chat_finished", businessId: demoSnapshot.businessId, conversationId: "conv_1", responseId, outcome: "partial" }),
    ]);
    expect(JSON.stringify(lines(info))).not.toMatch(/forty|counter/);

    domain.saveChatSurveyAnswers.mockResolvedValue(null);
    domain.finishChatSurveyResponse.mockResolvedValue(null);
    await run(chat(), "saveSurveyAnswers", { answers: [{ key: "why", status: "declined" }] });
    await run(chat(), "finishSurvey");
    expect(lines(warn)).toEqual([
      expect.objectContaining({ level: "warn", message: "survey.chat_saved", responseId, outcome: "response_gone" }),
      expect.objectContaining({ level: "warn", message: "survey.chat_finished", responseId, outcome: "response_gone" }),
    ]);
  });
});

describe("a survey in the chat agent's own loop", () => {
  const usage = { inputTokens: { total: 900, noCache: 900, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 20, text: 20, reasoning: undefined } };
  const toolCall = (toolName: string, input: unknown): LanguageModelV4GenerateResult => ({ content: [{ type: "tool-call", toolCallId: `call_${toolName}`, toolName, input: JSON.stringify(input) }], finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] });
  const reply = (text: string): LanguageModelV4GenerateResult => ({ content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] });
  // Answers each model call with the next scripted step.
  function scriptedModel(steps: LanguageModelV4GenerateResult[]) {
    const calls: LanguageModelV4CallOptions[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: async (call) => {
        calls.push(call);
        const step = steps[calls.length - 1];
        if (!step) throw new Error("The model was called more times than scripted.");
        return step;
      },
    });
    return { model, calls };
  }
  const messages = [
    { role: "user" as const, content: "Yes, go ahead" },
    { role: "assistant" as const, content: "From 0 to 10, how likely are you to recommend us to a friend?" },
    { role: "user" as const, content: "9" },
  ];

  it("saves the answer, reads the next question from the result and asks it", async () => {
    domain.saveChatSurveyAnswers.mockResolvedValue({ saved: ["recommend"], refused: [], answers: { recommend: answered(9) }, status: "started" });
    const { model, calls } = scriptedModel([toolCall("saveSurveyAnswers", { answers: [{ key: "recommend", status: "answered", value: "9" }] }), reply("Thanks. What is the main reason for your score?")]);

    const result = await createReceptionistAgent({ model, context: chat() }).generate({ messages });

    expect(result.text).toBe("Thanks. What is the main reason for your score?");
    expect(calls).toHaveLength(2);
    expect(domain.saveChatSurveyAnswers).toHaveBeenCalledTimes(1);
    // The first step has the note with the question the visitor answered; the second has the tool's result with the one after it.
    expect(JSON.stringify(calls[0]!.prompt)).toContain("Next question:\\n- Key: recommend\\n");
    expect(JSON.stringify(calls[1]!.prompt)).toContain("What is the main reason for your score?");
    expect(JSON.stringify(calls[1]!.prompt)).toContain("Saved. Acknowledge it in a few neutral words");
  });

  it("offers the tools with a plain schema any model provider takes: text, a list of text and three statuses", async () => {
    const { model, calls } = scriptedModel([reply("From 0 to 10, how likely are you to recommend us to a friend?")]);
    await createReceptionistAgent({ model, context: chat() }).generate({ messages: messages.slice(0, 1) });

    const offered = (name: string) => calls[0]!.tools!.find((tool) => tool.name === name) as unknown as { type: string; inputSchema: Record<string, unknown> };
    expect(offered("saveSurveyAnswers")).toMatchObject({
      type: "function",
      inputSchema: {
        type: "object",
        required: ["answers"],
        properties: { answers: { type: "array", items: { type: "object", required: ["key", "status"], properties: { key: { type: "string" }, status: { type: "string", enum: ["answered", "declined", "unclear"] }, value: { type: "string" }, values: { type: "array", items: { type: "string" } }, words: { type: "string" } } } } },
      },
    });
    expect(JSON.stringify(offered("saveSurveyAnswers").inputSchema)).not.toMatch(/anyOf|oneOf|\$ref/);
    expect(offered("finishSurvey")).toMatchObject({ type: "function", inputSchema: { type: "object", properties: {} } });
  });

  it("tells the model when it calls the tool with something the tool doesn't take, without saving or failing the reply", async () => {
    const { model, calls } = scriptedModel([toolCall("saveSurveyAnswers", { answers: [{ key: "recommend", status: "great", value: 9 }] }), reply("Sorry, could you give me a number from 0 to 10?")]);

    const result = await createReceptionistAgent({ model, context: chat() }).generate({ messages });

    expect(result.text).toBe("Sorry, could you give me a number from 0 to 10?");
    expect(calls).toHaveLength(2);
    expect(domain.saveChatSurveyAnswers).not.toHaveBeenCalled();
  });
});
