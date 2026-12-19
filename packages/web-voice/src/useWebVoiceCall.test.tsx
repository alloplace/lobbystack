// @vitest-environment jsdom

import { createElement, useEffect } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appendTranscriptDelta, isBackendAnswer, readSessionClosedReason, readTranscriptDelta, useWebVoiceCall } from "./useWebVoiceCall";

type HookControls = ReturnType<typeof useWebVoiceCall>;

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

function createMockMediaStream(trackStop: ReturnType<typeof vi.fn>) {
  const track = { stop: trackStop } as unknown as MediaStreamTrack;
  const tracks = [track];

  return {
    getAudioTracks: () => tracks,
    getTracks: () => tracks,
  } as unknown as MediaStream;
}

function HookHarness(props: {
  endpoint: string;
  onReady: (controls: HookControls) => void;
  getStartPayload?: () => Promise<Record<string, string>>;
  captions?: boolean;
}) {
  const { endpoint, onReady, getStartPayload, captions } = props;
  const controls = useWebVoiceCall({
    businessSlug: "acme-dental",
    endpoint,
    ...(getStartPayload ? { getStartPayload } : {}),
    ...(captions === undefined ? {} : { captions }),
  });

  useEffect(() => {
    onReady(controls);
  }, [controls, onReady]);

  return null;
}

describe("useWebVoiceCall", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stops a pending start call when the dialog is dismissed before media access resolves", async () => {
    const getUserMediaDeferred = createDeferred<MediaStream>();
    const getUserMediaMock = vi.fn(() => getUserMediaDeferred.promise);
    const trackStop = vi.fn();
    const localStream = createMockMediaStream(trackStop);
    const peerConnectionInstance = {
      addTrack: vi.fn(),
      close: vi.fn(),
      connectionState: "new",
      createOffer: vi.fn(async () => ({ sdp: "offer-sdp" })),
      onconnectionstatechange: null,
      ontrack: null,
      setLocalDescription: vi.fn(async () => undefined),
      setRemoteDescription: vi.fn(async () => undefined),
    } as unknown as RTCPeerConnection;
    const peerConnectionMock = vi.fn(() => peerConnectionInstance);
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ sessionId: "session-123", sdp: "answer-sdp" }),
        {
          headers: { "content-type": "application/json" },
          status: 200,
        },
      ),
    );

    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("RTCPeerConnection", peerConnectionMock);
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: {
        getUserMedia: getUserMediaMock,
      },
    });

    let controls: HookControls | null = null;
    render(
      createElement(HookHarness, {
        endpoint: "https://app.example.com/api/voice/live/session",
        onReady: (nextControls) => {
          controls = nextControls;
        },
      }),
    );

    await waitFor(() => {
      expect(controls).not.toBeNull();
    });

    const startPromise = controls!.startCall();

    await waitFor(() => {
      expect(controls?.status).toBe("requesting_microphone");
    });

    await act(async () => {
      await controls!.forceEndCall();
    });

    getUserMediaDeferred.resolve(localStream);

    await act(async () => {
      await startPromise;
    });

    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(peerConnectionMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // The dashboard's test call waits for its greeting's recording there.
  it("starts no session for a call ended while its start payload is prepared", async () => {
    const payload = createDeferred<Record<string, string>>();
    const trackStop = vi.fn();
    const peerConnectionInstance = {
      addTrack: vi.fn(),
      close: vi.fn(),
      connectionState: "new",
      createDataChannel: vi.fn(() => ({ readyState: "connecting", send: vi.fn(), onmessage: null })),
      createOffer: vi.fn(async () => ({ sdp: "offer-sdp" })),
      iceGatheringState: "complete",
      localDescription: { sdp: "offer-sdp" },
      onconnectionstatechange: null,
      ontrack: null,
      setLocalDescription: vi.fn(async () => undefined),
      setRemoteDescription: vi.fn(async () => undefined),
    } as unknown as RTCPeerConnection;
    const fetchMock = vi.fn(async () => Response.json({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp" }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("RTCPeerConnection", vi.fn(function () { return peerConnectionInstance; }));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia: vi.fn(async () => createMockMediaStream(trackStop)) } });
    const getStartPayload = vi.fn(() => payload.promise);

    let controls: HookControls | null = null;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", getStartPayload, onReady: (next) => { controls = next; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    const startPromise = controls!.startCall();
    await waitFor(() => expect(getStartPayload).toHaveBeenCalled());
    expect(controls!.status).toBe("connecting");

    await act(async () => {
      await controls!.forceEndCall();
    });
    payload.resolve({ receptionistId: "00000000-0000-4000-8000-0000000000a2" });
    await act(async () => {
      await startPromise;
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(peerConnectionInstance.close).toHaveBeenCalled();
    expect(trackStop).toHaveBeenCalled();
  });
});

describe("a refused start", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The server's code names what went wrong, such as the call limits; a body
  // that isn't JSON leaves the call unavailable.
  it.each([
    [Response.json({ code: "web_voice_rate_limited", error: "Too many calls." }, { status: 429 }), "rateLimited"],
    [Response.json({ error: "voice_unavailable" }, { status: 503 }), "unavailable"],
    [new Response("Bad gateway", { status: 502 }), "unavailable"],
    [Response.json({ code: 7 }, { status: 500 }), "unavailable"],
  ] as const)("ends the call in an error the widget can name (%#)", async (response, errorKey) => {
    const peerConnectionInstance = {
      addTrack: vi.fn(),
      close: vi.fn(),
      connectionState: "new",
      createDataChannel: vi.fn(() => ({ readyState: "connecting", send: vi.fn(), onmessage: null })),
      createOffer: vi.fn(async () => ({ sdp: "offer-sdp" })),
      iceGatheringState: "complete",
      localDescription: { sdp: "offer-sdp" },
      setLocalDescription: vi.fn(async () => undefined),
      setRemoteDescription: vi.fn(async () => undefined),
    } as unknown as RTCPeerConnection;
    vi.stubGlobal("fetch", vi.fn(async () => response));
    vi.stubGlobal("RTCPeerConnection", vi.fn(function () { return peerConnectionInstance; }));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia: vi.fn(async () => createMockMediaStream(vi.fn())) } });

    let controls: HookControls | null = null;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", onReady: (next) => { controls = next; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    await act(async () => {
      await controls!.startCall();
    });

    expect(controls!.status).toBe("error");
    expect(controls!.errorKey).toBe(errorKey);
    expect(peerConnectionInstance.setRemoteDescription).not.toHaveBeenCalled();
  });
});

