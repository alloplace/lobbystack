// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { useCallback, useMemo, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The language the widget shows, which a test can set.
const widgetLanguage = vi.hoisted(() => ({ current: "en", change: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { get language() { return widgetLanguage.current; }, changeLanguage: widgetLanguage.change }, t: (key: string, options?: { id?: string; name?: string }) => [key, options?.id, options?.name].filter(Boolean).join(" ") }) }));
vi.mock("@lobbystack/web-voice", () => ({ useWebVoiceCall: vi.fn() }));

import { useWebVoiceCall } from "@lobbystack/web-voice";
import { readableOn, WidgetChatClient, widgetLocale } from "./widget-chat-client";
import { threadEntries } from "./widget-chat-thread";

const visitorId = "5ef3b4ef-720d-47a7-8320-e6f4707a64e2";
const config = { key: "widget-key", business: { id: "business", name: "Acme", defaultLocale: "en" }, config: {}, billing: { chatAllowed: true, plan: "starter" }, snapshotPresent: true };
const visitorMessage = { id: "m1", role: "user", content: "Can someone call me?" };
const teamReply = { id: "m2", role: "assistant", content: "Sure, I will call you in five minutes." };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  widgetLanguage.current = "en";
  widgetLanguage.change.mockClear();
});

/** A response the test sends when it chooses. */
function held() {
  let send: (response: Response) => void = () => {};
  const response = new Promise<Response>((resolve) => { send = resolve; });
  return { response, send: (value: Response) => send(value) };
}

/** The chat route's answer, streamed as the receptionist writes it. */
function streamedReply(text: string) {
  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: ({ writer }) => {
        writer.write({ type: "start", messageId: "a1" });
        writer.write({ type: "text-start", id: "a1" });
        writer.write({ type: "text-delta", id: "a1", delta: text });
        writer.write({ type: "text-end", id: "a1" });
        writer.write({ type: "finish", finishReason: "stop" });
      },
    }),
  });
}

describe("widget chat after a team member takes over", () => {
  it("shows the banner from history and picks up the team's reply without a reload", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const history = vi.fn()
      .mockResolvedValueOnce({ automationState: "human_handoff", messages: [visitorMessage] })
      .mockResolvedValue({ automationState: "human_handoff", messages: [visitorMessage, teamReply] });
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json(await history()) : Response.json(config)));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    expect(await screen.findByText("chat.handoffBanner")).toBeTruthy();
    expect(screen.queryByText(teamReply.content)).toBeNull();
    // The poll starts in an effect, which can run just after the banner shows.
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));

    await act(async () => {
      vi.advanceTimersByTime(45_000);
    });
    expect(await screen.findByText(teamReply.content)).toBeTruthy();
    client.clear();
  });
});

describe("widget live chat with the team", () => {
  function openChat(historyPayload: object) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json(historyPayload) : Response.json(config)));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    return client;
  }

  it("tells a visitor who asked for a person that the team was asked to join", async () => {
    const client = openChat({ automationState: "human_handoff", waitingForTeam: true, teamMemberName: null, messages: [visitorMessage, { id: "m2", role: "assistant", content: "I've let the team know." }] });

    expect(await screen.findByText("chat.waitingForTeam")).toBeTruthy();
    expect(screen.queryByText("chat.handoffBanner")).toBeNull();
    expect(screen.queryByText(/chat\.teamJoined/)).toBeNull();
    client.clear();
  });

  it("shows who from the team joined, with their name on their messages", async () => {
    const client = openChat({
      automationState: "human_handoff",
      waitingForTeam: false,
      teamMemberName: "Yuri",
      messages: [
        visitorMessage,
        { id: "m2", role: "assistant", content: "I've let the team know." },
        { id: "m3", role: "assistant", content: "Hi, this is Yuri.", fromTeam: true, teamMemberName: "Yuri" },
        { id: "m4", role: "assistant", content: "How can I help?", fromTeam: true, teamMemberName: "Yuri" },
        { id: "m5", role: "user", content: "About my invoice." },
        { id: "m6", role: "assistant", content: "Let me check.", fromTeam: true, teamMemberName: "Yuri" },
      ],
    });

    expect(await screen.findByText("chat.teamMemberInChat Yuri")).toBeTruthy();
    expect(screen.getAllByText("chat.teamJoined Yuri")).toHaveLength(1);
    // Once above each run of Yuri's messages.
    expect(screen.getAllByText("Yuri")).toHaveLength(2);
    expect(screen.queryByText("chat.handoffBanner")).toBeNull();
    client.clear();
  });
});

describe("threadEntries", () => {
  const text = (id: string, role: "user" | "assistant", content: string, metadata?: { fromTeam: true; teamMemberName: string | null }) => ({ id, role, parts: [{ type: "text" as const, text: content }], ...(metadata ? { metadata } : {}) });

  it("notes each time the team takes the chat from the receptionist, and leaves out empty replies", () => {
    const entries = threadEntries([
      text("1", "user", "Hello"),
      text("2", "assistant", "Hi! How can I help?"),
      text("3", "assistant", "This is the team.", { fromTeam: true, teamMemberName: null }),
      text("4", "user", "Thanks"),
      text("5", "assistant", ""),
      text("6", "assistant", "Back to the receptionist."),
      text("7", "assistant", "Hi again, Yuri here.", { fromTeam: true, teamMemberName: "Yuri" }),
    ], null);

    expect(entries.map((entry) => [entry.message.id, entry.joined, entry.showName, entry.teamMemberName])).toEqual([
      ["1", false, false, null],
      ["2", false, false, null],
      ["3", true, true, null],
      ["4", false, false, null],
      ["6", false, false, null],
      ["7", true, true, "Yuri"],
    ]);
    // A reply still streaming in stays, even before its first words.
    expect(threadEntries([text("1", "user", "Hello"), text("2", "assistant", "")], "2").map((entry) => entry.message.id)).toEqual(["1", "2"]);
  });
});

