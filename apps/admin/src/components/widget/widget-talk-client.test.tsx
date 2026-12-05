// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
// The aura draws on a canvas and listens to the call's audio, which jsdom has neither of.
vi.mock("@lobbystack/web-voice", () => ({
  useWebVoiceCall: vi.fn(),
  AuraVoiceOrb: ({ buttonLabel, call }: { buttonLabel: string; call: { startCall: () => Promise<void> } }) => <button type="button" aria-label={`orb ${buttonLabel}`} onClick={() => void call.startCall()} />,
}));

import { useWebVoiceCall, type WebVoiceErrorKey, type WebVoiceTranscriptTurn, type WebVoiceWidgetStatus } from "@lobbystack/web-voice";
import { talkErrorKey, WidgetTalkClient } from "./widget-talk-client";
import { TALK_SESSION_WAIT_MS } from "./widget-talk-session";

const visitorId = "5ef3b4ef-720d-47a7-8320-e6f4707a64e2";
const parentOrigin = "https://business.test";

/** The call as the voice hook reports it, which a test changes between renders. */
function voiceCall({ status = "idle", errorKey = null, transcript = [] }: { status?: WebVoiceWidgetStatus; errorKey?: WebVoiceErrorKey | null; transcript?: WebVoiceTranscriptTurn[] } = {}) {
  const call = {
    status,
    errorKey,
    remoteAudioRef: { current: null },
    transcript,
    startCall: vi.fn(async () => undefined),
    endCall: vi.fn(async () => undefined),
    forceEndCall: vi.fn(async () => undefined),
    isCallActive: status === "connecting" || status === "connected",
    isBusy: status === "requesting_microphone" || status === "connecting",
  };
  vi.mocked(useWebVoiceCall).mockReturnValue(call as unknown as ReturnType<typeof useWebVoiceCall>);
  return call;
}

/** What the frame gave the voice hook on its latest render. */
function voiceOptions() {
  return vi.mocked(useWebVoiceCall).mock.calls.at(-1)![0];
}

/** A message from the page that holds the frame: the loader. */
function fromLoader(data: object, origin = parentOrigin) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { source: window, origin, data }));
  });
}

/** What the frame tells the loader, by type. */
function watchPosts() {
  const spy = vi.spyOn(window, "postMessage").mockImplementation(() => undefined);
  return { of: (type: string) => spy.mock.calls.map(([message]) => message as Record<string, unknown>).filter((message) => message.type === type) };
}

const pressTalk = () => fireEvent.click(screen.getByRole("button", { name: "talk.button" }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(useWebVoiceCall).mockReset();
});