describe("live captions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds caption turns from the transcript deltas on the data channel", async () => {
    const channel = { readyState: "open", send: vi.fn(), onmessage: null as ((event: MessageEvent) => void) | null };
    const peerConnectionInstance = {
      addTrack: vi.fn(),
      close: vi.fn(),
      connectionState: "new",
      createDataChannel: vi.fn(() => channel),
      createOffer: vi.fn(async () => ({ sdp: "offer-sdp" })),
      iceGatheringState: "complete",
      localDescription: { sdp: "offer-sdp" },
      onconnectionstatechange: null,
      ontrack: null,
      setLocalDescription: vi.fn(async () => undefined),
      setRemoteDescription: vi.fn(async () => undefined),
    } as unknown as RTCPeerConnection;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp" })));
    vi.stubGlobal("RTCPeerConnection", vi.fn(function () { return peerConnectionInstance; }));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia: vi.fn(async () => createMockMediaStream(vi.fn())) } });

    let controls: HookControls | null = null;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", onReady: (next) => { controls = next; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    await act(async () => {
      await controls!.startCall();
    });
    expect(channel.onmessage).toBeTypeOf("function");

    const deliver = (event: Record<string, unknown>) => act(() => channel.onmessage!(new MessageEvent("message", { data: JSON.stringify(event) })));
    deliver({ type: "session.output_transcript.delta", delta: "Hi, how can" });
    deliver({ type: "session.output_transcript.delta", delta: " I help?" });
    deliver({ type: "session.input_transcript.delta", delta: "Are you open" });
    deliver({ type: "session.input_transcript.delta", delta: " Sunday?" });
    deliver({ type: "session.delegation.created" });

    expect(controls!.transcript).toEqual([
      { speaker: "assistant", text: "Hi, how can I help?" },
      { speaker: "caller", text: "Are you open Sunday?" },
    ]);
  });

  // GPT-Live writes no transcript for the greeting's recording.
  it("captions the greeting's recording once the call connects", async () => {
    const channel = { readyState: "open", send: vi.fn(), onmessage: null as ((event: MessageEvent) => void) | null };
    const peerConnectionInstance = {
      addTrack: vi.fn(),
      close: vi.fn(),
      connectionState: "new",
      createDataChannel: vi.fn(() => channel),
      createOffer: vi.fn(async () => ({ sdp: "offer-sdp" })),
      iceGatheringState: "complete",
      localDescription: { sdp: "offer-sdp" },
      onconnectionstatechange: null as (() => void) | null,
      ontrack: null,
      setLocalDescription: vi.fn(async () => undefined),
      setRemoteDescription: vi.fn(async () => undefined),
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp", greeting: "Thanks for calling Strata. " })));
    vi.stubGlobal("RTCPeerConnection", vi.fn(function () { return peerConnectionInstance; }));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia: vi.fn(async () => createMockMediaStream(vi.fn())) } });

    let controls: HookControls | null = null;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", onReady: (next) => { controls = next; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    await act(async () => {
      await controls!.startCall();
    });
    expect(controls!.transcript).toEqual([]);

    peerConnectionInstance.connectionState = "connected";
    act(() => peerConnectionInstance.onconnectionstatechange!());
    expect(controls!.status).toBe("connected");
    expect(controls!.transcript).toEqual([{ speaker: "assistant", text: "Thanks for calling Strata.", recorded: true }]);

    const deliver = (event: Record<string, unknown>) => act(() => channel.onmessage!(new MessageEvent("message", { data: JSON.stringify(event) })));
    deliver({ type: "session.input_transcript.delta", delta: "Are you open Sunday?" });
    deliver({ type: "session.output_transcript.delta", delta: "We're closed Sundays." });
    expect(controls!.transcript.map(({ speaker, text }) => ({ speaker, text }))).toEqual([
      { speaker: "assistant", text: "Thanks for calling Strata." },
      { speaker: "caller", text: "Are you open Sunday?" },
      { speaker: "assistant", text: "We're closed Sundays." },
    ]);
  });

  // The Talk button shows no words, so it keeps none: no work for each word spoken.
  it("keeps none of the call's words when it shows no captions, and still hears the receptionist hang up", async () => {
    const channel = { readyState: "open", send: vi.fn(), onmessage: null as ((event: MessageEvent) => void) | null };
    const peerConnectionInstance = {
      addTrack: vi.fn(),
      close: vi.fn(),
      connectionState: "new",
      createDataChannel: vi.fn(() => channel),
      createOffer: vi.fn(async () => ({ sdp: "offer-sdp" })),
      iceGatheringState: "complete",
      localDescription: { sdp: "offer-sdp" },
      onconnectionstatechange: null as (() => void) | null,
      ontrack: null,
      setLocalDescription: vi.fn(async () => undefined),
      setRemoteDescription: vi.fn(async () => undefined),
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp", greeting: "Thanks for calling Strata." })));
    vi.stubGlobal("RTCPeerConnection", vi.fn(function () { return peerConnectionInstance; }));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia: vi.fn(async () => createMockMediaStream(vi.fn())) } });

    let controls: HookControls | null = null;
    let renders = 0;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", captions: false, onReady: (next) => { controls = next; renders += 1; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    await act(async () => {
      await controls!.startCall();
    });
    peerConnectionInstance.connectionState = "connected";
    act(() => peerConnectionInstance.onconnectionstatechange!());
    expect(controls!.status).toBe("connected");
    // Nor the greeting's recording.
    expect(controls!.transcript).toEqual([]);

    const deliver = (event: Record<string, unknown>) => act(() => channel.onmessage!(new MessageEvent("message", { data: JSON.stringify(event) })));
    const rendersBeforeWords = renders;
    deliver({ type: "session.output_transcript.delta", delta: "Hi, how can" });
    deliver({ type: "session.input_transcript.delta", delta: "Are you open Sunday?" });
    expect(controls!.transcript).toEqual([]);
    // Words spoken don't render the call again.
    expect(renders).toBe(rendersBeforeWords);

    deliver({ type: "session.closed", reason: "agent_ended" });
    expect(controls!.status).toBe("ended");
    expect(controls!.transcript).toEqual([]);
  });

  it("replaces the recording's words when the receptionist speaks before the caller", () => {
    const recorded = [{ speaker: "assistant" as const, text: "Thanks for calling Strata.", recorded: true }];
    // A blank delta changes nothing.
    expect(appendTranscriptDelta(recorded, { speaker: "assistant", delta: " " })).toEqual(recorded);
    // The recording didn't play, so GPT-Live said the greeting itself.
    const spoken = appendTranscriptDelta(recorded, { speaker: "assistant", delta: "Thanks for" });
    expect(spoken).toEqual([{ speaker: "assistant", text: "Thanks for" }]);
    expect(appendTranscriptDelta(spoken, { speaker: "assistant", delta: " calling Strata." })).toEqual([{ speaker: "assistant", text: "Thanks for calling Strata." }]);
    expect(appendTranscriptDelta(recorded, { speaker: "caller", delta: "Hi" })).toEqual([...recorded, { speaker: "caller", text: "Hi" }]);
  });

  it("reads only the caller's and the receptionist's transcript deltas", () => {
    expect(readTranscriptDelta(JSON.stringify({ type: "session.input_transcript.delta", delta: "hello" }))).toEqual({ speaker: "caller", delta: "hello" });
    expect(readTranscriptDelta(JSON.stringify({ type: "session.output_transcript.delta", delta: "hi" }))).toEqual({ speaker: "assistant", delta: "hi" });
    expect(readTranscriptDelta(JSON.stringify({ type: "session.output_transcript.delta", delta: "" }))).toBeUndefined();
    expect(readTranscriptDelta(JSON.stringify({ type: "session.commentary.appended", delta: "_transcript.delta" }))).toBeUndefined();
    expect(readTranscriptDelta("session.input_transcript.delta")).toBeUndefined();
    expect(readTranscriptDelta(new ArrayBuffer(8))).toBeUndefined();
  });

  it("grows the current speaker's turn and ignores a blank delta from the other speaker", () => {
    const turns = appendTranscriptDelta([{ speaker: "assistant", text: "We open" }], { speaker: "caller", delta: " " });
    expect(turns).toEqual([{ speaker: "assistant", text: "We open" }]);
    expect(appendTranscriptDelta(turns, { speaker: "assistant", delta: " at nine." })).toEqual([{ speaker: "assistant", text: "We open at nine." }]);
    expect(appendTranscriptDelta(turns, { speaker: "caller", delta: "Thanks" })).toEqual([{ speaker: "assistant", text: "We open" }, { speaker: "caller", text: "Thanks" }]);
  });

  // docs/features/website-widget.md#type-into-a-call-from-the-chat
  it("starts a new turn when the caller speaks after typing, so what they typed stays as they typed it", () => {
    const typed = [{ speaker: "caller" as const, text: "jane@example.com", typed: true as const }];
    expect(appendTranscriptDelta(typed, { speaker: "caller", delta: "That's it." })).toEqual([...typed, { speaker: "caller", text: "That's it." }]);
    expect(appendTranscriptDelta(typed, { speaker: "caller", delta: " " })).toEqual(typed);
  });
});