describe("widget chat live updates", () => {
  it("shows a team member's reply and the take-over banner as soon as the stream reports them", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const aiReply = { id: "m2", role: "assistant", content: "Let me see who's around." };
    const joined = { id: "m3", role: "assistant", content: "Hi, this is Yuri. How can I help?" };
    const history = vi.fn()
      .mockResolvedValueOnce({ automationState: "ai_active", messages: [visitorMessage, aiReply] })
      .mockResolvedValueOnce({ automationState: "ai_active", messages: [visitorMessage, aiReply] })
      .mockResolvedValue({ automationState: "human_handoff", messages: [visitorMessage, aiReply, joined] });
    const encoder = new TextEncoder();
    let push: (text: string) => void = () => {};
    let end: () => void = () => {};
    const body = new ReadableStream<Uint8Array>({ start(controller) { push = (text) => controller.enqueue(encoder.encode(text)); end = () => controller.close(); } });
    let streamInit: RequestInit | undefined;
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      if (String(url).includes("/api/widget/history")) return Response.json(await history());
      if (String(url).includes("/api/widget/stream")) {
        streamInit = init;
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      }
      return Response.json(config);
    }));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    expect(await screen.findByText(aiReply.content)).toBeTruthy();
    // The chat has started, so the widget opens its stream with the session.
    await vi.waitFor(() => expect(streamInit).toBeDefined());
    expect(streamInit?.headers).toMatchObject({ authorization: "Bearer token", "x-widget-parent-origin": "https://business.test" });

    await act(async () => { push("event: ready\ndata: {}\n\n"); });
    await vi.waitFor(() => expect(history).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(joined.content)).toBeNull();
    expect(screen.queryByText("chat.handoffBanner")).toBeNull();

    await act(async () => { push(": keepalive\n\nevent: message\ndata: {}\n\n"); });
    expect(await screen.findByText(joined.content)).toBeTruthy();
    expect(screen.getByText("chat.handoffBanner")).toBeTruthy();
    expect(history).toHaveBeenCalledTimes(3);
    end();
    client.clear();
  });

  function openChat(respond: (url: string) => Promise<Response>) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const streamRequests = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => {
      if (String(url).includes("/api/widget/stream")) streamRequests();
      return await respond(String(url));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    return { client, streamRequests };
  }

  async function send(text: string) {
    const composer = await screen.findByRole("textbox", { name: "chat.composerPlaceholder" });
    await vi.waitFor(() => expect((composer as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(composer, { target: { value: text } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });
  }

  it("waits for the server to answer a new visitor's first message, which starts their chat, before opening the stream", async () => {
    const reply = held();
    const { client, streamRequests } = openChat(async (url) => {
      if (url.includes("/api/widget/history")) return Response.json({ messages: [] });
      if (url.includes("/api/widget/chat")) return await reply.response;
      if (url.includes("/api/widget/stream")) return new Response(null, { status: 401 });
      return Response.json(config);
    });

    await send("Do you open on Sundays?");
    expect(await screen.findByText("Do you open on Sundays?")).toBeTruthy();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    // The server has no chat for the visitor until it takes their message.
    expect(streamRequests).not.toHaveBeenCalled();

    await act(async () => { reply.send(streamedReply("We open at ten on Sundays.")); });
    expect(await screen.findByText("We open at ten on Sundays.")).toBeTruthy();
    await vi.waitFor(() => expect(streamRequests).toHaveBeenCalledTimes(1));
    client.clear();
  });

  it("stops the stream when the visitor has no open chat, until the server answers their next message", async () => {
    const firstStream = held();
    const { client, streamRequests } = openChat(async (url) => {
      if (url.includes("/api/widget/history")) return Response.json({ automationState: "ai_active", messages: [visitorMessage, teamReply] });
      if (url.includes("/api/widget/chat")) return streamedReply("We open at ten on Sundays.");
      if (url.includes("/api/widget/stream")) return streamRequests.mock.calls.length === 1 ? await firstStream.response : new Response(null, { status: 401 });
      return Response.json(config);
    });
    await vi.waitFor(() => expect(streamRequests).toHaveBeenCalledTimes(1));

    // The team closed the chat after it loaded: the stream finds none and doesn't keep asking.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await act(async () => { firstStream.send(Response.json({ code: "widget_conversation_not_found" }, { status: 404 })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(streamRequests).toHaveBeenCalledTimes(1);
    vi.useRealTimers();

    // The visitor's next message starts a new chat, and the stream opens again for it.
    await send("Do you open on Sundays?");
    expect(await screen.findByText("We open at ten on Sundays.")).toBeTruthy();
    await vi.waitFor(() => expect(streamRequests).toHaveBeenCalledTimes(2));
    client.clear();
  });

  it("opens a new stream when the open one goes silent, and keeps one the server writes to", async () => {
    const encoder = new TextEncoder();
    const streams: Array<(text: string) => void> = [];
    const { client } = openChat(async (url) => {
      if (url.includes("/api/widget/history")) return Response.json({ automationState: "ai_active", messages: [visitorMessage, teamReply] });
      if (url.includes("/api/widget/stream")) {
        const body = new ReadableStream<Uint8Array>({ start(controller) { streams.push((text) => controller.enqueue(encoder.encode(text))); } });
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      }
      return Response.json(config);
    });
    await vi.waitFor(() => expect(streams).toHaveLength(1));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // The server writes every 15 seconds, so the stream stays.
    for (let beat = 0; beat < 6; beat += 1) {
      await act(async () => { streams[0]!(": keepalive\n\n"); });
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    }
    expect(streams).toHaveLength(1);
    // Then it goes silent, as when a proxy lost the server, and the widget opens a new one.
    await act(async () => { await vi.advanceTimersByTimeAsync(46_000); });
    vi.useRealTimers();
    await vi.waitFor(() => expect(streams).toHaveLength(2));
    client.clear();
  });

  it("reloads the chat after the visitor's message when that message cut a reload short", async () => {
    const joined = { id: "m4", role: "assistant", content: "Hi, this is Yuri. How can I help?", fromTeam: true, teamMemberName: "Yuri" };
    const cutShort = held();
    const encoder = new TextEncoder();
    let push: (text: string) => void = () => {};
    const histories = [
      async () => Response.json({ automationState: "ai_active", messages: [visitorMessage, teamReply] }),
      async () => await cutShort.response,
    ];
    const history = vi.fn(async () => await (histories.shift() ?? (async () => Response.json({ automationState: "human_handoff", teamMemberName: "Yuri", messages: [visitorMessage, teamReply, { id: "m3", role: "user", content: "Is anyone there?" }, joined] })))());
    const { client, streamRequests } = openChat(async (url) => {
      if (url.includes("/api/widget/history")) return await history();
      if (url.includes("/api/widget/chat")) return streamedReply("Let me check.");
      if (url.includes("/api/widget/stream")) return new Response(new ReadableStream<Uint8Array>({ start(controller) { push = (text) => controller.enqueue(encoder.encode(text)); } }), { headers: { "content-type": "text/event-stream" } });
      return Response.json(config);
    });
    expect(await screen.findByText(teamReply.content)).toBeTruthy();
    await vi.waitFor(() => expect(streamRequests).toHaveBeenCalledTimes(1));

    // A team member writes, and the widget starts reloading the chat just as the visitor sends a message.
    await act(async () => { push("event: message\ndata: {}\n\n"); });
    await vi.waitFor(() => expect(history).toHaveBeenCalledTimes(2));
    await send("Is anyone there?");

    // The reload runs again once the reply is in, so the team member's message shows.
    expect(await screen.findByText(joined.content)).toBeTruthy();
    expect(history).toHaveBeenCalledTimes(3);
    // The reload the message cut short changes nothing when its answer comes late.
    await act(async () => { cutShort.send(Response.json({ automationState: "ai_active", messages: [visitorMessage] })); });
    expect(screen.getByText(joined.content)).toBeTruthy();
    client.clear();
  });
});

describe("a website chat after a day without messages", () => {
  const question = { id: "m1", role: "user", content: "Do you open on Sundays?" };
  const answer = { id: "m2", role: "assistant", content: "We open at ten on Sundays." };
  const lateReply = { id: "m3", role: "assistant", content: "Sorry for the wait, this is Yuri.", fromTeam: true, teamMemberName: "Yuri" };

  /**
   * Opens the widget with the history the test sets, and live update streams
   * that send events when the test says. With `call`, the chat has its call
   * button, and its call is as `call` says when the chat next draws.
   */
  function openChat(firstHistory: object, call?: Record<string, unknown>) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    if (call) vi.mocked(useWebVoiceCall).mockImplementation(() => ({ errorKey: null, remoteAudioRef: { current: null }, linksToken: null, typingToken: null, backendAnswers: 0, startCall: vi.fn(), endCall: vi.fn(), ...call }) as unknown as ReturnType<typeof useWebVoiceCall>);
    const chat = { history: firstHistory };
    // As the server does, a chat that went idle comes back only to the page that shows it.
    const history = vi.fn((url: string) => {
      const { conversationId, idle } = chat.history as { conversationId?: string; idle?: boolean };
      return idle && new URL(url).searchParams.get("chat") !== conversationId ? { messages: [] } : chat.history;
    });
    const encoder = new TextEncoder();
    const streams: Array<{ signal: AbortSignal | null | undefined; send: (event: string) => void; end: () => void }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      const path = String(url);
      if (path.includes("/api/widget/history")) return Response.json(history(path));
      if (path.includes("/api/widget/chat")) return streamedReply("We're open until six today.");
      if (path.includes("/api/widget/stream")) {
        let controller!: ReadableStreamDefaultController<Uint8Array>;
        const body = new ReadableStream<Uint8Array>({ start(opened) { controller = opened; } });
        streams.push({ signal: init?.signal, send: (event) => controller.enqueue(encoder.encode(`event: ${event}\ndata: {}\n\n`)), end: () => controller.close() });
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      }
      return Response.json(call ? { ...config, businessSlug: "acme", voiceEnabled: true } : config);
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    /** A live update: the widget reloads the history, which then holds what the test says. */
    const update = async (event: string, next: object, stream = streams.at(-1)!) => {
      chat.history = next;
      const reloads = history.mock.calls.length;
      await act(async () => { stream.send(event); });
      await vi.waitFor(() => expect(history.mock.calls.length).toBeGreaterThan(reloads));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    };
    return { client, chat, history, streams, update };
  }

  it("keeps the chat on a page left open, and still shows a team member's late reply", async () => {
    const { client, history, streams, update } = openChat({ conversationId: "c1", automationState: "ai_active", idle: false, messages: [question, answer] });
    expect(await screen.findByText(answer.content)).toBeTruthy();
    await vi.waitFor(() => expect(streams).toHaveLength(1));

    // A day passes without messages, and the stream's next "ready" reloads the history of the chat on screen.
    await update("ready", { conversationId: "c1", automationState: "ai_active", idle: true, messages: [question, answer] });
    expect(new URL(history.mock.calls.at(-1)![0]).searchParams.get("chat")).toBe("c1");
    expect(screen.getByText(question.content)).toBeTruthy();
    expect(screen.getByText(answer.content)).toBeTruthy();
    expect(streams[0]!.signal?.aborted).toBe(false);

    // The stream runs its course and the widget opens the next one within two seconds, as it does every ten minutes.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await act(async () => { streams[0]!.end(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    vi.useRealTimers();
    await vi.waitFor(() => expect(streams).toHaveLength(2));

    await update("message", { conversationId: "c1", automationState: "human_handoff", teamMemberName: "Yuri", idle: false, messages: [question, answer, lateReply] });
    expect(screen.getByText(lateReply.content)).toBeTruthy();
    expect(screen.getByText("chat.teamMemberInChat Yuri")).toBeTruthy();
    expect(screen.getByText(answer.content)).toBeTruthy();
    client.clear();
  });

  it("opens empty on a new visit, and keeps no live updates open for the idle chat", async () => {
    const { client, history, streams } = openChat({ conversationId: "c1", automationState: "ai_active", idle: true, messages: [question, answer] });
    expect(await screen.findByText("chat.welcome")).toBeTruthy();
    expect(screen.queryByText(answer.content)).toBeNull();
    expect(new URL(history.mock.calls[0]![0]).searchParams.has("chat")).toBe(false);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(streams).toHaveLength(0);
    client.clear();
  });

  it("starts a new chat with the visitor's next message, and follows that one", async () => {
    const { client, streams, update } = openChat({ conversationId: "c1", automationState: "ai_active", idle: false, messages: [question, answer] });
    expect(await screen.findByText(answer.content)).toBeTruthy();
    await vi.waitFor(() => expect(streams).toHaveLength(1));
    await update("ready", { conversationId: "c1", automationState: "ai_active", idle: true, messages: [question, answer] });

    const composer = screen.getByRole("textbox", { name: "chat.composerPlaceholder" });
    fireEvent.change(composer, { target: { value: "Are you open today?" } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });

    expect(await screen.findByText("We're open until six today.")).toBeTruthy();
    // The thread shows the new chat, as the server has it, and stops following the old one.
    expect(screen.getByText("Are you open today?")).toBeTruthy();
    expect(screen.queryByText(question.content)).toBeNull();
    expect(screen.queryByText(answer.content)).toBeNull();
    expect(streams[0]!.signal?.aborted).toBe(true);
    // Once the server answered, the stream opens again for the new chat.
    await vi.waitFor(() => expect(streams).toHaveLength(2));

    await update("ready", { conversationId: "c2", automationState: "ai_active", idle: false, messages: [{ id: "n1", role: "user", content: "Are you open today?" }, { id: "n2", role: "assistant", content: "We're open until six today." }] });
    expect(screen.getByText("We're open until six today.")).toBeTruthy();
    expect(screen.queryByText(answer.content)).toBeNull();
    client.clear();
  });

  it("follows a new chat the server started when the page hadn't heard the old one went idle", async () => {
    const { client, streams, update } = openChat({ conversationId: "c1", automationState: "ai_active", idle: false, messages: [question, answer] });
    expect(await screen.findByText(answer.content)).toBeTruthy();
    await vi.waitFor(() => expect(streams).toHaveLength(1));

    const composer = screen.getByRole("textbox", { name: "chat.composerPlaceholder" });
    fireEvent.change(composer, { target: { value: "Are you open today?" } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });
    expect(await screen.findByText("We're open until six today.")).toBeTruthy();

    // The server closed the old chat, which its stream hears, and the history now has the new one.
    await update("conversation", { conversationId: "c2", automationState: "ai_active", idle: false, messages: [{ id: "n1", role: "user", content: "Are you open today?" }, { id: "n2", role: "assistant", content: "We're open until six today." }] });
    expect(screen.queryByText(answer.content)).toBeNull();
    // The live updates move to the new chat.
    await vi.waitFor(() => expect(streams).toHaveLength(2));
    expect(streams[0]!.signal?.aborted).toBe(true);
    client.clear();
  });

  // docs/features/website-widget.md#type-into-a-call-from-the-chat
  it("shows the new chat the server started below the captions of a call before it", async () => {
    const call = { status: "connected", transcript: [{ speaker: "assistant", text: "Thanks for calling." }] };
    const { client, update } = openChat({ conversationId: "c1", automationState: "ai_active", idle: false, messages: [question, answer] }, call);
    expect(await screen.findByText("Thanks for calling.")).toBeTruthy();
    // The call ends, which the chat sees when it next draws, as the visitor types.
    call.status = "ended";
    const composer = await screen.findByRole("textbox", { name: "chat.composerPlaceholder" });
    fireEvent.change(composer, { target: { value: "Are you open today?" } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });
    expect(await screen.findByText("We're open until six today.")).toBeTruthy();

    await update("conversation", { conversationId: "c2", automationState: "ai_active", idle: false, messages: [{ id: "n1", role: "user", content: "Are you open today?" }, { id: "n2", role: "assistant", content: "We're open until six today." }] });
    expect(screen.queryByText(answer.content)).toBeNull();
    const captions = screen.getByRole("region", { name: "chat.voiceTranscript" });
    expect(captions.compareDocumentPosition(screen.getByText("Are you open today?")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    client.clear();
  });
});

describe("widget voice captions", () => {
  it("shows both sides of a live voice call in the chat thread and asks the loader to warn before leaving", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const postMessage = vi.spyOn(window, "postMessage");
    Element.prototype.scrollTo = () => {};
    vi.mocked(useWebVoiceCall).mockReturnValue({
      status: "connected",
      errorKey: null,
      remoteAudioRef: { current: null },
      transcript: [
        { speaker: "assistant", text: "Hi, how can I help?" },
        { speaker: "caller", text: " Are you open Sunday?" },
      ],
      startCall: vi.fn(),
      endCall: vi.fn(),
    } as unknown as ReturnType<typeof useWebVoiceCall>);
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json({ ...config, businessSlug: "acme", voiceEnabled: true })));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    expect(await screen.findByText("Hi, how can I help?")).toBeTruthy();
    expect(screen.getByText("Are you open Sunday?")).toBeTruthy();
    // Each caption takes its text's direction, so Arabic reads from the right.
    expect(screen.getByText("Are you open Sunday?").getAttribute("dir")).toBe("auto");
    expect(screen.getByText("chat.voiceLive")).toBeTruthy();
    expect(screen.getByRole("button", { name: "chat.voiceEnd" })).toBeTruthy();
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: "leave-warning", enabled: true }, "*"));
    postMessage.mockRestore();
    client.clear();
  });

  it("asks before leaving during a call, and after it only while the panel shows its captions", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const postMessage = vi.spyOn(window, "postMessage");
    Element.prototype.scrollTo = () => {};
    const transcript = [{ speaker: "assistant", text: "Hi, how can I help?" }, { speaker: "caller", text: "Are you open Sunday?" }];
    const call = (status: "connected" | "idle") => vi.mocked(useWebVoiceCall).mockReturnValue({ status, errorKey: null, remoteAudioRef: { current: null }, transcript, startCall: vi.fn(), endCall: vi.fn() } as unknown as ReturnType<typeof useWebVoiceCall>);
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json({ ...config, businessSlug: "acme", voiceEnabled: true })));
    call("connected");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const widget = () => <QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>;
    const view = render(widget());
    const fromLoader = (data: object) => act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data }));
    });
    /** What the chat last told the loader: whether to ask before the page closes. */
    const warns = () => postMessage.mock.calls.map(([message]) => message as { type?: string; enabled?: boolean }).filter((message) => message.type === "leave-warning").at(-1)?.enabled;
    const callIs = (status: "connected" | "idle") => act(() => {
      call(status);
      view.rerender(widget());
    });
    fromLoader({ type: "session", token: "token", parentOrigin: "https://business.test", visitorId });

    expect(await screen.findByText("Hi, how can I help?")).toBeTruthy();
    await vi.waitFor(() => expect(warns()).toBe(true));
    // The chat opens with its panel, so a finished call's captions are on screen.
    callIs("idle");
    expect(screen.getByText("Are you open Sunday?")).toBeTruthy();
    expect(warns()).toBe(true);
    // With the panel closed, links on the site leave without asking, until it opens again.
    fromLoader({ type: "close" });
    expect(warns()).toBe(false);
    fromLoader({ type: "open" });
    expect(warns()).toBe(true);

    // Leaving during a call hangs up, so the panel being closed doesn't matter then.
    callIs("connected");
    fromLoader({ type: "close" });
    expect(warns()).toBe(true);
    callIs("idle");
    expect(warns()).toBe(false);
    postMessage.mockRestore();
    client.clear();
  });

  it("leaves the sounds GPT-Live marks out of the captions, and joins the words around a sound on its own", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.mocked(useWebVoiceCall).mockReturnValue({
      status: "connected",
      errorKey: null,
      remoteAudioRef: { current: null },
      transcript: [
        { speaker: "assistant", text: "We're open Monday through Friday," },
        { speaker: "caller", text: "[tongue click ]" },
        { speaker: "assistant", text: " 9 to 8." },
        { speaker: "caller", text: "[tongue click ]No, can you connect me [laughs] to the live person?" },
        { speaker: "assistant", text: "I can't bring anyone else onto this call." },
        // A tag still arriving.
        { speaker: "caller", text: " Okay. [coug" },
      ],
      startCall: vi.fn(),
      endCall: vi.fn(),
    } as unknown as ReturnType<typeof useWebVoiceCall>);
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json({ ...config, businessSlug: "acme", voiceEnabled: true })));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    expect(await screen.findByText("We're open Monday through Friday, 9 to 8.")).toBeTruthy();
    expect(screen.getByText("No, can you connect me to the live person?")).toBeTruthy();
    expect(screen.getByText("I can't bring anyone else onto this call.")).toBeTruthy();
    expect(screen.getByText("Okay.")).toBeTruthy();
    expect(screen.queryByText(/click|laughs|coug/)).toBeNull();
    client.clear();
  });
});

