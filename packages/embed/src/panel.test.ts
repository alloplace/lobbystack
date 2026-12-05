// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PHONE_LAYOUT, phonePanel } from "./panel";

/** The part of the screen the visitor sees, as Android's Chrome and iOS's Safari report it. */
class Viewport extends EventTarget {
  offsetTop = 0;
  height = window.innerHeight;
  scale = 1;
}

let viewport: Viewport;
let frames: Array<() => void>;
let phone: { matches: boolean; turn: (matches: boolean) => void };

beforeEach(() => {
  viewport = new Viewport();
  vi.stubGlobal("visualViewport", viewport);
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  const listeners = new Set<() => void>();
  phone = {
    matches: true,
    turn(matches) {
      phone.matches = matches;
      for (const listener of listeners) listener();
    },
  };
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    get matches() {
      return media === PHONE_LAYOUT && phone.matches;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("style");
});

/** Runs what the panel asked to do before the next frame is drawn. */
function drawFrame(): void {
  const pending = frames.splice(0);
  for (const run of pending) run();
}

function openPanel(): HTMLElement {
  const holder = document.createElement("div");
  document.body.append(holder);
  phonePanel(holder).setOpen(true);
  drawFrame();
  return holder;
}

it("keeps the page behind the open chat from scrolling on a phone, and gives the page its own overflow back", () => {
  document.documentElement.style.overflow = "scroll";
  const holder = document.createElement("div");
  const panel = phonePanel(holder);
  panel.setOpen(true);
  expect(document.documentElement.style.overflow).toBe("hidden");
  panel.setOpen(true);
  panel.setOpen(false);
  expect(document.documentElement.style.overflow).toBe("scroll");
});

it("leaves a larger screen's page and panel as they are", () => {
  phone.matches = false;
  const holder = openPanel();
  expect(document.documentElement.style.overflow).toBe("");
  expect(holder.getAttribute("style")).toBeNull();
  expect(frames).toHaveLength(0);
});

it("keeps the open chat in the part of the screen above the keyboard", () => {
  const holder = openPanel();
  expect(holder.style.top).toBe("0px");
  expect(holder.style.height).toBe(`${window.innerHeight}px`);
  expect(holder.style.bottom).toBe("auto");
  expect(holder.style.paddingBottom).toBe("");
  // The keyboard opens: the visible part shrinks, and iOS scrolls it down the page.
  viewport.height = window.innerHeight - 300;
  viewport.offsetTop = 120;
  viewport.dispatchEvent(new Event("resize"));
  viewport.dispatchEvent(new Event("scroll"));
  // Both changes wait for one frame.
  expect(frames).toHaveLength(1);
  drawFrame();
  expect(holder.style.top).toBe("120px");
  expect(holder.style.height).toBe(`${window.innerHeight - 300}px`);
  // Above the keyboard there is no home indicator to keep clear of.
  expect(holder.style.paddingBottom).toBe("0px");
  // The keyboard closes.
  viewport.height = window.innerHeight;
  viewport.offsetTop = 0;
  viewport.dispatchEvent(new Event("resize"));
  drawFrame();
  expect(holder.style.height).toBe(`${window.innerHeight}px`);
  expect(holder.style.paddingBottom).toBe("");
});

it("takes back its fit and listeners when the chat closes", () => {
  const holder = document.createElement("div");
  const panel = phonePanel(holder);
  panel.setOpen(true);
  drawFrame();
  viewport.height = 400;
  viewport.dispatchEvent(new Event("resize"));
  panel.setOpen(false);
  // A fit asked for before the close leaves the panel as the close left it.
  drawFrame();
  expect(holder.getAttribute("style")).toBe("");
  viewport.dispatchEvent(new Event("resize"));
  expect(frames).toHaveLength(0);
});

it("keeps to the page's layout while the visitor has zoomed in", () => {
  viewport.scale = 2;
  viewport.height = 300;
  const holder = openPanel();
  expect(holder.style.top).toBe("");
  expect(holder.style.height).toBe("");
});

it("stops covering the page when the phone turns into a larger layout, and covers it again when it turns back", () => {
  const holder = openPanel();
  phone.turn(false);
  expect(document.documentElement.style.overflow).toBe("");
  expect(holder.style.height).toBe("");
  phone.turn(true);
  drawFrame();
  expect(document.documentElement.style.overflow).toBe("hidden");
  expect(holder.style.height).toBe(`${window.innerHeight}px`);
});

it("works in a browser without the visible part's size, as older ones are", () => {
  vi.stubGlobal("visualViewport", undefined);
  const holder = openPanel();
  expect(document.documentElement.style.overflow).toBe("hidden");
  expect(holder.style.height).toBe("");
});
