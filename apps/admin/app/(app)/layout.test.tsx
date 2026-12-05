// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

// Importing either one fails, so a test below fails if the widget's code reaches it.
vi.mock("posthog-js", () => { throw new Error("The website widget loaded PostHog."); });
vi.mock("@/components/replacement-locale-provider", () => { throw new Error("The website widget loaded the saved language preference."); });

/** Makes importing a module fail, so a test fails if the widget's code reaches it. */
function refuse(specifier: string, what: string): void {
  vi.doMock(specifier, () => { throw new Error(`The website widget loaded ${what}.`); });
}

const refused = ["@lobbystack/shared", "zod", "@tanstack/react-query", "sonner"];

afterEach(() => {
  for (const specifier of refused) vi.doUnmock(specifier);
  vi.resetModules();
});

describe("the website widget's page", () => {
  // A page's download holds every client component its layout and page import.
  it("leaves PostHog and the saved language preference out of the widget's download", async () => {
    await expect(import("./layout")).resolves.toHaveProperty("default");
    await expect(import("./embed/[key]/page")).resolves.toHaveProperty("default");
    // The app's error pages are in every page's download.
    await expect(import("../error")).resolves.toHaveProperty("default");
    await expect(import("../global-error")).resolves.toHaveProperty("default");
  });

  it("would notice the providers every other page uses", async () => {
    await expect(import("@/app/providers")).rejects.toThrow();
  });

  // A visitor's phone downloads and runs every module the frame's client
  // components reach, and websites load the Talk button with each of their
  // pages. The shared package's index brings zod and every API schema; the
  // query client and the toasts serve the dashboard. (The layout and the page
  // run on the server, where they may use the index.)
  it("leaves the shared package's schemas, the query client and toasts out of the Talk button's frame", async () => {
    refuse("@lobbystack/shared", "the shared package's index and its schemas");
    refuse("zod", "zod");
    refuse("@tanstack/react-query", "the query client");
    refuse("sonner", "toasts");
    await expect(import("@/app/widget-providers")).resolves.toHaveProperty("WidgetProviders");
    await expect(import("@/components/widget/widget-frame")).resolves.toHaveProperty("WidgetFrame");
    await expect(import("../error")).resolves.toHaveProperty("default");
    await expect(import("../global-error")).resolves.toHaveProperty("default");
    await expect(import("@/components/widget/widget-talk-client")).resolves.toHaveProperty("WidgetTalkClient");
  });

  it("leaves the shared package's schemas out of the chat's frame", async () => {
    refuse("@lobbystack/shared", "the shared package's index and its schemas");
    await expect(import("@/components/widget/widget-chat-frame")).resolves.toHaveProperty("WidgetChatFrame");
  });

  it("would notice the shared package's index", async () => {
    refuse("@lobbystack/shared", "the shared package's index and its schemas");
    await expect(import("@lobbystack/shared")).rejects.toThrow();
  });
});
