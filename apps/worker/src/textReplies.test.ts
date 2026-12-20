import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TextReplyWriter, TextReplyWriting } from "@lobbystack/agent-core";
import type { JobEnvelope } from "@lobbystack/contracts";
import { getCachedReceptionistSnapshot, holdTextReplyUsage, loadTextReplyWork, phoneNumberOwnReceptionist, queueOperatorAlert, recordAiGenerationEvent, recordAiTrace, recordAssistantOptOut, recordQuietTextReply, saveTextReply, startTextReplyWriting, unansweredTextAlert, type TextReplyWork } from "@lobbystack/domain";
import { demoSnapshot, receptionistsAreListings } from "@lobbystack/shared";
import { reportError } from "@lobbystack/telemetry/node";

vi.mock("@lobbystack/domain", async (importOriginal) => ({
  ...await importOriginal<typeof import("@lobbystack/domain")>(),
  loadTextReplyWork: vi.fn(),
  getCachedReceptionistSnapshot: vi.fn(),
  phoneNumberOwnReceptionist: vi.fn(),
  holdTextReplyUsage: vi.fn(),
  startTextReplyWriting: vi.fn(async () => true),
  recordQuietTextReply: vi.fn(async () => true),
  saveTextReply: vi.fn(),
  recordAssistantOptOut: vi.fn(async () => true),
  recordAiGenerationEvent: vi.fn(async () => "event"),
  recordAiTrace: vi.fn(async () => "trace"),
  queueOperatorAlert: vi.fn(async () => []),
}));
vi.mock("@lobbystack/shared", async (importOriginal) => ({ ...await importOriginal<typeof import("@lobbystack/shared")>(), receptionistsAreListings: vi.fn(() => false) }));
vi.mock("@lobbystack/telemetry/node", async (importOriginal) => ({ ...await importOriginal<typeof import("@lobbystack/telemetry/node")>(), reportError: vi.fn(async () => undefined) }));

import { handleJob } from "./handlers";
import { runTextReplyJob } from "./textReplies";

// The sms.answer job with the domain and the model stubbed: what it decides,
// what it saves and what it logs. The domain's side runs against PostgreSQL
// in packages/domain/src/server/textReplies/job.integration.test.ts, and the
// model's in agent-core's textReplyWriter.test.ts.

const domain = { db: undefined as never };
const businessId = randomUUID();
const conversationId = randomUUID();
const messageId = randomUUID();
const receptionistId = randomUUID();
const replyMessageId = randomUUID();
const keys = { businessId, conversationId, messageId, receptionistId };
const ids = { businessId, conversationId, messageId };
const texter = "+14165550134";
const number = "+16045550199";

function job(payload: Record<string, unknown> = { messageId, hasMedia: false, to: number }): JobEnvelope {
  return { jobId: randomUUID(), type: "sms.answer", queue: "default", businessId, payload, trace: {}, idempotencyKey: `message:${messageId}:answer`, scheduled: false };
}

function work(change: Partial<TextReplyWork["decision"]> = {}): TextReplyWork {
  return {
    messageId,
    conversationId,
    receptionistId,
    texterPhone: texter,
    decision: {
      mode: "always",
      receptionistAnswers: true,
      text: { body: "Are you open Saturday?", createdAt: new Date(Date.now() - 10_000), hasMedia: false, pictures: 0, wordsSinceReply: true },
      newerText: false,
      automationState: "ai_active",
      texterPhone: texter,
      texterIsOwnNumber: false,
      businessNumber: number,
      reachable: true,
      answered: { conversationHour: 0, conversationDay: 0, businessDay: 0, deploymentDay: 0 },
      loop: { repeated: false, fast: false },
      ...change,
    },
    history: [{ role: "user", content: "Are you open Saturday?" }],
    firstReply: true,
    textConsent: "not_asked",
    textCode: null,
    pictures: [],
    unansweredFiles: 0,
    inFlight: false,
    seenReplies: [],
  };
}

const usage = { provider: "openai", model: "gpt-test", latencyMs: 2_400, inputTokens: 1_200, outputTokens: 40 };
const trace = { instructions: "Answer texts.", input: "Customer: Are you open Saturday?", steps: [{ toolCalls: [], toolResults: [], text: "Yes, 9 to 1." }] };
const answered: TextReplyWriting = { outcome: { kind: "reply", sms: { text: "Maple Family Clinic's AI assistant: Yes, 9 to 1.", segments: 1, removedAddresses: 0, labeled: true, cut: false, links: 0 } }, usage, trace: { ...trace, output: "Maple Family Clinic's AI assistant: Yes, 9 to 1." }, toolNames: ["getBusinessHours"], acted: false, finishReason: "stop" };

