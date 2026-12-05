// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initWidget } from "./index";

const ADMIN = "https://admin.example.test";

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ""; delete (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance; delete (window as unknown as Record<string, unknown>).__lobbyStackWidgets; });
// The corner's button loads when the browser has a moment to spare; here that moment is now,
// unless a test says otherwise.
beforeEach(() => { vi.stubGlobal("requestIdleCallback", (run: () => void) => { run(); return 1; }); });

function mountTalk(attributes: Record<string, string> = {}, src = `${ADMIN}/embed.js?key=fixture-key`): HTMLIFrameElement {
  const script = document.createElement("script");
  script.src = src;
  for (const [name, value] of Object.entries({ "data-widget-key": "fixture-key", "data-mode": "talk", ...attributes })) script.setAttribute(name, value);
  vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
  expect(initWidget()).toBe(true);
  return document.querySelector("iframe.lobby-talk-frame")!;
}

/** Fakes the clock, but not the browser's idle callbacks, which run at once here (beforeEach). */
function useFakeClock(): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
}

function fromFrame(frame: HTMLIFrameElement, data: Record<string, unknown>, origin = ADMIN): void {
  window.dispatchEvent(new MessageEvent("message", { origin, source: frame.contentWindow, data }));
}

async function flush(): Promise<void> {
  for (let index = 0; index < 50; index += 1) await Promise.resolve();
}

function holder(): HTMLElement {
  return document.querySelector(".lobby-talk-holder")!;
}

it("puts only the Talk button's frame in the page's corner, without the chat's bubble", () => {
  const frame = mountTalk();
  expect(document.querySelector(".lobby-widget-bubble")).toBeNull();
  expect(document.querySelector(".lobby-widget-frame-holder")).toBeNull();
  expect(frame.parentElement).toBe(holder());
  expect(holder().getAttribute("data-position")).toBe("bottom-right");
  // jsdom's page has loaded, so the frame loads at once, in the button's color.
  expect(frame.getAttribute("src")).toBe(`${ADMIN}/embed/fixture-key?mode=talk&layout=float&color=%230f766e&position=bottom-right`);
  expect(frame.getAttribute("title")).toBe("Talk to us");
  expect(frame.getAttribute("allow")).toBe("microphone; autoplay");
  expect(frame.getAttribute("sandbox")?.split(" ")).toEqual(expect.arrayContaining(["allow-scripts", "allow-same-origin", "allow-popups"]));
  // Hidden until the frame says how big its button is.
  expect(holder().classList.contains("lobby-talk-shown")).toBe(false);
});

it("takes the mode from the loader's address when the tag has no data-mode", () => {
  const script = document.createElement("script");
  script.src = `${ADMIN}/embed.js?key=fixture-key&mode=talk`;
  vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
  expect(initWidget()).toBe(true);
  expect(document.querySelector(".lobby-talk-holder")).not.toBeNull();
  expect(document.querySelector(".lobby-widget-bubble")).toBeNull();
});

it("waits for the page to load before it loads the button", () => {
  vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
  const frame = mountTalk();
  expect(frame.hasAttribute("src")).toBe(false);
  window.dispatchEvent(new Event("load"));
  expect(frame.getAttribute("src")).toContain("/embed/fixture-key?mode=talk");
});

it("uses the look and language saved in the dashboard", () => {
  (window as unknown as Record<string, unknown>).__lobbyStackWidgetAppearance = { "fixture-key": { color: "#112233", position: "bottom-left", locale: "fr" } };
  const frame = mountTalk({ "data-color": "#ff0000" });
  expect(holder().getAttribute("data-position")).toBe("bottom-left");
  expect(frame.getAttribute("src")).toBe(`${ADMIN}/embed/fixture-key?mode=talk&layout=float&color=%23112233&position=bottom-left&locale=fr`);
});

it("sizes its corner to the button or the call the frame shows, and only on the frame's word", () => {
  const frame = mountTalk();
  fromFrame(frame, { type: "talk-layout", state: "button", width: 151.2, height: 52 });
  expect(holder().style.width).toBe("152px");
  expect(holder().style.height).toBe("52px");
  expect(holder().getAttribute("data-state")).toBe("button");
  expect(holder().classList.contains("lobby-talk-shown")).toBe(true);
  fromFrame(frame, { type: "talk-layout", state: "card", width: 360, height: 480 });
  expect(holder().getAttribute("data-state")).toBe("card");
  expect(holder().style.height).toBe("480px");
  // Another origin, another window, or a size that isn't one changes nothing.
  fromFrame(frame, { type: "talk-layout", state: "button", width: 10, height: 10 }, "https://evil.example");
  window.dispatchEvent(new MessageEvent("message", { origin: ADMIN, source: window, data: { type: "talk-layout", state: "button", width: 10, height: 10 } }));
  fromFrame(frame, { type: "talk-layout", state: "button", width: "wide", height: -4 });
  expect(holder().style.width).toBe("360px");
  expect(holder().style.height).toBe("480px");
});