describe("widget composer", () => {
  it("puts the details button on its own row under the message box and shows the start of the visitor id", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [visitorMessage, teamReply] }) : Response.json({ ...config, config: { leadForm: { enabled: true } } })));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    const details = await screen.findByRole("button", { name: "chat.leaveDetails" });
    const composer = screen.getByRole("textbox", { name: "chat.composerPlaceholder" });
    const send = screen.getByRole("button", { name: "chat.send" });
    // The message box and send button share the first row; the details button sits in the row below.
    expect(composer.parentElement).toBe(send.parentElement);
    expect(composer.parentElement?.contains(details)).toBe(false);
    expect(composer.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("chat.visitorId 5ef3b4ef")).toBeTruthy();
    expect(screen.queryByText(visitorId)).toBeNull();
    client.clear();
  });

  // packages/shared/src/widget.ts, as /api/widget/lead checks them.
  const LEAD_LENGTHS = [160, 320, 32];

  function openWithContactForm(leadForm: object, messages: object[]) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages }) : Response.json({ ...config, config: { leadForm } })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    return client;
  }

  it("stops each box of the contact form asked before the chat at what the server takes", async () => {
    const client = openWithContactForm({ enabled: true, showBeforeChat: true }, []);

    await screen.findByText("lead.beforeChatHeading");
    expect(["lead.name", "lead.email", "lead.phone"].map((name) => (screen.getByPlaceholderText(name) as HTMLInputElement).maxLength)).toEqual(LEAD_LENGTHS);
    client.clear();
  });

  it("stops each box of the contact form behind the details button at what the server takes", async () => {
    const client = openWithContactForm({ enabled: true }, [visitorMessage, teamReply]);

    fireEvent.click(await screen.findByRole("button", { name: "chat.leaveDetails" }));
    expect(["lead.name", "lead.email", "lead.phone"].map((name) => (screen.getByRole("textbox", { name }) as HTMLInputElement).maxLength)).toEqual(LEAD_LENGTHS);
    client.clear();
  });
});