function writer(writing: TextReplyWriting = answered): TextReplyWriter & { write: ReturnType<typeof vi.fn> } {
  return { modelId: { provider: "openai", model: "gpt-test" }, write: vi.fn(async () => writing) };
}

/** The JSON lines the worker logged at one level. */
function lines(spy: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return spy.mock.calls.flatMap(([line]) => { try { return [JSON.parse(String(line)) as Record<string, unknown>]; } catch { return []; } });
}

let info: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
  vi.stubEnv("APP_BASE_URL", "");
  vi.mocked(loadTextReplyWork).mockResolvedValue(work());
  vi.mocked(getCachedReceptionistSnapshot).mockResolvedValue(demoSnapshot);
  vi.mocked(holdTextReplyUsage).mockResolvedValue({ allowed: true, errorCode: null, usageEventId: randomUUID(), syncNeeded: false, periodKey: "2026-12", plan: "starter", quantity: 1 });
  vi.mocked(saveTextReply).mockResolvedValue({ saved: true, replyMessageId });
  vi.mocked(startTextReplyWriting).mockResolvedValue(true);
  vi.mocked(recordQuietTextReply).mockResolvedValue(true);
  vi.mocked(recordAssistantOptOut).mockResolvedValue(true);
  vi.mocked(receptionistsAreListings).mockReturnValue(false);
  info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("sms.answer", () => {
  it("answers the text with the conversation's receptionist and saves the reply, its generation event and its trace", async () => {
    const textReplyWriter = writer();
    await expect(handleJob(job(), { domain, textReplyWriter })).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(holdTextReplyUsage).toHaveBeenCalledExactlyOnceWith(domain, { businessId, messageId, recordedAt: expect.any(Date) });
    expect(getCachedReceptionistSnapshot).toHaveBeenCalledWith(domain, { businessId, receptionistId, cameFromReceptionistId: null });
    expect(textReplyWriter.write).toHaveBeenCalledExactlyOnceWith({ context: { domain, snapshot: demoSnapshot, conversationId, callerPhone: texter }, history: [{ role: "user", content: "Are you open Saturday?" }], firstReply: true, hasMedia: false, textConsent: "not_asked" });
    expect(saveTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, body: "Maple Family Clinic's AI assistant: Yes, 9 to 1.", segments: 1, passToTeam: undefined });
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, expect.objectContaining({ ...usage, businessId, operation: "text.reply", conversationId, messageId: replyMessageId, traceId: expect.any(String) }));
    expect(vi.mocked(recordAiGenerationEvent).mock.calls[0]![1]).not.toHaveProperty("isError");
    expect(recordAiTrace).toHaveBeenCalledWith(domain, expect.objectContaining({ businessId, kind: "chat_reply", channel: "sms", conversationId, messageId: replyMessageId, model: "gpt-test", snapshot: demoSnapshot, input: trace.input, output: "Maple Family Clinic's AI assistant: Yes, 9 to 1.", usage: { inputTokens: 1_200, outputTokens: 40 }, durationMs: 2_400 }));
    // The log line names the text and what came of it, never its words or the number.
    expect(lines(info)).toEqual([{ level: "info", message: "text_reply.answered", ...ids, replyMessageId, segments: 1, passedToTeam: false, labeled: true, cut: false, removedAddresses: 0, links: 0, durationMs: 2_400, modelSteps: 1, tools: ["getBusinessHours"], finishReason: "stop", inputTokens: 1_200, outputTokens: 40 }]);
    expect(JSON.stringify(info.mock.calls)).not.toContain(texter);
    expect(JSON.stringify(info.mock.calls)).not.toContain("Saturday");
  });

  it("texts package links to the deployment's own download page at APP_BASE_URL, and none without an address a phone can open", async () => {
    vi.stubEnv("APP_BASE_URL", "https://app.example.test/dashboard/");
    const linked = writer({ ...answered, outcome: { kind: "reply", sms: { text: "Here it is.\n\nMove-in package: https://app.example.test/d/tok", segments: 1, removedAddresses: 0, labeled: false, cut: false, links: 1 } }, toolNames: ["shareInfoPackageLink"] });
    await handleJob(job(), { domain, textReplyWriter: linked });
    const { packageLinkUrl } = linked.write.mock.calls[0]![0] as { packageLinkUrl?: (token: string) => string };
    expect(packageLinkUrl?.("tok_abc-123")).toBe("https://app.example.test/d/tok_abc-123");
    expect(saveTextReply).toHaveBeenCalledWith(domain, expect.objectContaining({ body: "Here it is.\n\nMove-in package: https://app.example.test/d/tok" }));
    expect(lines(info)).toEqual([expect.objectContaining({ message: "text_reply.answered", links: 1, tools: ["shareInfoPackageLink"] })]);
    expect(JSON.stringify(info.mock.calls)).not.toContain("/d/tok");

    // A link is a bearer token: plain http only for one's own computer.
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
    const local = writer();
    await handleJob(job(), { domain, textReplyWriter: local });
    expect((local.write.mock.calls[0]![0] as { packageLinkUrl?: (token: string) => string }).packageLinkUrl?.("tok")).toBe("http://localhost:3000/d/tok");

    for (const address of ["", "localhost:3000", "ftp://files.example.test", "http://app.example.test"]) {
      vi.stubEnv("APP_BASE_URL", address);
      const plain = writer();
      await handleJob(job(), { domain, textReplyWriter: plain });
      expect(plain.write.mock.calls[0]![0]).not.toHaveProperty("packageLinkUrl");
    }
  });

  it("stays quiet with today's alert, never running the model, when the deployment's switch went off", async () => {
    vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "false");
    const textReplyWriter = writer();
    await expect(handleJob(job(), { domain, textReplyWriter })).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "quiet", reason: "switched_off", alert: "today", now: expect.any(Date) });
    expect(textReplyWriter.write).not.toHaveBeenCalled();
    expect(lines(info)).toEqual([{ level: "info", message: "text_reply.quiet", ...ids, reason: "switched_off" }]);
  });

  it("stays quiet with the allowance's alert, never running the model, once the business's replies are used up", async () => {
    vi.mocked(holdTextReplyUsage).mockResolvedValue({ allowed: false, errorCode: "ai_sms_limit_reached", syncNeeded: false, periodKey: "2026-12", plan: "free_cloud" });
    const textReplyWriter = writer();
    await expect(handleJob(job(), { domain, textReplyWriter })).resolves.toEqual({ status: "completed", entityId: messageId });
    // The plan says when more replies come, which the team's alert tells it.
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "quiet", reason: "allowance_used", alert: "allowance", plan: "free_cloud", now: expect.any(Date) });
    expect(getCachedReceptionistSnapshot).not.toHaveBeenCalled();
    expect(startTextReplyWriting).not.toHaveBeenCalled();
    expect(textReplyWriter.write).not.toHaveBeenCalled();
    expect(lines(info)).toEqual([{ level: "info", message: "text_reply.quiet", ...ids, reason: "allowance_used" }]);
  });

  it("holds nothing for a text it doesn't answer", async () => {
    vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "false");
    await handleJob(job(), { domain, textReplyWriter: writer() });
    expect(holdTextReplyUsage).not.toHaveBeenCalled();
  });

  it("stays quiet without a text model, and over a cap with the cap's alert", async () => {
    await handleJob(job(), { domain });
    expect(recordQuietTextReply).toHaveBeenCalledWith(domain, expect.objectContaining({ reason: "no_model", alert: "today" }));
    vi.mocked(loadTextReplyWork).mockResolvedValue(work({ answered: { conversationHour: 20, conversationDay: 20, businessDay: 20, deploymentDay: 20 } }));
    await handleJob(job(), { domain, textReplyWriter: writer() });
    expect(recordQuietTextReply).toHaveBeenLastCalledWith(domain, expect.objectContaining({ reason: "cap_conversation_hour", alert: "cap" }));
  });

  it("stops at the deployment's cap, 2,000 a day unless AI_TEXT_REPLIES_PER_DAY says otherwise, and warns the operator", async () => {
    const textReplyWriter = writer();
    vi.mocked(loadTextReplyWork).mockResolvedValue(work({ answered: { conversationHour: 0, conversationDay: 0, businessDay: 0, deploymentDay: 1_999 } }));
    await handleJob(job(), { domain, textReplyWriter });
    expect(textReplyWriter.write).toHaveBeenCalledOnce();

    vi.mocked(loadTextReplyWork).mockResolvedValue(work({ answered: { conversationHour: 0, conversationDay: 0, businessDay: 0, deploymentDay: 2_000 } }));
    await handleJob(job(), { domain, textReplyWriter });
    expect(recordQuietTextReply).toHaveBeenLastCalledWith(domain, { ...keys, outcome: "quiet", reason: "cap_deployment_day", alert: "deployment", now: expect.any(Date) });

    vi.stubEnv("AI_TEXT_REPLIES_PER_DAY", "40");
    vi.mocked(loadTextReplyWork).mockResolvedValue(work({ answered: { conversationHour: 0, conversationDay: 0, businessDay: 0, deploymentDay: 40 } }));
    await handleJob(job(), { domain, textReplyWriter });
    expect(textReplyWriter.write).toHaveBeenCalledOnce();
    expect(holdTextReplyUsage).toHaveBeenCalledOnce();
    expect(recordQuietTextReply).toHaveBeenLastCalledWith(domain, expect.objectContaining({ reason: "cap_deployment_day", alert: "deployment" }));
    expect(lines(warn).filter((line) => line.message === "text_reply.quiet")).toEqual([
      { level: "warn", message: "text_reply.quiet", ...ids, reason: "cap_deployment_day" },
      { level: "warn", message: "text_reply.quiet", ...ids, reason: "cap_deployment_day" },
    ]);
  });

  it("skips a text the business doesn't have, or one another run of the job already recorded", async () => {
    vi.mocked(loadTextReplyWork).mockResolvedValue(null);
    await expect(handleJob(job(), { domain, textReplyWriter: writer() })).resolves.toEqual({ status: "skipped", entityId: messageId });
    await expect(handleJob(job({ messageId: "not-a-message" }), { domain, textReplyWriter: writer() })).resolves.toEqual({ status: "skipped" });
    vi.mocked(loadTextReplyWork).mockResolvedValue(work({ mode: "off" }));
    vi.mocked(recordQuietTextReply).mockResolvedValue(false);
    await expect(handleJob(job(), { domain, textReplyWriter: writer() })).resolves.toEqual({ status: "skipped", entityId: messageId });
    expect(lines(info)).toEqual([]);
  });

  it("names the number's own listing where receptionists are listings, so the default answering for a sold one knows it", async () => {
    vi.mocked(receptionistsAreListings).mockReturnValue(true);
    const listing = randomUUID();
    vi.mocked(phoneNumberOwnReceptionist).mockResolvedValue(listing);
    await handleJob(job(), { domain, textReplyWriter: writer() });
    expect(phoneNumberOwnReceptionist).toHaveBeenCalledWith(domain, { businessId, e164: number });
    await expect(vi.mocked(getCachedReceptionistSnapshot).mock.calls[0]![1].cameFromReceptionistId).resolves.toBe(listing);
  });

  it("tells the receptionist about a code in the texts, and names its listing where receptionists are listings, instead of the number's", async () => {
    const listing = randomUUID();
    const textCode = { receptionistId: listing, code: "K7M3QX", kind: "sign" as const };
    vi.mocked(loadTextReplyWork).mockResolvedValue({ ...work(), textCode });
    const coded = writer();
    await handleJob(job(), { domain, textReplyWriter: coded });
    expect(coded.write).toHaveBeenCalledWith(expect.objectContaining({ textCode }));
    expect(vi.mocked(getCachedReceptionistSnapshot).mock.calls[0]![1].cameFromReceptionistId).toBeNull();

    vi.mocked(getCachedReceptionistSnapshot).mockClear();
    vi.mocked(receptionistsAreListings).mockReturnValue(true);
    vi.mocked(phoneNumberOwnReceptionist).mockResolvedValue(randomUUID());
    await handleJob(job(), { domain, textReplyWriter: writer() });
    expect(phoneNumberOwnReceptionist).not.toHaveBeenCalled();
    await expect(Promise.resolve(vi.mocked(getCachedReceptionistSnapshot).mock.calls[0]![1].cameFromReceptionistId)).resolves.toBe(listing);
  });

  it("opts the customer out instead of replying when they asked in their own words", async () => {
    await handleJob(job(), { domain, textReplyWriter: writer({ ...answered, outcome: { kind: "opt_out", language: "fr" } }) });
    expect(recordAssistantOptOut).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, language: "fr" });
    expect(saveTextReply).not.toHaveBeenCalled();
    expect(lines(info)).toEqual([{ level: "info", message: "text_reply.quiet", ...ids, reason: "opted_out" }]);
  });

  it("gives the receptionist the customer's answer on file about texts about their appointments, and saves a new answer with the reply that confirms it", async () => {
    vi.mocked(loadTextReplyWork).mockResolvedValue({ ...work(), textConsent: "declined" });
    const agreed = writer({ ...answered, outcome: { kind: "reply", sms: { text: "Done: you'll get a reminder the day before.", segments: 1, removedAddresses: 0, labeled: false, cut: false, links: 0 }, textPreference: "agreed" }, toolNames: ["recordTextPreference"] });
    await handleJob(job(), { domain, textReplyWriter: agreed });
    expect(agreed.write).toHaveBeenCalledWith(expect.objectContaining({ textConsent: "declined" }));
    expect(saveTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, body: "Done: you'll get a reminder the day before.", segments: 1, passToTeam: undefined, textPreference: "agreed" });
    expect(lines(info)).toEqual([expect.objectContaining({ message: "text_reply.answered", textPreference: "agreed", tools: ["recordTextPreference"] })]);
  });

  it("passes the conversation to the team with the reply when the customer asked for a person", async () => {
    const passToTeam = { reason: "A question about a bill" };
    await handleJob(job(), { domain, textReplyWriter: writer({ ...answered, outcome: { kind: "reply", sms: { text: "Someone from the team will text you back.", segments: 1, removedAddresses: 0, labeled: false, cut: false, links: 0 }, passToTeam } }) });
    expect(saveTextReply).toHaveBeenCalledWith(domain, expect.objectContaining({ body: "Someone from the team will text you back.", passToTeam }));
    expect(lines(info)[0]).toMatchObject({ message: "text_reply.answered", passedToTeam: true });
  });

  it("logs why the receptionist stayed quiet when saving finds the team took over meanwhile", async () => {
    vi.mocked(saveTextReply).mockResolvedValue({ saved: false, reason: "team_has_it" });
    await handleJob(job(), { domain, textReplyWriter: writer() });
    expect(lines(info)).toEqual([{ level: "info", message: "text_reply.quiet", ...ids, reason: "team_has_it" }]);
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, expect.objectContaining({ messageId: undefined }));
  });

  it("records a failed reply with the team's alerts, reports it and marks its generation event as an error", async () => {
    const failure = { category: "provider_unavailable" as const, error: new Error("Overloaded"), providerErrorStatus: 503 };
    await handleJob(job(), { domain, textReplyWriter: writer({ outcome: { kind: "failed", reason: "generation_failed" }, failure, usage, trace, toolNames: [], acted: false }) });
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "failed", reason: "generation_failed" });
    expect(lines(warn)).toEqual([{ level: "warn", message: "text_reply.failed", ...ids, reason: "generation_failed", category: "provider_unavailable" }]);
    expect(reportError).toHaveBeenCalledWith(failure.error, expect.objectContaining({ operation: "text.reply", ...ids, category: "provider_unavailable", providerErrorStatus: 503 }));
    expect(recordAiGenerationEvent).toHaveBeenCalledWith(domain, expect.objectContaining({ isError: true, error: "provider_unavailable" }));
    expect(recordAiTrace).toHaveBeenCalledWith(domain, expect.objectContaining({ failed: true }));
  });

  it("records a failure when the business's snapshot can't be read, without running the model", async () => {
    vi.mocked(getCachedReceptionistSnapshot).mockResolvedValue(null);
    const textReplyWriter = writer();
    await expect(handleJob(job(), { domain, textReplyWriter })).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(textReplyWriter.write).not.toHaveBeenCalled();
    expect(recordQuietTextReply).toHaveBeenCalledWith(domain, { ...keys, outcome: "failed", reason: "no_snapshot" });
    expect(lines(warn)).toEqual([{ level: "warn", message: "text_reply.failed", ...ids, reason: "no_snapshot" }]);
  });

  it("tries again while nothing has acted on the text, and the last try tells the team", async () => {
    const outage = new Error("connection terminated");
    vi.mocked(getCachedReceptionistSnapshot).mockRejectedValue(outage);
    const textReplyWriter = writer();
    await expect(handleJob(job(), { domain, textReplyWriter }, { isFinalAttempt: false })).rejects.toBe(outage);
    expect(recordQuietTextReply).not.toHaveBeenCalled();
    await expect(handleJob(job(), { domain, textReplyWriter }, { isFinalAttempt: true })).rejects.toBe(outage);
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "failed", reason: "job_failed" });
    expect(textReplyWriter.write).not.toHaveBeenCalled();
  });

  it("tells the team on the last try when the text can't even be read, as before replies", async () => {
    const outage = new Error("connection terminated");
    vi.mocked(loadTextReplyWork).mockRejectedValue(outage);
    const textReplyWriter = writer();
    await expect(handleJob(job(), { domain, textReplyWriter }, { isFinalAttempt: false })).rejects.toBe(outage);
    expect(queueOperatorAlert).not.toHaveBeenCalled();
    await expect(handleJob(job(), { domain, textReplyWriter }, { isFinalAttempt: true })).rejects.toBe(outage);
    expect(queueOperatorAlert).toHaveBeenCalledExactlyOnceWith(domain, unansweredTextAlert(businessId, messageId));
    expect(lines(warn)).toEqual([{ level: "warn", message: "text_reply.failed", businessId, messageId, reason: "job_failed" }]);
    expect(textReplyWriter.write).not.toHaveBeenCalled();
  });

  it("records a failure and never tries again when writing the reply throws, since the model may have run", async () => {
    const broken = new Error("The writer broke.");
    const textReplyWriter = { modelId: { provider: "openai", model: "gpt-test" }, write: vi.fn(async () => { throw broken; }) };
    await expect(handleJob(job(), { domain, textReplyWriter }, { isFinalAttempt: false })).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(textReplyWriter.write).toHaveBeenCalledOnce();
    expect(saveTextReply).not.toHaveBeenCalled();
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "failed", reason: "generation_failed" });
    expect(reportError).toHaveBeenCalledWith(broken, { operation: "text.reply", ...ids, stage: "write_reply" });
    expect(lines(warn)).toEqual([{ level: "warn", message: "text_reply.failed", ...ids, reason: "generation_failed" }]);
  });

  it("waits a few seconds while the reply to an older text of the conversation is still being written, never holding or writing meanwhile", async () => {
    vi.mocked(loadTextReplyWork).mockResolvedValue({ ...work(), inFlight: true });
    const textReplyWriter = writer();
    const before = Date.now();
    const result = await runTextReplyJob({ domain, textReplyWriter }, job());
    const after = Date.now();
    expect(result).toEqual({ status: "deferred", entityId: messageId, retryAt: expect.any(Date) });
    const retryAt = result.status === "deferred" ? result.retryAt.getTime() : 0;
    expect(retryAt).toBeGreaterThanOrEqual(before + 3_000);
    expect(retryAt).toBeLessThanOrEqual(after + 3_000);
    expect(holdTextReplyUsage).not.toHaveBeenCalled();
    expect(textReplyWriter.write).not.toHaveBeenCalled();
    expect(recordQuietTextReply).not.toHaveBeenCalled();
    expect(lines(info)).toEqual([{ level: "info", message: "text_reply.waiting", ...ids }]);
  });

  it("saves the reply with whether its tools acted, and with the replies the receptionist read after the texts they answered", async () => {
    const seen = randomUUID();
    vi.mocked(loadTextReplyWork).mockResolvedValue({ ...work(), seenReplies: [seen] });
    await handleJob(job(), { domain, textReplyWriter: writer({ ...answered, toolNames: ["findAvailability", "bookAppointment"], acted: true }) });
    expect(saveTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, body: "Maple Family Clinic's AI assistant: Yes, 9 to 1.", segments: 1, passToTeam: undefined, acted: true, tools: ["findAvailability", "bookAppointment"], seen: [seen] });
  });

  it("hands the conversation to the team when the reply failed after its tools acted, as the receptionist can't read back what it did", async () => {
    const failure = { category: "provider_unavailable" as const, error: new Error("Overloaded"), providerErrorStatus: 503 };
    await handleJob(job(), { domain, textReplyWriter: writer({ outcome: { kind: "failed", reason: "generation_failed" }, failure, usage, trace, toolNames: ["bookAppointment"], acted: true }) });
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "failed", reason: "generation_failed", acted: true, tools: ["bookAppointment"] });
    expect(lines(warn)).toEqual([{ level: "warn", message: "text_reply.failed", ...ids, reason: "generation_failed", category: "provider_unavailable", acted: true }]);
  });

  it("never runs the model twice: a save that keeps failing is retried in the job, then reported, and the team still hears of the text", async () => {
    const outage = new Error("connection terminated");
    vi.mocked(saveTextReply).mockRejectedValueOnce(outage).mockResolvedValueOnce({ saved: true, replyMessageId });
    const textReplyWriter = writer();
    await expect(runTextReplyJob({ domain, textReplyWriter, saveRetryDelaysMs: [0, 0, 0] }, job())).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(saveTextReply).toHaveBeenCalledTimes(2);
    expect(lines(info)[0]).toMatchObject({ message: "text_reply.answered" });

    vi.mocked(saveTextReply).mockReset().mockRejectedValue(outage);
    await expect(runTextReplyJob({ domain, textReplyWriter, saveRetryDelaysMs: [0, 0, 0] }, job())).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(saveTextReply).toHaveBeenCalledTimes(4);
    expect(textReplyWriter.write).toHaveBeenCalledTimes(2);
    expect(lines(error)).toContainEqual({ level: "error", message: "text_reply.unsaved", ...ids, outcome: "reply", errorType: "Error" });
    expect(reportError).toHaveBeenCalledWith(outage, { operation: "text.reply", ...ids, stage: "save_reply" });
    // The failure is recorded on its own, which alerts the team, so the text isn't lost.
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "failed", reason: "save_failed" });
    expect(lines(warn)).toContainEqual({ level: "warn", message: "text_reply.failed", ...ids, reason: "save_failed" });
  });

  it("marks the text's run writing just before the model runs, and leaves a text another try is already writing", async () => {
    const textReplyWriter = writer();
    await handleJob(job(), { domain, textReplyWriter });
    expect(startTextReplyWriting).toHaveBeenCalledExactlyOnceWith(domain, keys);
    expect(vi.mocked(startTextReplyWriting).mock.invocationCallOrder[0]).toBeGreaterThan(vi.mocked(holdTextReplyUsage).mock.invocationCallOrder[0]!);
    expect(vi.mocked(startTextReplyWriting).mock.invocationCallOrder[0]).toBeLessThan(textReplyWriter.write.mock.invocationCallOrder[0]!);

    vi.mocked(startTextReplyWriting).mockResolvedValue(false);
    const second = writer();
    await expect(handleJob(job(), { domain, textReplyWriter: second })).resolves.toEqual({ status: "skipped", entityId: messageId });
    expect(second.write).not.toHaveBeenCalled();
    expect(recordQuietTextReply).not.toHaveBeenCalled();
    expect(lines(info).at(-1)).toEqual({ level: "info", message: "text_reply.skipped", ...ids, reason: "writing_elsewhere" });
  });

  it("tries again when the mark can't be saved, as nothing has acted on the text yet", async () => {
    const outage = new Error("connection terminated");
    vi.mocked(startTextReplyWriting).mockRejectedValue(outage);
    const textReplyWriter = writer();
    await expect(handleJob(job(), { domain, textReplyWriter }, { isFinalAttempt: false })).rejects.toBe(outage);
    expect(textReplyWriter.write).not.toHaveBeenCalled();
    expect(recordQuietTextReply).not.toHaveBeenCalled();
  });

  it("records a reply whose try stopped while the model wrote as failed, never running the model again", async () => {
    vi.mocked(loadTextReplyWork).mockResolvedValue({ interrupted: true, messageId, conversationId, receptionistId });
    const textReplyWriter = writer();
    await expect(handleJob(job(), { domain, textReplyWriter })).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "failed", reason: "interrupted" });
    expect(holdTextReplyUsage).not.toHaveBeenCalled();
    expect(startTextReplyWriting).not.toHaveBeenCalled();
    expect(textReplyWriter.write).not.toHaveBeenCalled();
    expect(lines(warn)).toEqual([{ level: "warn", message: "text_reply.failed", ...ids, reason: "interrupted" }]);
  });

  it("tells the team what the receptionist did when what came of it can't be saved", async () => {
    vi.mocked(saveTextReply).mockRejectedValue(new Error("connection terminated"));
    await runTextReplyJob({ domain, textReplyWriter: writer({ ...answered, toolNames: ["findAvailability", "bookAppointment"], acted: true }), saveRetryDelaysMs: [0] }, job());
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "failed", reason: "save_failed", acted: true, tools: ["findAvailability", "bookAppointment"] });
    expect(lines(warn)).toContainEqual({ level: "warn", message: "text_reply.failed", ...ids, reason: "save_failed", acted: true });
  });

  it("warns the operator, and still completes, when the generation event or the trace can't be recorded", async () => {
    vi.mocked(recordAiGenerationEvent).mockRejectedValueOnce(new Error("connection terminated"));
    vi.mocked(recordAiTrace).mockRejectedValueOnce(new Error("connection terminated"));
    await expect(handleJob(job(), { domain, textReplyWriter: writer() })).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(saveTextReply).toHaveBeenCalledOnce();
    expect(lines(warn)).toEqual([{ level: "warn", message: "text_reply.generation_unrecorded", ...ids }, { level: "warn", message: "text_reply.trace_unsaved", ...ids }]);
  });
});

