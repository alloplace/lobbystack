/**
 * The Talk button: the loader's second mode (`data-mode="talk"`). It puts only
 * a button on the page, which starts a call with the receptionist in the
 * browser, as the dashboard's Test call does, without the chat.
 *
 * The button and the call are drawn in the widget's frame, not by this loader
 * as the chat's bubble is: the visitor's press then lands in the frame itself,
 * which browsers ask of a frame before it uses the microphone and plays the
 * receptionist's voice. So the frame loads with the page, and the loader sizes
 * it to what the frame says it shows, the button or the call, from its
 * `talk-layout` messages. The session a call needs is only asked for when the
 * frame asks: as the visitor presses the button, or, for the call's card that
 * a page's own element shows from the start (`data-layout="card"`), as the
 * card loads, for the business's name.
 */

import { afterPageLoad, fetchWithin, whenShown } from "./dom";

type TalkMessage = { type: string; [key: string]: unknown };
type TalkPosition = "bottom-left" | "bottom-center" | "bottom-right";
type TalkLayout = "float" | "inline" | "card";

export type TalkWidgetSettings = {
  widgetKey: string;
  /** Where the loader came from: the dashboard's origin, which serves the frame and the session. */
  adminOrigin: string;
  color: string;
  position: TalkPosition;
  /** The language the widget's settings chose, when they chose one. */
  locale?: string | undefined;
  /** The frame's accessible name. */
  title: string;
  /** A selector for an element on the page that shows the button, instead of a corner of the page. */
  inlineTarget: string;
  /** Whether that element shows the call's card from the start, ready for a call, rather than a button that opens it. */
  card: boolean;
  receptionistToken: string;
  visitorId: string;
  /** Records the widget's element on the page once it's there, so a second copy of the snippet leaves it alone. */
  mounted?: (element: Element) => void;
};

// The holder takes the frame's own size once the frame reports it, and until
// then stays invisible at about a button's size: browsers don't render a frame
// of no size. The site's own fixed elements stay below it, as with the chat.
// Each element starts from `all:initial`, so the website's own styles for its
// boxes and frames (`div{padding:…}`, `iframe{height:auto}`, as many themes
// have) can't reshape it, and the corner keeps clear of a phone's notch and
// home indicator.
const TALK_STYLES = `
.lobby-talk-holder{all:initial;box-sizing:border-box;display:block;position:fixed;bottom:calc(24px + env(safe-area-inset-bottom,0px));right:calc(24px + env(safe-area-inset-right,0px));width:160px;height:56px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);border-radius:9999px;overflow:hidden;opacity:0;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,.22);transition:width .2s ease,height .2s ease,border-radius .2s ease,opacity .18s ease;z-index:2147483000}
.lobby-talk-holder[data-position="bottom-left"]{left:calc(24px + env(safe-area-inset-left,0px));right:auto}
.lobby-talk-holder[data-position="bottom-center"]{left:50%;right:auto;transform:translateX(-50%)}
.lobby-talk-holder[data-state="card"]{border-radius:20px;box-shadow:0 24px 64px rgba(0,0,0,.24)}
.lobby-talk-holder.lobby-talk-shown{opacity:1;pointer-events:auto}
.lobby-talk-frame{all:initial;display:block;box-sizing:border-box;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;background:transparent;color-scheme:light}
.lobby-talk-inline{all:initial;box-sizing:border-box;display:block;position:relative;width:100%;transition:height .2s ease}
.lobby-talk-covered .lobby-talk-frame{opacity:0}
.lobby-talk-cover{all:initial;display:block;position:absolute;inset:0}
@media (prefers-reduced-motion:reduce){.lobby-talk-holder,.lobby-talk-inline{transition:none}}
`;

/** A size the frame reported, when it is one: whole pixels, never more than a screen could hold. */
function reportedSize(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.min(Math.ceil(value), 4_000) : null;
}

/** Whether a refusal may pass by itself: no answer at all, a limit for now, or the server's own failure. */
function retryable(status: number): boolean {
  return status === 0 || status === 429 || status >= 500;
}

/**
 * The sessions calls start with. A call needs its session only to start, so
 * one with more than five minutes left is given again, and a new one is asked
 * for only when the frame needs it: none for a visitor who never presses the
 * button. A refusal that may pass, such as a deploy's 502, is tried twice
 * more within about three seconds before the frame hears why.
 */