describe("a message's length", () => {
  /** The chat, open and ready to write in, with the chat requests it sends. */
  async function openComposer() {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const chatRequests: Array<{ content?: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      const path = String(url);
      if (path.includes("/api/widget/history")) return Response.json({ messages: [] });
      if (path.includes("/api/widget/chat")) {
        chatRequests.push(JSON.parse(String(init?.body)) as { content?: string });
        return streamedReply("Thanks for the details.");
      }
      if (path.includes("/api/widget/stream")) return new Response(null, { status: 401 });
      return Response.json(config);
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    const composer = await screen.findByRole("textbox", { name: "chat.composerPlaceholder" }) as HTMLInputElement;
    await vi.waitFor(() => expect(composer.disabled).toBe(false));
    return { client, composer, chatRequests };
  }

  /** The line under the box that the box names as its description, when it names one. */
  function describedBy(composer: HTMLInputElement): HTMLElement | null {
    const id = composer.getAttribute("aria-describedby");
    return id ? document.getElementById(id) : null;
  }

  it("stops the box at a thousand characters, and shows no count before then", async () => {
    const { client, composer } = await openComposer();

    // The browser stops typing there and cuts a longer paste.
    expect(composer.maxLength).toBe(1_000);
    fireEvent.change(composer, { target: { value: "a".repeat(999) } });
    expect(describedBy(composer)).toBeNull();
    expect(screen.queryAllByText("chat.characterLimitReached")).toHaveLength(0);
    expect(screen.getByText("chat.visitorId 5ef3b4ef")).toBeTruthy();
    client.clear();
  });

  it("says under the box, in the visitor ID's place, when the message reaches the limit, and reads it out once", async () => {
    const { client, composer } = await openComposer();
    const spoken = document.querySelector("form [aria-live='polite']");
    expect(spoken?.textContent).toBe("");

    fireEvent.change(composer, { target: { value: "a".repeat(1_000) } });

    const note = describedBy(composer);
    expect(note?.textContent).toBe("chat.characterLimitReached");
    expect(note?.className).toContain("text-red-600");
    expect(screen.queryByText("chat.visitorId 5ef3b4ef")).toBeNull();
    // Screen readers hear it from the live line, which was already on the page, and not again from the note.
    expect(note?.getAttribute("aria-hidden")).toBe("true");
    expect(spoken?.textContent).toBe("chat.characterLimitReached");

    fireEvent.change(composer, { target: { value: "a".repeat(990) } });
    expect(describedBy(composer)).toBeNull();
    expect(spoken?.textContent).toBe("");
    expect(screen.getByText("chat.visitorId 5ef3b4ef")).toBeTruthy();
    client.clear();
  });

  it("keeps a longer value that a script sets to the limit, without half of an emoji at the cut", async () => {
    const { client, composer } = await openComposer();

    fireEvent.change(composer, { target: { value: "a".repeat(1_200) } });
    expect(composer.value).toBe("a".repeat(1_000));

    // An emoji takes two of a string's characters: one more than fits isn't split in half.
    fireEvent.change(composer, { target: { value: `${"b".repeat(999)}${String.fromCodePoint(0x1f600)} and more` } });
    expect(composer.value).toBe("b".repeat(999));
    client.clear();
  });

  it("sends a message of exactly the limit, whole", async () => {
    const { client, composer, chatRequests } = await openComposer();
    const content = "c".repeat(1_000);

    fireEvent.change(composer, { target: { value: content } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });

    expect(await screen.findByText("Thanks for the details.")).toBeTruthy();
    expect(chatRequests).toEqual([expect.objectContaining({ content })]);
    // The box is empty again, so the line under it is gone.
    expect(describedBy(composer)).toBeNull();
    client.clear();
  });
});

describe("widget close button", () => {
  function renderChat() {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json(config)));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    // In a test the page is its own parent, so what the chat sends the loader arrives here.
    const toLoader = vi.spyOn(window, "postMessage");
    const fromLoader = (data: object) => act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data }));
    });
    return { client, toLoader, fromLoader };
  }

  it("closes a chat in a panel over the website from its header, or with Escape, as a phone's full-screen chat has no bubble", async () => {
    const { client, toLoader, fromLoader } = renderChat();
    fromLoader({ type: "session", token: "token", parentOrigin: "https://business.test", visitorId });
    await screen.findByText("Acme");
    expect(screen.queryByRole("button", { name: "chat.close" })).toBeNull();
    fromLoader({ type: "panel", closable: true });
    const close = screen.getByRole("button", { name: "chat.close" });
    // In the header's first row, after the business's name.
    expect(close.parentElement).toBe(screen.getByText("Acme").closest("header")?.firstElementChild);
    fireEvent.click(close);
    expect(toLoader).toHaveBeenCalledWith({ type: "close" }, "*");
    toLoader.mockClear();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "chat.composerPlaceholder" }), { key: "Escape" });
    expect(toLoader).toHaveBeenCalledWith({ type: "close" }, "*");
    client.clear();
  });

  it("has no close button in the page's own element, where the chat stays", async () => {
    const { client, toLoader, fromLoader } = renderChat();
    fromLoader({ type: "session", token: "token", parentOrigin: "https://business.test", visitorId });
    fromLoader({ type: "panel", closable: false });
    await screen.findByText("Acme");
    expect(screen.queryByRole("button", { name: "chat.close" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "chat.composerPlaceholder" }), { key: "Escape" });
    expect(toLoader).not.toHaveBeenCalledWith({ type: "close" }, "*");
    client.clear();
  });
});

// docs/features/info-packages.md#show-a-link-during-a-website-call
describe("package links on a call", () => {
  const linkUrl = () => `${window.location.origin}/d/${"A".repeat(71)}`;

  function openCall(call: Record<string, unknown>, links: () => unknown = () => ({ links: [{ packageName: "Move-in package", url: linkUrl() }] })) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const state = { status: "connected", errorKey: null, remoteAudioRef: { current: null }, transcript: [{ speaker: "assistant", text: "The link is in the chat window." }], linksToken: "biz.call.signature", backendAnswers: 0, startCall: vi.fn(), endCall: vi.fn(), ...call };
    vi.mocked(useWebVoiceCall).mockImplementation(() => ({ ...state }) as unknown as ReturnType<typeof useWebVoiceCall>);
    const reads: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      if (String(url).endsWith("/api/voice/live/session/links")) {
        reads.push(JSON.parse(String(init?.body)));
        return Response.json(links());
      }
      return String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json({ ...config, businessSlug: "acme", voiceEnabled: true });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const widget = () => <QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>;
    const view = render(widget());
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    const update = (next: Record<string, unknown>) => act(() => {
      Object.assign(state, next);
      view.rerender(widget());
    });
    return { client, reads, update };
  }

  it("asks for links when the chat's own call button starts a call", async () => {
    const { client } = openCall({ status: "idle", transcript: [], linksToken: null });
    await screen.findByRole("button", { name: "chat.voiceStart" });
    const options = vi.mocked(useWebVoiceCall).mock.lastCall![0];
    await expect(options.getStartPayload!()).resolves.toEqual({ visitorId, links: "chat" });
    client.clear();
  });

  it("shows the links the call showed as cards under its captions", async () => {
    const { client, reads } = openCall({});
    const card = await screen.findByRole("link", { name: /Move-in package/ });
    expect(card.getAttribute("href")).toBe(linkUrl());
    expect(card.getAttribute("target")).toBe("_blank");
    const captions = screen.getByRole("region", { name: "chat.voiceTranscript" });
    expect(within(captions).getByRole("list", { name: "chat.packageLinks" })).toBeTruthy();
    // Under the captions.
    expect(within(captions).getByText("The link is in the chat window.").compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reads).toEqual([{ token: "biz.call.signature" }]);
    client.clear();
  });

  it("reads the links again after each answer from the backend, every 10 seconds while the call is live, and once after it ends", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { client, reads, update } = openCall({});
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    update({ backendAnswers: 1 });
    await vi.waitFor(() => expect(reads).toHaveLength(2));
    await act(async () => { vi.advanceTimersByTime(10_000); });
    await vi.waitFor(() => expect(reads).toHaveLength(3));
    update({ status: "ended" });
    await vi.waitFor(() => expect(reads).toHaveLength(4));
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(reads).toHaveLength(4);
    // The card stays with the call's captions.
    expect(screen.getByRole("link", { name: /Move-in package/ })).toBeTruthy();
    client.clear();
  });

  // On a 12-19 call on a test deployment a link showed only after the caller asked three times.
  it("reads the links again as the receptionist speaks, though no answer from the backend reaches the window", async () => {
    let kept = false;
    const asked = { speaker: "caller", text: "Can you put the move-in package in the chat?" };
    const { client, reads, update } = openCall({ transcript: [asked] }, () => ({ links: kept ? [{ packageName: "Move-in package", url: linkUrl() }] : [] }));
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    // The worker kept the link, then the receptionist says it's there.
    kept = true;
    update({ transcript: [asked, { speaker: "assistant", text: "Okay, it's in the chat window now." }] });
    await screen.findByRole("link", { name: /Move-in package/ }, { timeout: 3_000 });
    expect(reads).toHaveLength(2);
    client.clear();
  });

  it("shows no card for a link to anywhere else", async () => {
    const { client, reads } = openCall({}, () => ({ links: [{ packageName: "Elsewhere", url: `https://evil.example/d/${"A".repeat(71)}` }] }));
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    await screen.findByText("The link is in the chat window.");
    expect(screen.queryByRole("list", { name: "chat.packageLinks" })).toBeNull();
    client.clear();
  });

  it("reads none on a call that shows no links, nor before the call connects", async () => {
    const { client, reads, update } = openCall({ linksToken: null });
    await screen.findByText("The link is in the chat window.");
    update({ backendAnswers: 1 });
    update({ status: "connecting", transcript: [], linksToken: "biz.call.signature", backendAnswers: 0 });
    await act(async () => { await Promise.resolve(); });
    expect(reads).toEqual([]);
    client.clear();
  });
});

