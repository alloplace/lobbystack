import { chatSession } from "./chat-session";
import { claimWidget, preconnect, whenShown } from "./dom";
import { PHONE_LAYOUT, phonePanel } from "./panel";
import { startTalkWidget } from "./talk";

type LobbyStackApi = {
  open: () => void;
  close: () => void;
  toggle: () => void;
};

type WidgetMessage = { type: string; [key: string]: unknown };

// The root's z-index lifts the panel above the site's own fixed elements: a
// fixed element is a stacking context, so the panel's z-index alone only counts
// inside it. The bubble has the same z-index and comes later in the page, so it
// stays above the panel's shadow.
//
// Each of the widget's elements starts from `all:initial`, so the website's own
// styles for every button, frame, picture or box (`button{padding:…}`,
// `iframe{height:auto}`, `svg{fill:currentColor}`, as many themes have) can't
// reshape it; a website's `!important` rules for frames are outranked too. The
// open chat covers a phone's whole screen (PHONE_LAYOUT), clear of its notch and
// home indicator, and its own close button stands in for the bubble once the
// chat has loaded.
const WIDGET_STYLES = `
.lobby-widget-root{all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483000}
.lobby-widget-bubble{all:initial;box-sizing:border-box;position:fixed;bottom:calc(24px + env(safe-area-inset-bottom,0px));right:calc(24px + env(safe-area-inset-right,0px));width:60px;height:60px;border-radius:9999px;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(0,0,0,.22);pointer-events:auto;transition:transform .15s ease;touch-action:manipulation;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;z-index:2147483000}
.lobby-widget-bubble:focus-visible{outline:3px solid currentColor;outline-offset:3px}
.lobby-widget-bubble[data-position="bottom-left"]{left:calc(24px + env(safe-area-inset-left,0px));right:auto}
.lobby-widget-bubble[data-position="bottom-center"]{left:50%;right:auto;transform:translateX(-50%)}
@media (hover:hover){.lobby-widget-bubble:hover{transform:scale(1.06)}.lobby-widget-bubble[data-position="bottom-center"]:hover{transform:translateX(-50%) scale(1.06)}}
.lobby-widget-bubble svg{all:initial;display:block;width:30px;height:30px;color:inherit;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.lobby-widget-bubble svg *{fill:none;stroke:inherit}
.lobby-widget-frame-holder{all:initial;box-sizing:border-box;display:block;position:fixed;bottom:calc(96px + env(safe-area-inset-bottom,0px));right:calc(24px + env(safe-area-inset-right,0px));width:min(380px,calc(100vw - 32px));height:0;opacity:0;pointer-events:none;transition:opacity .18s ease;z-index:2147483001}
.lobby-widget-frame-holder[data-position="bottom-left"]{left:calc(24px + env(safe-area-inset-left,0px));right:auto}
.lobby-widget-frame-holder[data-position="bottom-center"]{left:50%;right:auto;transform:translateX(-50%)}
.lobby-widget-frame-holder.lobby-widget-sized{height:min(640px,calc(100vh - 120px));height:min(640px,calc(100dvh - 120px))}
.lobby-widget-frame-holder.lobby-widget-open{opacity:1;pointer-events:auto}
.lobby-widget-frame{all:initial;display:block;box-sizing:border-box;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:16px;background:#fff;box-shadow:0 24px 64px rgba(0,0,0,.24);color-scheme:light}
.lobby-widget-hidden{display:none!important}
.lobby-widget-inline{all:initial;box-sizing:border-box;display:block;width:100%;height:100%;border-radius:inherit;overflow:hidden}
.lobby-widget-inline .lobby-widget-frame{border-radius:inherit;box-shadow:none}
@media ${PHONE_LAYOUT}{
.lobby-widget-frame-holder.lobby-widget-sized{top:0;right:0;bottom:0;left:0;width:auto;height:auto;transform:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);background:#fff}
.lobby-widget-frame-holder.lobby-widget-sized .lobby-widget-frame{border-radius:0;box-shadow:none}
.lobby-widget-bubble.lobby-widget-covered{display:none}
}
@media (prefers-reduced-motion:reduce){.lobby-widget-bubble,.lobby-widget-frame-holder{transition:none}}
`;

