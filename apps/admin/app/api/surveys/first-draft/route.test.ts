import { NoObjectGeneratedError } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What the route checks, asks the model and answers. The model's side is
// covered by the agent core's surveyFirstDraft.test.ts, and the reading of a
// proposal into a draft by the shared package's firstDraft.test.ts.
const fixture = vi.hoisted(() => ({
  denied: false,
  available: true,
  options: vi.fn(),
  limit: vi.fn(),
  write: vi.fn(),
  record: vi.fn(),
  report: vi.fn(),
  log: vi.fn(),
}));
const context = vi.hoisted(() => ({ name: "worker context" }));
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  withOperatorTransaction: async (_request: Request, callback: (input: unknown) => unknown, options: unknown) => {
    fixture.options(options);
    if (fixture.denied) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return await callback({ session: { user: { id: "owner" } }, businessId: "business", tx: {} });
  },
}));
vi.mock("@/lib/after-response", () => ({ runAfterResponse: (task: () => unknown) => { void task(); } }));
vi.mock("@/lib/domain-context", () => ({ createWorkerDomainContext: () => context }));
vi.mock("@/lib/error-reporting", () => ({ reportServerError: fixture.report }));
vi.mock("@/lib/survey-first-draft-limit", () => ({ assertSurveyFirstDraftAllowed: fixture.limit }));
vi.mock("@lobbystack/agent-core/surveyFirstDraft", async (original) => ({
  ...await original<typeof import("@lobbystack/agent-core/surveyFirstDraft")>(),
  createSurveyFirstDraftWriter: () => (fixture.available ? { modelId: { provider: "openai", model: "summary-model" }, write: fixture.write } : undefined),
}));
vi.mock("@lobbystack/domain", async (original) => ({ ...await original<typeof import("@lobbystack/domain")>(), recordAiGenerationEvent: fixture.record }));
vi.mock("@lobbystack/telemetry/node", async (original) => ({ ...await original<typeof import("@lobbystack/telemetry/node")>(), logEvent: fixture.log }));
import { POST } from "./route";

const source = "We run a small café. After a visit we want to know whether people would recommend us, and why.";
const asked = (values: Record<string, unknown>) => ({ required: false, choices: null, min: null, max: null, lowLabel: null, highLabel: null, followUpConsent: false, ...values });
const proposal = {
  purpose: "To hear how your visit went",
  audience: "Our team",
  opening: "Thanks for taking our short visit survey.",
  closing: "That's everything. Thank you for your time.",
  minutes: 1,
  questions: [
    asked({ label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true }),
    asked({ label: "Main reason", ask: "What is the main reason for your score?", type: "text" }),
  ],
};
const usage = { provider: "openai", model: "summary-model", inputTokens: 700, outputTokens: 310, totalTokens: 1_010, latencyMs: 4_210.4 };
const draft = {
  format: 1,
  purpose: "To hear how your visit went",
  opening: "Thanks for taking our short visit survey.",
  audience: "Our team",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 1,
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true },
    { key: "main_reason", label: "Main reason", ask: "What is the main reason for your score?", type: "text", required: false },
  ],
};
const request = (body: unknown, init: RequestInit = {}) => new Request("http://localhost:3000/api/surveys/first-draft", { method: "POST", body: JSON.stringify(body), ...init });
const ask = (body: unknown = { source }, init?: RequestInit) => POST(request(body, init));
const proposes = (value: unknown) => fixture.write.mockResolvedValue({ proposal: value, usage });
const logged = (name: string) => fixture.log.mock.calls.filter((call) => call[1] === name);

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  fixture.available = true;
  fixture.limit.mockResolvedValue(undefined);
  fixture.record.mockResolvedValue("event");
  proposes(proposal);
});