// docs/features/website-widget.md#type-into-a-call-from-the-chat
describe("typing during a call from the chat", () => {
  type Sent = { path: string; body: unknown };
  const asked = "What's the best email address for it?";

  /**
   * The chat with a call from its own button, as the call hook gives it: what
   * the hook adds once the call was told joins its captions. `respond` answers
   * the typed text route and the chat's.
   */
  function chatInCall(call: Record<string, unknown>, respond: (path: string) => Response | Promise<Response> | undefined = () => undefined, history: Record<string, unknown> = { messages: [] }) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const state = { status: "connected", errorKey: null, remoteAudioRef: { current: null }, transcript: [{ speaker: "assistant", text: asked }], linksToken: null, typingToken: "rtc_1.signature", backendAnswers: 0, startCall: vi.fn(), endCall: vi.fn(), ...call };
    vi.mocked(useWebVoiceCall).mockImplementation(function useCallStandIn() {
      const [typed, setTyped] = useState<unknown[]>([]);
      const addTypedTurn = useCallback((text: string) => setTyped((turns) => [...turns, { speaker: "caller", text, typed: true }]), []);
      // A new list only when the captions change, as the hook's own.
      const spoken = state.transcript;
      const transcript = useMemo(() => [...spoken, ...typed], [spoken, typed]);
      return { ...state, transcript, addTypedTurn } as unknown as ReturnType<typeof useWebVoiceCall>;
    });
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      const path = new URL(String(url), "https://admin.test").pathname;
      if (init?.method === "POST") sent.push({ path, body: JSON.parse(String(init.body)) });
      const answer = respond(path);
      if (answer) return answer;
      if (path === "/api/widget/history") return Response.json({ automationState: "ai_active", ...history });
      if (path === "/api/widget/stream") return new Response(null, { status: 404 });
      return Response.json({ ...config, businessSlug: "acme", voiceEnabled: true });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const widget = () => <QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>;
    const view = render(widget());
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    const update = (next: Record<string, unknown>) => act(() => {
      Object.assign(state, next);
      view.rerender(widget());
    });
    return { client, sent, update, sentTo: (route: string) => sent.filter((request) => request.path === route) };
  }

  async function type(text: string, box = "chat.voiceTypePlaceholder") {
    const composer = await screen.findByRole("textbox", { name: box }) as HTMLInputElement;
    await vi.waitFor(() => expect(composer.disabled).toBe(false));
    fireEvent.change(composer, { target: { value: text } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });
    return composer;
  }

  const captions = () => screen.getByRole("region", { name: "chat.voiceTranscript" });
  const follows = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("sends what the visitor types to the call's receptionist, not the chat, and shows it in the call's captions", async () => {
    const { client, sent, sentTo } = chatInCall({}, (path) => path === "/api/voice/live/session/text" ? Response.json({ ok: true }, { status: 202 }) : undefined);
    expect(await screen.findByText(asked)).toBeTruthy();
    const composer = await type("jane@example.com");
    await vi.waitFor(() => expect(sentTo("/api/voice/live/session/text")).toEqual([{ path: "/api/voice/live/session/text", body: { token: "rtc_1.signature", text: "jane@example.com" } }]));
    const typed = await within(captions()).findByText("jane@example.com");
    expect(follows(within(captions()).getByText(asked), typed)).toBe(true);
    expect(composer.value).toBe("");
    // Nothing went to the chat's own receptionist, which the call never hears.
    expect(sent.map((request) => request.path)).toEqual(["/api/voice/live/session/text"]);
    client.clear();
  });

  it("shows what the caller typed as they typed it, in a bubble of its own", async () => {
    const { client } = chatInCall({ transcript: [{ speaker: "assistant", text: asked }, { speaker: "caller", text: "It's" }, { speaker: "caller", text: "jane [at] example.com", typed: true }, { speaker: "caller", text: " that one." }] });
    expect(await within(await screen.findByRole("region", { name: "chat.voiceTranscript" })).findByText("jane [at] example.com")).toBeTruthy();
    expect(within(captions()).getByText("It's")).toBeTruthy();
    expect(within(captions()).getByText("that one.")).toBeTruthy();
    client.clear();
  });

  it("keeps the text in the box, and says why, when the call didn't take it", async () => {
    const answers = [Response.json({ code: "call_typing_limit" }, { status: 429 }), new Response(null, { status: 500 }), Response.json({ code: "call_not_live" }, { status: 409 })];
    const { client } = chatInCall({}, (path) => path === "/api/voice/live/session/text" ? answers.shift() : undefined);
    await screen.findByText(asked);
    const composer = await type("jane@example.com");
    expect(await screen.findByText("chat.voiceTypingLimit")).toBeTruthy();
    expect(composer.value).toBe("jane@example.com");
    await act(async () => { fireEvent.submit(composer.closest("form")!); });
    expect(await screen.findByText("chat.sendingFailed")).toBeTruthy();
    // No copy of the worker held the call, though it's still live here, as while another copy takes over from one that died.
    await act(async () => { fireEvent.submit(composer.closest("form")!); });
    await vi.waitFor(() => expect(answers).toHaveLength(0));
    expect(screen.getByText("chat.sendingFailed")).toBeTruthy();
    expect(screen.queryByText("chat.voiceTypingEnded")).toBeNull();
    expect(composer.value).toBe("jane@example.com");
    expect(within(captions()).queryByText("jane@example.com")).toBeNull();
    client.clear();
  });

  it("says the call ended when it ended before the receptionist got the text, and sends the text to the chat next", async () => {
    let refuse = (_answer: Response) => {};
    const late = new Promise<Response>((resolve) => { refuse = resolve; });
    const { client, sentTo, update } = chatInCall({}, (path) => path === "/api/voice/live/session/text" ? late : path === "/api/widget/chat" ? streamedReply("Thanks, we'll email it.") : undefined);
    await screen.findByText(asked);
    const composer = await type("jane@example.com");
    update({ status: "ended" });
    await act(async () => { refuse(Response.json({ code: "call_not_live" }, { status: 409 })); });
    expect(await screen.findByText("chat.voiceTypingEnded")).toBeTruthy();
    expect(composer.value).toBe("jane@example.com");
    await type("jane@example.com", "chat.composerPlaceholder");
    expect(await screen.findByText("Thanks, we'll email it.")).toBeTruthy();
    expect(sentTo("/api/voice/live/session/text")).toHaveLength(1);
    expect(sentTo("/api/widget/chat")).toHaveLength(1);
    client.clear();
  });

  it("sends to the chat once the call ends, and shows those messages below the call's captions", async () => {
    const { client, sentTo, update } = chatInCall({}, (path) => path === "/api/widget/chat" ? streamedReply("Sure, what is it?") : undefined, { messages: [{ id: "m1", role: "user", content: "Hi there" }, { id: "m2", role: "assistant", content: "Hello! How can I help?" }] });
    await screen.findByText(asked);
    update({ status: "ended" });
    await type("One more thing", "chat.composerPlaceholder");
    expect(await screen.findByText("Sure, what is it?")).toBeTruthy();
    expect(sentTo("/api/voice/live/session/text")).toEqual([]);
    expect(sentTo("/api/widget/chat")).toHaveLength(1);
    // In the order it happened: the chat before the call, the call, then the chat after it.
    expect(follows(screen.getByText("Hello! How can I help?"), captions())).toBe(true);
    expect(follows(captions(), screen.getByText("One more thing"))).toBe(true);
    expect(follows(screen.getByText("One more thing"), screen.getByText("Sure, what is it?"))).toBe(true);
    client.clear();
  });

  it("shows a new chat that a message after the call starts below the call's captions", async () => {
    // A chat that went a day without messages: the visitor's next message starts a new one, which the thread shows from there.
    const { client, update } = chatInCall({}, (path) => path === "/api/widget/chat" ? streamedReply("Happy to help again.") : undefined, { conversationId: "chat_1", idle: true, messages: [{ id: "m1", role: "user", content: "Hi there" }, { id: "m2", role: "assistant", content: "Hello! How can I help?" }] });
    await screen.findByText(asked);
    update({ status: "ended" });
    await type("Back again", "chat.composerPlaceholder");
    expect(await screen.findByText("Happy to help again.")).toBeTruthy();
    expect(screen.queryByText("Hello! How can I help?")).toBeNull();
    expect(follows(captions(), screen.getByText("Back again"))).toBe(true);
    client.clear();
  });

  // As on a call from an older server, which gives the window no typing token.
  it("sends to the chat during a call that takes no typed text, and shows the messages below the call's captions", async () => {
    const { client, sentTo } = chatInCall({ typingToken: null }, (path) => path === "/api/widget/chat" ? streamedReply("We'll email it.") : undefined);
    await screen.findByText(asked);
    await type("jane@example.com", "chat.composerPlaceholder");
    expect(await screen.findByText("We'll email it.")).toBeTruthy();
    expect(sentTo("/api/widget/chat")).toHaveLength(1);
    expect(follows(captions(), screen.getByText("jane@example.com"))).toBe(true);
    client.clear();
  });
});

describe("widget call button", () => {
  it("shows a full-width Say Allo! button under the business name", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const startCall = vi.fn();
    vi.mocked(useWebVoiceCall).mockReturnValue({
      status: "idle",
      errorKey: null,
      remoteAudioRef: { current: null },
      transcript: [],
      startCall,
      endCall: vi.fn(),
    } as unknown as ReturnType<typeof useWebVoiceCall>);
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json({ ...config, businessSlug: "acme", voiceEnabled: true })));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    const call = await screen.findByRole("button", { name: "chat.voiceStart" });
    // Its own row in the header, after the row with the business name, as wide
    // as the chat, with the line under it saying calls are with an AI and recorded.
    const header = call.closest("header");
    expect(call.parentElement?.parentElement).toBe(header);
    expect(call.parentElement?.lastElementChild?.textContent).toBe("chat.voiceRecorded");
    expect(header?.querySelector("p")?.textContent).toBe("Acme");
    expect(call.className).toContain("w-full");
    expect(call.getAttribute("title")).toBe("chat.voiceButton");
    fireEvent.click(call);
    expect(startCall).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it("leaves out the line about AI and recording once the business turns the notice off", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.mocked(useWebVoiceCall).mockReturnValue({ status: "idle", errorKey: null, remoteAudioRef: { current: null }, transcript: [], startCall: vi.fn(), endCall: vi.fn() } as unknown as ReturnType<typeof useWebVoiceCall>);
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json({ ...config, businessSlug: "acme", voiceEnabled: true, recordingNotice: false })));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    expect(await screen.findByRole("button", { name: "chat.voiceStart" })).toBeTruthy();
    expect(screen.queryByText("chat.voiceRecorded")).toBeNull();
    client.clear();
  });

  it.each([
    ["rateLimited", "chat.voiceRateLimited"],
    ["connectionDropped", "chat.voiceEnded"],
    ["generic", "chat.voiceUnavailable"],
  ])("tells the visitor what happened to the call (%s)", async (errorKey, message) => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.mocked(useWebVoiceCall).mockReturnValue({ status: "error", errorKey, remoteAudioRef: { current: null }, transcript: [], startCall: vi.fn(), endCall: vi.fn() } as unknown as ReturnType<typeof useWebVoiceCall>);
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json({ ...config, businessSlug: "acme", voiceEnabled: true })));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    expect(await screen.findByText(message)).toBeTruthy();
    client.clear();
  });
});

describe("widget loading state", () => {
  it("draws the chat in the loader's color with placeholders until the settings arrive", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.mocked(useWebVoiceCall).mockReturnValue({ status: "idle", errorKey: null, remoteAudioRef: { current: null }, transcript: [], startCall: vi.fn(), endCall: vi.fn() } as unknown as ReturnType<typeof useWebVoiceCall>);
    let answer: (response: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((url: URL | string) => String(url).includes("/api/widget/history")
      ? Promise.resolve(Response.json({ messages: [] }))
      : new Promise<Response>((resolve) => { answer = resolve; })));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" initialColor="#ffd100" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    const send = screen.getByRole("button", { name: "chat.send" });
    expect(send.style.backgroundColor).toBe("rgb(255, 209, 0)");
    expect(screen.getByRole("status").textContent).toContain("chat.loadingTranscript");
    // Placeholders stand in for the name and the call button.
    expect(container.querySelectorAll("header .animate-pulse")).toHaveLength(2);

    await act(async () => {
      answer(Response.json({ ...config, config: { color: "#ffd100" }, businessSlug: "acme", voiceEnabled: true }));
    });
    expect(await screen.findByText("chat.voiceStart")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(container.querySelectorAll(".animate-pulse")).toHaveLength(0);
    expect(send.style.backgroundColor).toBe("rgb(255, 209, 0)");
    client.clear();
  });

  it("puts dark text on light widget colors and white text on dark ones", () => {
    expect(readableOn("#ffd100")).toBe("#18181b");
    expect(readableOn("#fff")).toBe("#18181b");
    expect(readableOn("#0f766e")).toBe("#ffffff");
    expect(readableOn("#7c3aed")).toBe("#ffffff");
  });
});

