import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), enqueue: vi.fn(), surveyResponses: vi.fn() }));
vi.mock("@lobbystack/db", async (original) => ({
  ...(await original<typeof import("@lobbystack/db")>()),
  withBusinessTransaction: mocks.transaction, enqueueOutbox: mocks.enqueue,
}));
vi.mock("./notifications", () => ({ queueOperatorAlertInTransaction: vi.fn() }));
// What it deletes, and what becomes of a deleted response's repeats, is checked against PostgreSQL (surveys/surveyRetention.integration.test.ts).
vi.mock("./surveys/surveyRetention", async (original) => ({
  ...(await original<typeof import("./surveys/surveyRetention")>()),
  deleteExpiredSurveyResponsesInTransaction: mocks.surveyResponses,
}));

import { aiTraceContexts, aiTraces, conversations, conversationSessions, entryLinkDailyScans, inboxItems, infoPackageDeliveries, messages, transcripts, unansweredQuestions } from "@lobbystack/db";
import { appendMessage } from "./conversations";
import { receiveInboundSms } from "./sms";
import { upsertTranscript } from "./voice";
import { runPrivacyRetentionSweep } from "./privacy";
import { getContentRetentionPolicy, isContentRetentionEnabled } from "./contentRetentionPolicy";

const context = { db: {} as never };
const now = new Date("2030-01-01T00:00:00Z");
const policy = { approvalId: "test-only-approval", categories: { messages: 2, transcripts: 3 }, messageMedia: "scrub_with_body" };
type Values = Record<string, unknown>;
let inserts: Array<{ table: unknown; values: Values; conflict?: Values }>;
let updates: Array<{ table: unknown; values: Values; where?: SQL }>;
let deletes: Array<{ table: unknown; where?: SQL }>;
let selectCalls: number;
let directlySelected: unknown[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv("CONTENT_RETENTION_ENABLED", "true");
  vi.stubEnv("CONTENT_RETENTION_POLICY_JSON", JSON.stringify(policy));
  inserts = []; updates = []; deletes = []; selectCalls = 0; directlySelected = [];
  const selected = [{ id: "existing", smsConsentStatus: "subscribed" }];
  const selectChain = { from: () => selectChain, innerJoin: () => selectChain, where: () => selectChain,
    orderBy: () => selectChain, limit: async () => selected, then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(directlySelected).then(resolve) };
  const tx = {
    select: () => { selectCalls += 1; return selectChain; },
    insert: (table: unknown) => ({ values: (values: Values) => {
      const entry: { table: unknown; values: Values; conflict?: Values } = { table, values };
      inserts.push(entry);
      const chain = { onConflictDoNothing: () => chain,
        onConflictDoUpdate: ({ set }: { set: Values }) => { entry.conflict = set; return chain; },
        returning: async () => [{ id: "created", revision: 1 }] };
      return chain;
    } }),
    update: (table: unknown) => ({ set: (values: Values) => ({ where: (where: SQL) => {
      updates.push({ table, values, where });
      return { returning: async () => [{ id: "updated" }] };
    } }) }),
    delete: (table: unknown) => ({ where: (where: SQL) => {
      deletes.push({ table, where });
      return { returning: async () => [{ id: "deleted", callId: "call" }] };
    } }),
  };
  mocks.transaction.mockImplementation(async (_db, _scope, run) => run(tx));
  mocks.surveyResponses.mockResolvedValue(4);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("approved content retention", () => {
  it.each([undefined, "true", "1", ""])("stays enabled by default for gate %s", (gate) => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", gate);
    expect(isContentRetentionEnabled()).toBe(true);
  });
  it("disables content retention only for the explicit false escape hatch", () => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", "false");
    expect(isContentRetentionEnabled()).toBe(false);
  });
  it.each(["{", "{}", JSON.stringify({ ...policy, approvalId: " " }), JSON.stringify({ ...policy, categories: { messages: 0 } }), JSON.stringify({ ...policy, categories: { messages: 1.5 } }), JSON.stringify({ ...policy, messageMedia: "keep" })])("rejects invalid policies", (json) => {
    vi.stubEnv("CONTENT_RETENTION_POLICY_JSON", json);
    expect(getContentRetentionPolicy()).toBeNull();
  });
  it.each(["sms", "web_chat", "dashboard"] as const)("assigns free-plan expiry on the real %s message creation path", async (channel) => {
    await appendMessage(context, { businessId: "business", conversationId: "conversation", body: "test", direction: "inbound", channel });
    expect(inserts.find((entry) => entry.table === messages)?.values.contentExpiresAt).toEqual(new Date("2030-01-31T00:00:00Z"));
  });
  it("leaves production-created messages and transcripts unexpired when content retention is disabled", async () => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", "false");
    await appendMessage(context, { businessId: "business", conversationId: "conversation", body: "test", direction: "outbound", channel: "sms" });
    await upsertTranscript(context, { businessId: "business", callId: "call", sequence: 1, speaker: "caller", text: "test", final: false });
    expect(inserts.find((entry) => entry.table === messages)?.values.contentExpiresAt).toBeNull();
    expect(inserts.find((entry) => entry.table === transcripts)?.values.expiresAt).toBeNull();
    await receiveInboundSms(context, { businessId: "business", providerMessageId: "provider", from: "+10000000000", to: "+10000000001", body: "HELP", payload: {} });
    expect(inserts.filter((entry) => entry.table === messages).map((entry) => entry.values.contentExpiresAt)).toEqual([null, null, null]);
  });
  it("assigns inbound and compliance reply expiry in the SMS production path", async () => {
    await receiveInboundSms(context, { businessId: "business", providerMessageId: "provider", from: "+10000000000", to: "+10000000001", body: "HELP", payload: {} });
    const rows = inserts.filter((entry) => entry.table === messages);
    expect(rows).toHaveLength(2);
    expect(rows.map((entry) => entry.values.contentExpiresAt)).toEqual([new Date("2030-01-31T00:00:00Z"), new Date("2030-01-31T00:00:00Z")]);
  });
  it.each([null, new Date("2029-12-31T00:00:00Z"), new Date("2030-02-01T00:00:00Z")])("preserves existing transcript expiry %s on conflict", async (expiry) => {
    await upsertTranscript(context, { businessId: "business", callId: "call", sequence: 1, speaker: "caller", text: "revised", final: true });
    const entry = inserts.find((row) => row.table === transcripts)!;
    expect(entry.values.expiresAt).toEqual(new Date("2030-01-31T00:00:00Z"));
    expect(entry.conflict).not.toHaveProperty("expiresAt");
    expect({ expiresAt: expiry, ...entry.conflict }).toMatchObject({ expiresAt: expiry, text: "revised", final: true });
  });
  it("ignores a malformed override and still applies free-plan defaults", async () => {
    vi.stubEnv("CONTENT_RETENTION_POLICY_JSON", "{");
    await appendMessage(context, { businessId: "business", conversationId: "conversation", body: "test", direction: "inbound", channel: "sms" });
    expect(inserts.find((entry) => entry.table === messages)?.values.contentExpiresAt).toEqual(new Date("2030-01-31T00:00:00Z"));
  });
  it("scrubs body, media and translation together and resets the expiry marker", async () => {
    await runPrivacyRetentionSweep(context, { businessId: "business", now });
    const scrub = updates.find((entry) => entry.table === messages)!;
    expect(scrub.values).toMatchObject({ body: "[content expired]", media: null, translation: null, contentExpiresAt: null });
    const query = new PgDialect().sqlToQuery(scrub.where!);
    expect(query.sql).toContain('"messages"."business_id"');
    expect(query.sql).toContain('"messages"."content_expires_at" <');
  });
  it("keeps automatic content deletion disabled while follow-up, notification and QR scan sweeps still run", async () => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", "false");
    const result = await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(result).toMatchObject({ scrubbedMessages: 0, deletedTranscripts: 0, queuedRecordings: 0, scrubbedFollowUps: 0, scrubbedOperatorDeliveries: 1, deletedEntryLinkScanDays: 1, deletedSurveyResponses: 0, deletedInfoPackageEmails: 0 });
    expect(updates.some((entry) => entry.table === messages)).toBe(false);
    expect(updates.some((entry) => entry.table === inboxItems)).toBe(false);
    // Only QR link scan counts, which carry nothing about the visitor, are deleted.
    expect(deletes.map((entry) => entry.table)).toEqual([entryLinkDailyScans]);
    // A survey's responses hold what people answered, in their own words, so they stay.
    expect(mocks.surveyResponses).not.toHaveBeenCalled();
    expect(selectCalls).toBe(0);
    expect(mocks.enqueue).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ topic: "privacy.deleteRecording" }));
  });
  it("deletes expired AI debug traces and the contexts only they used", async () => {
    const result = await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(result.deletedAiTraces).toBe(1);
    const traceDelete = deletes.find((entry) => entry.table === aiTraces)!;
    expect(new PgDialect().sqlToQuery(traceDelete.where!).sql).toContain('"ai_traces"."expires_at" <');
    expect(deletes.findIndex((entry) => entry.table === aiTraceContexts)).toBeGreaterThan(deletes.indexOf(traceDelete));
  });
  it("queues expired recordings when automatic content retention is enabled", async () => {
    directlySelected = [{ callId: "call", objectId: "recording" }];
    const result = await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(result.queuedRecordings).toBe(1);
    expect(mocks.enqueue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      topic: "privacy.deleteRecording",
      payload: { callId: "call", objectId: "recording", source: "retention" },
    }));
  });
  it("clears summary text that quotes an expired transcript, and the conversation's copy only while it matches", async () => {
    const quote = "Hi, this is Jane, calling about my test results";
    directlySelected = [
      { id: "summary-session", conversationId: "conversation", summary: { kind: "summary", summary: quote } },
      { id: "message-session", conversationId: "conversation", summary: { kind: "message_taking", summary: quote } },
    ];
    await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(updates.filter((entry) => entry.table === conversationSessions).map((entry) => entry.values)).toEqual([
      { summary: null, summaryKind: null, updatedAt: now },
      { summary: { kind: "message_taking" }, updatedAt: now },
    ]);
    const conversation = updates.find((entry) => entry.table === conversations)!;
    expect(conversation.values).toEqual({ summary: null, updatedAt: now });
    const query = new PgDialect().sqlToQuery(conversation.where!);
    expect(query.sql).toContain('"conversations"."summary" = $');
    expect(query.params).toContain(quote);
  });
  it("deletes unanswered questions whose content expired", async () => {
    const result = await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(result.deletedUnansweredQuestions).toBe(1);
    const query = new PgDialect().sqlToQuery(deletes.find((entry) => entry.table === unansweredQuestions)!.where!);
    expect(query.sql).toContain('"unanswered_questions"."business_id"');
    expect(query.sql).toContain('"unanswered_questions"."content_expires_at" <');
  });
  it("deletes QR link scan counts older than the 13 months they are kept", async () => {
    const result = await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(result.deletedEntryLinkScanDays).toBe(1);
    const query = new PgDialect().sqlToQuery(deletes.find((entry) => entry.table === entryLinkDailyScans)!.where!);
    expect(query.sql).toContain('"entry_link_daily_scans"."business_id"');
    expect(query.sql).toContain('"entry_link_daily_scans"."day" < (');
    expect(query.sql).toContain("make_interval(months => ");
    expect(query.params).toEqual(["business", "2030-01-01", 13]);
  });
  it("deletes package emails past their keeping date, which keep the address they went to", async () => {
    const result = await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(result.deletedInfoPackageEmails).toBe(1);
    const query = new PgDialect().sqlToQuery(deletes.find((entry) => entry.table === infoPackageDeliveries)!.where!);
    expect(query.sql).toContain('"info_package_deliveries"."business_id" = $');
    expect(query.sql).toContain('"info_package_deliveries"."retention_until" < $');
    expect(query.params).toEqual(["business", now.toISOString()]);
  });
  it("deletes survey responses past the months they are kept, by the sweep's own clock and in its transaction", async () => {
    const result = await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(result.deletedSurveyResponses).toBe(4);
    expect(mocks.surveyResponses).toHaveBeenCalledTimes(1);
    const [tx, input] = mocks.surveyResponses.mock.calls[0]!;
    expect(input).toEqual({ businessId: "business", now });
    // The same transaction the transcripts are deleted in.
    expect(typeof (tx as { delete?: unknown }).delete).toBe("function");
  });

  it("uses the same media scrub in the scheduled sweep", async () => {
    const result = await runPrivacyRetentionSweep(context, { businessId: "business", now });
    expect(result).toMatchObject({ scrubbedMessages: 1, deletedTranscripts: 1 });
    expect(updates.find((entry) => entry.table === messages)?.values).toMatchObject({ body: "[content expired]", media: null, contentExpiresAt: null });
    expect(mocks.enqueue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ topic: "realtime.publish", payload: expect.objectContaining({ deleted: true }) }));
  });
});
