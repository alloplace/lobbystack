// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { iconColorOn, initWidget, loaderLabels } from "./index";

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ""; delete (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance; delete (window as unknown as Record<string, unknown>).__lobbyStackWidgets; });

function mountWidget(baseUrl: string | null = "https://admin.example.test"): HTMLIFrameElement {
  vi.useFakeTimers();
  const script = document.createElement("script");
  script.setAttribute("data-widget-key", "fixture-key");
  if (baseUrl) script.setAttribute("data-base-url", baseUrl);
  else script.src = "https://admin.example.test/embed.js";
  vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
  expect(initWidget()).toBe(true);
  return document.querySelector("iframe")!;
}

async function flush(): Promise<void> {
  // Flush the session request and its json/state continuations. A couple of
  // microtasks is not enough under CI load, which let the first "ready" race
  // the request and post only the visitor message.
  for (let index = 0; index < 50; index += 1) await Promise.resolve();
}

async function start(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  // The session is only issued on first open: no request at script load.
  expect(fetchMock).not.toHaveBeenCalled();
  // Only the chat iframe is deferred: no src until the visitor opens.
  expect(frame.hasAttribute("src")).toBe(false);
  window.LobbyStack!.open();
  expect(frame.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%230f766e");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  await flush();
  return { frame, post, fetchMock };
}

it("does not issue a session request before the visitor opens the chat", () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ token: "fixture-session" }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(frame.hasAttribute("src")).toBe(false);
  window.LobbyStack!.open();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("issues exactly one session request across successful repeated opens", async () => {
  const { frame, fetchMock } = await start(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  window.LobbyStack!.close();
  window.LobbyStack!.open();
  window.LobbyStack!.close();
  window.LobbyStack!.open();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(frame.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%230f766e");
});

it("resends the completed session when the hydrated iframe announces readiness", async () => {
  const { frame, post } = await start(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  frame.dispatchEvent(new Event("load"));
  post.mockClear();
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "fixture-session" }), "https://admin.example.test");
  post.mockClear();
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: window, data: { type: "ready" } }));
  expect(post).not.toHaveBeenCalled();
});

it("delivers session errors to the iframe instead of leaving it disabled without feedback", async () => {
  const { frame, post } = await start(Response.json({ code: "widget_origin_denied" }, { status: 403 }));
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  expect(post).toHaveBeenCalledWith({ type: "session-error", code: "widget_origin_denied" }, "https://admin.example.test");
});

it("delivers the session to a lazily opened iframe that reports ready before the session resolves", async () => {
  let resolveFetch!: (response: Response) => void;
  const fetchMock = vi.fn().mockReturnValue(new Promise<Response>((resolve) => { resolveFetch = resolve; }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  expect(fetchMock).not.toHaveBeenCalled();
  window.LobbyStack!.open();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "session" }), "https://admin.example.test");
  resolveFetch(Response.json({ token: "late-session", expiresAt: "2099-01-01T00:00:00Z" }));
  await flush();
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "late-session", visitorId: expect.any(String) }), "https://admin.example.test");
});

it("retries the session request on a later open after a failure", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ code: "widget_session_failed" }, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ token: "retry-session", expiresAt: "2099-01-01T00:00:00Z" }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  expect(fetchMock).not.toHaveBeenCalled();
  window.LobbyStack!.open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  window.LobbyStack!.close();
  window.LobbyStack!.open();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "retry-session" }), "https://admin.example.test");
});

it("renews the session before it expires, trying again through a short outage such as a deploy", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  const session = (token: string) => Response.json({ token, expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
  fetchMock
    .mockImplementationOnce(async () => session("first-session"))
    .mockImplementationOnce(async () => new Response("Application failed to respond", { status: 502 }))
    .mockImplementationOnce(async () => { throw new TypeError("Failed to fetch"); })
    .mockImplementationOnce(async () => session("renewed-session"));
  window.LobbyStack!.open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  await flush();
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "first-session" }), "https://admin.example.test");

  // Five minutes before the hour is up it renews, while a deploy answers 502 and then the network drops.
  await vi.advanceTimersByTimeAsync(55 * 60_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(4_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(4);
  // The chat kept its session meanwhile and never showed an error.
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "session-error" }), expect.anything());
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "renewed-session" }), "https://admin.example.test");
});