function injectStyles(): void {
  if (document.getElementById("lobby-widget-styles")) return;
  const style = document.createElement("style");
  style.id = "lobby-widget-styles";
  style.textContent = WIDGET_STYLES;
  (document.head ?? document.documentElement).appendChild(style);
}

function resolveOrigin(): string {
  // The admin app serves this loader, so its own src names the API origin when data-base-url is absent.
  const baseUrl = currentScriptAttribute("data-base-url") || (document.currentScript as HTMLScriptElement | null)?.src;
  if (baseUrl) {
    try {
      return new URL(baseUrl, window.location.href).origin;
    } catch {
      /* fall through */
    }
  }
  return window.origin;
}

type LoaderLabels = { title: string; open: string; close: string; talk: string };

const LOADER_LABELS: Record<"en" | "fr" | "es" | "sr", LoaderLabels> = {
  en: { title: "Chat with us", open: "Open chat", close: "Close chat", talk: "Talk to us" },
  fr: { title: "Discutez avec nous", open: "Ouvrir la discussion", close: "Fermer la discussion", talk: "Parlez-nous" },
  es: { title: "Escríbanos", open: "Abrir el chat", close: "Cerrar el chat", talk: "Hable con nosotros" },
  sr: { title: "Pišite nam", open: "Otvori čet", close: "Zatvori čet", talk: "Razgovarajte s nama" },
};

/** Labels for the bubble and frame in the host page's language, English otherwise. */
export function loaderLabels(language: string): LoaderLabels {
  const primary = language.trim().toLowerCase().split(/[-_]/)[0];
  return primary === "fr" || primary === "es" || primary === "sr" ? LOADER_LABELS[primary] : LOADER_LABELS.en;
}

/**
 * A setting in the loader's own URL, such as `/embed.js?key=…&mode=talk`, for
 * a tag without its data attribute: some site builders drop those.
 */
function scriptSrcParam(name: string): string | null {
  const src = (document.currentScript as HTMLScriptElement | null)?.src;
  if (!src) return null;
  try {
    return new URL(src, window.location.href).searchParams.get(name);
  } catch {
    return null;
  }
}

function currentScriptAttribute(name: string): string | null {
  const script = document.currentScript as HTMLScriptElement | null;
  return script?.getAttribute(name) ?? null;
}

type WidgetPosition = "bottom-left" | "bottom-center" | "bottom-right";
type WidgetLocale = "en" | "fr" | "es" | "sr";
type WidgetAppearance = { color?: string; position?: WidgetPosition; locale?: WidgetLocale };

// Filled by the dashboard's keyed loader (`/embed.js?key=…`) before this code
// runs; the name matches WIDGET_APPEARANCE_GLOBAL in @lobbystack/shared.
const APPEARANCE_GLOBAL = "__lobbyStackWidgetAppearance";
const POSITIONS: ReadonlyArray<WidgetPosition> = ["bottom-left", "bottom-center", "bottom-right"];
const LOCALES: ReadonlyArray<WidgetLocale> = ["en", "fr", "es", "sr"];
const COLOR_PATTERN = /^#[0-9a-fA-F]{3,8}$/;

/** The bubble look and chat language the dashboard saved for this key, when the loader carried them. */
function savedAppearance(widgetKey: string): WidgetAppearance {
  const saved = (window as unknown as Record<string, Record<string, WidgetAppearance> | undefined>)[APPEARANCE_GLOBAL]?.[widgetKey];
  return {
    ...(typeof saved?.color === "string" && COLOR_PATTERN.test(saved.color) ? { color: saved.color } : {}),
    ...(saved?.position && POSITIONS.includes(saved.position) ? { position: saved.position } : {}),
    ...(saved?.locale && LOCALES.includes(saved.locale) ? { locale: saved.locale } : {}),
  };
}