it("tells the frame its visitor and the page's space once it's ready", () => {
  const frame = mountTalk();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fromFrame(frame, { type: "ready" });
  expect(post).toHaveBeenCalledWith({ type: "visitor", visitorId: expect.stringMatching(/^[0-9a-f-]{36}$/) }, ADMIN);
  expect(post).toHaveBeenCalledWith({ type: "talk-space", width: expect.any(Number), height: expect.any(Number) }, ADMIN);
});

it("asks for a session only when the frame does, and gives the same one again while it lasts", async () => {
  useFakeClock();
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({ token: "talk-session", expiresAt: "2099-01-01T00:00:00Z", expiresIn: 3600 }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountTalk();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fromFrame(frame, { type: "ready" });
  await flush();
  // A visitor who never presses the button opens no session.
  expect(fetchMock).not.toHaveBeenCalled();
  fromFrame(frame, { type: "talk-session" });
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(url).toBe(`${ADMIN}/api/widget/session`);
  expect(JSON.parse(String((init as RequestInit).body))).toEqual({ widgetKey: "fixture-key", visitorId: expect.any(String) });
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "talk-session", parentOrigin: window.location.origin }), ADMIN);
  // The next call starts with the same session.
  post.mockClear();
  fromFrame(frame, { type: "talk-session" });
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "session", token: "talk-session" }), ADMIN);
  // Within five minutes of its end, a call gets a new one.
  vi.advanceTimersByTime(56 * 60_000);
  fromFrame(frame, { type: "talk-session" });
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("gets a new session once the frame says the server turned its session down", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({ token: "talk-session", expiresIn: 3600 }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountTalk();
  fromFrame(frame, { type: "talk-session" });
  await flush();
  fromFrame(frame, { type: "session-expired" });
  fromFrame(frame, { type: "talk-session" });
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("tells the frame why there is no session, after two quick retries of a failure that may pass", async () => {
  useFakeClock();
  const fetchMock = vi.fn().mockImplementation(async () => new Response("Bad gateway", { status: 502 }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountTalk();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fromFrame(frame, { type: "talk-session" });
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1_000);
  await vi.advanceTimersByTimeAsync(2_000);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(post).toHaveBeenCalledWith({ type: "session-error", code: "widget_session_failed" }, ADMIN);
  // A website the key doesn't list is told at once, with the server's reason.
  fetchMock.mockImplementation(async () => Response.json({ code: "widget_origin_denied" }, { status: 403 }));
  fromFrame(frame, { type: "talk-session" });
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(post).toHaveBeenCalledWith({ type: "session-error", code: "widget_origin_denied" }, ADMIN);
});

it("sends the receptionist token the business's own page signed", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({ token: "talk-session", expiresIn: 3600 }));
  vi.stubGlobal("fetch", fetchMock);
  const frame = mountTalk({ "data-receptionist-token": "signed-token" });
  fromFrame(frame, { type: "talk-session" });
  await flush();
  expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toMatchObject({ receptionistToken: "signed-token" });
});

it("asks before the page unloads only while the frame has a call on", () => {
  const frame = mountTalk();
  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(unload()).toBe(false);
  fromFrame(frame, { type: "leave-warning", enabled: true });
  expect(unload()).toBe(true);
  fromFrame(frame, { type: "leave-warning", enabled: false });
  expect(unload()).toBe(false);
});

it("passes the site's own buttons to the frame, holding one asked for before the frame is ready", () => {
  const frame = mountTalk();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  window.LobbyStack!.open();
  expect(post).not.toHaveBeenCalledWith({ type: "talk-open" }, ADMIN);
  fromFrame(frame, { type: "ready" });
  expect(post).toHaveBeenCalledWith({ type: "talk-open" }, ADMIN);
  window.LobbyStack!.close();
  expect(post).toHaveBeenCalledWith({ type: "talk-close" }, ADMIN);
  window.LobbyStack!.toggle();
  expect(post).toHaveBeenCalledWith({ type: "talk-toggle" }, ADMIN);
});

function talkContainer(): HTMLElement {
  const container = document.createElement("div");
  container.id = "profile-talk";
  container.textContent = "Talk to us";
  document.body.append(container);
  return container;
}

it("shows the button in the page's own element once it comes near the screen, as tall as the frame says", () => {
  let notify!: (entries: Array<{ isIntersecting: boolean }>) => void;
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
      notify = callback;
    }
    observe = vi.fn();
    disconnect = disconnect;
  });
  const container = talkContainer();
  mountTalk({ "data-inline-target": "#profile-talk" });
  expect(document.querySelector(".lobby-talk-holder")).toBeNull();
  expect(container.textContent).toBe("Talk to us");
  notify([{ isIntersecting: false }]);
  expect(container.querySelector("iframe")).toBeNull();
  notify([{ isIntersecting: true }]);
  expect(disconnect).toHaveBeenCalled();
  const frame = container.querySelector("iframe")!;
  expect(frame.getAttribute("src")).toBe(`${ADMIN}/embed/fixture-key?mode=talk&layout=inline&color=%230f766e&position=bottom-right`);
  const wrapper = frame.parentElement as HTMLElement;
  expect(wrapper.classList.contains("lobby-talk-inline")).toBe(true);
  // The page's placeholder covers the frame, which stays see-through, until the frame shows its button.
  expect(container.textContent).toBe("Talk to us");
  expect(wrapper.classList.contains("lobby-talk-covered")).toBe(true);
  fromFrame(frame, { type: "talk-layout", state: "button", width: 160, height: 52 });
  expect(wrapper.style.height).toBe("52px");
  expect(container.textContent).toBe("");
  expect(container.querySelector(".lobby-talk-cover")).toBeNull();
  expect(wrapper.classList.contains("lobby-talk-covered")).toBe(false);
  fromFrame(frame, { type: "talk-layout", state: "card", width: 0, height: 440 });
  expect(wrapper.style.height).toBe("440px");
  // The page's element has no corner to send a size to.
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fromFrame(frame, { type: "ready" });
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "talk-space" }), ADMIN);
});