it("tells the chat when a renewal is refused for good, without trying again", async () => {
  const fetchMock = vi.fn()
    .mockImplementationOnce(async () => Response.json({ token: "first-session", expiresAt: new Date(Date.now() + 3_600_000).toISOString() }))
    .mockImplementationOnce(async () => Response.json({ code: "widget_key_invalid" }, { status: 403 }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  window.LobbyStack!.open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  await flush();
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  await vi.advanceTimersByTimeAsync(55 * 60_000);
  await flush();
  expect(post).toHaveBeenCalledWith({ type: "session-error", code: "widget_key_invalid" }, "https://admin.example.test");
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("asks before the page unloads only while the chat has a voice call or its captions", async () => {
  const { frame } = await start(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const leaveWarning = (enabled: boolean, source: MessageEventSource | null = frame.contentWindow) => {
    window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source, data: { type: "leave-warning", enabled } }));
  };
  expect(unload()).toBe(false);
  leaveWarning(true, window);
  expect(unload()).toBe(false);
  leaveWarning(true);
  expect(unload()).toBe(true);
  leaveWarning(false);
  expect(unload()).toBe(false);
});

it("keeps the panel at one height when the chat reports its content height", async () => {
  const { frame } = await start(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  const holder = frame.parentElement as HTMLElement;
  const height = holder.style.height;
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "resize", height: 200 } }));
  expect(holder.style.height).toBe(height);
  expect(holder.style.height).not.toBe("200px");
});

it("labels the loader in the host page language", () => {
  expect(loaderLabels("es-MX").open).toBe("Abrir el chat");
  expect(loaderLabels("sr-Latn-RS").title).toBe("Pišite nam");
  expect(loaderLabels("fr").close).toBe("Fermer la discussion");
  expect(loaderLabels("de").title).toBe("Chat with us");
});

it("keeps the sandbox and supports external links without exposing unsupported APIs", async () => {
  const { frame } = await start(Response.json({ token: "fixture-session" }));
  expect(frame.getAttribute("sandbox")?.split(" ")).toEqual(expect.arrayContaining(["allow-scripts", "allow-same-origin", "allow-popups", "allow-popups-to-escape-sandbox"]));
  expect(frame.getAttribute("sandbox")).not.toContain("allow-top-navigation");
  expect(Object.keys(window.LobbyStack!)).toEqual(["open", "close", "toggle"]);
  window.LobbyStack!.close();
  expect((frame.parentElement as HTMLElement).inert).toBe(true);
});

it("loads the chat from the loader's own origin when the snippet has no data-base-url", async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ token: "fixture-session" }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget(null);
  window.LobbyStack!.open();
  expect(frame.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%230f766e");
  expect(fetchMock).toHaveBeenCalledWith("https://admin.example.test/api/widget/session", expect.anything());
});

it("sends a UUID visitor id on http pages without crypto.randomUUID and replaces a stored non-UUID id", async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ token: "fixture-session" }));
  vi.stubGlobal("fetch", fetchMock);
  const realCrypto = globalThis.crypto;
  // http pages expose getRandomValues but not randomUUID.
  vi.stubGlobal("crypto", { getRandomValues: realCrypto.getRandomValues.bind(realCrypto) });
  window.localStorage.setItem("lobbystack.visitorId.fixture-key", "v-1760000000000-abc");
  mountWidget();
  window.LobbyStack!.open();
  const { visitorId } = JSON.parse(fetchMock.mock.calls[0]![1].body as string) as { visitorId: string };
  expect(visitorId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(window.localStorage.getItem("lobbystack.visitorId.fixture-key")).toBe(visitorId);
});