describe("widget first load", () => {
  function openChat(respond: (url: string, init?: RequestInit) => Promise<Response>, initialColor?: string) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.mocked(useWebVoiceCall).mockReturnValue({ status: "idle", errorKey: null, remoteAudioRef: { current: null }, transcript: [], startCall: vi.fn(), endCall: vi.fn() } as unknown as ReturnType<typeof useWebVoiceCall>);
    const fetchMock = vi.fn((url: URL | string, init?: RequestInit) => String(url).includes("/api/widget/stream") ? Promise.resolve(new Response(null, { status: 401 })) : respond(String(url), init));
    vi.stubGlobal("fetch", fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" initialColor={initialColor} /></QueryClientProvider>);
    const session = (token: string) => act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token, parentOrigin: "https://business.test", visitorId } }));
    });
    session("token");
    return { client, container: view.container, fetchMock, session };
  }

  const composer = () => screen.getByRole("textbox", { name: "chat.composerPlaceholder" }) as HTMLInputElement;

  it("asks for the history with the settings and shows a returning visitor's chat once both are in", async () => {
    const settings = held();
    const history = held();
    const { client, container, fetchMock } = openChat((url) => url.includes("/api/widget/history") ? history.response : settings.response);

    // Both requests leave as soon as the session arrives, before either answers.
    await vi.waitFor(() => expect(fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname).sort()).toEqual(["/api/widget/config", "/api/widget/history"]));

    await act(async () => {
      settings.send(Response.json({ ...config, config: { color: "#7c3aed", subtitle: "Open until 6", greeting: "Welcome to Acme!", leadForm: { enabled: true, showBeforeChat: true } }, businessSlug: "acme", voiceEnabled: true }));
    });
    const send = screen.getByRole("button", { name: "chat.send" });
    await vi.waitFor(() => expect(send.style.backgroundColor).toBe("rgb(124, 58, 237)"));
    // The settings alone show nothing yet, so a returning visitor never sees the greeting or the details form first.
    expect(screen.getByRole("status").textContent).toContain("chat.loadingTranscript");
    expect(container.querySelectorAll("header .animate-pulse")).toHaveLength(2);
    expect(screen.queryByText("Open until 6")).toBeNull();
    expect(screen.queryByRole("button", { name: "chat.voiceStart" })).toBeNull();
    expect(screen.queryByText("chat.welcome")).toBeNull();
    expect(screen.queryByText("Welcome to Acme!")).toBeNull();
    expect(screen.queryByText("lead.beforeChatHeading")).toBeNull();
    expect(composer().disabled).toBe(true);

    await act(async () => {
      history.send(Response.json({ automationState: "ai_active", messages: [visitorMessage, teamReply] }));
    });
    expect(await screen.findByText(visitorMessage.content)).toBeTruthy();
    expect(screen.getByText(teamReply.content)).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.querySelectorAll(".animate-pulse")).toHaveLength(0);
    expect(screen.getByText("Open until 6")).toBeTruthy();
    expect(screen.getByRole("button", { name: "chat.voiceStart" })).toBeTruthy();
    expect(screen.queryByText("chat.welcome")).toBeNull();
    expect(screen.queryByText("lead.beforeChatHeading")).toBeNull();
    expect(composer().disabled).toBe(false);
    client.clear();
  });

  it("keeps the history out of sight until the settings arrive", async () => {
    const settings = held();
    const historyBody = vi.fn(async () => ({ automationState: "human_handoff", messages: [visitorMessage, teamReply] }));
    const { client } = openChat((url) => url.includes("/api/widget/history") ? Promise.resolve({ ok: true, json: historyBody } as unknown as Response) : settings.response);

    await vi.waitFor(() => expect(historyBody).toHaveBeenCalled());
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.queryByText(visitorMessage.content)).toBeNull();
    expect(screen.queryByText("chat.handoffBanner")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("chat.loadingTranscript");
    expect(composer().disabled).toBe(true);

    await act(async () => {
      settings.send(Response.json({ ...config, config: { color: "#7c3aed" } }));
    });
    // The visitor's own messages come in the business's color, never the loading one.
    const message = await screen.findByText(visitorMessage.content);
    expect(message.closest<HTMLElement>("[style]")?.style.backgroundColor).toBe("rgb(124, 58, 237)");
    expect(screen.getByText("chat.handoffBanner")).toBeTruthy();
    client.clear();
  });

  it("opens a history that arrived before the settings at its latest message", async () => {
    // jsdom lays nothing out, so each element in the thread counts as 100px here.
    const scrollTops = new WeakMap<HTMLElement, number>();
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get(this: HTMLElement) { return this.childElementCount * 100; } });
    Object.defineProperty(HTMLElement.prototype, "scrollTop", { configurable: true, get(this: HTMLElement) { return scrollTops.get(this) ?? 0; }, set(this: HTMLElement, value: number) { scrollTops.set(this, value); } });
    try {
      const settings = held();
      const historyBody = vi.fn(async () => ({ automationState: "ai_active", messages: [visitorMessage, teamReply] }));
      const { client, container } = openChat((url) => url.includes("/api/widget/history") ? Promise.resolve({ ok: true, json: historyBody } as unknown as Response) : settings.response);
      await vi.waitFor(() => expect(historyBody).toHaveBeenCalled());
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

      await act(async () => {
        settings.send(Response.json(config));
      });
      await screen.findByText(teamReply.content);
      const thread = container.querySelector<HTMLElement>(".overflow-y-auto")!;
      expect(thread.scrollHeight).toBe(200);
      expect(thread.scrollTop).toBe(200);
      client.clear();
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
      Reflect.deleteProperty(HTMLElement.prototype, "scrollTop");
    }
  });

  it("keeps the chat on screen while a renewed session reloads the settings, without loading the history again", async () => {
    const renewedSettings = held();
    const historyRequests = vi.fn();
    const { client, fetchMock, session } = openChat((url, init) => {
      if (url.includes("/api/widget/history")) {
        historyRequests();
        return Promise.resolve(Response.json({ automationState: "ai_active", messages: [visitorMessage, teamReply] }));
      }
      return (init?.headers as Record<string, string>).authorization === "Bearer renewed" ? renewedSettings.response : Promise.resolve(Response.json(config));
    });
    expect(await screen.findByText(teamReply.content)).toBeTruthy();
    await vi.waitFor(() => expect(composer().disabled).toBe(false));

    session("renewed");
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => String(url).includes("/api/widget/config") && (init?.headers as Record<string, string>).authorization === "Bearer renewed")).toBe(true));
    expect(composer().disabled).toBe(false);
    expect(screen.getByText(teamReply.content)).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();

    await act(async () => {
      renewedSettings.send(Response.json(config));
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    // The live updates bring anything new, so the renewal alone doesn't reload the history.
    expect(historyRequests).toHaveBeenCalledTimes(1);
    expect(screen.getByText(teamReply.content)).toBeTruthy();
    client.clear();
  });
});

