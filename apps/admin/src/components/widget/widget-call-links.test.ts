// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CALL_LINKS_ENDPOINT, CALL_LINKS_POLL_MS, CALL_LINKS_SPEECH_MS, CALL_LINKS_TIMEOUT_MS, receptionistSpeech, useCallWindowLinks } from "./widget-call-links";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const answer = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
const download = `${window.location.origin}/d/${"a".repeat(40)}`;

// docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat
describe("the links a call from the website chat shows in its window", () => {
  it("reads the call's package links and web links once it connects, and after each answer", async () => {
    const fetch = vi.fn(async () => answer({ links: [{ packageName: "Brochure", url: download }], addresses: [{ label: "Sign-up page", url: "https://example.com/signup" }] }));
    vi.stubGlobal("fetch", fetch);
    const { result, rerender } = renderHook((props: { live: boolean; backendAnswers: number }) => useCallWindowLinks({ linksToken: "token_1", receptionistSpeech: 0, ...props }), { initialProps: { live: false, backendAnswers: 0 } });
    expect(fetch).not.toHaveBeenCalled();
    rerender({ live: true, backendAnswers: 0 });
    await waitFor(() => expect(result.current.webLinks).toEqual([{ label: "Sign-up page", url: "https://example.com/signup" }]));
    expect(result.current.links).toEqual([{ packageName: "Brochure", url: download }]);
    expect(fetch).toHaveBeenCalledWith(CALL_LINKS_ENDPOINT, expect.objectContaining({ method: "POST", body: JSON.stringify({ token: "token_1" }) }));

    // An answer without the web links, as when the server couldn't read them, keeps those shown.
    fetch.mockResolvedValueOnce(answer({ links: [] }));
    rerender({ live: true, backendAnswers: 1 });
    await waitFor(() => expect(result.current.links).toEqual([]));
    expect(result.current.webLinks).toEqual([{ label: "Sign-up page", url: "https://example.com/signup" }]);
  });

  it("shows none for a call without a links token, and none of the last call's for a new one", async () => {
    const fetch = vi.fn(async () => answer({ links: [], addresses: [{ label: "Docs", url: "https://example.com/docs" }] }));
    vi.stubGlobal("fetch", fetch);
    const { result, rerender } = renderHook((props: { linksToken: string | null }) => useCallWindowLinks({ ...props, live: true, backendAnswers: 0, receptionistSpeech: 0 }), { initialProps: { linksToken: null as string | null } });
    expect(result.current).toEqual({ links: [], webLinks: [] });
    expect(fetch).not.toHaveBeenCalled();
    rerender({ linksToken: "token_1" });
    await waitFor(() => expect(result.current.webLinks).toHaveLength(1));
    fetch.mockImplementation(async () => answer({ links: [], addresses: [] }));
    rerender({ linksToken: "token_2" });
    await waitFor(() => expect(result.current.webLinks).toEqual([]));
  });

  // On a 12-19 call on a test deployment the window showed a link the worker
  // had shown only on a later read, after the caller had asked three times:
  // GPT-Live's session.commentary.appended may reach only the worker that
  // added the answer, never the browser. The receptionist says a link is
  // there only after the backend's answer, which comes after the worker kept
  // the link, so a read made while the receptionist speaks finds it.
  it("reads the links as the receptionist speaks, at most every 1.5 seconds, with no answer from the backend reaching the window", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => answer({ links: [], addresses: [] }));
    vi.stubGlobal("fetch", fetch);
    const { result, rerender } = renderHook((props: { receptionistSpeech: number }) => useCallWindowLinks({ linksToken: "token_1", live: true, backendAnswers: 0, ...props }), { initialProps: { receptionistSpeech: 0 } });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(fetch).toHaveBeenCalledTimes(1);

    // The worker kept the link, and the receptionist says it's there.
    fetch.mockImplementation(async () => answer({ links: [], addresses: [{ label: "Sign-up page", url: "https://example.com/signup" }] }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    rerender({ receptionistSpeech: 12 });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.current.webLinks).toEqual([{ label: "Sign-up page", url: "https://example.com/signup" }]);

    // The receptionist's next words, within 1.5 seconds of that read, wait for them to pass: one read follows.
    rerender({ receptionistSpeech: 30 });
    rerender({ receptionistSpeech: 45 });
    await act(async () => { await vi.advanceTimersByTimeAsync(CALL_LINKS_SPEECH_MS - 1); });
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(fetch).toHaveBeenCalledTimes(3);
    // Silence reads nothing more until the 10 seconds pass.
    await act(async () => { await vi.advanceTimersByTimeAsync(CALL_LINKS_SPEECH_MS * 2); });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  // One read at a time keeps the answers in order, so a request the network
  // holds up mustn't hold up every read after it for the rest of the call.
  it("gives up on a read after 5 seconds, so the read asked for meanwhile runs, and drops the one in flight when the call goes", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("The read was given up.", "AbortError")));
    }));
    vi.stubGlobal("fetch", fetch);
    const { result, rerender, unmount } = renderHook((props: { receptionistSpeech: number }) => useCallWindowLinks({ linksToken: "token_1", live: true, backendAnswers: 0, ...props }), { initialProps: { receptionistSpeech: 0 } });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(fetch).toHaveBeenCalledTimes(1);
    rerender({ receptionistSpeech: 12 });
    await act(async () => { await vi.advanceTimersByTimeAsync(CALL_LINKS_TIMEOUT_MS - 1); });
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockImplementationOnce(async () => answer({ links: [], addresses: [{ label: "Sign-up page", url: "https://example.com/signup" }] }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.current.webLinks).toEqual([{ label: "Sign-up page", url: "https://example.com/signup" }]);

    rerender({ receptionistSpeech: 30 });
    await act(async () => { await vi.advanceTimersByTimeAsync(CALL_LINKS_SPEECH_MS); });
    expect(fetch).toHaveBeenCalledTimes(3);
    const inFlight = fetch.mock.calls[2]![1]!.signal!;
    expect(inFlight.aborted).toBe(false);
    unmount();
    expect(inFlight.aborted).toBe(true);
  });

  it("waits at most 1.5 seconds for the next read when the device's clock goes back", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => answer({ links: [], addresses: [] }));
    vi.stubGlobal("fetch", fetch);
    const { rerender } = renderHook((props: { receptionistSpeech: number }) => useCallWindowLinks({ linksToken: "token_1", live: true, backendAnswers: 0, ...props }), { initialProps: { receptionistSpeech: 0 } });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() - 60_000);
    rerender({ receptionistSpeech: 12 });
    await act(async () => { await vi.advanceTimersByTimeAsync(CALL_LINKS_SPEECH_MS); });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps the answer of a read in flight when the backend answers meanwhile, then reads again", async () => {
    let release: (response: Response) => void = () => undefined;
    const fetch = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }))
      .mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", fetch);
    const { result, rerender } = renderHook((props: { backendAnswers: number }) => useCallWindowLinks({ linksToken: "token_1", live: true, receptionistSpeech: 0, ...props }), { initialProps: { backendAnswers: 0 } });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    rerender({ backendAnswers: 1 });
    await act(async () => { release(answer({ links: [], addresses: [{ label: "Docs", url: "https://example.com/docs" }] })); });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(result.current.webLinks).toEqual([{ label: "Docs", url: "https://example.com/docs" }]);
  });

  it("reads every 10 seconds while the call is live, once after it ends, and no more, not even as words arrive", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => answer({ links: [], addresses: [] }));
    vi.stubGlobal("fetch", fetch);
    const { rerender } = renderHook((props: { live: boolean; receptionistSpeech: number }) => useCallWindowLinks({ linksToken: "token_1", backendAnswers: 0, ...props }), { initialProps: { live: true, receptionistSpeech: 0 } });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(CALL_LINKS_POLL_MS); });
    expect(fetch).toHaveBeenCalledTimes(2);
    rerender({ live: false, receptionistSpeech: 0 });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(fetch).toHaveBeenCalledTimes(3);
    rerender({ live: false, receptionistSpeech: 20 });
    await act(async () => { await vi.advanceTimersByTimeAsync(CALL_LINKS_POLL_MS * 3); });
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe("what the receptionist has said, which the window reads the links on", () => {
  it("counts the receptionist's words, but not the greeting's recording or the caller's words, spoken or typed", () => {
    expect(receptionistSpeech([])).toBe(0);
    expect(receptionistSpeech([
      { speaker: "assistant", text: "Thanks for calling.", recorded: true },
      { speaker: "caller", text: "Do you have a sign-up link?" },
      { speaker: "assistant", text: "One moment." },
      { speaker: "caller", text: "sam@example.com", typed: true },
      { speaker: "assistant", text: "It's there." },
    ])).toBe("One moment.".length + "It's there.".length);
  });
});