it("starts the button in the page's element at once when the site's own button asks for a call", () => {
  vi.stubGlobal("IntersectionObserver", class {
    observe = vi.fn();
    disconnect = vi.fn();
  });
  const container = talkContainer();
  mountTalk({ "data-inline-target": "#profile-talk" });
  expect(container.querySelector("iframe")).toBeNull();
  window.LobbyStack!.open();
  const frame = container.querySelector("iframe")!;
  expect(frame.getAttribute("src")).toContain("layout=inline");
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fromFrame(frame, { type: "ready" });
  expect(post).toHaveBeenCalledWith({ type: "talk-open" }, ADMIN);
});

it("shows the call's card in the page's element when the page asks for it, under the page's placeholder until its settings are in", () => {
  let notify!: (entries: Array<{ isIntersecting: boolean }>) => void;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
      notify = callback;
    }
    observe = vi.fn();
    disconnect = vi.fn();
  });
  const container = talkContainer();
  mountTalk({ "data-inline-target": "#profile-talk", "data-layout": "card" });
  notify([{ isIntersecting: true }]);
  const frame = container.querySelector("iframe")!;
  expect(frame.getAttribute("src")).toBe(`${ADMIN}/embed/fixture-key?mode=talk&layout=card&color=%230f766e&position=bottom-right`);
  const wrapper = frame.parentElement as HTMLElement;
  fromFrame(frame, { type: "talk-layout", state: "loading", width: 0, height: 470 });
  expect(wrapper.style.height).toBe("470px");
  expect(container.textContent).toBe("Talk to us");
  fromFrame(frame, { type: "talk-layout", state: "card", width: 0, height: 478 });
  expect(wrapper.style.height).toBe("478px");
  expect(container.textContent).toBe("");
});

it("takes the card from the loader's address when the tag has no data-layout", () => {
  vi.stubGlobal("IntersectionObserver", class {
    observe = vi.fn();
    disconnect = vi.fn();
  });
  const container = talkContainer();
  mountTalk({ "data-inline-target": "#profile-talk" }, `${ADMIN}/embed.js?key=fixture-key&mode=talk&layout=card`);
  window.LobbyStack!.open();
  expect(container.querySelector("iframe")!.getAttribute("src")).toContain("layout=card");
});

it("takes the page's corner when the page has no element for the button", () => {
  mountTalk({ "data-inline-target": "#missing" });
  expect(holder()).not.toBeNull();
});

