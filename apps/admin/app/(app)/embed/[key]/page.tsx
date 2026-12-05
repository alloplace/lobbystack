import { WidgetChatClient } from "@/components/widget/widget-chat-client";
import { WidgetTalkClient } from "@/components/widget/widget-talk-client";
import { widgetChallengeSiteKey } from "@/lib/widget-challenge";

// The root layout negotiates the request locale; widget keys are runtime data.
export const dynamic = "force-dynamic";

const COLOR_PATTERN = /^#[0-9a-fA-F]{3,8}$/;
const TALK_POSITIONS = ["bottom-left", "bottom-center", "bottom-right"] as const;

type EmbedSearchParams = { color?: string | string[]; mode?: string | string[]; layout?: string | string[]; position?: string | string[] };

export default async function WidgetEmbedPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<EmbedSearchParams> }) {
  const { key } = await params;
  if (!key) return null;
  // The loader passes the bubble's color, so the chat is drawn in it before its settings load.
  const { color, mode, layout, position } = await searchParams;
  const initialColor = typeof color === "string" && COLOR_PATTERN.test(color) ? color : undefined;
  // The Talk button's snippet loads only a button that starts a call, in a corner of the page or in the
  // page's own element, where it may show the call's card from the start instead.
  if (mode === "talk") {
    const corner = TALK_POSITIONS.find((entry) => entry === position) ?? "bottom-right";
    return <WidgetTalkClient initialColor={initialColor} layout={layout === "inline" || layout === "card" ? layout : "float"} position={corner} />;
  }
  // The site key comes from the server as the page renders, so the chat runs the check exactly when the chat route wants it.
  return <WidgetChatClient widgetKey={decodeURIComponent(key)} initialColor={initialColor} challengeSiteKey={widgetChallengeSiteKey()} />;
}