function mountTag(attributes: Record<string, string>, src = "https://admin.example.test/embed.js?key=fixture-key"): void {
  const script = document.createElement("script");
  script.src = src;
  for (const [name, value] of Object.entries(attributes)) script.setAttribute(name, value);
  vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
  expect(initWidget()).toBe(true);
}

function bubble(): HTMLButtonElement {
  return document.querySelector(".lobby-widget-bubble")!;
}

it("draws the bubble with the look saved in the dashboard over the script tag's attributes", () => {
  (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance = { "fixture-key": { color: "#112233", position: "bottom-left" } };
  mountTag({ "data-widget-key": "fixture-key", "data-color": "#ff0000", "data-position": "bottom-right" });
  expect(bubble().style.backgroundColor).toBe("rgb(17, 34, 51)");
  expect(bubble().getAttribute("data-position")).toBe("bottom-left");
  expect(document.querySelector(".lobby-widget-frame-holder")!.getAttribute("data-position")).toBe("bottom-left");
});

it("keeps the script tag's look for fields the dashboard did not save, and ignores invalid saved values", () => {
  (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance = { "fixture-key": { color: "red;background:url(x)", position: "top" } };
  mountTag({ "data-widget-key": "fixture-key", "data-color": "#ff0000", "data-position": "bottom-center" });
  expect(bubble().style.backgroundColor).toBe("rgb(255, 0, 0)");
  expect(bubble().getAttribute("data-position")).toBe("bottom-center");
});

it("ignores a look saved for another key", () => {
  (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance = { "other-key": { color: "#112233", position: "bottom-left" } };
  mountTag({ "data-widget-key": "fixture-key" });
  expect(bubble().style.backgroundColor).toBe("rgb(15, 118, 110)");
  expect(bubble().getAttribute("data-position")).toBe("bottom-right");
});

it("takes the widget key from the loader URL when the tag has no data-widget-key", () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ token: "fixture-session" })));
  mountTag({});
  window.LobbyStack!.open();
  expect(document.querySelector("iframe")!.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%230f766e");
});

it("tells the chat page the bubble's color, so it loads in that color", () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ token: "fixture-session" })));
  (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance = { "fixture-key": { color: "#ffd100" } };
  mountTag({ "data-widget-key": "fixture-key", "data-color": "#ff0000" });
  window.LobbyStack!.open();
  expect(document.querySelector("iframe")!.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%23ffd100");
});

it("opens the chat in the business's language that the dashboard sent with the loader", () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ token: "fixture-session" })));
  (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance = { "fixture-key": { color: "#ffd100", locale: "fr" } };
  mountTag({ "data-widget-key": "fixture-key" });
  window.LobbyStack!.open();
  expect(document.querySelector("iframe")!.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%23ffd100&locale=fr");
});

it("leaves out a saved language the chat doesn't offer", () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ token: "fixture-session" })));
  (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance = { "fixture-key": { locale: "de" } };
  mountTag({ "data-widget-key": "fixture-key" });
  window.LobbyStack!.open();
  expect(document.querySelector("iframe")!.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%230f766e");
});