it("loads the corner's button only once the phone has a moment to spare after the page's load", () => {
  let idle: (() => void) | undefined;
  const requestIdle = vi.fn((run: () => void) => {
    idle = run;
    return 1;
  });
  vi.stubGlobal("requestIdleCallback", requestIdle);
  const frame = mountTalk();
  expect(frame.hasAttribute("src")).toBe(false);
  // Within a second and a half, even on a phone that stays busy.
  expect(requestIdle).toHaveBeenCalledWith(expect.any(Function), { timeout: 1_500 });
  idle!();
  expect(frame.getAttribute("src")).toContain("/embed/fixture-key?mode=talk");
});

it("loads the button right after the page's load in browsers without idle callbacks, such as Safari", () => {
  vi.stubGlobal("requestIdleCallback", undefined);
  useFakeClock();
  const frame = mountTalk();
  expect(frame.hasAttribute("src")).toBe(false);
  vi.advanceTimersByTime(0);
  expect(frame.getAttribute("src")).toContain("/embed/fixture-key?mode=talk");
});

it("waits for a background tab to come into view before it loads the button", () => {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const frame = mountTalk();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(frame.hasAttribute("src")).toBe(false);
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(frame.getAttribute("src")).toContain("/embed/fixture-key?mode=talk");
});

it("waits while the browser prepares the page before the visitor goes to it", () => {
  let prerendering = true;
  Object.defineProperty(document, "prerendering", { configurable: true, get: () => prerendering });
  try {
    const frame = mountTalk();
    expect(frame.hasAttribute("src")).toBe(false);
    prerendering = false;
    document.dispatchEvent(new Event("prerenderingchange"));
    expect(frame.getAttribute("src")).toContain("/embed/fixture-key?mode=talk");
  } finally {
    delete (document as unknown as Record<string, unknown>).prerendering;
  }
});

it("waits for a background tab to come into view before the page's element loads the button", () => {
  let notify!: (entries: Array<{ isIntersecting: boolean }>) => void;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
      notify = callback;
    }
    observe = vi.fn();
    disconnect = vi.fn();
  });
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const container = talkContainer();
  mountTalk({ "data-inline-target": "#profile-talk" });
  notify([{ isIntersecting: true }]);
  expect(container.querySelector("iframe")).toBeNull();
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(container.querySelector("iframe")!.getAttribute("src")).toContain("layout=inline");
});

it("gives up a session request that hangs, and tries it twice more before the frame hears why", async () => {
  useFakeClock();
  const fetchMock = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
  }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(Math, "random").mockReturnValue(0);
  const frame = mountTalk();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fromFrame(frame, { type: "talk-session" });
  await vi.advanceTimersByTimeAsync(14_999);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1 + 500);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(15_000 + 1_000);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "session-error" }), ADMIN);
  await vi.advanceTimersByTimeAsync(15_000);
  await flush();
  expect(post).toHaveBeenCalledWith({ type: "session-error", code: "widget_session_failed" }, ADMIN);
});

it("puts one Talk button on the page when a site adds its snippet twice, beside a chat with the same key", () => {
  mountTalk();
  mountTalk();
  expect(document.querySelectorAll(".lobby-talk-holder")).toHaveLength(1);
  // A single-page website may swap its whole body on a new page, then run the snippet again.
  document.body.innerHTML = "";
  mountTalk();
  expect(document.querySelectorAll(".lobby-talk-holder")).toHaveLength(1);
  expect(document.querySelectorAll("#lobby-talk-styles")).toHaveLength(1);
  const chat = document.createElement("script");
  chat.src = `${ADMIN}/embed.js?key=fixture-key`;
  chat.setAttribute("data-widget-key", "fixture-key");
  vi.spyOn(document, "currentScript", "get").mockReturnValue(chat);
  expect(initWidget()).toBe(true);
  expect(document.querySelectorAll(".lobby-widget-bubble")).toHaveLength(1);
  expect(document.querySelectorAll(".lobby-talk-holder")).toHaveLength(1);
});

it("hides the corner's button while its frame shows an error page, too small there to read", () => {
  const frame = mountTalk();
  fromFrame(frame, { type: "talk-layout", state: "button", width: 160, height: 52 });
  expect(holder().classList.contains("lobby-talk-shown")).toBe(true);
  fromFrame(frame, { type: "widget-error" });
  expect(holder().classList.contains("lobby-talk-shown")).toBe(false);
  // The frame tried again and shows its button.
  fromFrame(frame, { type: "talk-layout", state: "button", width: 160, height: 52 });
  expect(holder().classList.contains("lobby-talk-shown")).toBe(true);
});