describe("widget reply language", () => {
  it.each([["es", "es"], ["sr", "sr"], ["fr-CA", "fr"], ["en", "en"]])("asks for replies in the language the widget shows, %s", async (language, locale) => {
    widgetLanguage.current = language;
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const chatRequests: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      const path = String(url);
      if (path.includes("/api/widget/history")) return Response.json({ messages: [] });
      if (path.includes("/api/widget/chat")) {
        chatRequests.push(JSON.parse(String(init?.body)));
        return streamedReply("Claro.");
      }
      if (path.includes("/api/widget/stream")) return new Response(null, { status: 401 });
      return Response.json(config);
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    const composer = await screen.findByRole("textbox", { name: "chat.composerPlaceholder" });
    await vi.waitFor(() => expect((composer as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(composer, { target: { value: "¿Abren los domingos?" } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });

    expect(await screen.findByText("Claro.")).toBeTruthy();
    expect(chatRequests).toEqual([expect.objectContaining({ visitorId, content: "¿Abren los domingos?", locale })]);
    client.clear();
  });
});

describe("widgetLocale", () => {
  it("shows the language the widget's settings set, whatever the browser's", () => {
    expect(widgetLocale("fr", ["es-MX", "en-US"], "en")).toBe("fr");
  });

  it("follows the visitor's browser when the settings set none, taking the first language the widget has", () => {
    expect(widgetLocale(undefined, ["es-MX", "en-US"], "fr")).toBe("es");
    expect(widgetLocale(undefined, ["de-DE", "sr-Latn-RS", "en"], "fr")).toBe("sr");
  });

  it("falls back to the business's language when the widget has none of the browser's", () => {
    expect(widgetLocale(undefined, ["de-DE", "ja"], "fr")).toBe("fr");
    expect(widgetLocale(undefined, [], "en")).toBe("en");
  });

  it("switches the widget to the visitor's browser language once its settings load", async () => {
    const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["es-MX", "en-US"]);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => String(url).includes("/api/widget/history") ? Response.json({ messages: [] }) : Response.json({ ...config, business: { ...config.business, defaultLocale: "fr" } })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    await vi.waitFor(() => expect(widgetLanguage.change).toHaveBeenCalledWith("es"));
    expect(widgetLanguage.change).not.toHaveBeenCalledWith("fr");
    languages.mockRestore();
    client.clear();
  });
});

describe("widget chat errors", () => {
  const errorId = "3f2b6c1e-9a1d-4e5f-8b7a-2c3d4e5f6a7b";

  async function sendTo(chat: () => Response) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => {
      const path = String(url);
      if (path.includes("/api/widget/history")) return Response.json({ automationState: "ai_active", messages: [] });
      if (path.includes("/api/widget/chat")) return chat();
      if (path.includes("/api/widget/stream")) return new Response(null, { status: 401 });
      return Response.json(config);
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    const composer = await screen.findByRole("textbox", { name: "chat.composerPlaceholder" });
    await vi.waitFor(() => expect((composer as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(composer, { target: { value: "Hi" } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });
    return client;
  }

  it("shows the Error ID of a reply the server couldn't give, so the business can look it up", async () => {
    const client = await sendTo(() => createUIMessageStreamResponse({
      stream: createUIMessageStream({
        execute: ({ writer }) => {
          writer.write({ type: "start", messageId: "a1" });
          writer.write({ type: "text-start", id: "a1" });
          writer.write({ type: "error", errorText: JSON.stringify({ error: "The chat could not be processed.", code: "chat_reply_failed", errorId }) });
          writer.write({ type: "finish", finishReason: "error" });
        },
      }),
    }));

    expect(await screen.findByText(`chat.errorId ${errorId}`)).toBeTruthy();
    expect(screen.getByText("chat.sendingFailed")).toBeTruthy();
    client.clear();
  });

  it("shows the Error ID of a message the server couldn't take", async () => {
    const client = await sendTo(() => Response.json({ error: "Request failed.", code: "chat_failed", errorId }, { status: 500 }));

    expect(await screen.findByText(`chat.errorId ${errorId}`)).toBeTruthy();
    client.clear();
  });

  it("names no Error ID for the month's chat limit", async () => {
    const client = await sendTo(() => Response.json({ error: "This month's chat session limit has been reached.", code: "chat_ai_limit_reached" }, { status: 402 }));

    expect(await screen.findByText("chat.limitReached")).toBeTruthy();
    expect(screen.queryByText(/chat\.errorId/)).toBeNull();
    client.clear();
  });

  it.each([
    [429, "chat_daily_limit_reached", "chat.dailyLimitReached"],
    [429, "widget_rate_limited", "chat.rateLimited"],
    [403, "widget_challenge_required", "chat.challengeFailed"],
    // Only from a chat window older than the limit, whose box took a longer message.
    [400, "chat_message_too_long", "chat.messageTooLong"],
  ])("tells the visitor why a %s %s refusal stopped their message", async (status, code, key) => {
    const client = await sendTo(() => Response.json({ error: "Refused.", code }, { status }));

    expect(await screen.findByText(key)).toBeTruthy();
    expect(screen.queryByText(/chat\.errorId/)).toBeNull();
    client.clear();
  });

  it("asks the loader for a new session when the server no longer takes this one", async () => {
    const posted = vi.spyOn(window, "postMessage");
    const client = await sendTo(() => Response.json({ error: "The widget session is invalid or expired.", code: "widget_session_invalid" }, { status: 401 }));

    await vi.waitFor(() => expect(posted).toHaveBeenCalledWith({ type: "session-expired" }, "*"));
    posted.mockRestore();
    client.clear();
  });
});

describe("links in chat replies", () => {
  const reply = "Book online at https://acme.example/book. You can also use [our booking page](https://acme.example/book).";
  // A link's text ends with a note only screen readers read, as the package cards' does.
  const expectedLinks = [
    { text: "https://acme.example/book (chat.opensInNewTab)", href: "https://acme.example/book", target: "_blank", rel: "noreferrer noopener" },
    { text: "our booking page (chat.opensInNewTab)", href: "https://acme.example/book", target: "_blank", rel: "noreferrer noopener" },
  ];

  function openChat(respond: (url: string) => Response | undefined) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => respond(String(url)) ?? (String(url).includes("/api/widget/stream") ? new Response(null, { status: 401 }) : Response.json(config))));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    return client;
  }

  function shownLinks(startsWith: string) {
    const content = [...document.querySelectorAll<HTMLElement>(".widget-message-content")].find((element) => element.textContent?.startsWith(startsWith));
    return content ? [...content.querySelectorAll("a")].map((anchor) => ({ text: anchor.textContent, href: anchor.getAttribute("href"), target: anchor.getAttribute("target"), rel: anchor.getAttribute("rel") })) : [];
  }

  it("turns web addresses in the receptionist's streamed reply into links", async () => {
    const client = openChat((url) => {
      if (url.includes("/api/widget/history")) return Response.json({ automationState: "ai_active", messages: [] });
      if (!url.includes("/api/widget/chat")) return undefined;
      return createUIMessageStreamResponse({
        stream: createUIMessageStream({
          execute: ({ writer }) => {
            writer.write({ type: "start", messageId: "a1" });
            writer.write({ type: "text-start", id: "a1" });
            // In pieces, as a model streams it, so links only complete in later pieces.
            for (const delta of reply.match(/.{1,12}/g)!) writer.write({ type: "text-delta", id: "a1", delta });
            writer.write({ type: "text-end", id: "a1" });
            writer.write({ type: "finish", finishReason: "stop" });
          },
        }),
      });
    });

    const composer = await screen.findByRole("textbox", { name: "chat.composerPlaceholder" });
    await vi.waitFor(() => expect((composer as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(composer, { target: { value: "Can I book online?" } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });

    await vi.waitFor(() => expect(shownLinks("Book online")).toEqual(expectedLinks));
    client.clear();
  });

  it("turns web addresses in a team member's reply into underlined links that wrap", async () => {
    const client = openChat((url) => url.includes("/api/widget/history")
      ? Response.json({ automationState: "human_handoff", teamMemberName: "Yuri", messages: [visitorMessage, { id: "m2", role: "assistant", content: reply, fromTeam: true, teamMemberName: "Yuri" }] })
      : undefined);

    expect(await screen.findByText("chat.teamJoined Yuri")).toBeTruthy();
    expect(shownLinks("Book online")).toEqual(expectedLinks);
    // The base styles take a link's underline away, so the message gives it back.
    const content = screen.getByText("our booking page").closest(".widget-message-content")!;
    expect(content.className).toContain("[&_a]:underline");
    expect(content.closest("div")?.className).toContain("wrap-anywhere");
    client.clear();
  });

  it("shows the download links that end the receptionist's reply as cards, and every other link as a link", async () => {
    const own = `${window.location.origin}/d/${"A".repeat(71)}`;
    const elsewhere = `https://elsewhere.example/d/${"B".repeat(71)}`;
    const client = openChat((url) => url.includes("/api/widget/history")
      ? Response.json({ automationState: "ai_active", messages: [
        { id: "m1", role: "user", content: `[Pasted](${own})` },
        { id: "m2", role: "assistant", content: `The link is below. It works until 2027-01-11.\n\n[Move-in package](${own})` },
        { id: "m3", role: "assistant", content: `[Other site](${elsewhere})` },
      ] })
      : undefined);

    const cards = await screen.findByRole("list", { name: "chat.packageLinks" });
    const card = within(cards).getByRole("link");
    expect(card.getAttribute("href")).toBe(own);
    expect(card.getAttribute("target")).toBe("_blank");
    expect(card.getAttribute("rel")).toBe("noreferrer noopener");
    expect(card.textContent).toBe("Move-in packagechat.packageLinkOpen (chat.opensInNewTab)");
    // The reply's words stay above the card, without the link line.
    expect(shownLinks("The link is below.")).toEqual([]);
    expect(screen.getByText("The link is below. It works until 2027-01-11.")).toBeTruthy();
    // The visitor's own message, and a link to another site, are never cards.
    expect(screen.getAllByRole("list", { name: "chat.packageLinks" })).toHaveLength(1);
    expect(shownLinks("Pasted")).toEqual([{ text: "Pasted (chat.opensInNewTab)", href: own, target: "_blank", rel: "noreferrer noopener" }]);
    expect(shownLinks("Other site")).toEqual([{ text: "Other site (chat.opensInNewTab)", href: elsewhere, target: "_blank", rel: "noreferrer noopener" }]);
    client.clear();
  });

  // docs/knowledge/architecture.md#give-links-in-answers
  it("shows a link from the knowledge inside the reply's words, even on a line of its own at the end, never as a card", async () => {
    const client = openChat((url) => url.includes("/api/widget/history")
      ? Response.json({ automationState: "ai_active", messages: [
        { id: "m1", role: "user", content: "Where is your API documentation?" },
        { id: "m2", role: "assistant", content: "Our API documentation is at <https://docs.acme.example/api/start>, and the [setup guide](https://docs.acme.example/setup) walks you through the first steps.\n\n[Documentation](https://docs.acme.example/)" },
      ] })
      : undefined);

    await screen.findByText(/Our API documentation is at/);
    expect(shownLinks("Our API documentation")).toEqual([
      { text: "https://docs.acme.example/api/start (chat.opensInNewTab)", href: "https://docs.acme.example/api/start", target: "_blank", rel: "noreferrer noopener" },
      { text: "setup guide (chat.opensInNewTab)", href: "https://docs.acme.example/setup", target: "_blank", rel: "noreferrer noopener" },
      { text: "Documentation (chat.opensInNewTab)", href: "https://docs.acme.example/", target: "_blank", rel: "noreferrer noopener" },
    ]);
    const content = screen.getByText(/Our API documentation is at/).closest(".widget-message-content")!;
    // The visitor reads the address itself, without its angle brackets or the note.
    expect([...content.querySelectorAll("a")].map((anchor) => anchor.firstChild?.textContent)).toEqual(["https://docs.acme.example/api/start", "setup guide", "Documentation"]);
    expect(content.textContent).not.toMatch(/[<>]/);
    expect(screen.queryByRole("list", { name: "chat.packageLinks" })).toBeNull();
    client.clear();
  });
});

describe("the chat's Turnstile check (AUDIT-004)", () => {
  type TurnstileOptions = Parameters<NonNullable<Window["turnstile"]>["render"]>[1];

  /** Turnstile as the chat's frame meets it: each run ends as `outcome` says. */
  function fakeTurnstile(outcome: (options: TurnstileOptions, run: number) => void) {
    let options: TurnstileOptions | undefined;
    let runs = 0;
    const api = {
      ready: (callback: () => void) => callback(),
      render: vi.fn((_container: HTMLElement, given: TurnstileOptions) => { options = given; return "widget-1"; }),
      execute: vi.fn(() => { runs += 1; const run = runs; queueMicrotask(() => act(() => outcome(options!, run))); }),
      reset: vi.fn(),
      remove: vi.fn(),
    };
    vi.stubGlobal("turnstile", api);
    return api;
  }

  type Sent = { path: string; init: RequestInit | undefined };

  function openChat(respond: (path: string) => Response | Promise<Response> | undefined) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const requests: Sent[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      const path = String(url);
      requests.push({ path, init });
      const answer = await respond(path);
      if (answer) return answer;
      if (path.includes("/api/widget/history")) return Response.json({ automationState: "ai_active", messages: [] });
      if (path.includes("/api/widget/stream")) return new Response(null, { status: 404 });
      return Response.json(config);
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" challengeSiteKey="site-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    return { client, requests, sentTo: (route: string) => requests.filter((request) => new URL(request.path, "https://admin.test").pathname === route) };
  }

  async function send(text: string) {
    const composer = await screen.findByRole("textbox", { name: "chat.composerPlaceholder" });
    await vi.waitFor(() => expect((composer as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(composer, { target: { value: text } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });
    return composer as HTMLInputElement;
  }

  const header = (request: Sent | undefined, name: string) => new Headers(request?.init?.headers).get(name);
  const checked = () => Response.json({ token: "checked-session", expiresAt: "2030-01-01T00:00:00.000Z", expiresIn: 3600, visitorId });

  it("checks the visitor as the session arrives, and sends messages with the session the check signed", async () => {
    const turnstile = fakeTurnstile((options) => options.callback("turnstile-token"));
    const { client, sentTo } = openChat((path) => {
      if (path.includes("/api/widget/session/verify")) return checked();
      if (path.includes("/api/widget/chat")) return streamedReply("We open at ten.");
      return undefined;
    });

    // The check runs while the visitor reads and types.
    await vi.waitFor(() => expect(sentTo("/api/widget/session/verify")).toHaveLength(1));
    const verify = sentTo("/api/widget/session/verify")[0];
    expect(header(verify, "authorization")).toBe("Bearer token");
    expect(header(verify, "x-widget-parent-origin")).toBe("https://business.test");
    expect(JSON.parse(String(verify?.init?.body))).toEqual({ turnstileToken: "turnstile-token" });
    expect(turnstile.render).toHaveBeenCalledExactlyOnceWith(expect.any(HTMLElement), expect.objectContaining({ sitekey: "site-key", action: "widget_chat", appearance: "interaction-only", execution: "execute" }));

    await send("When do you open?");
    expect(await screen.findByText("We open at ten.")).toBeTruthy();
    expect(header(sentTo("/api/widget/chat")[0], "authorization")).toBe("Bearer checked-session");
    // The settings and history keep the loader's session; the session needed one check.
    expect(header(sentTo("/api/widget/config")[0], "authorization")).toBe("Bearer token");
    expect(turnstile.execute).toHaveBeenCalledTimes(1);

    await send("And on Sundays?");
    await vi.waitFor(() => expect(sentTo("/api/widget/chat")).toHaveLength(2));
    expect(header(sentTo("/api/widget/chat")[1], "authorization")).toBe("Bearer checked-session");
    expect(turnstile.execute).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it("keeps the message in the box, and says why, when the check can't pass", async () => {
    fakeTurnstile((options) => options.callback("turnstile-token"));
    // A refusal for good, as for a website taken off the key's list.
    const { client, sentTo } = openChat((path) => path.includes("/api/widget/session/verify") ? Response.json({ error: "Refused.", code: "widget_origin_denied" }, { status: 403 }) : undefined);
    await vi.waitFor(() => expect(sentTo("/api/widget/session/verify")).toHaveLength(1));

    const composer = await send("Hi");
    expect(await screen.findByText("chat.challengeFailed")).toBeTruthy();
    expect(composer.value).toBe("Hi");
    expect(sentTo("/api/widget/chat")).toHaveLength(0);
    // Sending tried the check again, once.
    expect(sentTo("/api/widget/session/verify")).toHaveLength(2);
    client.clear();
  });

  it("tries again with a new token when Cloudflare turned the first one down", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const turnstile = fakeTurnstile((options, run) => options.callback(`turnstile-token-${run}`));
    let verifies = 0;
    const { client, sentTo } = openChat((path) => {
      if (!path.includes("/api/widget/session/verify")) return undefined;
      verifies += 1;
      return verifies === 1 ? Response.json({ error: "The check didn't pass.", code: "widget_challenge_failed" }, { status: 403 }) : checked();
    });

    await vi.waitFor(() => expect(sentTo("/api/widget/session/verify")).toHaveLength(2), { timeout: 5_000 });
    expect(JSON.parse(String(sentTo("/api/widget/session/verify")[1]?.init?.body))).toEqual({ turnstileToken: "turnstile-token-2" });
    // A widget that ran before starts over for its new token.
    expect(turnstile.reset).toHaveBeenCalledWith("widget-1");
    vi.mocked(Math.random).mockRestore();
    client.clear();
  });

  it("shows Turnstile's box, with a line asking the visitor to tick it, only when Cloudflare wants that", async () => {
    let tick: () => void = () => {};
    fakeTurnstile((options) => {
      options["before-interactive-callback"]?.();
      tick = () => {
        options["after-interactive-callback"]?.();
        options.callback("turnstile-token");
      };
    });
    const { client, sentTo } = openChat((path) => path.includes("/api/widget/session/verify") ? checked() : undefined);

    expect(await screen.findByText("chat.challengePrompt")).toBeTruthy();
    expect(sentTo("/api/widget/session/verify")).toHaveLength(0);
    act(() => tick());
    await vi.waitFor(() => expect(sentTo("/api/widget/session/verify")).toHaveLength(1));
    await vi.waitFor(() => expect(screen.queryByText("chat.challengePrompt")).toBeNull());
    client.clear();
  });

  it("asks the loader for a new session when the check finds this one expired", async () => {
    const posted = vi.spyOn(window, "postMessage");
    fakeTurnstile((options) => options.callback("turnstile-token"));
    const { client, sentTo } = openChat((path) => path.includes("/api/widget/session/verify") ? Response.json({ error: "The widget session is invalid or expired.", code: "widget_session_invalid" }, { status: 401 }) : undefined);

    await vi.waitFor(() => expect(posted).toHaveBeenCalledWith({ type: "session-expired" }, "*"));
    // The loader's new session brings its own check, so this one stops.
    expect(sentTo("/api/widget/session/verify")).toHaveLength(1);
    posted.mockRestore();
    client.clear();
  });

  it("sends with the loader's session, and loads no Turnstile, on a deployment without the check", async () => {
    const turnstile = fakeTurnstile((options) => options.callback("turnstile-token"));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    const requests: Sent[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      const path = String(url);
      requests.push({ path, init });
      if (path.includes("/api/widget/history")) return Response.json({ automationState: "ai_active", messages: [] });
      if (path.includes("/api/widget/chat")) return streamedReply("Hello!");
      if (path.includes("/api/widget/stream")) return new Response(null, { status: 404 });
      return Response.json(config);
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" challengeSiteKey={null} /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });

    await send("Hi");
    expect(await screen.findByText("Hello!")).toBeTruthy();
    expect(header(requests.find((request) => request.path.includes("/api/widget/chat")), "authorization")).toBe("Bearer token");
    expect(requests.some((request) => request.path.includes("/api/widget/session/verify"))).toBe(false);
    expect(turnstile.render).not.toHaveBeenCalled();
    client.clear();
  });
});

// What the thread shows before the first message is widget-chat-start.tsx, tested beside it with the widget's real words.
describe("a chat whose receptionist runs a survey", () => {
  const openings = { en: "Thanks for taking our visit survey. Shall we start?", fr: "Thanks for taking our visit survey. Pouvons-nous commencer ?", es: "Thanks for taking our visit survey. ¿Empezamos?", sr: "Thanks for taking our visit survey. Da počnemo?" };
  const survey = { purpose: "How your visit went", audience: "the store's manager", minutes: 2, questions: 2, openings };
  const card = () => screen.queryByRole("region", { name: "survey.label" });

  function openSurveyChat(settings: object, history: object, chatRequests: unknown[] = []) {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Element.prototype.scrollTo = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string, init?: RequestInit) => {
      const path = String(url);
      if (path.includes("/api/widget/history")) return Response.json(history);
      if (path.includes("/api/widget/chat")) {
        chatRequests.push(JSON.parse(String(init?.body)));
        return streamedReply("Sur une échelle de 0 à 10, nous recommanderiez-vous ?");
      }
      if (path.includes("/api/widget/stream")) return new Response(null, { status: 404 });
      return Response.json({ ...config, ...settings });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><WidgetChatClient widgetKey="widget-key" /></QueryClientProvider>);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://business.test", data: { type: "session", token: "token", parentOrigin: "https://business.test", visitorId } }));
    });
    return client;
  }

  it("opens on the survey's card and its opening in the widget's language, and keeps the opening above the visitor's answer", async () => {
    widgetLanguage.current = "fr-CA";
    const chatRequests: unknown[] = [];
    const client = openSurveyChat({ survey, config: { greeting: "Welcome to Acme!" } }, { messages: [] }, chatRequests);

    const opening = await screen.findByText(openings.fr);
    expect(card()).toBeTruthy();
    expect(card()!.textContent).toContain("How your visit went");
    // The survey takes the place of the welcome and the greeting, and the chat has no call button to name.
    expect(screen.queryByText("chat.welcome")).toBeNull();
    expect(screen.queryByText("Welcome to Acme!")).toBeNull();
    expect(screen.queryByText("survey.voiceHint")).toBeNull();

    const composer = screen.getByRole("textbox", { name: "chat.composerPlaceholder" });
    await vi.waitFor(() => expect((composer as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(composer, { target: { value: "Oui" } });
    await act(async () => { fireEvent.submit(composer.closest("form")!); });

    const question = await screen.findByText("Sur une échelle de 0 à 10, nous recommanderiez-vous ?");
    // The server is told the language the opening was read in.
    expect(chatRequests).toEqual([expect.objectContaining({ visitorId, content: "Oui", locale: "fr" })]);
    expect(card()).toBeNull();
    const answer = screen.getByText("Oui");
    expect(opening.isConnected).toBe(true);
    expect(opening.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(answer.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    client.clear();
  });

  it("shows a returning visitor's chat as it is saved, with neither the card nor the opening", async () => {
    const client = openSurveyChat({ survey }, { automationState: "ai_active", conversationId: "chat-1", messages: [{ id: "m1", role: "user", content: "Yes, go ahead" }, { id: "m2", role: "assistant", content: "How likely are you to recommend us?" }] });

    expect(await screen.findByText("How likely are you to recommend us?")).toBeTruthy();
    expect(card()).toBeNull();
    expect(screen.queryByText(openings.en)).toBeNull();
    client.clear();
  });

  it("says how to answer by voice when the chat has its call button, and leaves the thread to the call's captions during one", async () => {
    const call = { status: "idle", errorKey: null, remoteAudioRef: { current: null }, transcript: [] as Array<{ speaker: string; text: string }>, startCall: vi.fn(), endCall: vi.fn() };
    vi.mocked(useWebVoiceCall).mockImplementation(() => ({ ...call }) as unknown as ReturnType<typeof useWebVoiceCall>);
    const client = openSurveyChat({ survey, businessSlug: "acme", voiceEnabled: true }, { messages: [] });

    expect(await screen.findByText(openings.en)).toBeTruthy();
    expect(screen.getByText("survey.voiceHint")).toBeTruthy();
    expect(screen.getByRole("button", { name: "chat.voiceStart" })).toBeTruthy();

    // The visitor starts the call: the receptionist says the opening itself.
    call.status = "connected";
    call.transcript = [{ speaker: "assistant", text: "Thanks for taking our visit survey. This call is with an AI assistant and is recorded. Shall we start?" }];
    await act(async () => { fireEvent.change(screen.getByRole("textbox", { name: "chat.composerPlaceholder" }), { target: { value: "y" } }); });

    expect(await screen.findByText(/This call is with an AI assistant/)).toBeTruthy();
    expect(card()).toBeNull();
    expect(screen.queryByText(openings.en)).toBeNull();
    client.clear();
  });
});