it("stacks the panel above the site's own fixed elements, with the bubble above the panel", () => {
  mountTag({ "data-widget-key": "fixture-key" });
  const root = document.querySelector<HTMLElement>(".lobby-widget-root")!;
  // A fixed element is a stacking context. Without a z-index of its own, the
  // root kept the panel under any fixed element with one, such as a cookie bar.
  expect(Number(getComputedStyle(root).zIndex)).toBeGreaterThanOrEqual(2147483000);
  expect(getComputedStyle(root).zIndex).toBe(getComputedStyle(bubble()).zIndex);
  expect(root.compareDocumentPosition(bubble()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("waits for the page's body when the snippet runs in the head without defer", () => {
  const body = document.body;
  body.remove();
  try {
    expect(document.body).toBeNull();
    mountTag({ "data-widget-key": "fixture-key" });
    expect(document.querySelector(".lobby-widget-bubble")).toBeNull();
    document.documentElement.append(body);
    document.dispatchEvent(new Event("DOMContentLoaded"));
    expect(body.querySelector(".lobby-widget-bubble")).not.toBeNull();
    expect(body.querySelector(".lobby-widget-root iframe")).not.toBeNull();
  } finally {
    if (!document.body) document.documentElement.append(body);
  }
});

it("draws the bubble's icon dark on a light color and white on a dark one", () => {
  expect(iconColorOn("#ffd100")).toBe("#18181b");
  expect(iconColorOn("#FD0")).toBe("#18181b");
  expect(iconColorOn("#0f766e")).toBe("#ffffff");
  expect(iconColorOn("#000000ff")).toBe("#ffffff");
  expect(iconColorOn("red")).toBe("#ffffff");
  (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance = { "fixture-key": { color: "#ffd100" } };
  mountTag({ "data-widget-key": "fixture-key" });
  // The icons draw in the bubble's own color, set so that a website's styles can't change it.
  expect(bubble().style.getPropertyValue("color")).toBe("rgb(24, 24, 27)");
  expect(bubble().style.getPropertyPriority("color")).toBe("important");
  expect(bubble().style.getPropertyPriority("background-color")).toBe("important");
  for (const icon of Array.from(bubble().querySelectorAll("svg"))) expect(icon.getAttribute("stroke")).toBe("currentColor");
});

function inlineContainer(): HTMLElement {
  const container = document.createElement("div");
  container.id = "profile-chat";
  container.textContent = "The chat opens here.";
  document.body.append(container);
  return container;
}

it("shows the chat in the page's own element, without a bubble", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  vi.stubGlobal("fetch", fetchMock);
  const container = inlineContainer();
  mountTag({ "data-widget-key": "fixture-key", "data-inline-target": "#profile-chat" });
  // jsdom has no IntersectionObserver, so the chat starts at once.
  expect(document.querySelector(".lobby-widget-bubble")).toBeNull();
  expect(container.textContent).toBe("");
  const frame = container.querySelector("iframe")!;
  expect(frame.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%230f766e");
  expect(frame.getAttribute("allow")).toBe("microphone");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  // The chat can't close itself out of the page, and opening it again asks for no new session.
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "close" } }));
  window.LobbyStack!.close();
  window.LobbyStack!.open();
  await flush();
  expect(container.querySelector("iframe")).toBe(frame);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("starts the chat in the page's element only once it comes near the screen", () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  vi.stubGlobal("fetch", fetchMock);
  let notify!: (entries: Array<{ isIntersecting: boolean }>) => void;
  const observeSpy = vi.fn();
  const disconnectSpy = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
      notify = callback;
    }
    observe = observeSpy;
    disconnect = disconnectSpy;
  });
  const container = inlineContainer();
  mountTag({ "data-widget-key": "fixture-key", "data-inline-target": "#profile-chat" });
  expect(observeSpy).toHaveBeenCalledWith(container);
  expect(container.textContent).toBe("The chat opens here.");
  notify([{ isIntersecting: false }]);
  expect(fetchMock).not.toHaveBeenCalled();
  notify([{ isIntersecting: true }]);
  expect(disconnectSpy).toHaveBeenCalled();
  expect(container.querySelector("iframe")!.getAttribute("src")).toBe("https://admin.example.test/embed/fixture-key?color=%230f766e");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("waits for the chat's element when the snippet runs before the page is read", () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ token: "fixture-session" })));
  vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  mountTag({ "data-widget-key": "fixture-key", "data-inline-target": "#profile-chat" });
  expect(document.querySelector(".lobby-widget-bubble")).toBeNull();
  const container = inlineContainer();
  document.dispatchEvent(new Event("DOMContentLoaded"));
  expect(container.querySelector("iframe")).not.toBeNull();
  expect(document.querySelector(".lobby-widget-bubble")).toBeNull();
});

