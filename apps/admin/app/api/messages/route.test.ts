import { messages } from "@lobbystack/db";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const businessId = "00000000-0000-4000-8000-000000000001";
const conversationId = "00000000-0000-4000-8000-000000000002";
const newerConversationId = "00000000-0000-4000-8000-000000000003";

const mocks = vi.hoisted(() => ({
  appendMessage: vi.fn(),
  setAutomationState: vi.fn(),
  setConversationArchived: vi.fn(),
  findNewerWidgetChatInTransaction: vi.fn(),
  loadSmsReachInTransaction: vi.fn(),
  requestConversationTranslation: vi.fn(),
  textRepliesOnInTransaction: vi.fn(),
  /** What the thread query returns, newest first as the database does. */
  rows: [] as Array<Record<string, unknown>>,
  /** The business's translation language, which its one-row query returns: Off unless a test sets one. */
  translationLocale: null as string | null,
  /** The transaction the route gets: a thread's by default, or the list's. */
  transaction: undefined as (() => unknown) | undefined,
  /** Each condition the list query filtered on, the conversations' last. */
  conditions: [] as Array<SQL | undefined>,
}));

/** A transaction whose select chain ends with the thread's rows, or with the business's translation language for its one-row query. */
function threadTransaction() {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "from", "innerJoin", "leftJoin", "where", "orderBy"]) chain[method] = () => chain;
  chain.limit = async (count: number) => count === 1 ? [{ locale: mocks.translationLocale }] : mocks.rows;
  return chain;
}

/** A transaction for the conversation list, which records its conditions and answers with mocks.rows. */
function listTransaction() {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "from", "innerJoinLateral", "leftJoin", "orderBy", "limit"]) chain[method] = () => chain;
  chain.where = (condition: SQL | undefined) => { mocks.conditions.push(condition); return chain; };
  // The latest message of each conversation, as a subquery of messages.
  chain.as = () => ({ id: messages.id, body: messages.body, direction: messages.direction, status: messages.status, createdAt: messages.createdAt });
  chain.offset = async () => mocks.rows;
  return chain;
}

/** The SQL of the list query's last condition, the one on conversations. */
function listCondition(): string {
  return new PgDialect().sqlToQuery(mocks.conditions.at(-1)!).sql;
}

vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  requireApiSession: async () => ({ user: { id: "user_1" } }),
  withOperatorTransaction: async (_request: Request, callback: (input: { session: unknown; businessId: string; tx: unknown }) => Promise<unknown>) => await callback({ session: { user: { id: "user_1" } }, businessId, tx: (mocks.transaction ?? threadTransaction)() }),
}));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({ db: "app" }) }));
vi.mock("@lobbystack/domain", async (importOriginal) => {
  const domain = await importOriginal<typeof import("@lobbystack/domain")>();
  // The list and thread queries live in the domain (AUDIT-014), so the real ones run here and these tests still read the SQL they build.
  return { listConversationsInTransaction: domain.listConversationsInTransaction, readConversationThreadInTransaction: domain.readConversationThreadInTransaction, loadThreadTranslationStateInTransaction: domain.loadThreadTranslationStateInTransaction, appendMessage: mocks.appendMessage, setAutomationState: mocks.setAutomationState, setConversationArchived: mocks.setConversationArchived, findNewerWidgetChatInTransaction: mocks.findNewerWidgetChatInTransaction, loadSmsReachInTransaction: mocks.loadSmsReachInTransaction, requestConversationTranslation: mocks.requestConversationTranslation, textRepliesOnInTransaction: mocks.textRepliesOnInTransaction };
});

import { GET, PATCH, POST } from "./route";

const closedChat = Object.assign(new Error("This website chat is closed, so the visitor won't see a reply here. They started a new chat: reply there."), { status: 409, code: "chat_closed" });

function request(method: "POST" | "PATCH", body: Record<string, unknown>): Request {
  return new Request(`http://localhost/api/messages?businessId=${businessId}`, { method, body: JSON.stringify(body) });
}