/** A call whose start answers with `response`, and whose data channel delivers what the test sends. */
function stubCall(response: Record<string, unknown>) {
  const channel = { readyState: "open", send: vi.fn(), onmessage: null as ((event: MessageEvent) => void) | null };
  const peerConnectionInstance = {
    addTrack: vi.fn(),
    close: vi.fn(),
    connectionState: "new",
    createDataChannel: vi.fn(() => channel),
    createOffer: vi.fn(async () => ({ sdp: "offer-sdp" })),
    iceGatheringState: "complete",
    localDescription: { sdp: "offer-sdp" },
    onconnectionstatechange: null as (() => void) | null,
    ontrack: null,
    setLocalDescription: vi.fn(async () => undefined),
    setRemoteDescription: vi.fn(async () => undefined),
  };
  const fetchMock = vi.fn(async () => Response.json(response));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("RTCPeerConnection", vi.fn(function () { return peerConnectionInstance; }));
  vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia: vi.fn(async () => createMockMediaStream(vi.fn())) } });
  const deliver = (event: Record<string, unknown>) => act(() => channel.onmessage!(new MessageEvent("message", { data: JSON.stringify(event) })));
  return { deliver, fetchMock };
}

// docs/features/info-packages.md#show-a-link-during-a-website-call
describe("package links", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives the chat window the call's links token, and counts the backend's answers it reads them by", async () => {
    const { deliver, fetchMock } = stubCall({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp", linksToken: "biz.call.signature" });
    let controls: HookControls | null = null;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", onReady: (next) => { controls = next; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    expect(controls!.linksToken).toBeNull();
    await act(async () => {
      await controls!.startCall();
    });
    expect(controls!.linksToken).toBe("biz.call.signature");
    expect(controls!.backendAnswers).toBe(0);

    deliver({ type: "session.delegation.created" });
    deliver({ type: "session.output_transcript.delta", delta: "One moment." });
    expect(controls!.backendAnswers).toBe(0);
    deliver({ type: "session.commentary.appended" });
    deliver({ type: "session.commentary.appended" });
    expect(controls!.backendAnswers).toBe(2);
    expect(controls!.transcript).toEqual([{ speaker: "assistant", text: "One moment." }]);

    // The next call starts with its own token, or none.
    deliver({ type: "session.closed", reason: "agent_ended" });
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId: "session-456", endToken: "end", sdp: "answer-sdp" }));
    await act(async () => {
      await controls!.startCall();
    });
    expect(controls!.linksToken).toBeNull();
    expect(controls!.backendAnswers).toBe(0);
  });

  it("counts no answers on a call without a links token", async () => {
    const { deliver } = stubCall({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp" });
    let controls: HookControls | null = null;
    let renders = 0;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", onReady: (next) => { controls = next; renders += 1; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    await act(async () => {
      await controls!.startCall();
    });
    const before = renders;
    deliver({ type: "session.commentary.appended" });
    expect(controls!.backendAnswers).toBe(0);
    expect(renders).toBe(before);
  });

  // The Talk button shows no captions, so it has nowhere to show a link.
  it("keeps no links token on a call that shows no captions", async () => {
    stubCall({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp", linksToken: "biz.call.signature" });
    let controls: HookControls | null = null;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", captions: false, onReady: (next) => { controls = next; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    await act(async () => {
      await controls!.startCall();
    });
    expect(controls!.linksToken).toBeNull();
  });
});

