// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveMessagesSurface } from "./live-messages-surface";
import { testNavigation } from "@/lib/navigation-testing";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

// The pictures and files customers text, in Messages (docs/features/sms.md#see-the-pictures-people-text):
// each picture drawn in its text, from the dashboard's own signed-in address
// for it, any other file offered as a download, and the list naming a text
// that came without words.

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
const texter = { contactPhone: "+14375550134", visitorName: null, visitorEmail: null, channel: "sms", conversationStatus: "open", automationState: "ai_active", teamRequestedAt: null };
const text = (conversation: string, name: string, id: string, body: string, values: Row = {}): Row => ({ ...texter, conversationId: conversation, contactName: name, id, messageChannel: "sms", body, direction: "inbound", status: "received", createdAt: "2026-09-01T12:00:00Z", media: [], ...values });

/** The inbox with these conversations' latest messages, and the thread the server gives for any of them. */
function show(latest: Row[], thread: Row) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", active: true }] });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (new URL(url, "http://admin.test").searchParams.get("conversationId")) return Response.json(thread);
    return Response.json({ messages: latest, hasNext: false });
  }));
  render(<QueryClientProvider client={client}><LiveMessagesSurface /></QueryClientProvider>);
}

describe("a text's pictures and files", () => {
  it("draws each picture in its text from the dashboard's own address for it, opening it full size, and offers any other file as a download", async () => {
    const latest = text("texts", "Ada Texter", "m1", "", { mediaType: "image/jpeg" });
    show([latest], { messages: [{ ...latest, media: [{ contentType: "image/jpeg" }, { contentType: "video/mp4" }] }], textReplies: false, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter/ }));

    const picture = await screen.findByRole("img", { name: "page.media.picture" });
    expect(picture.getAttribute("src")).toBe("/api/messages/m1/media/0?businessId=business");
    expect(picture.getAttribute("loading")).toBe("lazy");
    const opens = picture.closest("a")!;
    expect(opens.getAttribute("href")).toBe("/api/messages/m1/media/0?businessId=business");
    expect(opens.getAttribute("target")).toBe("_blank");
    expect(opens.getAttribute("rel")).toBe("noopener noreferrer");
    const file = screen.getByRole("link", { name: "page.media.file" });
    expect(file.getAttribute("href")).toBe("/api/messages/m1/media/1?businessId=business");
    expect(file.hasAttribute("download")).toBe(true);
    // Session replay never records them.
    expect(picture.closest(".ph-no-capture")).toBe(file.closest(".ph-no-capture"));
    expect(picture.closest(".ph-no-capture")).not.toBeNull();
  });

  it("says a picture can't be shown when it doesn't load, as when Twilio no longer has it", async () => {
    const latest = text("texts", "Ada Texter", "m1", "Is this the right door?", { mediaType: "image/png" });
    show([latest], { messages: [{ ...latest, media: [{ contentType: "image/png" }] }], textReplies: false, smsReplyHold: null });
    await userEvent.click(await screen.findByRole("button", { name: /Ada Texter/ }));

    fireEvent.error(await screen.findByRole("img", { name: "page.media.picture" }));
    expect(await screen.findByText("page.media.unavailable")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "page.media.picture" })).toBeNull();
    // The words still show, in the list and in the text.
    expect(screen.getAllByText("Is this the right door?")).toHaveLength(2);
  });

  it("names a text that came with only a picture or a file in the conversation list", async () => {
    show([
      text("photo", "Ada Photo", "p1", "", { mediaType: "image/png" }),
      text("clip", "Ben Clip", "c1", "", { mediaType: "video/mp4" }),
      text("words", "Cy Words", "w1", "On my way", { mediaType: "image/jpeg" }),
      text("empty", "Di Empty", "e1", "", { mediaType: null }),
    ], { messages: [], textReplies: false, smsReplyHold: null });

    expect(within(await screen.findByRole("button", { name: /Ada Photo/ })).getByText("page.attachmentPreviewPhoto")).toBeTruthy();
    expect(within(screen.getByRole("button", { name: /Ben Clip/ })).getByText("page.attachmentPreviewDocument")).toBeTruthy();
    expect(within(screen.getByRole("button", { name: /Cy Words/ })).getByText("On my way")).toBeTruthy();
    expect(within(screen.getByRole("button", { name: /Di Empty/ })).getByText("page.emptyPreview")).toBeTruthy();
  });
});
