"use client";

import dynamic from "next/dynamic";

import type { TalkLayout, TalkPosition } from "./widget-talk-client";

// A page downloads every client component it imports, shown or not, unless a
// client component imports it on demand. So the frame fetches the code of
// the widget it shows and no other: the Talk button, which a website loads
// with each of its pages, never downloads the chat or its query client.
const WidgetChatFrame = dynamic(() => import("./widget-chat-frame").then((module) => module.WidgetChatFrame));
const WidgetTalkClient = dynamic(() => import("./widget-talk-client").then((module) => module.WidgetTalkClient));

export type WidgetFrameProps =
  | { mode: "talk"; initialColor?: string | undefined; layout: TalkLayout; position: TalkPosition }
  | { mode: "chat"; initialColor?: string | undefined; widgetKey: string; challengeSiteKey: string | null };

/** What `/embed/<key>` shows: the chat, or the Talk button with `mode=talk`. */
export function WidgetFrame(props: WidgetFrameProps) {
  if (props.mode === "talk") return <WidgetTalkClient initialColor={props.initialColor} layout={props.layout} position={props.position} />;
  return <WidgetChatFrame widgetKey={props.widgetKey} initialColor={props.initialColor} challengeSiteKey={props.challengeSiteKey} />;
}
