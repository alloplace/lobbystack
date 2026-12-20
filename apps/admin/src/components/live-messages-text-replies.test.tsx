// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveMessagesSurface } from "./live-messages-surface";
import { testNavigation } from "@/lib/navigation-testing";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

// The receptionist's replies to texts in Messages (docs/roadmap/sms-ai-replies.md):
// what it wrote is marked, and the team takes a text conversation over, or
// gives it back, as it does a website chat.

const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string) => key }) }));
vi.mock("@/lib/realtime-query", () => ({ subscribeRealtimeQuery: () => () => {} }));
vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);

const clients: QueryClient[] = [];
beforeEach(() => {
  telemetryRef.current = createRecordedBrowserTelemetry();
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.stubGlobal("EventSource", class { addEventListener() {} close() {} });
});
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); testNavigation.reset(); });

type Row = Record<string, unknown>;
const texter = { conversationId: "texts", contactName: "Ada Texter", contactPhone: "+14375550134", visitorName: null, visitorEmail: null, channel: "sms", conversationStatus: "open", automationState: "ai_active", teamRequestedAt: null };
const message = (id: string, body: string, direction: "inbound" | "outbound", values: Row = {}): Row => ({ ...texter, id, messageChannel: "sms", body, direction, status: direction === "inbound" ? "received" : "delivered", createdAt: "2026-09-01T12:00:00Z", ...values });

/** The inbox with one conversation, its thread as the server gives it, and the server's answer to Take over or Resume AI. */
function show(conversation: Row, thread: Row) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", active: true }] });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return Response.json({ ok: true });
    if (new URL(url, "http://admin.test").searchParams.get("conversationId")) return Response.json(thread);
    return Response.json({ messages: [conversation], hasNext: false });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><LiveMessagesSurface /></QueryClientProvider>);
  return fetchMock;
}

describe("what the receptionist wrote", () => {
  it("is marked in a text conversation and a website chat alike, and the team's messages aren't", async () => {
    const latest = message("m3", "Thanks, see you then.", "inbound");
    show(latest, { messages: [message("m1", "Are you open Saturday?", "inbound"), message("m2", "Yes, from 9 to 1.", "outbound", { aiGenerated: true }), message("m4", "We moved you to 10.", "outbound", { aiGenerated: false, sentByUserId: "user" }), latest], textReplies: true, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter/ }));
    expect((await screen.findByText("Yes, from 9 to 1.")).parentElement!.textContent).toContain("page.aiWritten");
    expect(screen.getByText("We moved you to 10.").parentElement!.textContent).not.toContain("page.aiWritten");
    expect(screen.getByText("Are you open Saturday?").parentElement!.textContent).not.toContain("page.aiWritten");
    cleanup();

    const chat = { ...texter, conversationId: "chat", contactName: null, contactPhone: null, visitorName: "Ada Visitor", channel: "web_chat" };
    const question = { ...chat, id: "c1", messageChannel: "web_chat", body: "Do you take walk-ins?", direction: "inbound", status: "received", createdAt: "2026-09-01T12:00:00Z" };
    show(question, { messages: [question, { ...question, id: "c2", body: "We do, until 4.", direction: "outbound", aiGenerated: true }] });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Visitor/ }));
    expect((await screen.findByText("We do, until 4.")).parentElement!.textContent).toContain("page.aiWritten");
  });
});

describe("a text conversation the receptionist answers", () => {
  it("shows who has it and takes it over for the team", async () => {
    const latest = message("m1", "Can I move my cleaning?", "inbound");
    const fetchMock = show(latest, { messages: [latest], textReplies: true, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter/ }));
    expect(await screen.findByText("page.automationAiActive")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "page.takeOver" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/messages?businessId=business", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ conversationId: "texts", automationState: "human_handoff" }) })));
  });

  it("gives it back with Resume AI, and says when the receptionist answers again", async () => {
    const latest = message("m1", "Ok thanks", "inbound", { automationState: "human_handoff" });
    const fetchMock = show(latest, { messages: [latest], textReplies: true, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter/ }));
    expect(await screen.findByText("page.textTeamDescription")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "page.joinChat" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "page.automationResumeAi" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/messages?businessId=business", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ conversationId: "texts", automationState: "ai_active" }) })));
  });

  it("has no AI controls where nothing answers the business's texts", async () => {
    const latest = message("m1", "Hello?", "inbound");
    show(latest, { messages: [latest], textReplies: false, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter/ }));
    await screen.findAllByText("Hello?");
    expect(screen.queryByText("page.automationAiActive")).toBeNull();
    expect(screen.queryByRole("button", { name: "page.takeOver" })).toBeNull();
    expect(screen.queryByRole("button", { name: "page.automationResumeAi" })).toBeNull();
    expect(screen.queryByText("page.textTeamDescription")).toBeNull();
  });
});

describe("someone texting who asked for a person", () => {
  const waiting = message("m1", "Can I talk to someone?", "inbound", { automationState: "human_handoff", teamRequestedAt: "2026-09-01T12:00:00Z" });

  it("is marked in the list and the thread, with what happens next, and no Join chat", async () => {
    show(waiting, { messages: [waiting], textReplies: true, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter.*page\.waitingBadge/ }));
    expect(await screen.findByText("page.textWaitingTitle")).toBeTruthy();
    expect(screen.getByText("page.textWaitingDescription")).toBeTruthy();
    expect(screen.queryByText("page.waitingDescription")).toBeNull();
    expect(screen.queryByRole("button", { name: "page.joinChat" })).toBeNull();
    expect(screen.getByRole("button", { name: "page.automationResumeAi" })).toBeTruthy();
  });

  it("stays marked after the business stops answering texts, with nothing to give back", async () => {
    show(waiting, { messages: [waiting], textReplies: false, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter.*page\.waitingBadge/ }));
    expect(await screen.findByText("page.textWaitingTitle")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "page.automationResumeAi" })).toBeNull();
  });

  it("says why nobody can text back when the customer can't get texts, though they're still marked waiting", async () => {
    show(waiting, { messages: [waiting], textReplies: true, smsReplyHold: "opted_out" });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter.*page\.waitingBadge/ }));
    expect(await screen.findByText("page.textWaitingTitle")).toBeTruthy();
    expect(screen.getByText("page.smsHold.optedOut")).toBeTruthy();
    expect(screen.queryByText("page.textWaitingDescription")).toBeNull();
  });

  it("announces the conversation's notice to screen readers as it changes", async () => {
    show(waiting, { messages: [waiting], textReplies: true, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter.*page\.waitingBadge/ }));
    expect((await screen.findByRole("status")).textContent).toBe("page.textWaitingDescription");
  });
});