function row(overrides: Record<string, unknown>) {
  return { id: "m1", conversationId, contactName: null, contactPhone: null, visitorName: "Ada", visitorEmail: null, channel: "web_chat", conversationStatus: "open", automationState: "ai_active", teamRequestedAt: null, messageChannel: "web_chat", body: "Hi", direction: "inbound", status: "received", providerStatus: null, createdAt: new Date("2026-10-14T21:00:00.000Z"), ...overrides };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = [];
  mocks.translationLocale = null;
  mocks.transaction = undefined;
  mocks.conditions = [];
  mocks.loadSmsReachInTransaction.mockResolvedValue({ ok: true, to: "+14165550134", from: "+14375550100" });
  mocks.textRepliesOnInTransaction.mockResolvedValue(false);
});

describe("POST /api/messages", () => {
  it("refuses a reply in a website chat that closed, saying the visitor started a new one", async () => {
    mocks.appendMessage.mockRejectedValue(closedChat);

    const response = await POST(request("POST", { conversationId, body: "Yes, from 10 to 4.", channel: "web_chat" }));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: closedChat.message, code: "chat_closed" });
    expect(mocks.appendMessage).toHaveBeenCalledWith({ db: "app" }, { businessId, conversationId, body: "Yes, from 10 to 4.", direction: "outbound", channel: "web_chat", userId: "user_1" });
  });

  it("refuses a text that can't reach the contact, saying why", async () => {
    const noConsent = Object.assign(new Error("This contact hasn't agreed to texts or texted you in this conversation, so you can't text them."), { status: 409, code: "sms_no_consent" });
    mocks.appendMessage.mockRejectedValue(noConsent);

    const response = await POST(request("POST", { conversationId, body: "We can see you Friday at 3.", channel: "sms" }));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: noConsent.message, code: "sms_no_consent" });
  });
});

describe("PATCH /api/messages", () => {
  it("refuses taking over a website chat that closed", async () => {
    mocks.setAutomationState.mockRejectedValue(closedChat);

    const response = await PATCH(request("PATCH", { conversationId, automationState: "human_handoff" }));

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "chat_closed" });
    expect(mocks.setAutomationState).toHaveBeenCalledWith({ db: "app" }, { userId: "user_1", businessId, conversationId, state: "human_handoff" });
  });
});

describe("PATCH /api/messages translating a conversation", () => {
  it("queues the messages still waiting, and says when none were", async () => {
    mocks.requestConversationTranslation.mockResolvedValueOnce({ queued: true }).mockResolvedValueOnce({ queued: false });

    expect(await (await PATCH(request("PATCH", { conversationId, action: "translate" }))).json()).toEqual({ queued: true });
    expect(await (await PATCH(request("PATCH", { conversationId, action: "translate" }))).json()).toEqual({ queued: false });
    expect(mocks.requestConversationTranslation).toHaveBeenCalledWith({ db: "app" }, { userId: "user_1", businessId, conversationId });
    expect(mocks.setAutomationState).not.toHaveBeenCalled();
  });

  it("answers 404 for a conversation the business doesn't have, and 400 for an id that can't be one", async () => {
    mocks.requestConversationTranslation.mockResolvedValue(null);
    expect((await PATCH(request("PATCH", { conversationId, action: "translate" }))).status).toBe(404);
    expect((await PATCH(request("PATCH", { conversationId: "conversation-1", action: "translate" }))).status).toBe(400);
    expect(mocks.requestConversationTranslation).toHaveBeenCalledTimes(1);
  });
});