describe("the Talk button's frame", () => {
  it("shows only the button, says it is ready and reports its size", () => {
    const posts = watchPosts();
    voiceCall();
    render(<WidgetTalkClient layout="float" />);

    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(posts.of("ready")).toHaveLength(1);
    expect(posts.of("talk-layout").at(-1)).toMatchObject({ state: "button" });
    // No session until the visitor presses the button.
    expect(posts.of("talk-session")).toHaveLength(0);
  });

  it("opens the call's card, asks for a session and gives the call its visitor and business", async () => {
    const posts = watchPosts();
    const fetchMock = vi.fn(async () => Response.json({ businessSlug: "acme", voiceEnabled: true, business: { name: "Acme Dental" } }));
    vi.stubGlobal("fetch", fetchMock);
    const call = voiceCall();
    render(<WidgetTalkClient layout="float" />);

    pressTalk();
    expect(call.startCall).toHaveBeenCalledTimes(1);
    expect(posts.of("talk-session")).toHaveLength(1);
    expect(posts.of("talk-layout").at(-1)).toMatchObject({ state: "card" });
    expect(voiceOptions().widgetId).toBe("lobbystack-widget");

    const payload = voiceOptions().getStartPayload!();
    // A session sent from any origin but the page's own is ignored.
    fromLoader({ type: "session", token: "token", parentOrigin, visitorId }, "https://other.test");
    expect(fetchMock).not.toHaveBeenCalled();
    fromLoader({ type: "session", token: "token", parentOrigin, visitorId });
    await expect(payload).resolves.toEqual({ visitorId, businessSlug: "acme" });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(`${window.location.origin}/api/widget/config`);
    expect(init.headers).toEqual({ authorization: "Bearer token", "x-widget-parent-origin": parentOrigin });
    expect(voiceOptions().getHeaders!()).toEqual({ authorization: "Bearer token", "x-widget-parent-origin": parentOrigin });
    expect(await screen.findByRole("region", { name: "Acme Dental" })).toBeTruthy();
  });

  it("doesn't start a call the server would refuse", async () => {
    watchPosts();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ voiceEnabled: false })));
    voiceCall();
    render(<WidgetTalkClient layout="float" />);

    pressTalk();
    const payload = voiceOptions().getStartPayload!();
    fromLoader({ type: "session", token: "token", parentOrigin, visitorId });
    await expect(payload).rejects.toThrow("voice_unavailable");
  });

  it("says why when the loader can't get a session, and starts afresh on Call again", async () => {
    const posts = watchPosts();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const call = voiceCall();
    render(<WidgetTalkClient layout="float" />);

    pressTalk();
    const payload = voiceOptions().getStartPayload!();
    fromLoader({ type: "session-error", code: "widget_origin_denied" });
    await expect(payload).rejects.toThrow("widget_session_failed");
    expect(screen.getByText("errors.originDenied")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "talk.callAgain" }));
    expect(screen.queryByText("errors.originDenied")).toBeNull();
    expect(call.startCall).toHaveBeenCalledTimes(2);
    expect(posts.of("talk-session")).toHaveLength(2);
  });

  it("asks the loader for a new session when the server no longer takes it", async () => {
    const posts = watchPosts();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "widget_session_invalid" }, { status: 401 })));
    voiceCall();
    render(<WidgetTalkClient layout="float" />);

    pressTalk();
    const payload = voiceOptions().getStartPayload!();
    fromLoader({ type: "session", token: "token", parentOrigin, visitorId });
    await expect(payload).rejects.toThrow("widget_config_failed");
    expect(await screen.findByText("errors.configLoad")).toBeTruthy();
    expect(posts.of("session-expired")).toHaveLength(1);

    // The call's own server turning the session down does the same.
    act(() => voiceOptions().onEvent!("error", { reason: "widget_session_invalid" }));
    expect(posts.of("session-expired")).toHaveLength(2);
    expect(voiceOptions().getHeaders!()).toEqual({});
  });

  it("gives up waiting for a session after a while", async () => {
    vi.useFakeTimers();
    watchPosts();
    voiceCall();
    render(<WidgetTalkClient layout="float" />);

    pressTalk();
    const payload = voiceOptions().getStartPayload!();
    const outcome = expect(payload).rejects.toThrow("widget_session_timeout");
    act(() => vi.advanceTimersByTime(TALK_SESSION_WAIT_MS));
    await outcome;
    expect(screen.getByText("errors.configLoad")).toBeTruthy();
  });

  it("goes back to the button when the call ends, and keeps the card when a call fails", () => {
    watchPosts();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    voiceCall();
    const view = render(<WidgetTalkClient layout="float" />);

    pressTalk();
    voiceCall({ status: "connected" });
    view.rerender(<WidgetTalkClient layout="float" />);
    expect(screen.getByText("talk.live")).toBeTruthy();
    expect(screen.getByRole("button", { name: "talk.hangUp" })).toBeTruthy();

    voiceCall({ status: "ended" });
    view.rerender(<WidgetTalkClient layout="float" />);
    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();

    pressTalk();
    voiceCall({ status: "error", errorKey: "microphoneBlocked" });
    view.rerender(<WidgetTalkClient layout="float" />);
    expect(screen.getByText("talk.errors.microphoneBlocked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "talk.button" })).toBeNull();

    // Closing the card ends whatever is left of the call.
    const failed = voiceCall({ status: "error", errorKey: "microphoneBlocked" });
    view.rerender(<WidgetTalkClient layout="float" />);
    fireEvent.click(screen.getByRole("button", { name: "talk.close" }));
    expect(failed.forceEndCall).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();
  });

  it("goes back to the button when a call is given up while the browser asks for the microphone", () => {
    watchPosts();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    voiceCall();
    const view = render(<WidgetTalkClient layout="float" />);

    pressTalk();
    const waiting = voiceCall({ status: "requesting_microphone" });
    view.rerender(<WidgetTalkClient layout="float" />);
    expect(screen.getByText("talk.waitingForMicrophone")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "talk.hangUp" }));
    expect(waiting.endCall).toHaveBeenCalledTimes(1);

    voiceCall({ status: "ending" });
    view.rerender(<WidgetTalkClient layout="float" />);
    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();
  });

  it("asks the loader to warn before leaving the page during a call", () => {
    const posts = watchPosts();
    voiceCall({ status: "connected" });
    const view = render(<WidgetTalkClient layout="float" />);
    expect(posts.of("leave-warning").at(-1)).toEqual({ type: "leave-warning", enabled: true });

    voiceCall();
    view.rerender(<WidgetTalkClient layout="float" />);
    expect(posts.of("leave-warning").at(-1)).toEqual({ type: "leave-warning", enabled: false });
  });

  it("follows the site's own buttons, and only from the page that holds it", () => {
    watchPosts();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const call = voiceCall();
    render(<WidgetTalkClient layout="float" />);

    fromLoader({ type: "talk-open" });
    expect(call.startCall).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "talk.close" })).toBeTruthy();

    fromLoader({ type: "talk-toggle" });
    expect(call.forceEndCall).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();

    fromLoader({ type: "talk-toggle" });
    expect(call.startCall).toHaveBeenCalledTimes(2);
    fromLoader({ type: "talk-close" });
    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();

    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: null, origin: parentOrigin, data: { type: "talk-open" } }));
    });
    expect(call.startCall).toHaveBeenCalledTimes(2);
  });

  it("shows none of the call's words, and the recording notice once the settings say calls are recorded", async () => {
    watchPosts();
    const settings = { voiceEnabled: true, recordingNotice: true };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(settings)));
    voiceCall();
    const view = render(<WidgetTalkClient layout="float" />);
    // The call keeps none of its words either: the chat shows them, the Talk button never does.
    expect(voiceOptions().captions).toBe(false);

    pressTalk();
    expect(screen.queryByText("chat.voiceRecorded")).toBeNull();
    const payload = voiceOptions().getStartPayload!();
    fromLoader({ type: "session", token: "token", parentOrigin, visitorId });
    await payload;
    expect(await screen.findByText("chat.voiceRecorded")).toBeTruthy();

    voiceCall({
      status: "connected",
      transcript: [
        { speaker: "assistant", text: "Hello, thanks for calling." },
        { speaker: "caller", text: "Hi, I'd like to book a cleaning." },
      ],
    });
    view.rerender(<WidgetTalkClient layout="float" />);
    expect(screen.getByText("talk.live")).toBeTruthy();
    expect(screen.getByRole("button", { name: "talk.hangUp" })).toBeTruthy();
    expect(screen.queryByRole("log")).toBeNull();
    expect(screen.queryByText("Hello, thanks for calling.")).toBeNull();
    expect(screen.queryByText("Hi, I'd like to book a cleaning.")).toBeNull();
  });

  it("leaves the notice out when the business's calls don't say they're recorded", async () => {
    watchPosts();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ voiceEnabled: true, recordingNotice: false })));
    voiceCall();
    render(<WidgetTalkClient layout="float" />);

    pressTalk();
    const payload = voiceOptions().getStartPayload!();
    fromLoader({ type: "session", token: "token", parentOrigin, visitorId });
    await payload;
    await vi.waitFor(() => expect(screen.getByRole("region", { name: "talk.button" }).textContent).not.toContain("chat.voiceRecorded"));
  });

  it("fits the card to the window the page gives it, and draws its own edge in a page's own element", () => {
    watchPosts();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    voiceCall();
    const view = render(<WidgetTalkClient layout="float" />);

    fromLoader({ type: "talk-space", width: 300, height: 500 });
    pressTalk();
    const card = screen.getByRole("region", { name: "talk.button" });
    // 24 pixels on each side, as far as the frame is from the window's edges.
    expect(card.parentElement!.style.width).toBe("252px");
    expect(card.parentElement!.style.maxHeight).toBe("452px");
    // The frame starts at the button's size: the card keeps its own width, which the loader then gives the frame.
    expect(card.parentElement!.className).toContain("flex-none");
    expect(card.className).not.toContain("border");

    view.unmount();
    render(<WidgetTalkClient layout="inline" />);
    pressTalk();
    const inline = screen.getByRole("region", { name: "talk.button" });
    expect(inline.parentElement!.style.width).toBe("");
    expect(inline.className).toContain("border");
  });
});