describe("sms.answer and the pictures customers text", () => {
  const sid = (prefix: "MM" | "ME") => `${prefix}${randomUUID().replace(/-/g, "")}`;
  const textSid = sid("MM");
  const picture = (contentType = "image/jpeg") => ({ messageSid: textSid, mediaSid: sid("ME"), contentType });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5]);
  /** A text of only pictures, as loadTextReplyWork reads it. */
  const pictureText = (pictures: TextReplyWork["pictures"], unansweredFiles = pictures.length): TextReplyWork => ({
    ...work({ text: { body: "", createdAt: new Date(Date.now() - 10_000), hasMedia: true, pictures: pictures.length, wordsSinceReply: false } }),
    history: [{ role: "user", content: pictures.map(() => "[picture]").join(" ") }],
    pictures,
    unansweredFiles,
  });
  /** Twilio serving each picture by its SID: its bytes, none when it's gone, or an error. */
  const twilio = (files: Record<string, Uint8Array | null | Error>) => ({
    sendSms: vi.fn(async () => ({ providerMessageId: sid("MM") })),
    fetchMessageMedia: vi.fn(async (input: { messageSid: string; mediaSid: string; maxBytes: number }) => {
      const file = files[input.mediaSid];
      if (file instanceof Error) throw file;
      return file ? { body: file, contentType: "image/jpeg" } : null;
    }),
  });
  const pictureJob = () => job({ messageId, hasMedia: true, to: number });

  it("looks at the pictures since the last reply where AI_TEXT_REPLIES_PICTURES is on, each up to 5 MB, and answers a picture without words", async () => {
    vi.stubEnv("AI_TEXT_REPLIES_PICTURES", "true");
    const photo = picture();
    const scan = picture("image/png");
    vi.mocked(loadTextReplyWork).mockResolvedValue(pictureText([photo, scan]));
    const media = twilio({ [photo.mediaSid]: jpeg, [scan.mediaSid]: png });
    const textReplyWriter = writer();
    await expect(handleJob(pictureJob(), { domain, textReplyWriter, twilio: media })).resolves.toEqual({ status: "completed", entityId: messageId });
    expect(media.fetchMessageMedia).toHaveBeenCalledTimes(2);
    expect(media.fetchMessageMedia).toHaveBeenCalledWith({ messageSid: textSid, mediaSid: photo.mediaSid, maxBytes: 5 * 1024 * 1024 });
    expect(textReplyWriter.write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ history: [{ role: "user", content: "[picture] [picture]" }], hasMedia: false, pictures: [{ data: jpeg, mediaType: "image/jpeg" }, { data: png, mediaType: "image/png" }] }));
    expect(saveTextReply).toHaveBeenCalledOnce();
    // The log line counts the pictures the receptionist looked at, and holds none.
    expect(lines(info)).toEqual([expect.objectContaining({ message: "text_reply.answered", pictures: 2 })]);
    expect(lines(warn)).toEqual([]);
  });

  it("never fetches a picture where the variable is off: a picture without words stays the team's, and a reply to words knows of the picture it can't see", async () => {
    const photo = picture();
    vi.mocked(loadTextReplyWork).mockResolvedValue(pictureText([photo]));
    const media = twilio({ [photo.mediaSid]: jpeg });
    const textReplyWriter = writer();
    await handleJob(pictureJob(), { domain, textReplyWriter, twilio: media });
    expect(recordQuietTextReply).toHaveBeenCalledExactlyOnceWith(domain, { ...keys, outcome: "quiet", reason: "media_only", alert: "today", now: expect.any(Date) });
    expect(textReplyWriter.write).not.toHaveBeenCalled();

    // Words after the picture: the latest text has none, the one before it had a picture.
    vi.mocked(loadTextReplyWork).mockResolvedValue({ ...work(), history: [{ role: "user", content: "[picture]" }, { role: "user", content: "Is this the right form?" }], pictures: [photo], unansweredFiles: 1 });
    await handleJob(job(), { domain, textReplyWriter, twilio: media });
    expect(textReplyWriter.write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hasMedia: true }));
    expect(textReplyWriter.write.mock.calls[0]![0]).not.toHaveProperty("pictures");
    expect(media.fetchMessageMedia).not.toHaveBeenCalled();
  });

  it("answers without a picture it couldn't load, tells the receptionist so, and warns the operator with counts and reasons only", async () => {
    vi.stubEnv("AI_TEXT_REPLIES_PICTURES", "true");
    const photo = picture();
    const gone = picture();
    const mislabeled = picture("image/png");
    vi.mocked(loadTextReplyWork).mockResolvedValue(pictureText([photo, gone, mislabeled]));
    const media = twilio({ [photo.mediaSid]: jpeg, [gone.mediaSid]: null, [mislabeled.mediaSid]: jpeg });
    const loaded = writer();
    await handleJob(pictureJob(), { domain, textReplyWriter: loaded, twilio: media });
    expect(loaded.write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hasMedia: true, pictures: [{ data: jpeg, mediaType: "image/jpeg" }] }));
    expect(lines(warn)).toEqual([{ level: "warn", message: "text_reply.pictures_unread", ...ids, pictures: 3, unread: 2, reasons: ["gone", "not_a_picture"] }]);

    // Too large, Twilio refusing, or no Twilio at all: none to see, and the reply still goes out.
    const large = picture();
    const refused = picture();
    vi.mocked(loadTextReplyWork).mockResolvedValue(pictureText([large, refused]));
    const tooLarge = Object.assign(new Error("The media file is larger than 5242880 bytes."), { name: "TwilioMediaTooLargeError" });
    const none = writer();
    await handleJob(pictureJob(), { domain, textReplyWriter: none, twilio: twilio({ [large.mediaSid]: tooLarge, [refused.mediaSid]: new Error("Twilio answered 401 for a text's media file.") }) });
    expect(none.write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hasMedia: true, pictures: [] }));
    await handleJob(pictureJob(), { domain, textReplyWriter: none });
    expect(lines(warn).slice(1)).toEqual([
      { level: "warn", message: "text_reply.pictures_unread", ...ids, pictures: 2, unread: 2, reasons: ["fetch_failed", "too_large"] },
      { level: "warn", message: "text_reply.pictures_unread", ...ids, pictures: 2, unread: 2, reasons: ["no_twilio"] },
    ]);
    expect(saveTextReply).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(textSid);
  });
});
