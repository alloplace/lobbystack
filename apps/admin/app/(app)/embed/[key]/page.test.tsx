// @vitest-environment jsdom
import { lazy, Suspense, type ComponentType } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Which widget's code a frame imports, counted afresh for each test.
const imported: string[] = [];

beforeEach(() => {
  imported.length = 0;
  vi.resetModules();
  vi.doMock("@/components/widget/widget-chat-client", () => {
    imported.push("chat");
    return { WidgetChatClient: ({ widgetKey, initialColor }: { widgetKey: string; initialColor?: string }) => <p>chat {widgetKey} {initialColor}</p> };
  });
  vi.doMock("@/components/widget/widget-talk-client", () => {
    imported.push("talk");
    return { WidgetTalkClient: ({ layout, position }: { layout: string; position: string }) => <p>talk {layout} {position}</p> };
  });
  // As the browser runs it: a component's code is fetched once the frame renders it.
  vi.doMock("next/dynamic", () => ({ default: (load: () => Promise<ComponentType>) => lazy(async () => ({ default: await load() })) }));
});

afterEach(cleanup);

async function frame(searchParams: Record<string, string>) {
  const { default: WidgetEmbedPage } = await import("./page");
  const page = await WidgetEmbedPage({ params: Promise.resolve({ key: "pk_live_1" }), searchParams: Promise.resolve(searchParams) });
  render(<Suspense fallback={null}>{page}</Suspense>);
}

// A page's download holds every client component it imports, shown or not.
describe("the website widget's frame", () => {
  it("imports neither widget's code with the page", async () => {
    await import("./page");
    expect(imported).toEqual([]);
  });

  // A website loads the Talk button's frame with each of its pages.
  it("loads only the Talk button's code for the Talk button", async () => {
    await frame({ mode: "talk", layout: "card", position: "bottom-left" });
    expect(await screen.findByText("talk card bottom-left")).toBeTruthy();
    expect(imported).toEqual(["talk"]);
  });

  it("loads only the chat's code for the chat", async () => {
    await frame({ color: "#0f766e" });
    expect(await screen.findByText("chat pk_live_1 #0f766e")).toBeTruthy();
    expect(imported).toEqual(["chat"]);
  });
});