it("gives the chat a bubble when the page has no element for it", () => {
  mountTag({ "data-widget-key": "fixture-key", "data-inline-target": "#missing" });
  expect(bubble()).not.toBeNull();
  document.body.innerHTML = "";
  mountTag({ "data-widget-key": "fixture-key", "data-inline-target": "[not a selector" });
  expect(bubble()).not.toBeNull();
});

it("sends the receptionist token the business's own page signed, and nothing on other websites", async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers();
  const script = document.createElement("script");
  script.setAttribute("data-widget-key", "fixture-key");
  script.setAttribute("data-base-url", "https://admin.example.test");
  script.setAttribute("data-receptionist-token", " signed.page.token ");
  vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
  expect(initWidget()).toBe(true);
  window.LobbyStack!.open();
  await flush();
  const [, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
  expect(JSON.parse(String(init.body))).toEqual({ widgetKey: "fixture-key", visitorId: expect.any(String), receptionistToken: "signed.page.token" });
});

it("leaves the receptionist to the key when the snippet carries no token", async () => {
  const { fetchMock } = await start(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  const [, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
  expect(JSON.parse(String(init.body))).not.toHaveProperty("receptionistToken");
});

it("tries a first session again shortly when the server fails for a moment, before the chat shows an error", async () => {
  const fetchMock = vi.fn()
    .mockImplementationOnce(async () => new Response("Application failed to respond", { status: 502 }))
    .mockImplementationOnce(async () => Response.json({ code: "widget_rate_limited" }, { status: 429 }))
    .mockImplementationOnce(async () => Response.json({ token: "late-session", expiresIn: 3600, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  window.LobbyStack!.open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  await flush();
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  // About a second, then about two: never more than the full wait.
  await vi.advanceTimersByTimeAsync(1_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "session-error" }), expect.anything());
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "late-session" }), "https://admin.example.test");
});

it("waits at least half of each retry's time, so browsers that failed together don't all come back together", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  const fetchMock = vi.fn()
    .mockImplementationOnce(async () => new Response("Bad gateway", { status: 502 }))
    .mockImplementationOnce(async () => Response.json({ token: "late-session", expiresAt: "2099-01-01T00:00:00Z" }));
  vi.stubGlobal("fetch", fetchMock);
  mountWidget();
  window.LobbyStack!.open();
  await flush();
  await vi.advanceTimersByTimeAsync(499);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("tells the chat after three quick retries fail, and tries again with each new open", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => new Response("Service unavailable", { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  window.LobbyStack!.open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  await flush();
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  for (const wait of [1_000, 2_000, 4_000]) {
    await vi.advanceTimersByTimeAsync(wait);
    await flush();
  }
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(post).toHaveBeenCalledWith({ type: "session-error", code: "widget_session_failed" }, "https://admin.example.test");
  await vi.advanceTimersByTimeAsync(60_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(4);
  window.LobbyStack!.close();
  window.LobbyStack!.open();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(5);
});

it("times the renewal by the seconds the server gives, even when the visitor's clock is an hour slow", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({ token: "session", expiresIn: 3600, expiresAt: new Date(Date.now() + 2 * 3_600_000).toISOString() }));
  vi.stubGlobal("fetch", fetchMock);
  mountWidget();
  window.LobbyStack!.open();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  // By the visitor's clock the session lasts two hours, by the server's one: it renews five minutes before the server's hour.
  await vi.advanceTimersByTimeAsync(55 * 60_000 - 1_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("renews at once when the page wakes after sleeping through its renewal", async () => {
  const fetchMock = vi.fn()
    .mockImplementationOnce(async () => Response.json({ token: "first-session", expiresIn: 3600, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }))
    .mockImplementationOnce(async () => Response.json({ token: "awake-session", expiresIn: 3600, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }));
  vi.stubGlobal("fetch", fetchMock);
  // The widgets earlier tests made listen on the same document, so this one's listener is called directly.
  const listening = vi.spyOn(document, "addEventListener");
  const frame = mountWidget();
  const shown = listening.mock.calls.find(([type]) => type === "visibilitychange")![1] as () => void;
  window.LobbyStack!.open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  await flush();
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "ready" } }));
  // Shown again a minute later, the page has nothing to renew.
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.setSystemTime(Date.now() + 60_000);
  shown();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  // A laptop slept two hours: the clock moved on, but no timer ran.
  vi.setSystemTime(Date.now() + 2 * 3_600_000);
  shown();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "awake-session" }), "https://admin.example.test");
});