describe("a survey's first draft", () => {
  it("is written for an owner or admin from their words, in the shape the editor holds", async () => {
    const sent = request({ source: `  ${source}\r\n\r\n\r\n\r\nThanks!  `, name: "  Visit   survey " });
    const response = await POST(sent);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ draft, omitted: 0 });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
    expect(fixture.limit).toHaveBeenCalledWith({ userId: "owner", businessId: "business" });
    // The model gets the words tidied, the survey's name, and the signal that stops the request when its owner leaves.
    expect(fixture.write).toHaveBeenCalledTimes(1);
    expect(fixture.write).toHaveBeenCalledWith({ source: `${source}\n\nThanks!`, surveyName: "Visit survey", abortSignal: sent.signal });
  });

  it("asks without a name when the survey has none yet", async () => {
    await ask({ source, name: "   " });
    expect(fixture.write.mock.calls[0]![0].surveyName).toBeUndefined();
  });

  it("records the request as an AI generation of its own kind, with what it used", async () => {
    await ask();
    expect(fixture.record).toHaveBeenCalledTimes(1);
    expect(fixture.record).toHaveBeenCalledWith(context, { ...usage, businessId: "business", operation: "survey.first_draft" });
  });

  it("logs how the writing went in counts alone", async () => {
    await ask();
    expect(logged("survey.first_draft_written")).toEqual([["info", "survey.first_draft_written", { businessId: "business", userId: "owner", sourceLength: source.length, questions: 2, omitted: 0, issues: 0, durationMs: 4_210 }]]);
    // Neither the owner's words nor the draft's are in any log line.
    expect(JSON.stringify(fixture.log.mock.calls)).not.toMatch(/café|recommend|visit/i);
  });

  it("says how many proposed questions a survey has no room for", async () => {
    proposes({ ...proposal, questions: Array.from({ length: 23 }, (_, index) => asked({ label: `Topic ${index + 1}`, ask: `What about topic ${index + 1}?`, type: "text" })) });
    const body = await (await ask()).json();
    expect(body.omitted).toBe(3);
    expect(body.draft.questions).toHaveLength(20);
    expect(body.draft.questions.at(-1)).toMatchObject({ key: "topic_20", label: "Topic 20" });
    expect(logged("survey.first_draft_written")[0]![2]).toMatchObject({ questions: 20, omitted: 3 });
  });

  it("hands on a draft that still lacks something, for the editor to mark", async () => {
    proposes({ ...proposal, questions: [asked({ label: "Had", ask: "What did you have?", type: "single_choice", choices: ["Coffee"] })] });
    const response = await ask();
    expect(response.status).toBe(200);
    expect((await response.json()).draft.questions).toEqual([{ key: "had", label: "Had", ask: "What did you have?", type: "single_choice", required: false, choices: [{ key: "coffee", label: "Coffee", synonyms: [] }] }]);
    expect(logged("survey.first_draft_written")[0]![2]).toMatchObject({ questions: 1, issues: 1 });
  });

  it("takes nothing from a proposal that only the owner may set", async () => {
    proposes({ ...proposal, closings: [{ when: { question: "recommend", is: "at_most", value: 6 }, say: "Sorry." }], questions: [{ ...proposal.questions[0], key: "nps_score", keypad: true, sensitive: true, role: "follow_up_consent", onlyIf: { question: "x", is: "answered" } }] });
    const body = await (await ask()).json();
    expect(body.draft.closings).toEqual([]);
    expect(body.draft.questions).toEqual([draft.questions[0]]);
  });
});

describe("what a first draft is refused for", () => {
  it.each([
    [null, "invalid_body"],
    [[], "invalid_body"],
    [{}, "invalid_source"],
    [{ source: 5 }, "invalid_source"],
    [{ source: "Too short" }, "invalid_source"],
    [{ source: "x".repeat(6_001) }, "invalid_source"],
    [{ source, name: 5 }, "invalid_name"],
  ])("refuses %j before it looks who asks", async (body, code) => {
    const response = await ask(body);
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe(code);
    expect(fixture.options).not.toHaveBeenCalled();
    expect(fixture.write).not.toHaveBeenCalled();
  });

  it("refuses a body that isn't JSON", async () => {
    const response = await POST(new Request("http://localhost:3000/api/surveys/first-draft", { method: "POST", body: "source=hello" }));
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("invalid_json");
  });

  it("refuses someone who may not change surveys, and counts nothing against anyone", async () => {
    fixture.denied = true;
    expect((await ask()).status).toBe(403);
    expect(fixture.limit).not.toHaveBeenCalled();
    expect(fixture.write).not.toHaveBeenCalled();
  });

  it("says so when no model is set up, and counts nothing", async () => {
    fixture.available = false;
    const response = await ask();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "No AI model is set up to write a draft.", code: "ai_provider_unavailable" });
    expect(fixture.limit).not.toHaveBeenCalled();
    expect(fixture.record).not.toHaveBeenCalled();
  });

  it("refuses one draft too many before the model is asked", async () => {
    fixture.limit.mockRejectedValue(Object.assign(new Error("Too many first drafts were asked for. Try again later."), { status: 429, code: "survey_first_draft_rate_limited" }));
    const response = await ask();
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "Too many first drafts were asked for. Try again later.", code: "survey_first_draft_rate_limited" });
    expect(fixture.write).not.toHaveBeenCalled();
    expect(fixture.record).not.toHaveBeenCalled();
  });

  it("answers that nothing was found when the model proposes no question, and still records what the request used", async () => {
    proposes({ ...proposal, questions: [] });
    const response = await ask();
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Nothing to ask about was found in the description. Say what you want to learn, or list your questions.", code: "survey_first_draft_empty" });
    expect(fixture.record).toHaveBeenCalledWith(context, { ...usage, businessId: "business", operation: "survey.first_draft" });
    expect(logged("survey.first_draft_written")[0]![2]).toMatchObject({ questions: 0 });
  });
});