describe("the call's card in a page's own element", () => {
  it("is ready for a call from the start, and shows once the business's settings are in", async () => {
    const posts = watchPosts();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ voiceEnabled: true, recordingNotice: true, business: { name: "Acme Dental" } })));
    voiceCall();
    render(<WidgetTalkClient layout="card" />);

    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "orb talk.button" })).toBeTruthy();
    // No call to close yet.
    expect(screen.queryByRole("button", { name: "talk.close" })).toBeNull();
    // It asks for its settings at once, for the business's name, while the page's placeholder covers it.
    expect(posts.of("talk-session")).toHaveLength(1);
    expect(posts.of("talk-layout").at(-1)).toMatchObject({ state: "loading" });

    fromLoader({ type: "session", token: "token", parentOrigin, visitorId });
    const card = await screen.findByRole("region", { name: "Acme Dental" });
    expect(screen.getByText("chat.voiceRecorded")).toBeTruthy();
    await vi.waitFor(() => expect(posts.of("talk-layout").at(-1)).toMatchObject({ state: "card" }));
    // It fills the page's element and draws its own corners.
    expect(card.parentElement!.className).toContain("w-full");
    expect(card.className).toContain("rounded-[20px]");
    expect(card.className).not.toContain("border");
  });

  it("shows why it can't call when its settings don't load", async () => {
    const posts = watchPosts();
    voiceCall();
    render(<WidgetTalkClient layout="card" />);

    fromLoader({ type: "session-error", code: "widget_origin_denied" });
    expect(await screen.findByText("errors.originDenied")).toBeTruthy();
    await vi.waitFor(() => expect(posts.of("talk-layout").at(-1)).toMatchObject({ state: "card" }));
  });

  it("starts a call from the card, and is ready for the next once the call ends", () => {
    const posts = watchPosts();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const call = voiceCall();
    const view = render(<WidgetTalkClient layout="card" />);

    pressTalk();
    expect(call.startCall).toHaveBeenCalledTimes(1);
    // The call asks for its session afresh, as one from the page's corner does.
    expect(posts.of("talk-session")).toHaveLength(2);
    voiceCall({ status: "connected", transcript: [{ speaker: "caller", text: "Hi there." }] });
    view.rerender(<WidgetTalkClient layout="card" />);
    expect(screen.getByRole("button", { name: "talk.hangUp" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "talk.close" })).toBeTruthy();
    // On the business's page too, the call shows no words.
    expect(screen.queryByRole("log")).toBeNull();
    expect(screen.queryByText("Hi there.")).toBeNull();

    voiceCall({ status: "ended" });
    view.rerender(<WidgetTalkClient layout="card" />);
    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "talk.close" })).toBeNull();
  });

  it("keeps a failed call's reason until the visitor closes it", () => {
    watchPosts();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    voiceCall();
    const view = render(<WidgetTalkClient layout="card" />);

    pressTalk();
    const failed = voiceCall({ status: "error", errorKey: "microphoneBlocked" });
    view.rerender(<WidgetTalkClient layout="card" />);
    expect(screen.getByText("talk.errors.microphoneBlocked")).toBeTruthy();
    expect(screen.getByRole("button", { name: "talk.callAgain" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "talk.close" }));
    expect(failed.forceEndCall).toHaveBeenCalledTimes(1);
    voiceCall();
    view.rerender(<WidgetTalkClient layout="card" />);
    expect(screen.queryByText("talk.errors.microphoneBlocked")).toBeNull();
    // Back to the card, ready for a call.
    expect(screen.getByRole("button", { name: "orb talk.button" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "talk.button" })).toBeTruthy();
  });
});

describe("talkErrorKey", () => {
  it("names each failure in the visitor's words", () => {
    expect(talkErrorKey("microphoneBlocked")).toBe("talk.errors.microphoneBlocked");
    expect(talkErrorKey("microphoneInUse")).toBe("talk.errors.microphoneInUse");
    expect(talkErrorKey("browserNoWebRtc")).toBe("talk.errors.browser");
    expect(talkErrorKey("rateLimited")).toBe("talk.errors.rateLimited");
    expect(talkErrorKey("connectionDropped")).toBe("talk.errors.dropped");
    expect(talkErrorKey("gatewayTimeout")).toBe("talk.errors.unavailable");
    expect(talkErrorKey(null)).toBe("talk.errors.unavailable");
  });
});