function talkSessions(settings: TalkWidgetSettings, post: (message: TalkMessage) => void) {
  let current: { message: TalkMessage; expiresAtMs: number } | null = null;
  let asking = false;

  async function ask(): Promise<TalkMessage> {
    for (let attempt = 0; ; attempt += 1) {
      // 0 until the server answers, as when the network is down.
      let status = 0;
      let code = "widget_session_failed";
      try {
        const { response, body: payload } = await fetchWithin(`${settings.adminOrigin}/api/widget/session`, {
          method: "POST",
          headers: { "content-type": "text/plain" },
          body: JSON.stringify({ widgetKey: settings.widgetKey, visitorId: settings.visitorId, ...(settings.receptionistToken ? { receptionistToken: settings.receptionistToken } : {}) }),
        }, (answer) => {
          status = answer.status;
          return answer.json() as Promise<{ token?: string; expiresAt?: string; expiresIn?: number; code?: string }>;
        });
        if (response.ok && payload.token) {
          // The seconds the server gives, so a visitor's clock that runs slow can't keep a lapsed session.
          const lifetimeMs = typeof payload.expiresIn === "number" && payload.expiresIn > 0
            ? payload.expiresIn * 1_000
            : payload.expiresAt ? Date.parse(payload.expiresAt) - Date.now() : 3_600_000;
          const message = { type: "session", token: payload.token, expiresAt: payload.expiresAt, visitorId: settings.visitorId, parentOrigin: window.location.origin };
          current = { message, expiresAtMs: Date.now() + (Number.isFinite(lifetimeMs) ? lifetimeMs : 3_600_000) };
          return message;
        }
        code = payload.code ?? code;
      } catch {
        // An error page, such as a deploy's 502, isn't JSON and lands here with its status; a
        // request that took too long lands here with none.
      }
      if (!retryable(status) || attempt >= 2) return { type: "session-error", code };
      await new Promise((resolve) => window.setTimeout(resolve, Math.round(500 + Math.random() * 500) * 2 ** attempt));
    }
  }

  return {
    /** Answers the frame's request: the session it can start a call with, or why there is none. */
    async provide(): Promise<void> {
      if (current && Date.now() < current.expiresAtMs - 5 * 60_000) {
        post(current.message);
        return;
      }
      // The answer to the request already on its way serves this one too.
      if (asking) return;
      asking = true;
      try {
        post(await ask());
      } finally {
        asking = false;
      }
    },
    /** The server turned the session down: the next call asks for a new one. */
    forget(): void {
      current = null;
    },
  };
}

/**
 * Leaving or reloading the page hangs up a call, so while the frame says one
 * is on, the browser asks first. The listener only exists while it's needed,
 * since a standing beforeunload listener can keep the page out of the
 * browser's back/forward cache.
 */
function leaveWarning(): (enabled: boolean) => void {
  let warning = false;
  const confirmLeave = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    // Chrome and Edge before 119 ignore preventDefault and need returnValue.
    event.returnValue = true;
  };
  return (enabled) => {
    if (enabled === warning) return;
    warning = enabled;
    if (enabled) window.addEventListener("beforeunload", confirmLeave);
    else window.removeEventListener("beforeunload", confirmLeave);
  };
}

function findElement(selector: string): Element | null {
  if (!selector) return null;
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

/**
 * The button, or the call's card, in the page's own element, such as a
 * business's profile page. The frame joins it once the element comes near the
 * screen, and the wrapper grows to the height the frame reports. The page's
 * own placeholder stays over the frame, which stays see-through, until the
 * frame first says what it shows (`reveal`), so the element never stands empty
 * while the frame loads.
 * `start` puts the frame there at once, for the site's own buttons.
 */
function mountTalkInline(container: Element, frame: HTMLIFrameElement, load: () => void): { wrapper: HTMLElement; start: () => void; reveal: () => void } {
  const wrapper = document.createElement("div");
  wrapper.className = "lobby-talk-inline lobby-talk-covered";
  const cover = document.createElement("div");
  cover.className = "lobby-talk-cover";
  let observer: IntersectionObserver | null = null;
  const begin = () => {
    observer?.disconnect();
    if (!container.contains(wrapper)) {
      wrapper.style.height = `${Math.max(56, Math.round(container.getBoundingClientRect().height))}px`;
      cover.append(...Array.from(container.childNodes));
      wrapper.append(frame, cover);
      container.replaceChildren(wrapper);
    }
    load();
  };
  const start = () => {
    begin();
    container.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };
  if (typeof IntersectionObserver !== "function") {
    begin();
  } else {
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) whenShown(begin);
    }, { rootMargin: "200px" });
    observer.observe(container);
  }
  const reveal = () => {
    cover.remove();
    wrapper.classList.remove("lobby-talk-covered");
  };
  return { wrapper, start, reveal };
}

