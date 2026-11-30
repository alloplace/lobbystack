// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveCallDetailSurface } from "./live-call-detail-surface";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

// Translated transcripts on the call page (docs/features/translations.md).

const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string, options?: Record<string, unknown>) => options ? `${key} ${JSON.stringify(options)}` : key }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/calls/call-1" }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/realtime-query", () => ({ subscribeRealtimeQuery: () => () => {} }));

const clients: QueryClient[] = [];
beforeEach(() => { telemetryRef.current = createRecordedBrowserTelemetry(); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); window.localStorage.clear(); });

type Turn = { id: string; speaker: string; text: string; translation: string | null; translationLocale: string | null; sourceLocale: string | null };
const turn = (id: string, speaker: string, text: string, translated?: { translation: string | null; sourceLocale: string }): Turn => ({ id, speaker, text, translation: translated?.translation ?? null, translationLocale: translated ? "en" : null, sourceLocale: translated?.sourceLocale ?? null });

const SPANISH_CALL = [
  turn("turn-1", "assistant", "Gracias por llamar, ¿en qué puedo ayudarle?", { translation: "Thanks for calling, how can I help you?", sourceLocale: "es" }),
  turn("turn-2", "caller", "Quiero una cita para el sábado.", { translation: "I'd like an appointment for Saturday.", sourceLocale: "es" }),
  // A name alone stays as it is.
  turn("turn-3", "caller", "Ana López", { translation: null, sourceLocale: "es" }),
];

const detail = (transcript: Turn[], translation: { locale: string | null; pending: number; requestable: boolean }) => ({
  call: { id: "call-1", legacyConvexId: null, providerCallId: "CA1", provider: "twilio", transport: "voice", status: "completed", disposition: null, transferState: null, startedAt: "2026-11-30T12:00:00Z", endedAt: "2026-11-30T12:03:00Z", providerDurationSeconds: 180, gatewaySessionId: null },
  contact: null,
  outcome: null,
  timeline: [],
  transcript: transcript.map((row, index) => ({ ...row, sequence: index + 1, confidence: null, final: true, createdAt: "2026-11-30T12:00:05Z" })),
  translation,
  recording: { state: "missing" },
  appointments: [],
  followUpTasks: [],
});

function setup({ role = "business_owner", responses }: { role?: string; responses: Array<ReturnType<typeof detail>> }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", active: true, role }] });
  let read = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith("/api/calls/call-1")) return Response.json({ receptionists: [] });
    if (init?.method === "PATCH") return Response.json({ queued: true });
    return Response.json(responses[Math.min(read++, responses.length - 1)]);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><LiveCallDetailSurface callId="call-1" /></QueryClientProvider>);
  return { client, fetchMock };
}

describe("a call's translations", () => {
  it("show under each turn on its side, with what was spoken, and hide with Show translations", async () => {
    setup({ responses: [detail(SPANISH_CALL, { locale: "en", pending: 0, requestable: false })] });
    const caller = await screen.findByText("I'd like an appointment for Saturday.");
    expect(caller.getAttribute("lang")).toBe("en");
    expect(caller.getAttribute("dir")).toBe("auto");
    // Under the original, on the caller's side.
    const callerTurn = screen.getByText("Quiero una cita para el sábado.").closest(".flex-col")!;
    expect(callerTurn.className).toContain("items-start");
    expect(callerTurn.contains(caller)).toBe(true);
    expect(screen.getByText("Thanks for calling, how can I help you?").closest(".flex-col")!.className).toContain("items-end");
    expect(screen.getAllByText("translations.byAi")).toHaveLength(2);
    expect(screen.getByText(`translations.translatedFrom ${JSON.stringify({ sources: "Spanish", target: "English" })}`)).toBeTruthy();
    // Nothing waits, so nothing to translate.
    expect(screen.queryByRole("button", { name: "translations.translate" })).toBeNull();

    await userEvent.click(screen.getByRole("switch", { name: "translations.show" }));
    expect(screen.queryByText("I'd like an appointment for Saturday.")).toBeNull();
    expect(screen.getByText("Quiero una cita para el sábado.")).toBeTruthy();
  });

  it("change nothing for a call already in the business's language", async () => {
    setup({ responses: [detail([turn("turn-1", "assistant", "Thanks for calling.", { translation: null, sourceLocale: "en" })], { locale: "en", pending: 0, requestable: false })] });
    await screen.findByText("Thanks for calling.");
    expect(screen.queryByText(/translations\./)).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("can be asked for on a call from before translation, and arrive", async () => {
    const before = SPANISH_CALL.map((row) => ({ ...row, translation: null, translationLocale: null, sourceLocale: null }));
    const { client, fetchMock } = setup({ role: "scheduler", responses: [detail(before, { locale: "en", pending: 3, requestable: true }), detail(before, { locale: "en", pending: 3, requestable: true }), detail(SPANISH_CALL, { locale: "en", pending: 0, requestable: false })] });
    await screen.findByText(`translations.notTranslated ${JSON.stringify({ target: "English" })}`);
    await userEvent.click(screen.getByRole("button", { name: "translations.translate" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/calls/call-1?businessId=business", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ action: "translate" }) })));
    // The job runs while the page waits for it.
    expect(await screen.findByRole("button", { name: "translations.translating" })).toBeTruthy();

    // It lands, and transcript.translated reloads the page: Translate goes.
    await act(async () => { await client.invalidateQueries({ queryKey: ["call", "business", "call-1"] }); });
    await screen.findByText("I'd like an appointment for Saturday.");
    expect(screen.queryByRole("button", { name: /translations\.translat/ })).toBeNull();
  });

  it("offer Translate only to people who can reply to customers", async () => {
    setup({ role: "viewer", responses: [detail(SPANISH_CALL.map((row) => ({ ...row, translation: null, translationLocale: null, sourceLocale: null })), { locale: "en", pending: 3, requestable: true })] });
    await screen.findByText("Quiero una cita para el sábado.");
    expect(screen.queryByRole("button", { name: "translations.translate" })).toBeNull();
  });
});