it("gets a new session when the chat says the server turned its session down, at most every half minute", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({ token: `session-${fetchMock.mock.calls.length}`, expiresIn: 3600, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountWidget();
  window.LobbyStack!.open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  await flush();
  const expired = () => window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data: { type: "session-expired" } }));
  frame.dispatchEvent(new Event("load"));
  expired();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "session-2" }), "https://admin.example.test");
  expired();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(30_000);
  expired();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  // Another page's frame can't ask.
  await vi.advanceTimersByTimeAsync(30_000);
  window.dispatchEvent(new MessageEvent("message", { origin: "https://elsewhere.example.test", source: window, data: { type: "session-expired" } }));
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

function fromChat(frame: HTMLIFrameElement, data: Record<string, unknown>): void {
  window.dispatchEvent(new MessageEvent("message", { origin: "https://admin.example.test", source: frame.contentWindow, data }));
}

it("leaves the first chat alone when a site adds the same snippet twice, and comes back after the page takes it away", () => {
  mountTag({ "data-widget-key": "fixture-key" });
  const first = window.LobbyStack;
  mountTag({ "data-widget-key": "fixture-key" });
  expect(document.querySelectorAll(".lobby-widget-bubble")).toHaveLength(1);
  expect(document.querySelectorAll(".lobby-widget-root")).toHaveLength(1);
  expect(window.LobbyStack).toBe(first);
  // A single-page website may swap its whole body on a new page, then run the snippet again.
  document.body.innerHTML = "";
  mountTag({ "data-widget-key": "fixture-key" });
  expect(document.querySelectorAll(".lobby-widget-bubble")).toHaveLength(1);
  expect(window.LobbyStack).not.toBe(first);
  expect(document.querySelectorAll("#lobby-widget-styles")).toHaveLength(1);
});

it("opens the connections the chat needs as soon as a finger or pointer reaches the bubble, once", () => {
  // An origin of its own: the loader opens each origin's connections once per page.
  mountTag({ "data-widget-key": "fixture-key", "data-base-url": "https://preconnect.example.test" });
  const preconnects = () => Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="preconnect"]')).filter((link) => new URL(link.href).origin === "https://preconnect.example.test");
  expect(preconnects()).toHaveLength(0);
  bubble().dispatchEvent(new Event("pointerdown"));
  // One connection for the chat's page and one for its requests, which browsers keep apart.
  expect(preconnects().map((link) => link.crossOrigin)).toEqual([null, "anonymous"]);
  bubble().dispatchEvent(new Event("pointerenter"));
  bubble().dispatchEvent(new Event("focus"));
  expect(preconnects()).toHaveLength(2);
});

it("gives up a session request that hangs, as on a phone that lost its signal, and tries again", async () => {
  const fetchMock = vi.fn()
    .mockImplementationOnce((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
    }))
    .mockImplementation(async () => Response.json({ token: "fixture-session", expiresIn: 3600 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(Math, "random").mockReturnValue(1);
  const frame = mountWidget();
  window.LobbyStack!.open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  frame.dispatchEvent(new Event("load"));
  await vi.advanceTimersByTimeAsync(14_999);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "session-error" }), "https://admin.example.test");
  // Fifteen seconds without an answer: the request is given up, and tried again about a second later.
  await vi.advanceTimersByTimeAsync(1);
  await vi.advanceTimersByTimeAsync(1_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "fixture-session" }), "https://admin.example.test");
});

