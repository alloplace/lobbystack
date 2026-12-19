import { useCallback, useEffect, useRef, useState } from "react";

export type WebVoiceWidgetStatus =
  | "idle"
  | "requesting_microphone"
  | "connecting"
  | "connected"
  | "ending"
  | "ended"
  | "error";

/** Browser calls start here; the server records the call and connects it to GPT-Live. */
export const LIVE_WEB_CALL_ENDPOINT = "/api/voice/live/session";

/** Call lifecycle events. Each app maps them to its own telemetry event names. */
export type WebVoiceCallEvent = "started" | "connected" | "ended" | "error" | "session_created";

type UseWebVoiceCallOptions = {
  businessSlug: string;
  /** Defaults to the app's same-origin session endpoint. */
  endpoint?: string;
  widgetId?: string;
  /** What the start request adds. Its wait comes before the request's timeout, and a call ended meanwhile starts no session. */
  getStartPayload?: () => Promise<Record<string, string>>;
  /** Extra request headers, such as the widget's session token. */
  getHeaders?: () => Record<string, string>;
  onEvent?: (event: WebVoiceCallEvent, properties: Record<string, unknown>) => void;
  /**
   * Whether to keep the call's words as they are spoken, for live captions
   * (`transcript`). The Talk button shows none, so it keeps none, and the words
   * cost it nothing. The call's saved transcript doesn't depend on it: the
   * server writes that from its own connection to the call.
   */
  captions?: boolean;
};

export type WebVoiceErrorKey =
  | "microphoneBlocked"
  | "microphoneNotFound"
  | "microphoneInUse"
  | "gatewayTimeout"
  | "gatewayUnreachable"
  | "connectionDropped"
  | "browserNoMicrophone"
  | "browserNoWebRtc"
  | "businessNotFound"
  | "rateLimited"
  | "unavailable"
  | "generic";

export function getWebVoiceErrorKey(error: unknown): WebVoiceErrorKey {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "microphoneBlocked";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "microphoneNotFound";
  }
  if (error instanceof DOMException && error.name === "NotReadableError") {
    return "microphoneInUse";
  }
  if (error instanceof DOMException && error.name === "AbortError") {
    return "gatewayTimeout";
  }
  if (error instanceof TypeError && error.message === "Load failed") {
    return "gatewayUnreachable";
  }
  if (error instanceof Error) {
    if (error.message === "The voice connection dropped.") {
      return "connectionDropped";
    }
    if (error.message === "This browser does not support microphone calls.") {
      return "browserNoMicrophone";
    }
    if (error.message === "This browser does not support live voice calls.") {
      return "browserNoWebRtc";
    }
    if (error.message === "not_found") {
      return "businessNotFound";
    }
    if (error.message === "web_voice_rate_limited") {
      return "rateLimited";
    }
    if (error.message === "voice_limit_reached" || error.message === "voice_unavailable" || error.message === "The AI receptionist is unavailable right now.") {
      return "unavailable";
    }
  }
  return "generic";
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return "Something went wrong while starting the call.";
}

function getVisitorId(): string | undefined {
  try {
    const key = "lobbystack.webVoiceVisitorId";
    const existing = window.localStorage.getItem(key);
    if (existing) {
      return existing;
    }

    const next = crypto.randomUUID();
    window.localStorage.setItem(key, next);
    return next;
  } catch {
    return undefined;
  }
}

type StartedSession = { sessionId: string; endToken: string };

/** Who ended a call that ended normally. */
export type WebVoiceEndedBy = "caller" | "agent";

// How long a "disconnected" peer connection may take to recover before we
// count the call as dropped.
export const DISCONNECT_GRACE_MS = 5_000;

// OpenAI's WebRTC guide: after session.close, keep receiving until
// session.closed before closing the peer connection and microphone.
export const SESSION_CLOSE_TIMEOUT_MS = 15_000;
// The guide also waits for ICE candidate gathering before sending the offer.
const ICE_GATHERING_TIMEOUT_MS = 10_000;