describe("PATCH /api/messages archiving a conversation", () => {
  it("archives it, and restores it", async () => {
    const archivedAt = "2026-10-31T05:30:00.000Z";
    mocks.setConversationArchived.mockResolvedValueOnce({ archivedAt: new Date(archivedAt) }).mockResolvedValueOnce({ archivedAt: null });

    const archived = await PATCH(request("PATCH", { conversationId, action: "archive" }));
    expect(archived.status).toBe(200);
    expect(await archived.json()).toEqual({ archivedAt });
    expect(mocks.setConversationArchived).toHaveBeenLastCalledWith({ db: "app" }, { userId: "user_1", businessId, conversationId, archived: true });

    const restored = await PATCH(request("PATCH", { conversationId, action: "restore" }));
    expect(await restored.json()).toEqual({ archivedAt: null });
    expect(mocks.setConversationArchived).toHaveBeenLastCalledWith({ db: "app" }, { userId: "user_1", businessId, conversationId, archived: false });
    expect(mocks.setAutomationState).not.toHaveBeenCalled();
  });

  it("answers 404 for a conversation the business doesn't have", async () => {
    mocks.setConversationArchived.mockResolvedValue(null);

    const response = await PATCH(request("PATCH", { conversationId, action: "archive" }));

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "not_found" });
  });

  it("refuses a conversationId that isn't a UUID before reaching the domain", async () => {
    const response = await PATCH(request("PATCH", { conversationId: "conversation-1", action: "archive" }));

    expect(response.status).toBe(400);
    expect(mocks.setConversationArchived).not.toHaveBeenCalled();
  });

  it("passes on the domain's refusal of a scheduler or viewer", async () => {
    mocks.setConversationArchived.mockRejectedValue(Object.assign(new Error("You do not have access to this business."), { status: 403, code: "forbidden" }));

    const response = await PATCH(request("PATCH", { conversationId, action: "archive" }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "forbidden" });
  });
});

