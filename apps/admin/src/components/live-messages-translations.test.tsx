// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LiveMessagesSurface } from "./live-messages-surface";
import { testNavigation } from "@/lib/navigation-testing";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

// Translated messages on the Messages page (docs/features/translations.md).

vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string, options?: Record<string, unknown>) => options ? `${key} ${JSON.stringify(options)}` : key }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => createRecordedBrowserTelemetry().telemetry }));
const realtime = vi.hoisted(() => ({ subscribe: vi.fn(() => () => {}) }));
vi.mock("@/lib/realtime-query", () => ({ subscribeRealtimeQuery: realtime.subscribe }));
vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); vi.useRealTimers(); testNavigation.reset(); window.localStorage.clear(); });

type Translated = { translation?: string | null; translationLocale?: string | null; sourceLocale?: string | null; translationPending?: boolean };
const message = (id: string, direction: "inbound" | "outbound", body: string, translated: Translated = {}, createdAt = "2026-11-30T12:00:00Z") => ({ id, conversationId: "conversation-1", contactName: null, contactPhone: null, visitorName: "Lucía", visitorEmail: null, channel: "web_chat", conversationStatus: "open", automationState: "ai_active", teamRequestedAt: null, messageChannel: "web_chat", body, direction, status: "delivered", translation: null, translationLocale: null, sourceLocale: null, translationPending: false, createdAt, ...translated });
type Thread = { messages: Array<ReturnType<typeof message>>; translation: { locale: string | null; requestable: boolean } };

function setup({ role = "business_owner", threads }: { role?: string; threads: Thread[] }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", active: true, role }] });
  let read = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return Response.json({ queued: true });
    if (!url.startsWith("/api/messages")) return Response.json({ receptionists: [] });
    if (new URL(url, "http://admin.test").searchParams.get("conversationId")) return Response.json({ newerConversationId: null, smsReplyHold: null, ...threads[Math.min(read++, threads.length - 1)] });
    return Response.json({ messages: [threads[0]!.messages.at(-1)], hasNext: false });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><LiveMessagesSurface /></QueryClientProvider>);
  return { client, fetchMock };
}

async function openThread(body: string) {
  await userEvent.click(await screen.findByRole("button", { name: /Lucía/ }));
  await waitFor(() => expect(screen.getAllByText(body).length).toBeGreaterThan(0));
}

const SPANISH_CHAT: Thread = {
  messages: [
    message("m1", "inbound", "Hola, ¿abren el sábado?", { translation: "Hi, are you open on Saturday?", translationLocale: "en", sourceLocale: "es" }),
    message("m2", "outbound", "Sí, de 9 a 13.", { translation: "Yes, from 9 to 1.", translationLocale: "en", sourceLocale: "es" }),
    // Just written: its translation is on its way.
    message("m3", "inbound", "Perfecto, gracias.", { translationPending: true }),
  ],
  translation: { locale: "en", requestable: false },
};

describe("a conversation's translations", () => {
  it("show under each message on its side, say Translating… while one is on its way, and hide with Show translations", async () => {
    setup({ threads: [SPANISH_CHAT] });
    await openThread("Perfecto, gracias.");
    const inbound = await screen.findByText("Hi, are you open on Saturday?");
    expect(inbound.closest(".flex-col")!.className).toContain("items-start");
    expect(screen.getByText("Yes, from 9 to 1.").closest(".flex-col")!.className).toContain("items-end");
    // Each original takes its own text direction, for right-to-left languages.
    expect(screen.getByText("Hola, ¿abren el sábado?", { selector: "p" }).getAttribute("dir")).toBe("auto");
    expect(screen.getByText("translations.translating")).toBeTruthy();
    expect(screen.getByText(`translations.translatedFrom ${JSON.stringify({ sources: "Spanish", target: "English" })}`)).toBeTruthy();
    expect(realtime.subscribe).toHaveBeenCalledWith(expect.anything(), "business", ["messages", "business", "thread"], ["message.translated"]);

    await userEvent.click(screen.getByRole("switch", { name: "translations.show" }));
    expect(screen.queryByText("Hi, are you open on Saturday?")).toBeNull();
    expect(screen.queryByText("translations.translating")).toBeNull();
  });

  it("change nothing for a conversation in the business's language, even while a new message's check is on its way", async () => {
    setup({ threads: [{ messages: [message("m1", "inbound", "Are you open on Saturday?", { translationLocale: "en", sourceLocale: "en" }), message("m2", "outbound", "Yes, 9 to 1.", { translationPending: true })], translation: { locale: "en", requestable: false } }] });
    await openThread("Yes, 9 to 1.");
    expect(screen.queryByText(/translations\./)).toBeNull();
  });

  it("can be asked for on a conversation from before translation", async () => {
    const before: Thread = { messages: [message("m1", "inbound", "Hola, ¿abren el sábado?"), message("m2", "outbound", "Sí, de 9 a 13.")], translation: { locale: "en", requestable: true } };
    const { client, fetchMock } = setup({ role: "scheduler", threads: [before, before, SPANISH_CHAT] });
    await openThread("Sí, de 9 a 13.");
    await userEvent.click(await screen.findByRole("button", { name: "translations.translate" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/messages?businessId=business", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ conversationId: "conversation-1", action: "translate" }) })));
    expect(await screen.findByRole("button", { name: "translations.translating" })).toBeTruthy();

    // message.translated reloads the thread.
    await act(async () => { await client.invalidateQueries({ queryKey: ["messages", "business", "thread"] }); });
    await screen.findByText("Hi, are you open on Saturday?");
    expect(screen.queryByRole("button", { name: "translations.translate" })).toBeNull();
  });

  it("offer Translate only to people who can reply to customers", async () => {
    setup({ role: "viewer", threads: [{ messages: [message("m1", "inbound", "Hola, ¿abren el sábado?")], translation: { locale: "en", requestable: true } }] });
    await openThread("Hola, ¿abren el sábado?");
    expect(screen.queryByRole("button", { name: "translations.translate" })).toBeNull();
  });

  it("reload a thread whose translation is still on its way two minutes on, so the server can offer Translate", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const late: Thread = { messages: SPANISH_CHAT.messages.map((row) => ({ ...row, translationPending: false })), translation: { locale: "en", requestable: true } };
    const { fetchMock } = setup({ threads: [SPANISH_CHAT, late] });
    await openThread("Perfecto, gracias.");
    const threadReads = () => fetchMock.mock.calls.filter(([url]) => url.includes("conversationId=")).length;
    expect(threadReads()).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(125_000); });
    await waitFor(() => expect(threadReads()).toBe(2));
    expect(await screen.findByRole("button", { name: "translations.translate" })).toBeTruthy();
    expect(screen.queryByText("translations.translating")).toBeNull();
  });
});