// docs/features/website-widget.md#type-into-a-call-from-the-chat
describe("typing during a call", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives the chat window the call's typing token, and puts what the caller typed in the captions in its place", async () => {
    const { deliver, fetchMock } = stubCall({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp", typingToken: "session-123.signature" });
    let controls: HookControls | null = null;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", onReady: (next) => { controls = next; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    expect(controls!.typingToken).toBeNull();
    await act(async () => {
      await controls!.startCall();
    });
    expect(controls!.typingToken).toBe("session-123.signature");

    deliver({ type: "session.output_transcript.delta", delta: "What's your email?" });
    act(() => controls!.addTypedTurn("jane@example.com"));
    // The receptionist reading it back is a turn of its own, after the typed one.
    deliver({ type: "session.output_transcript.delta", delta: "Thanks, that's j-a-n-e." });
    expect(controls!.transcript).toEqual([
      { speaker: "assistant", text: "What's your email?" },
      { speaker: "caller", text: "jane@example.com", typed: true },
      { speaker: "assistant", text: "Thanks, that's j-a-n-e." },
    ]);

    // The next call starts with its own token, or none, and its own captions.
    deliver({ type: "session.closed", reason: "agent_ended" });
    fetchMock.mockResolvedValueOnce(Response.json({ sessionId: "session-456", endToken: "end", sdp: "answer-sdp" }));
    await act(async () => {
      await controls!.startCall();
    });
    expect(controls!.typingToken).toBeNull();
    expect(controls!.transcript).toEqual([]);
  });

  // The Talk button shows no captions, and has no box to type in.
  it("keeps no typing token on a call that shows no captions", async () => {
    stubCall({ sessionId: "session-123", endToken: "end", sdp: "answer-sdp", typingToken: "session-123.signature" });
    let controls: HookControls | null = null;
    render(createElement(HookHarness, { endpoint: "https://app.example.com/api/voice/live/session", captions: false, onReady: (next) => { controls = next; } }));
    await waitFor(() => expect(controls).not.toBeNull());
    await act(async () => {
      await controls!.startCall();
    });
    expect(controls!.typingToken).toBeNull();
  });
});