it("tells a chat in a panel over the page to show its own close button, and closes when the chat asks", async () => {
  const { frame, post } = await start(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  const holder = frame.parentElement as HTMLElement;
  fromChat(frame, { type: "ready" });
  expect(post).toHaveBeenCalledWith({ type: "panel", closable: true }, "https://admin.example.test");
  // On a phone the open chat covers the screen, and its own button closes it, in place of the bubble.
  expect(bubble().classList.contains("lobby-widget-covered")).toBe(true);
  frame.focus();
  fromChat(frame, { type: "close" });
  expect(holder.classList.contains("lobby-widget-open")).toBe(false);
  expect(holder.inert).toBe(true);
  expect(bubble().getAttribute("aria-expanded")).toBe("false");
  expect(bubble().classList.contains("lobby-widget-covered")).toBe(false);
  // The chat's close button had the focus, which goes back to the bubble.
  expect(document.activeElement).toBe(bubble());
  expect(post).toHaveBeenCalledWith({ type: "close" }, "https://admin.example.test");
  // A close the chat sends while it's already closed changes nothing.
  post.mockClear();
  fromChat(frame, { type: "close" });
  expect(post).not.toHaveBeenCalled();
});

it("keeps the bubble until the chat has loaded, and brings it back when the chat shows its error page", async () => {
  const { frame } = await start(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" }));
  // Until the chat says it's ready, its close button may never show: the bubble closes the panel.
  expect(bubble().classList.contains("lobby-widget-covered")).toBe(false);
  fromChat(frame, { type: "ready" });
  expect(bubble().classList.contains("lobby-widget-covered")).toBe(true);
  fromChat(frame, { type: "widget-error" });
  expect(bubble().classList.contains("lobby-widget-covered")).toBe(false);
  expect(bubble().getAttribute("aria-label")).toBe("Close chat");
});

it("gives a chat in the page's own element no close button", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ token: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" })));
  const container = inlineContainer();
  mountTag({ "data-widget-key": "fixture-key", "data-inline-target": "#profile-chat" });
  const frame = container.querySelector("iframe")!;
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fromChat(frame, { type: "ready" });
  expect(post).toHaveBeenCalledWith({ type: "visitor", visitorId: expect.any(String) }, "https://admin.example.test");
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "panel" }), "https://admin.example.test");
});

it("tries a failed session again when the phone gets its signal back or the page comes back from the browser's cache", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({ code: "widget_session_failed" }, { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(Math, "random").mockReturnValue(1);
  // The widgets earlier tests made listen on the same window, so this one's listeners are called directly.
  const listening = vi.spyOn(window, "addEventListener");
  mountWidget();
  const online = listening.mock.calls.find(([type]) => type === "online")![1] as () => void;
  const pageshow = listening.mock.calls.find(([type]) => type === "pageshow")![1] as () => void;
  // A page that never opened the chat asks for nothing.
  online();
  pageshow();
  await flush();
  expect(fetchMock).not.toHaveBeenCalled();
  window.LobbyStack!.open();
  await vi.advanceTimersByTimeAsync(10_000);
  await flush();
  // The first try and three quick retries.
  expect(fetchMock).toHaveBeenCalledTimes(4);
  online();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(5);
  await vi.advanceTimersByTimeAsync(10_000);
  await flush();
  const tries = fetchMock.mock.calls.length;
  pageshow();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(tries + 1);
});

it("never breaks the website: a widget that can't start leaves a note in the console", async () => {
  vi.resetModules();
  const failure = new Error("The page's script tag can't be read.");
  vi.spyOn(document, "currentScript", "get").mockImplementation(() => {
    throw failure;
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await expect(import("./index")).resolves.toHaveProperty("initWidget");
  expect(log).toHaveBeenCalledWith("[LobbyStack] The widget could not start.", failure);
});
