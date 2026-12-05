/**
 * What both of the loader's widgets, the chat and the Talk button, need from
 * the website's page: requests that give up, a head start on the connection,
 * loading only when the visitor can see the page, and one widget per snippet.
 */

/** How long a request to the dashboard may take before the loader treats it as failed and may try again. */
export const REQUEST_TIMEOUT_MS = 15_000;

/**
 * `fetch`, given up after `REQUEST_TIMEOUT_MS`: on a phone that loses its
 * signal, a request can otherwise hang for minutes, and the widget with it.
 * `read` takes the body within the same time, since it can stall too.
 */
export async function fetchWithin<T>(url: string, init: RequestInit, read: (response: Response) => Promise<T>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<{ response: Response; body: T }> {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const response = await fetch(url, controller ? { ...init, signal: controller.signal } : init);
    return { response, body: await read(response) };
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

const connected = new Set<string>();

/**
 * Opens the connections the widget is about to use before it asks: one for the
 * frame's page and one for its requests, which browsers keep apart. It saves a
 * phone the round trips of a new connection when the visitor opens the chat.
 */
export function preconnect(origin: string): void {
  if (connected.has(origin) || !document.head) return;
  connected.add(origin);
  for (const crossOrigin of [null, "anonymous"]) {
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = origin;
    if (crossOrigin) link.crossOrigin = crossOrigin;
    document.head.appendChild(link);
  }
}

/**
 * Runs `callback` once the visitor can see the page: not while a browser
 * prepares it in advance (prerendering), nor while it sits in a background
 * tab, where the widget would only spend the phone's data and battery.
 */
export function whenShown(callback: () => void): void {
  const doc = document as Document & { prerendering?: boolean };
  if (doc.prerendering) {
    doc.addEventListener("prerenderingchange", () => whenShown(callback), { once: true });
    return;
  }
  if (document.visibilityState === "hidden") {
    const onVisible = () => {
      if (document.visibilityState === "hidden") return;
      document.removeEventListener("visibilitychange", onVisible);
      callback();
    };
    document.addEventListener("visibilitychange", onVisible);
    return;
  }
  callback();
}

/**
 * Runs `callback` after the page has loaded, the visitor can see it, and the
 * browser has a moment to spare, so the widget never competes with the
 * website's own start. Browsers without idle callbacks, such as Safari, run it
 * right after the load.
 */
export function afterPageLoad(callback: () => void): void {
  const idle = () => whenShown(() => {
    const requestIdle = (window as Window & { requestIdleCallback?: (run: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof requestIdle === "function") requestIdle(callback, { timeout: 1_500 });
    else window.setTimeout(callback, 0);
  });
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
}

type Claims = Record<string, { element: Element | null }>;

// Shared by every copy of the loader on the page, as when a site adds the snippet twice.
const CLAIMS_GLOBAL = "__lobbyStackWidgets";

/**
 * Claims a widget for this copy of the loader. A second snippet for the same
 * widget, as a site builder or tag manager may add, gets false and leaves the
 * first one alone, unless the page has since removed the first one's element.
 * `mounted` records that element once it's on the page.
 */
export function claimWidget(id: string): { claimed: boolean; mounted: (element: Element) => void } {
  const globals = window as unknown as Record<string, Claims | undefined>;
  const claims = (globals[CLAIMS_GLOBAL] ??= {});
  const existing = claims[id];
  if (existing && (existing.element === null || existing.element.isConnected)) return { claimed: false, mounted: () => undefined };
  const claim = { element: null as Element | null };
  claims[id] = claim;
  return { claimed: true, mounted: (element) => { claim.element = element; } };
}
