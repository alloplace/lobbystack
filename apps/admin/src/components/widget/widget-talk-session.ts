import { useCallback, useEffect, useRef, useState } from "react";

/** What the Talk button reads of the widget's settings (`/api/widget/config`). */
export type TalkConfig = {
  business?: { name?: string };
  config?: { title?: string };
  businessSlug?: string;
  voiceEnabled?: boolean;
  /** Whether calls say they're with an AI and recorded; absent from an older server, which says it. */
  recordingNotice?: boolean;
};

type TalkSession = { token: string; parentOrigin: string; visitorId: string | null };
type TalkReady = { session: TalkSession; config: TalkConfig };
export type TalkCommand = "open" | "close" | "toggle";

/** How long a call waits for the loader's session before it says the widget couldn't load. */
export const TALK_SESSION_WAIT_MS = 20_000;

/** The words for a session or settings the server refused, by the reason it gave. */
export function sessionProblem(code: unknown): string {
  if (code === "widget_origin_denied") return "errors.originDenied";
  if (code === "widget_key_invalid") return "errors.invalidKey";
  return "errors.configLoad";
}

/**
 * The Talk button's side of the loader's messages. The frame loads with the
 * page, without a session: as the visitor presses the button, `prepare` asks
 * the loader for one (`talk-session`) and then reads the widget's settings
 * with it, beside the microphone's prompt, and the call's start request
 * waits for both (`startPayload`). The loader also passes the space the page
 * gives a call (`talk-space`) and what the site's own buttons ask for.
 */
export function useTalkSession(onCommand: (command: TalkCommand) => void) {
  const sessionRef = useRef<TalkSession | null>(null);
  const waitersRef = useRef<Array<(outcome: TalkSession | Error) => void>>([]);
  const readyRef = useRef<Promise<TalkReady> | null>(null);
  const commandRef = useRef(onCommand);
  const [config, setConfig] = useState<TalkConfig | null>(null);
  // Why the last call couldn't start before the call itself had a say: a translation key.
  const [problem, setProblem] = useState<string | null>(null);
  const [space, setSpace] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    commandRef.current = onCommand;
  }, [onCommand]);

  useEffect(() => {
    const settle = (outcome: TalkSession | Error) => {
      const waiters = waitersRef.current;
      waitersRef.current = [];
      for (const waiter of waiters) waiter(outcome);
    };
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data as { type?: unknown; token?: unknown; parentOrigin?: unknown; visitorId?: unknown; code?: unknown; width?: unknown; height?: unknown } | null;
      if (!data || typeof data !== "object") return;
      if (data.type === "session" && typeof data.token === "string" && typeof data.parentOrigin === "string" && event.origin === data.parentOrigin) {
        const session = { token: data.token, parentOrigin: data.parentOrigin, visitorId: typeof data.visitorId === "string" ? data.visitorId : null };
        sessionRef.current = session;
        settle(session);
      }
      if (data.type === "session-error") {
        setProblem(sessionProblem(data.code));
        settle(new Error("widget_session_failed"));
      }
      if (data.type === "talk-space" && typeof data.width === "number" && typeof data.height === "number") setSpace({ width: data.width, height: data.height });
      if (data.type === "talk-open") commandRef.current("open");
      if (data.type === "talk-close") commandRef.current("close");
      if (data.type === "talk-toggle") commandRef.current("toggle");
    };
    window.addEventListener("message", handleMessage);
    // The loader tells the frame nothing until it hears this.
    window.parent?.postMessage({ type: "ready" }, "*");
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const requestSession = useCallback(() => new Promise<TalkSession>((resolve, reject) => {
    const waiter = (outcome: TalkSession | Error) => {
      window.clearTimeout(timer);
      if (outcome instanceof Error) reject(outcome);
      else resolve(outcome);
    };
    // The loader answers in a later task, so the waiter never runs before this is set.
    const timer = window.setTimeout(() => {
      waitersRef.current = waitersRef.current.filter((entry) => entry !== waiter);
      setProblem("errors.configLoad");
      reject(new Error("widget_session_timeout"));
    }, TALK_SESSION_WAIT_MS);
    waitersRef.current.push(waiter);
    window.parent?.postMessage({ type: "talk-session" }, "*");
  }), []);

  const loadConfig = useCallback(async (session: TalkSession): Promise<TalkConfig> => {
    const response = await fetch(new URL("/api/widget/config", window.location.origin), {
      headers: { authorization: `Bearer ${session.token}`, "x-widget-parent-origin": session.parentOrigin },
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) {
      // The server no longer takes the session, so the next call asks the loader for a new one.
      if (response.status === 401) window.parent?.postMessage({ type: "session-expired" }, "*");
      const body = await response.json().catch(() => null) as { code?: unknown } | null;
      setProblem(sessionProblem(body?.code));
      throw new Error("widget_config_failed");
    }
    const payload = await response.json() as TalkConfig;
    setConfig(payload);
    return payload;
  }, []);

  const ready = useCallback(() => requestSession().then(async (session) => ({ session, config: await loadConfig(session) })), [loadConfig, requestSession]);

  /** As the visitor presses the button: the session and the settings, while the browser asks for the microphone. */
  const prepare = useCallback(() => {
    setProblem(null);
    const next = ready();
    // A call that is given up before its request never reads this.
    next.catch(() => undefined);
    readyRef.current = next;
  }, [ready]);

  /** What the call's start request adds: the session's visitor and the business, once both are in. */
  const startPayload = useCallback(async (): Promise<Record<string, string>> => {
    const pending = readyRef.current ?? ready();
    readyRef.current = null;
    const { session, config: settings } = await pending;
    // The server would refuse the call: the deployment runs no calls, or the business has no minutes left.
    if (!settings.voiceEnabled) throw new Error("voice_unavailable");
    return { ...(session.visitorId ? { visitorId: session.visitorId } : {}), ...(settings.businessSlug ? { businessSlug: settings.businessSlug } : {}) };
  }, [ready]);

  const headers = useCallback((): Record<string, string> => {
    const session = sessionRef.current;
    return session ? { authorization: `Bearer ${session.token}`, "x-widget-parent-origin": session.parentOrigin } : {};
  }, []);

  /** The call's server turned the session down, so the next call asks the loader for a new one. */
  const expire = useCallback(() => {
    sessionRef.current = null;
    window.parent?.postMessage({ type: "session-expired" }, "*");
  }, []);

  return { config, problem, space, prepare, startPayload, headers, expire };
}
