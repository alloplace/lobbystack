// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

import type { VoiceCaptions } from "./widget-chat-call";
import { ChatThread, type WidgetMessage } from "./widget-chat-thread";

afterEach(cleanup);

const message = (id: string, role: "user" | "assistant", text: string): WidgetMessage => ({ id, role, parts: [{ type: "text", text }] });
const call = (live: boolean): VoiceCaptions => ({ live, turns: [{ speaker: "assistant", text: "You're on the call." }], links: [] });
const before = [message("m1", "user", "Hi there"), message("m2", "assistant", "Hello! How can I help?")];

function thread(messages: WidgetMessage[], captions: VoiceCaptions | null, key = "chat") {
  return <ChatThread key={key} messages={messages} streamingMessageId={null} captions={captions} replyPending={false} color="#2563eb" onColor="#ffffff" />;
}

const captions = () => screen.getByRole("region", { name: "chat.voiceTranscript" });
const follows = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

// docs/features/website-widget.md#type-into-a-call-from-the-chat
describe("ChatThread", () => {
  it("shows a call's captions after the messages from before it, and the messages after it below them", () => {
    const view = render(thread(before, null));
    view.rerender(thread(before, call(true)));
    view.rerender(thread([...before, message("m3", "user", "One more thing")], call(false)));
    expect(follows(screen.getByText("Hello! How can I help?"), captions())).toBe(true);
    expect(follows(captions(), screen.getByText("One more thing"))).toBe(true);
  });

  it("puts the next call's captions below the messages so far", () => {
    const after = [...before, message("m3", "user", "One more thing")];
    const view = render(thread(before, call(true)));
    view.rerender(thread(after, call(false)));
    view.rerender(thread(after, call(true)));
    expect(follows(screen.getByText("One more thing"), captions())).toBe(true);
  });

  // A reload of the history can hold fewer messages than the window had, as when the team has the chat and the replies the window kept were empty.
  it("keeps later messages below the captions when a reload holds fewer messages than the call had before it", () => {
    const withEmptyReply = [...before, message("m3", "user", "Anyone there?"), message("m4", "assistant", "")];
    const view = render(thread(withEmptyReply, call(true)));
    view.rerender(thread(withEmptyReply, call(false)));
    const reloaded = [message("r1", "user", "Hi there"), message("r2", "assistant", "Hello! How can I help?"), message("r3", "user", "Anyone there?")];
    view.rerender(thread(reloaded, call(false)));
    view.rerender(thread([...reloaded, message("m5", "user", "Hello?")], call(false)));
    expect(follows(screen.getByText("Anyone there?"), captions())).toBe(true);
    expect(follows(captions(), screen.getByText("Hello?"))).toBe(true);
  });

  it("shows a new chat, which the window gives a thread of its own, wholly below the last call's captions", () => {
    const view = render(thread(before, call(true)));
    view.rerender(thread(before, call(false)));
    view.rerender(thread([message("n1", "user", "Back again")], call(false), "new chat"));
    expect(follows(captions(), screen.getByText("Back again"))).toBe(true);
  });

  it("shows the reply it waits for last", () => {
    render(<ChatThread messages={[before[0]!]} streamingMessageId={null} captions={null} replyPending color="#2563eb" onColor="#ffffff" />);
    expect(follows(screen.getByText("Hi there"), screen.getByText("chat.pendingLabel"))).toBe(true);
  });
});