function waitForIceGathering(connection: RTCPeerConnection): Promise<void> {
  if (connection.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      connection.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => {
      if (connection.iceGatheringState === "complete") done();
    };
    const timer = window.setTimeout(done, ICE_GATHERING_TIMEOUT_MS);
    connection.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * Returns the close reason when a data channel message is GPT-Live's
 * session.closed event. Only the event type and reason are read: this channel
 * also carries the conversation transcript, which must never leave the call.
 */
export function readSessionClosedReason(data: unknown): string | undefined {
  if (typeof data !== "string" || !data.includes("session.closed")) return undefined;
  try {
    const event = JSON.parse(data) as { type?: unknown; reason?: unknown } | null;
    if (event?.type !== "session.closed") return undefined;
    return typeof event.reason === "string" ? event.reason : "unknown";
  } catch {
    return undefined;
  }
}

/**
 * Whether a data channel message is GPT-Live's event for an answer the
 * backend added to the call, such as one that showed a package's download
 * link: the website chat then reads the call's links again. Only the event's
 * type is read, never the answer. The event acknowledges the worker's
 * command, and on a 12-19 call the window didn't seem to get it, so the
 * website chat also reads the links as the receptionist speaks
 * (apps/admin/src/components/widget/widget-call-links.ts).
 */
export function isBackendAnswer(data: unknown): boolean {
  if (typeof data !== "string" || !data.includes("session.commentary.appended")) return false;
  try {
    return (JSON.parse(data) as { type?: unknown } | null)?.type === "session.commentary.appended";
  } catch {
    return false;
  }
}

/**
 * One speaker's stretch of a browser call, as the live captions show it.
 * `recorded` marks the greeting's recording, whose words come from the start
 * response, since GPT-Live writes no transcript for it. `typed` marks what
 * the caller typed in the website chat's window during the call, which the
 * call's receptionist was told (docs/features/website-widget.md#type-into-a-call-from-the-chat).
 */
export type WebVoiceTranscriptTurn = { speaker: "caller" | "assistant"; text: string; recorded?: boolean; typed?: true };

type TranscriptDelta = { speaker: WebVoiceTranscriptTurn["speaker"]; delta: string };

/**
 * Returns the caption text when a data channel message is one of GPT-Live's
 * transcript deltas for the caller or the receptionist. The captions only
 * render in this browser; they are never sent anywhere, including telemetry.
 */
export function readTranscriptDelta(data: unknown): TranscriptDelta | undefined {
  if (typeof data !== "string" || !data.includes("_transcript.delta")) return undefined;
  try {
    const event = JSON.parse(data) as { type?: unknown; delta?: unknown } | null;
    if (typeof event?.delta !== "string" || !event.delta) return undefined;
    if (event.type === "session.input_transcript.delta") return { speaker: "caller", delta: event.delta };
    if (event.type === "session.output_transcript.delta") return { speaker: "assistant", delta: event.delta };
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Adds a delta the way the worker builds the saved transcript: the current
 * speaker's turn grows, and a new speaker starts a turn. A blank delta from
 * the other speaker starts nothing, so it can't split a sentence in two.
 * The receptionist speaking before the caller, as when the greeting's
 * recording didn't play and GPT-Live said it itself, replaces the recording's
 * words with its own. What the caller typed never grows: their words after it start a turn.
 */
export function appendTranscriptDelta(turns: readonly WebVoiceTranscriptTurn[], { speaker, delta }: TranscriptDelta): WebVoiceTranscriptTurn[] {
  const last = turns.at(-1);
  if (last?.recorded && speaker === "assistant") return delta.trim() ? [...turns.slice(0, -1), { speaker, text: delta }] : [...turns];
  if (last?.speaker === speaker && !last.typed) return [...turns.slice(0, -1), { speaker, text: last.text + delta }];
  if (!delta.trim()) return [...turns];
  return [...turns, { speaker, text: delta }];
}

// Asks the server to end a session whose audio channel never opened. The end
// route sits next to the start endpoint, and only accepts the start response's token.
function requestSessionEnd(endpoint: string, session: StartedSession): void {
  const url = new URL(endpoint, window.location.href);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/end`;
  url.search = "";
  void fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(session),
    keepalive: true,
  }).catch(() => undefined);
}

// What a refused start throws: the server's code, such as
// web_voice_rate_limited, which getWebVoiceErrorKey reads, else its message.
async function startRefused(response: Response): Promise<Error> {
  const detail = await response
    .json()
    .then((body: unknown) => {
      if (typeof body !== "object" || body === null) {
        return null;
      }
      if ("code" in body && typeof body.code === "string") {
        return body.code;
      }
      if ("error" in body && typeof body.error === "string") {
        return body.error;
      }
      return null;
    })
    .catch(() => null);
  return new Error(detail ?? "The AI receptionist is unavailable right now.");
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 15_000,
) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(input, {
      ...init,
      signal: init.signal ?? controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * A browser voice call on GPT-Live. The server records the call, answers
 * the agent's requests and keeps the recording; the browser only carries
 * audio, asks OpenAI to close the session when the caller hangs up, and
 * watches for the session closing when the receptionist hangs up.
 */
export type WebVoiceCall = ReturnType<typeof useWebVoiceCall>;

export function useWebVoiceCall({
  businessSlug,
  endpoint = LIVE_WEB_CALL_ENDPOINT,
  getStartPayload,
  getHeaders,
  widgetId,
  onEvent,
  captions = true,
}: UseWebVoiceCallOptions) {
  const [status, setStatus] = useState<WebVoiceWidgetStatus>("idle");
  const [muted, setMuted] = useState(false);
  const [errorKey, setErrorKey] = useState<WebVoiceErrorKey | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  // Captions for the current or last call; a new call starts them over.
  const [transcript, setTranscript] = useState<WebVoiceTranscriptTurn[]>([]);
  // A call from the website chat's call button can show package download
  // links in the chat window (docs/features/info-packages.md#show-a-link-during-a-website-call):
  // the start response's token reads them, and each answer the backend adds
  // to the call may be a new one. Kept, like the captions, until the next call.
  const [linksToken, setLinksToken] = useState<string | null>(null);
  const [backendAnswers, setBackendAnswers] = useState(0);
  // Its caller can type into it there too: the start response's token sends the text, and the window adds it to the captions once told.
  const [typingToken, setTypingToken] = useState<string | null>(null);
  const addTypedTurn = useCallback((text: string) => setTranscript((turns) => [...turns, { speaker: "caller", text, typed: true }]), []);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const eventsChannelRef = useRef<RTCDataChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const sessionRef = useRef<StartedSession | null>(null);
  // Bumped when a call ends, so a start still in flight knows to stand down.
  const startCallAttemptRef = useRef(0);
  const disconnectTimerRef = useRef<number | undefined>(undefined);
  // Set while a call waits for session.closed after session.close; calling it finishes the close.
  const closingRef = useRef<(() => void) | null>(null);

  const invalidatePendingStart = () => {
    startCallAttemptRef.current += 1;
  };

  const emit = (event: WebVoiceCallEvent, properties?: Record<string, unknown>) => {
    onEvent?.(event, {
      businessSlug,
      widgetId,
      ...properties,
    });
  };

  // Closing the session ends the call and its billing at OpenAI. Before the
  // channel opens, the server ends it instead.
  // Returns true when session.close went out on the channel, so session.closed will follow.
  const endRemoteSession = (): boolean => {
    const channel = eventsChannelRef.current;
    const session = sessionRef.current;
    sessionRef.current = null;
    if (channel?.readyState === "open") {
      try {
        channel.send(JSON.stringify({ type: "session.close" }));
        return true;
      } catch {
        // Fall back to the server below.
      }
    }
    if (session) requestSessionEnd(endpoint, session);
    return false;
  };

  // Ends the session, then releases the call once OpenAI confirms with
  // session.closed or the timeout passes. The microphone is muted meanwhile.
  const closeGracefully = (onClosed: () => void) => {
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = false;
    });
    if (!endRemoteSession()) {
      onClosed();
      return;
    }
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      closingRef.current = null;
      onClosed();
    };
    const timer = window.setTimeout(settle, SESSION_CLOSE_TIMEOUT_MS);
    closingRef.current = settle;
  };

  const cleanup = (options: { resetState?: boolean } = {}) => {
    const resetState = options.resetState ?? true;
    invalidatePendingStart();
    window.clearTimeout(disconnectTimerRef.current);
    disconnectTimerRef.current = undefined;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    eventsChannelRef.current = null;
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    if (resetState) {
      setRemoteStream(null);
      setMuted(false);
    }
  };

  useEffect(
    () => () => {
      // The call's UI is gone, so the microphone stops now; only the session
      // close waits for session.closed.
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      closeGracefully(() => cleanup({ resetState: false }));
    },
    // The cleanup path must use the current refs at unmount, not restart on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const endCall = async () => {
    if (status !== "connected" && status !== "connecting" && status !== "requesting_microphone") {
      return;
    }
    invalidatePendingStart();
    setStatus("ending");
    emit("ended", { endedBy: "caller" satisfies WebVoiceEndedBy });
    closeGracefully(() => {
      cleanup();
      setStatus("ended");
    });
  };

  const forceEndCall = async () => {
    if (status === "idle" || status === "ended" || status === "error") {
      cleanup();
      setStatus("idle");
      setErrorKey(null);
      return;
    }

    if (status === "ending") {
      // endCall is already tearing the call down; avoid duplicate telemetry.
      return;
    }

    invalidatePendingStart();
    setStatus("ending");
    emit("ended", { endedBy: "caller" satisfies WebVoiceEndedBy });
    closeGracefully(() => {
      cleanup();
      setStatus("idle");
      setErrorKey(null);
    });
  };

  const startCall = async () => {
    if (isBusy || isCallActive) {
      return;
    }
    // A call still closing is released first, so its cleanup can't end this one.
    closingRef.current?.();

    const attemptId = ++startCallAttemptRef.current;
    let localStream: MediaStream | null = null;
    let peerConnection: RTCPeerConnection | null = null;

    const stopAttemptResources = () => {
      if (localStream) {
        localStream.getTracks().forEach((track) => track.stop());
        if (localStreamRef.current === localStream) {
          localStreamRef.current = null;
        }
        localStream = null;
      }
      if (peerConnection) {
        peerConnection.close();
        if (peerConnectionRef.current === peerConnection) {
          peerConnectionRef.current = null;
        }
        peerConnection = null;
      }
    };

    setErrorKey(null);
    setTranscript([]);
    setLinksToken(null);
    setTypingToken(null);
    setBackendAnswers(0);
    setStatus("requesting_microphone");
    emit("started");

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("This browser does not support microphone calls.");
      }
      if (typeof RTCPeerConnection === "undefined") {
        throw new Error("This browser does not support live voice calls.");
      }

      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = localStream;
      const stream = localStream;
      if (!stream) {
        throw new Error("This browser does not support microphone calls.");
      }
      if (attemptId !== startCallAttemptRef.current) {
        stopAttemptResources();
        return;
      }
      setStatus("connecting");
      const visitorId = getVisitorId();

      const connection = new RTCPeerConnection();
      peerConnection = connection;
      peerConnectionRef.current = connection;
      stream.getAudioTracks().forEach((track) => connection.addTrack(track, stream));
      // GPT-Live reads client events from this channel; we only ever send
      // session.close, and only read session.closed and the transcript deltas.
      const eventsChannel = connection.createDataChannel("oai-events");
      eventsChannelRef.current = eventsChannel;
      // Ignore events from a call this hook has already torn down.
      const isCurrentCall = () => peerConnectionRef.current === connection;
      // Set from the start response when the call's chat window shows its package links.
      let callLinksToken: string | undefined;

      const dropCall = (properties: Record<string, unknown>) => {
        // Losing the connection while the caller hangs up just finishes the close.
        if (closingRef.current) {
          closingRef.current();
          return;
        }
        setStatus("error");
        setErrorKey("connectionDropped");
        emit("error", properties);
        endRemoteSession();
        cleanup();
      };

      // The receptionist can end the call itself: its endCall tool, the
      // silence timeout or the plan's time limit make the worker close the
      // GPT-Live session. The browser then only sees its peer go away, which
      // looks like a dropped connection. OpenAI sends the terminal
      // session.closed event, with its reason, on this channel before it
      // closes the transport (buildBrowserSessionConfig allows it), so that
      // event is how we tell a hang-up from a failure. It needs no extra
      // request and works the same for the dashboard and the website widget.
      // Asking the admin API how the call ended would need a new public
      // endpoint that finds a call by session across workspaces, and would
      // race the worker saving the call. Without session.closed, a lost
      // connection still shows as an error.
      eventsChannel.onmessage = (event: MessageEvent) => {
        if (!isCurrentCall()) return;
        // The same channel carries both sides' words as they are spoken,
        // which the widget shows as live captions.
        const caption = captions ? readTranscriptDelta(event.data) : undefined;
        if (caption) {
          setTranscript((turns) => appendTranscriptDelta(turns, caption));
          return;
        }
        if (callLinksToken && isBackendAnswer(event.data)) {
          setBackendAnswers((count) => count + 1);
          return;
        }
        const reason = readSessionClosedReason(event.data);
        if (reason === undefined) return;
        // The session is already closed at OpenAI, so there is nothing to end.
        sessionRef.current = null;
        // The caller ended the call and was waiting for this confirmation.
        if (closingRef.current) {
          closingRef.current();
          return;
        }
        if (reason === "connection_lost") {
          dropCall({ closeReason: reason });
          return;
        }
        cleanup();
        setStatus("ended");
        emit("ended", { endedBy: "agent" satisfies WebVoiceEndedBy });
      };

      connection.ontrack = (event) => {
        const [stream] = event.streams;
        const remote = stream ?? new MediaStream([event.track]);
        if (remoteAudioRef.current) {
          setRemoteStream(remote);
          remoteAudioRef.current.srcObject = remote;
          void remoteAudioRef.current.play().catch(() => undefined);
        }
      };

      // "disconnected" often recovers on its own after a network blip, so it
      // only starts a grace period. "failed", or no recovery in time, is a
      // dropped call. A session.closed that arrives meanwhile ends it normally.
      // A blip before the first "connected" still has to mark the call live, so only a
      // recovery after that stays quiet.
      let hasConnected = false;
      // The words of the greeting's recording, which the worker plays once the
      // call's audio connects.
      let recordedGreeting: string | undefined;
      connection.onconnectionstatechange = () => {
        if (!isCurrentCall()) return;
        const state = connection.connectionState;
        if (state === "connected") {
          if (disconnectTimerRef.current !== undefined) {
            window.clearTimeout(disconnectTimerRef.current);
            disconnectTimerRef.current = undefined;
          }
          if (hasConnected) return;
          hasConnected = true;
          const greeting = recordedGreeting;
          if (greeting) setTranscript((turns) => [{ speaker: "assistant", text: greeting, recorded: true }, ...turns]);
          setStatus("connected");
          emit("connected");
          return;
        }
        if (state === "disconnected") {
          if (disconnectTimerRef.current !== undefined) return;
          disconnectTimerRef.current = window.setTimeout(() => {
            disconnectTimerRef.current = undefined;
            if (isCurrentCall()) dropCall({ connectionState: "disconnected" });
          }, DISCONNECT_GRACE_MS);
          return;
        }
        if (state === "failed") dropCall({ connectionState: state });
      };

      const offer = await connection.createOffer({
        offerToReceiveAudio: true,
      });
      await connection.setLocalDescription(offer);
      await waitForIceGathering(connection);

      if (attemptId !== startCallAttemptRef.current) {
        stopAttemptResources();
        return;
      }
      // The payload can take a while, as the dashboard's test call waits for
      // its greeting's recording, and a call given up meanwhile starts no session.
      const startPayload = getStartPayload ? await getStartPayload() : {};
      if (attemptId !== startCallAttemptRef.current) {
        stopAttemptResources();
        return;
      }

      const response = await fetchWithTimeout(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(getHeaders ? getHeaders() : {}) },
        body: JSON.stringify({
          businessSlug,
          widgetId,
          visitorId,
          ...startPayload,
          sdp: connection.localDescription?.sdp ?? offer.sdp,
          pageUrl: `${window.location.origin}${window.location.pathname}`,
        }),
      });

      if (!response.ok) throw await startRefused(response);

      const payload = (await response.json()) as StartedSession & { sdp: string; greeting?: unknown; linksToken?: unknown; typingToken?: unknown };
      const session = { sessionId: payload.sessionId, endToken: payload.endToken };
      if (captions && typeof payload.greeting === "string" && payload.greeting.trim()) recordedGreeting = payload.greeting.trim();
      // The links show under the captions, so a call without captions has nowhere to show one.
      if (captions && typeof payload.linksToken === "string" && payload.linksToken) callLinksToken = payload.linksToken;
      if (attemptId !== startCallAttemptRef.current) {
        stopAttemptResources();
        // The caller gave up while connecting, but the server already started
        // the session; end it so it doesn't run and bill until the silence timeout.
        requestSessionEnd(endpoint, session);
        return;
      }
      sessionRef.current = session;
      if (callLinksToken) setLinksToken(callLinksToken);
      if (captions && typeof payload.typingToken === "string" && payload.typingToken) setTypingToken(payload.typingToken);
      await connection.setRemoteDescription({
        type: "answer",
        sdp: payload.sdp,
      });
      emit("session_created", { sessionId: payload.sessionId });
    } catch (error) {
      if (attemptId !== startCallAttemptRef.current) {
        stopAttemptResources();
        return;
      }
      // The server may already have started a session, for example when the
      // browser rejects OpenAI's answer; end it rather than leave it billing.
      endRemoteSession();
      cleanup();
      setStatus("error");
      setErrorKey(getWebVoiceErrorKey(error));
      emit("error", {
        reason: getErrorMessage(error),
      });
    }
  };

  const isCallActive = status === "connecting" || status === "connected";
  const isBusy = status === "requesting_microphone" || status === "connecting";

  return {
    status,
    muted,
    errorKey,
    remoteAudioRef,
    remoteStream,
    transcript,
    linksToken,
    backendAnswers,
    typingToken,
    addTypedTurn,
    startCall,
    endCall,
    forceEndCall,
    isCallActive,
    isBusy,
  };
}