export function startTalkWidget(settings: TalkWidgetSettings): void {
  const { adminOrigin } = settings;
  if (!document.getElementById("lobby-talk-styles")) {
    const style = document.createElement("style");
    style.id = "lobby-talk-styles";
    style.textContent = TALK_STYLES;
    (document.head ?? document.documentElement).appendChild(style);
  }

  const frame = document.createElement("iframe");
  frame.className = "lobby-talk-frame";
  frame.setAttribute("title", settings.title);
  // Autoplay lets a call that the site's own button starts (LobbyStack.open) play the receptionist's voice.
  frame.setAttribute("allow", "microphone; autoplay");
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox");

  // The frame's box: a holder in the page's corner, or a wrapper in the page's own element.
  let box: HTMLElement | null = null;
  let layout: TalkLayout = "float";
  // Puts the frame in the page's own element at once, before it comes near the screen.
  let startInline: (() => void) | null = null;
  // Takes the page's placeholder off the frame in the page's own element.
  let revealInline: (() => void) | null = null;
  let ready = false;
  // A call the site's own button asked for before the frame was ready.
  let pending: string | null = null;

  const post = (message: TalkMessage) => {
    try {
      frame.contentWindow?.postMessage(message, adminOrigin);
    } catch {
      /* ignore */
    }
  };
  const sessions = talkSessions(settings, post);
  const warnOnLeave = leaveWarning();

  /** Loads the frame once, in the layout it shows in. */
  function load(): void {
    if (frame.hasAttribute("src")) return;
    const query = new URLSearchParams({ mode: "talk", layout, color: settings.color, position: settings.position, ...(settings.locale ? { locale: settings.locale } : {}) });
    frame.setAttribute("src", `${adminOrigin}/embed/${encodeURIComponent(settings.widgetKey)}?${query}`);
  }

  /** The space the page gives a call: the frame keeps its card inside it. */
  function postSpace(): void {
    if (layout === "float") post({ type: "talk-space", width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight });
  }

  function applyLayout(data: Partial<TalkMessage>): void {
    const width = reportedSize(data.width);
    const height = reportedSize(data.height);
    if (!box || height === null) return;
    if (layout !== "float") {
      box.style.height = `${height}px`;
      // The card shows once it has the business's name, until then under the page's placeholder.
      if (data.state !== "loading") revealInline?.();
      return;
    }
    if (width === null) return;
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
    box.setAttribute("data-state", data.state === "card" ? "card" : "button");
    box.classList.add("lobby-talk-shown");
  }

  /**
   * The button in the page's corner. It loads once the page itself has, the
   * visitor can see it and the phone has a moment to spare, so it never slows
   * the website down.
   */
  function mountFloating(): void {
    const holder = document.createElement("div");
    holder.className = "lobby-talk-holder";
    holder.setAttribute("data-position", settings.position);
    holder.setAttribute("data-state", "button");
    holder.appendChild(frame);
    (document.body ?? document.documentElement).appendChild(holder);
    settings.mounted?.(holder);
    box = holder;
    afterPageLoad(load);
  }

  /**
   * What the site's own buttons ask of the call: start it, end it, or
   * whichever fits. One asked for before the frame is ready waits for it.
   */
  function command(type: "talk-open" | "talk-close" | "talk-toggle"): void {
    if (type !== "talk-close" && startInline) startInline();
    if (ready) {
      post({ type });
      return;
    }
    pending = type === "talk-close" ? null : type;
    if (pending) load();
  }

  window.addEventListener("message", (event: MessageEvent) => {
    if (event.origin !== adminOrigin || event.source !== frame.contentWindow) return;
    const data = event.data as Partial<TalkMessage>;
    if (!data || typeof data !== "object") return;
    if (data.type === "ready") {
      ready = true;
      post({ type: "visitor", visitorId: settings.visitorId });
      postSpace();
      if (pending) post({ type: pending });
      pending = null;
    }
    if (data.type === "talk-layout") applyLayout(data);
    // The frame's error page doesn't fit the corner's button: the corner stays empty until the frame shows one again.
    if (data.type === "widget-error" && layout === "float") box?.classList.remove("lobby-talk-shown");
    if (data.type === "talk-session") void sessions.provide();
    if (data.type === "session-expired") sessions.forget();
    if (data.type === "leave-warning") warnOnLeave(data.enabled === true);
  });
  let spaceTimer: number | undefined;
  window.addEventListener("resize", () => {
    if (spaceTimer !== undefined) return;
    spaceTimer = window.setTimeout(() => {
      spaceTimer = undefined;
      postSpace();
    }, 100);
  });

  // A snippet in the page's <head> without defer runs before <body> exists, and
  // the button's element may not be read yet either, so it joins the page once
  // the page has been read. Without its element, the button takes a corner.
  const attach = () => {
    const container = findElement(settings.inlineTarget);
    if (!container) {
      mountFloating();
      return;
    }
    layout = settings.card ? "card" : "inline";
    const inline = mountTalkInline(container, frame, load);
    settings.mounted?.(inline.wrapper);
    box = inline.wrapper;
    startInline = inline.start;
    revealInline = inline.reveal;
  };
  if (document.body && (!settings.inlineTarget || findElement(settings.inlineTarget) || document.readyState !== "loading")) attach();
  else document.addEventListener("DOMContentLoaded", attach, { once: true });

  window.LobbyStack = {
    open: () => command("talk-open"),
    close: () => command("talk-close"),
    toggle: () => command("talk-toggle"),
  };
}