/**
 * Near-black or white for the bubble's icon, whichever reads better on its
 * color, as the chat itself chooses (a yellow gets a dark icon). White for a
 * color that isn't written in hex.
 */
export function iconColorOn(color: string): string {
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color.trim())?.[1];
  if (!hex) return "#ffffff";
  const value = hex.length <= 4 ? [...hex.slice(0, 3)].map((digit) => digit + digit).join("") : hex.slice(0, 6);
  const [red, green, blue] = [0, 2, 4].map((start) => {
    const channel = Number.parseInt(value.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  // Contrast ratios against white and against zinc-900 (luminance 0.0097).
  return (luminance + 0.05) / 0.0597 > 1.05 / (luminance + 0.05) ? "#18181b" : "#ffffff";
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// crypto.randomUUID only exists on https pages; getRandomValues also works on http ones.
function randomUuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function makeVisitorId(widgetKey: string): string {
  const storageKey = `lobbystack.visitorId.${widgetKey}`;
  try {
    // Older loaders stored non-UUID ids on http pages, which the session API rejects.
    const existing = window.localStorage.getItem(storageKey);
    if (existing && UUID_PATTERN.test(existing)) return existing;
  } catch {
    /* storage unavailable */
  }
  const id = randomUuid();
  try {
    window.localStorage.setItem(storageKey, id);
  } catch {
    /* storage unavailable */
  }
  return id;
}

export function initWidget(): boolean {
  const widgetKey = (currentScriptAttribute("data-widget-key") ?? scriptSrcParam("key") ?? "").trim();
  if (!widgetKey) return false;
  // The dashboard's saved look wins; the script tag's attributes cover older snippets.
  const saved = savedAppearance(widgetKey);
  const position = saved.position ?? (currentScriptAttribute("data-position") as WidgetPosition | null) ?? "bottom-right";
  const color = saved.color ?? currentScriptAttribute("data-color") ?? "#0f766e";
  const labels = loaderLabels(currentScriptAttribute("data-locale") ?? document.documentElement.lang ?? "en");
  // A selector for an element on the page that shows the chat itself, instead of a bubble.
  const inlineTarget = currentScriptAttribute("data-inline-target")?.trim() ?? "";
  // In that element, the Talk button's call card from the start, rather than the button alone.
  const card = (currentScriptAttribute("data-layout") ?? scriptSrcParam("layout"))?.trim().toLowerCase() === "card";
  // The business's own pages sign which receptionist answers their chat; other websites leave it to the key.
  const receptionistToken = currentScriptAttribute("data-receptionist-token")?.trim() ?? "";
  const adminOrigin = resolveOrigin();
  const talk = (currentScriptAttribute("data-mode") ?? scriptSrcParam("mode"))?.trim().toLowerCase() === "talk";
  // A second copy of the same snippet leaves the first widget alone.
  const claim = claimWidget(`${talk ? "talk" : "chat"}:${widgetKey}:${inlineTarget}`);
  if (!claim.claimed) return true;
  const visitorId = makeVisitorId(widgetKey);
  // The Talk button's snippet: only a button that starts a call, without the chat.
  if (talk) {
    startTalkWidget({ widgetKey, adminOrigin, color, position, locale: saved.locale, title: labels.talk, inlineTarget, card, receptionistToken, visitorId, mounted: claim.mounted });
    return true;
  }
  // The chat page draws itself in the bubble's color and the business's language from its first
  // paint, instead of defaults that its settings then replace.
  const frameSrc = `${adminOrigin}/embed/${encodeURIComponent(widgetKey)}?${new URLSearchParams({ color, ...(saved.locale ? { locale: saved.locale } : {}) })}`;

  injectStyles();

  const root = document.createElement("div");
  root.className = "lobby-widget-root";
  const holder = document.createElement("div");
  holder.className = "lobby-widget-frame-holder";
  holder.setAttribute("data-position", position);
  const frame = document.createElement("iframe");
  frame.className = "lobby-widget-frame";
  frame.setAttribute("title", labels.title);
  frame.setAttribute("allow", "microphone");
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox");
  frame.setAttribute("loading", "lazy");
  const bubble = document.createElement("button");
  bubble.type = "button";
  bubble.className = "lobby-widget-bubble";
  bubble.setAttribute("aria-label", labels.open);
  bubble.setAttribute("aria-expanded", "false");
  holder.inert = true;
  bubble.setAttribute("data-position", position);
  // Inline and important, so not even a website's `button{background:…!important}` recolours it.
  bubble.style.setProperty("background-color", color, "important");
  bubble.style.setProperty("color", iconColorOn(color), "important");
  const chatSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>`;
  const closeSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
  bubble.innerHTML = chatSvg;

  // The page's element the chat shows in, once it's mounted there.
  let inlineContainer: Element | null = null;

  function findInlineTarget(): Element | null {
    if (!inlineTarget) return null;
    try {
      return document.querySelector(inlineTarget);
    } catch {
      return null;
    }
  }

  /** The bubble in the page's corner, with the chat in a panel above it. */
  function mountBubble(): void {
    holder.appendChild(frame);
    root.appendChild(holder);
    (document.body ?? document.documentElement).append(root, bubble);
    claim.mounted(bubble);
  }

  /**
   * The chat in the page's own element, such as a business's profile page. It
   * starts once the element comes near the screen, so a visitor who never
   * scrolls to it opens no session.
   */
  function mountInline(container: Element): void {
    inlineContainer = container;
    if (typeof IntersectionObserver !== "function") {
      whenShown(startInline);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      whenShown(startInline);
    }, { rootMargin: "200px" });
    observer.observe(container);
  }

  function startInline(): void {
    if (!inlineContainer) return;
    if (!inlineContainer.contains(frame)) {
      const wrapper = document.createElement("div");
      wrapper.className = "lobby-widget-inline";
      wrapper.appendChild(frame);
      // The page's own placeholder makes way for the chat.
      inlineContainer.replaceChildren(wrapper);
      claim.mounted(wrapper);
    }
    start();
  }

  // On a phone, the open chat covers the screen and keeps above the keyboard.
  const panel = phonePanel(holder);
  let open = false;
  let started = false;
  let frameLoaded = false;
  // Whether the chat itself said it's ready, and so shows its own close button.
  let chatAnswered = false;
  const session = chatSession({ adminOrigin, widgetKey, visitorId, receptionistToken }, (message) => {
    if (frameLoaded) postToFrame(message);
  });

  function syncBubble(): void {
    bubble.innerHTML = open ? closeSvg : chatSvg;
    // On a phone the open chat covers the screen with its own close button, once it has loaded.
    bubble.classList.toggle("lobby-widget-covered", open && chatAnswered);
  }

  /** Loads the chat once, and asks for a session unless it has one or is getting one. */
  function start(): void {
    if (!started) {
      started = true;
      frame.setAttribute("src", frameSrc);
    }
    session.ensure();
  }

  function setOpen(next: boolean): void {
    open = next;
    holder.inert = !open;
    if (open) start();
    // The panel keeps its size from the first open on, whatever the chat holds or whether it shows,
    // so new messages never move the page and the chat keeps its place while closed.
    if (open) holder.classList.add("lobby-widget-sized");
    holder.classList.toggle("lobby-widget-open", open);
    panel.setOpen(open);
    bubble.setAttribute("aria-expanded", String(open));
    bubble.setAttribute("aria-label", open ? labels.close : labels.open);
    syncBubble();
    postToFrame({ type: open ? "open" : "close" });
  }

  function postToFrame(message: WidgetMessage): void {
    try {
      frame.contentWindow?.postMessage(message, adminOrigin);
    } catch {
      /* ignore */
    }
  }

  function onFrameReady(): void {
    frameLoaded = true;
    const message = session.message();
    if (message) postToFrame(message);
    postToFrame({ type: "visitor", visitorId });
    // A chat in a panel over the page shows its own close button; one in the page's element stays.
    if (!inlineContainer) postToFrame({ type: "panel", closable: true });
  }

  frame.addEventListener("load", onFrameReady);

  // Leaving or reloading the page hangs up a voice call in the chat, and its
  // captions aren't saved, so while the chat says it has one the browser asks
  // first. Browsers word the prompt themselves. The listener only exists while
  // it's needed, since a standing beforeunload listener can keep the page out
  // of the browser's back/forward cache.
  let warnOnLeave = false;
  const confirmLeave = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    // Chrome and Edge before 119 ignore preventDefault and need returnValue.
    event.returnValue = true;
  };
  function setWarnOnLeave(next: boolean): void {
    if (next === warnOnLeave) return;
    warnOnLeave = next;
    if (next) window.addEventListener("beforeunload", confirmLeave);
    else window.removeEventListener("beforeunload", confirmLeave);
  }

  // Issue the session on first open instead of at script load. This keeps the
  // widget dormant (and avoids an unauthenticated request) until a visitor
  // engages, while a failed request can retry on a later open. A finger or a
  // pointer on the bubble only opens the connection the chat will need.
  bubble.addEventListener("click", () => setOpen(!open));
  for (const intent of ["pointerenter", "pointerdown", "focus"]) bubble.addEventListener(intent, () => preconnect(adminOrigin), { once: true, passive: true });
  window.addEventListener("message", (event: MessageEvent) => {
    if (event.origin !== adminOrigin || event.source !== frame.contentWindow) return;
    const data = event.data as Partial<WidgetMessage>;
    if (!data || typeof data !== "object") return;
    if (data.type === "ready") {
      chatAnswered = true;
      syncBubble();
      onFrameReady();
    }
    // The chat failed and shows an error page, without its close button: the bubble comes back.
    if (data.type === "widget-error") {
      chatAnswered = false;
      syncBubble();
    }
    // A chat in the page's own element stays where it is. The chat's close button had the focus,
    // which goes back to the bubble.
    if (data.type === "close" && !inlineContainer && open) {
      setOpen(false);
      if (document.activeElement === frame) bubble.focus({ preventScroll: true });
    }
    if (data.type === "leave-warning") setWarnOnLeave(data.enabled === true);
    if (data.type === "session-expired") session.expired();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") session.renewIfStale();
  });
  window.addEventListener("online", session.renewIfStale);
  window.addEventListener("pageshow", session.renewIfStale);

  // A snippet in the page's <head> without defer runs before <body> exists, and
  // a chat's element may not be read yet either, so the widget joins the page
  // once it has been read. Without its element, the chat gets a bubble.
  const attach = () => {
    const container = findInlineTarget();
    if (container) mountInline(container);
    else mountBubble();
  };
  if (document.body && (!inlineTarget || findInlineTarget() || document.readyState !== "loading")) attach();
  else document.addEventListener("DOMContentLoaded", attach, { once: true });

  window.LobbyStack = {
    open: () => {
      if (!inlineContainer) return setOpen(true);
      startInline();
      inlineContainer.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    },
    close: () => {
      if (!inlineContainer) setOpen(false);
    },
    toggle: () => (inlineContainer ? startInline() : setOpen(!open)),
  };

  return true;
}

declare global {
  interface Window {
    LobbyStack?: LobbyStackApi;
  }
}

// The widget never breaks the website: a failure stays in the console.
try {
  initWidget();
} catch (error) {
  console.error("[LobbyStack] The widget could not start.", error);
}