describe("a first draft the model couldn't write", () => {
  const failed = () => fixture.record.mock.calls[0]![1];

  it("answers with an Error ID, and records the failure by its category alone", async () => {
    const refused = Object.assign(new Error("Incorrect API key provided."), { statusCode: 401 });
    fixture.write.mockRejectedValue(refused);
    const response = await ask();
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toEqual({ error: "A draft couldn't be written. Try again.", code: "survey_first_draft_failed", errorId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(response.headers.get("x-error-id")).toBe(body.errorId);
    expect(fixture.record).toHaveBeenCalledTimes(1);
    expect(fixture.record.mock.calls[0]![0]).toBe(context);
    expect(failed()).toEqual({ provider: "openai", model: "summary-model", businessId: "business", operation: "survey.first_draft", latencyMs: expect.any(Number), isError: true, error: "provider_auth" });
    // The deployment's operator reads why under the same Error ID.
    expect(fixture.report).toHaveBeenCalledTimes(1);
    expect(fixture.report).toHaveBeenCalledWith(refused, { operation: "survey.first_draft", route: "/api/surveys/first-draft", errorId: body.errorId, category: "provider_auth", providerErrorStatus: 401, durationMs: expect.any(Number) });
    expect(logged("survey.first_draft_written")).toEqual([]);
  });

  it("calls a request that ran out of time a timeout", async () => {
    fixture.write.mockRejectedValue(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
    expect((await ask()).status).toBe(502);
    expect(failed()).toMatchObject({ isError: true, error: "generation_timeout" });
    expect(fixture.report.mock.calls[0]![1]).toMatchObject({ category: "generation_timeout" });
  });

  it("reports an answer that isn't a survey by its kind alone, because the SDK's error repeats the answer", async () => {
    const unread = new NoObjectGeneratedError({
      message: "No object generated: response did not match schema.",
      text: '{"purpose":"To hear about your Kitsilano visit"}',
      cause: new Error('Type validation failed: Value: {"purpose":"To hear about your Kitsilano visit"}.'),
      response: { id: "response", timestamp: new Date(0), modelId: "summary-model" },
      usage: { inputTokens: 700, outputTokens: 20, totalTokens: 720 } as never,
      finishReason: "stop",
    });
    fixture.write.mockRejectedValue(unread);
    expect((await ask()).status).toBe(502);
    expect(failed()).toMatchObject({ isError: true, error: "invalid_response" });
    const [reported, properties] = fixture.report.mock.calls[0]! as [Error, Record<string, unknown>];
    expect(reported).not.toBe(unread);
    expect(properties).toMatchObject({ category: "invalid_response" });
    expect(JSON.stringify([reported.message, reported.cause, properties, fixture.record.mock.calls, fixture.log.mock.calls])).not.toContain("Kitsilano");
  });

  it("reports nothing when the owner stopped waiting", async () => {
    const stop = new AbortController();
    fixture.write.mockImplementation(async () => {
      stop.abort();
      throw Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
    });
    const response = await ask({ source }, { signal: stop.signal });
    expect(response.status).toBe(499);
    expect(failed()).toMatchObject({ isError: true, error: "generation_canceled" });
    expect(fixture.report).not.toHaveBeenCalled();
  });
});

describe("a first draft whose generation can't be recorded", () => {
  it("is answered all the same, with a warning in the log", async () => {
    fixture.record.mockRejectedValue(new Error("connection refused"));
    const response = await ask();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ draft, omitted: 0 });
    expect(logged("survey.first_draft_generation_unrecorded")).toEqual([["warn", "survey.first_draft_generation_unrecorded", { error: "Error" }]]);
  });
});