describe("GET /api/messages, the conversation list", () => {
  it("leaves out archived conversations", async () => {
    mocks.transaction = listTransaction;
    mocks.rows = [row({})];

    const response = await GET(new Request("http://localhost/api/messages?limit=50&offset=0&channel=all&search="));

    expect(await response.json()).toEqual({ messages: [expect.objectContaining({ conversationId })], hasNext: false });
    expect(listCondition()).toContain('"conversations"."archived_at" is null');
  });

  it("lists only the archived ones with archived=true, in every channel or one", async () => {
    mocks.transaction = listTransaction;

    await GET(new Request("http://localhost/api/messages?limit=50&offset=0&channel=all&search=&archived=true"));
    expect(listCondition()).toContain('"conversations"."archived_at" is not null');
    expect(listCondition()).not.toContain('"conversations"."channel"');

    await GET(new Request("http://localhost/api/messages?limit=50&offset=0&channel=sms&search=ada&archived=true"));
    expect(listCondition()).toContain('"conversations"."archived_at" is not null');
    expect(listCondition()).toContain('"conversations"."channel" <> ');
  });

  it("keeps the conversations one receptionist answered, by plain equality, since every conversation names its receptionist", async () => {
    mocks.transaction = listTransaction;
    const gastown = "00000000-0000-4000-8000-0000000000a1";

    await GET(new Request(`http://localhost/api/messages?limit=50&offset=0&channel=all&receptionist=${gastown}`));
    const condition = new PgDialect().sqlToQuery(mocks.conditions.at(-1)!);
    expect(condition.sql).toContain('"conversations"."receptionist_id" = ');
    expect(condition.sql).not.toContain('"conversations"."receptionist_id" is null');
    expect(condition.params).toContain(gastown);

    await GET(new Request("http://localhost/api/messages?limit=50&offset=0&channel=all"));
    expect(listCondition()).not.toContain("receptionist_id");
  });

  it("refuses a receptionist filter that can't be one", async () => {
    mocks.transaction = listTransaction;
    const response = await GET(new Request("http://localhost/api/messages?receptionist=gastown"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_receptionist" });
    expect(mocks.conditions).toEqual([]);
  });
});

describe("GET /api/messages?conversationId=", () => {
  it("shows a website chat's status, and points from a closed one to the visitor's newer chat", async () => {
    mocks.rows = [row({ conversationStatus: "closed" })];
    mocks.findNewerWidgetChatInTransaction.mockResolvedValue(newerConversationId);

    const response = await GET(new Request(`http://localhost/api/messages?conversationId=${conversationId}`));

    expect(await response.json()).toEqual({ messages: [expect.objectContaining({ conversationStatus: "closed", translationPending: false })], newerConversationId, smsReplyHold: null, textReplies: false, translation: { locale: null, requestable: false } });
    expect(mocks.findNewerWidgetChatInTransaction).toHaveBeenCalledWith(expect.anything(), { businessId, conversationId });
    expect(mocks.loadSmsReachInTransaction).not.toHaveBeenCalled();
  });

  it("shows why a text never went out, and why a reply can't be texted now", async () => {
    const voice = { channel: "voice", conversationStatus: "closed", visitorName: null, contactPhone: "+14165550134" };
    mocks.rows = [
      row({ ...voice, id: "m5", messageChannel: "sms", direction: "outbound", status: "undelivered", providerStatus: "undelivered:30003", body: "See you then." }),
      row({ ...voice, id: "m4", messageChannel: "sms", direction: "outbound", status: "undelivered", providerStatus: "undelivered:30007", body: "Book at maple.example/book" }),
      row({ ...voice, id: "m3", messageChannel: "sms", direction: "outbound", status: "failed", providerStatus: "failed", body: "Are you free at 4?" }),
      row({ ...voice, id: "m2", messageChannel: "sms", direction: "outbound", status: "failed", providerStatus: "held:opted_out", body: "We can see you Friday at 3." }),
      row({ ...voice, id: "m1", messageChannel: "dashboard", body: "Please call me back about Friday." }),
    ];
    mocks.loadSmsReachInTransaction.mockResolvedValue({ ok: false, reason: "opted_out" });

    const response = await GET(new Request(`http://localhost/api/messages?conversationId=${conversationId}`));
    const body = await response.json() as { messages: Array<Record<string, unknown>>; smsReplyHold: string | null };

    expect(body.messages.map(({ id, status, failureReason }) => ({ id, status, failureReason }))).toEqual([
      { id: "m1", status: "received", failureReason: null },
      { id: "m2", status: "failed", failureReason: "opted_out" },
      // The carrier failed this one: its status is all there is to say.
      { id: "m3", status: "failed", failureReason: null },
      // A carrier filtered this one (Twilio's 30007); the other one's phone was off.
      { id: "m4", status: "undelivered", failureReason: "filtered" },
      { id: "m5", status: "undelivered", failureReason: null },
    ]);
    expect(body.messages[1]).not.toHaveProperty("providerStatus");
    expect(body.smsReplyHold).toBe("opted_out");
    expect(mocks.loadSmsReachInTransaction).toHaveBeenCalledWith(expect.anything(), { businessId, conversationId });
  });

  it("says which messages have a translation on its way, and offers Translate once one has waited longer than a translation takes", async () => {
    mocks.translationLocale = "en";
    const now = Date.now();
    const translated = row({ id: "m1", body: "Hola", translation: "Hello", translationLocale: "en", sourceLocale: "es", contentExpiresAt: null, createdAt: new Date(now - 600_000) });
    mocks.rows = [row({ id: "m2", body: "¿Abren el sábado?", translation: null, translationLocale: null, sourceLocale: null, contentExpiresAt: null, createdAt: new Date(now - 30_000) }), translated];

    const fresh = await (await GET(new Request(`http://localhost/api/messages?conversationId=${conversationId}`))).json() as { messages: Array<Record<string, unknown>>; translation: unknown };
    expect(fresh.messages.map(({ id, translation, translationPending }) => ({ id, translation, translationPending }))).toEqual([
      { id: "m1", translation: "Hello", translationPending: false },
      { id: "m2", translation: null, translationPending: true },
    ]);
    expect(fresh.messages[0]).toMatchObject({ translationLocale: "en", sourceLocale: "es" });
    expect(fresh.messages[0]).not.toHaveProperty("contentExpiresAt");
    expect(fresh.translation).toEqual({ locale: "en", requestable: false });

    // Five minutes on, its translation is no longer on its way: Translate asks for it.
    mocks.rows = [row({ id: "m2", body: "¿Abren el sábado?", translationLocale: null, contentExpiresAt: null, createdAt: new Date(now - 300_000) }), translated];
    const late = await (await GET(new Request(`http://localhost/api/messages?conversationId=${conversationId}`))).json() as { messages: Array<Record<string, unknown>>; translation: unknown };
    expect(late.messages.map(({ id, translationPending }) => ({ id, translationPending }))).toEqual([{ id: "m1", translationPending: false }, { id: "m2", translationPending: false }]);
    expect(late.translation).toEqual({ locale: "en", requestable: true });
  });

  it("says whether the receptionist answers a text conversation now, and which messages it wrote", async () => {
    const text = { channel: "sms", messageChannel: "sms", visitorName: null, contactPhone: "+14165550134" };
    mocks.rows = [
      row({ ...text, id: "m2", direction: "outbound", status: "sent", aiGenerated: true, body: "Maple Dental's AI assistant: Yes, Saturday 9 to 1." }),
      row({ ...text, id: "m1", aiGenerated: false, body: "Are you open Saturday?" }),
    ];
    mocks.textRepliesOnInTransaction.mockResolvedValue(true);

    const body = await (await GET(new Request(`http://localhost/api/messages?conversationId=${conversationId}`))).json() as { messages: Array<Record<string, unknown>>; textReplies: boolean };

    expect(body.textReplies).toBe(true);
    expect(body.messages.map(({ id, aiGenerated }) => ({ id, aiGenerated }))).toEqual([{ id: "m1", aiGenerated: false }, { id: "m2", aiGenerated: true }]);
    // The conversation's own receptionist can be switched off, so the check names the conversation.
    expect(mocks.textRepliesOnInTransaction).toHaveBeenCalledWith(expect.anything(), { businessId, conversationId });

    // A website chat, or a call's texts, never reads the setting: the receptionist answers only text conversations.
    mocks.textRepliesOnInTransaction.mockClear();
    for (const thread of [row({}), row({ channel: "voice", messageChannel: "sms" })]) {
      mocks.rows = [thread];
      expect(await (await GET(new Request(`http://localhost/api/messages?conversationId=${conversationId}`))).json()).toMatchObject({ textReplies: false });
    }
    expect(mocks.textRepliesOnInTransaction).not.toHaveBeenCalled();
  });

  it("names the type of each picture or file a text came with, never where Twilio keeps it, and none once the text's content expired", async () => {
    const text = { channel: "sms", messageChannel: "sms", visitorName: null, contactPhone: "+14165550134" };
    const photo = `ME${"c3".repeat(16)}`;
    mocks.rows = [
      row({ ...text, id: "m3", body: "[content expired]", media: [{ sid: `ME${"e5".repeat(16)}`, contentType: "image/png" }], contentExpiresAt: new Date(Date.now() - 1_000) }),
      row({ ...text, id: "m2", body: "", media: [{ sid: photo, contentType: "image/jpeg" }, { sid: `ME${"d4".repeat(16)}`, contentType: "video/mp4" }], contentExpiresAt: null }),
      row({ ...text, id: "m1", body: "Is this the right door?", media: null, contentExpiresAt: null }),
    ];

    const response = await GET(new Request(`http://localhost/api/messages?conversationId=${conversationId}`));
    const body = await response.json() as { messages: Array<Record<string, unknown>> };

    expect(body.messages.map(({ id, media }) => ({ id, media }))).toEqual([
      { id: "m1", media: [] },
      { id: "m2", media: [{ contentType: "image/jpeg" }, { contentType: "video/mp4" }] },
      { id: "m3", media: [] },
    ]);
    expect(JSON.stringify(body)).not.toContain(photo);
  });

  it("looks for no newer chat while a chat is open, or for a conversation that isn't a website chat", async () => {
    for (const thread of [row({}), row({ channel: "voice", conversationStatus: "closed" })]) {
      mocks.rows = [thread];
      const response = await GET(new Request(`http://localhost/api/messages?conversationId=${conversationId}`));
      expect(await response.json()).toMatchObject({ newerConversationId: null, smsReplyHold: null });
    }
    expect(mocks.findNewerWidgetChatInTransaction).not.toHaveBeenCalled();
  });
});
