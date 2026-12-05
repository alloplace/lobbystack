import { fetchWithin } from "./dom";

type WidgetMessage = { type: string; [key: string]: unknown };

export type ChatSessionSettings = {
  adminOrigin: string;
  widgetKey: string;
  visitorId: string;
  receptionistToken: string;
};

export type ChatSession = {
  /** Asks for a session unless the chat has one or is getting one. */
  ensure: () => void;
  /** What the chat gets once it's ready: its session, or why it has none. */
  message: () => WidgetMessage | null;
  /**
   * The chat's server turned its session down, as when the visitor's clock
   * ran slow or a renewal never came. A new one at most every half minute.
   */
  expired: () => void;
  /** The page woke, came back online or back into view. */
  renewIfStale: () => void;
};

/**
 * The chat's session: asked for on the first open, renewed before it ends,
 * and tried again through a deploy or a moment without network. `deliver`
 * hands each new session, or the reason there is none, to the chat.
 */
export function chatSession({ adminOrigin, widgetKey, visitorId, receptionistToken }: ChatSessionSettings, deliver: (message: WidgetMessage) => void): ChatSession {
  let sessionMessage: WidgetMessage | null = null;
  let sessionRefreshTimer: number | undefined;
  // "retrying": a first session failed for a reason that may pass, and the loader tries again shortly.
  let sessionState: "idle" | "pending" | "retrying" | "ready" | "error" = "idle";
  let sessionExpiresAtMs = 0;
  let renewalFailures = 0;
  let startFailures = 0;
  // Whether the last failure may pass by itself, as a deploy's 502 does, unlike a revoked key.
  let lastFailureRetryable = false;
  // When the chat last asked for a new session, so a chat that keeps asking can't flood the server.
  let lastSessionAskAt = 0;

  /** A refusal that may pass: no answer at all, a limit for now, or the server's own failure. */
  function retryable(status: number): boolean {
    return status === 0 || status === 429 || status >= 500;
  }

  /**
   * Between half and all of `ms`, at random: browsers that failed together,
   * as when a deploy restarted the server, don't all try again together.
   */
  function jittered(ms: number): number {
    return Math.round(ms / 2 + Math.random() * (ms / 2));
  }

  function scheduleRefresh(delay: number): void {
    if (sessionRefreshTimer !== undefined) window.clearTimeout(sessionRefreshTimer);
    sessionRefreshTimer = window.setTimeout(() => {
      sessionRefreshTimer = undefined;
      void refreshSession();
    }, delay);
  }

  /**
   * Tries a failed renewal again a little later while the current session
   * still works, so a chat left open through a deploy keeps going. False for
   * a refusal that won't change, such as a revoked key, or when the session
   * would expire first.
   */
  function retryRenewal(status: number): boolean {
    const delay = jittered(Math.min(60_000, 2_000 * 2 ** renewalFailures));
    if (!retryable(status) || Date.now() + delay >= sessionExpiresAtMs) return false;
    renewalFailures += 1;
    sessionState = "ready";
    scheduleRefresh(delay);
    return true;
  }

  /**
   * Tries a failed first session again about one, two and four seconds
   * later, as through a deploy or a moment without network, before the chat
   * says it can't load. Opening the chat again meanwhile tries at once.
   */
  function retryStart(status: number): boolean {
    if (!retryable(status) || startFailures >= 3) return false;
    const delay = jittered(1_000 * 2 ** startFailures);
    startFailures += 1;
    sessionState = "retrying";
    scheduleRefresh(delay);
    return true;
  }

  function sessionFailed(status: number, code: string): void {
    sessionState = "error";
    lastFailureRetryable = retryable(status);
    sessionMessage = { type: "session-error", code };
    deliver(sessionMessage);
  }

  async function refreshSession(): Promise<void> {
    // One request at a time: a renewal the page's waking started may meet the one its timer did.
    if (sessionState === "pending") return;
    if (sessionRefreshTimer !== undefined) {
      window.clearTimeout(sessionRefreshTimer);
      sessionRefreshTimer = undefined;
    }
    const renewing = sessionState === "ready" && Date.now() < sessionExpiresAtMs;
    // A first try, or one after the chat showed an error, gets its few quick retries again.
    if (sessionState === "idle" || sessionState === "error") startFailures = 0;
    sessionState = "pending";
    // 0 until the server answers, as when the network is down.
    let status = 0;
    try {
      const { response, body: payload } = await fetchWithin(`${adminOrigin}/api/widget/session`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify({ widgetKey, visitorId, ...(receptionistToken ? { receptionistToken } : {}) }),
      }, (answer) => {
        status = answer.status;
        return answer.json() as Promise<{ token?: string; expiresAt?: string; expiresIn?: number; code?: string }>;
      });
      if (!response.ok || !payload.token) {
        if (renewing ? retryRenewal(status) : retryStart(status)) return;
        sessionFailed(status, payload.code ?? "widget_session_failed");
        return;
      }
      sessionState = "ready";
      renewalFailures = 0;
      startFailures = 0;
      sessionMessage = { type: "session", token: payload.token, expiresAt: payload.expiresAt, visitorId, parentOrigin: window.location.origin };
      deliver(sessionMessage);
      // The server says how many seconds the session has, so a visitor's clock that runs slow can't let it
      // lapse before the renewal. An older server only gives the time it ends.
      const lifetimeMs = typeof payload.expiresIn === "number" && payload.expiresIn > 0
        ? payload.expiresIn * 1_000
        : payload.expiresAt ? Date.parse(payload.expiresAt) - Date.now() : 3_600_000;
      sessionExpiresAtMs = Date.now() + (Number.isFinite(lifetimeMs) ? lifetimeMs : 3_600_000);
      // Renewing five minutes early leaves time to try again through an outage.
      scheduleRefresh(Math.max(30_000, sessionExpiresAtMs - Date.now() - 5 * 60_000));
    } catch {
      // An error page, such as a deploy's 502, isn't JSON and lands here with its status; a
      // request that took too long lands here with none.
      if (renewing ? retryRenewal(status) : retryStart(status)) return;
      sessionFailed(status, "widget_session_failed");
    }
  }

  /**
   * Browsers hold timers while a laptop sleeps, so a page that slept, or lost
   * its connection, may have missed its renewal. When it wakes it renews at
   * once if the session ends within five minutes or already has, and tries
   * again after a failure that may have passed, rather than leave the chat to
   * fail the visitor's next message.
   */
  function renewIfStale(): void {
    if (sessionState === "ready" && Date.now() >= sessionExpiresAtMs - 5 * 60_000) void refreshSession();
    else if (sessionState === "error" && lastFailureRetryable) void refreshSession();
  }

  return {
    ensure() {
      if (sessionState === "idle" || sessionState === "error" || sessionState === "retrying") void refreshSession();
    },
    message: () => sessionMessage,
    expired() {
      if ((sessionState === "ready" || sessionState === "error") && Date.now() - lastSessionAskAt >= 30_000) {
        lastSessionAskAt = Date.now();
        void refreshSession();
      }
    },
    renewIfStale,
  };
}