describe("isBackendAnswer", () => {
  it("reads only GPT-Live's event for an answer the backend added", () => {
    expect(isBackendAnswer(JSON.stringify({ type: "session.commentary.appended", item: { text: "secret" } }))).toBe(true);
    expect(isBackendAnswer(JSON.stringify({ type: "session.delegation.created" }))).toBe(false);
    expect(isBackendAnswer(JSON.stringify({ type: "session.output_transcript.delta", delta: "session.commentary.appended" }))).toBe(false);
    expect(isBackendAnswer("not json session.commentary.appended")).toBe(false);
    expect(isBackendAnswer(undefined)).toBe(false);
  });
});

describe("readSessionClosedReason", () => {
  it("reads the reason from session.closed and ignores every other event", () => {
    expect(readSessionClosedReason(JSON.stringify({ type: "session.closed", reason: "close_requested" }))).toBe("close_requested");
    expect(readSessionClosedReason(JSON.stringify({ type: "session.closed" }))).toBe("unknown");
    expect(readSessionClosedReason(JSON.stringify({ type: "session.input_transcript.delta", delta: "my session.closed question" }))).toBeUndefined();
    expect(readSessionClosedReason("session.closed")).toBeUndefined();
    expect(readSessionClosedReason(new ArrayBuffer(8))).toBeUndefined();
  });
});
