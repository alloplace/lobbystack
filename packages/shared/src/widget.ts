// The website chat widget's positions, allowed origins and script tag, which
// the dashboard and the API share.

import type { InterfaceLocale } from "./locales";

export type WidgetPosition = "bottom-right" | "bottom-left" | "bottom-center";

export const widgetPositions = [
  "bottom-right",
  "bottom-left",
  "bottom-center",
] as const satisfies ReadonlyArray<WidgetPosition>;

/**
 * A website origin as widget keys keep it: scheme, host and port, with no
 * trailing slash. A bare host, as people type it, means its https origin;
 * without that it would never match a browser's Origin header.
 */
export function normalizeWidgetOrigin(value: string): string {
  const trimmed = value.trim();
  // A sandboxed page sends the opaque origin null, which is no host.
  if (trimmed === "null") return trimmed;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const origin = new URL(withScheme).origin;
    if (origin !== "null") return origin.replace(/\/$/, "");
  } catch {
    // Kept as typed below.
  }
  return trimmed.replace(/\/$/, "");
}

/**
 * The script tag that puts the chat widget on a website, served from the
 * dashboard's origin. The loader URL names the key, so the loader arrives with
 * the bubble's color and position as the dashboard last saved them.
 */
export function widgetEmbedSnippet(appOrigin: string, key: string): string {
  return `<script src="${appOrigin}/embed.js?key=${encodeURIComponent(key)}" data-widget-key="${key}" defer></script>`;
}

/**
 * The script tag for the Talk button alone: the same loader in its talk mode,
 * a button that starts a call with the receptionist in the browser, without
 * the chat. A page takes one of the two snippets, not both.
 */
export function widgetTalkSnippet(appOrigin: string, key: string): string {
  return `<script src="${appOrigin}/embed.js?key=${encodeURIComponent(key)}&mode=talk" data-widget-key="${key}" data-mode="talk" defer></script>`;
}

/**
 * What the loader takes from the dashboard: the bubble look the key's config
 * sets, and the language the chat opens in.
 */
export type WidgetAppearance = { color?: string; position?: WidgetPosition; locale?: InterfaceLocale };

/** The global the keyed loader fills before its own code runs, one entry per widget key. */
export const WIDGET_APPEARANCE_GLOBAL = "__lobbyStackWidgetAppearance";

/**
 * The most characters a visitor's chat message holds: the chat's box takes no
 * more, and /api/widget/chat refuses a longer one. Both count as a JavaScript
 * string's length does, so an emoji can count as two. A thousand is about 150
 * to 200 words, room for a question and its details. Chatbots take about as
 * much (Amazon Lex 1,024 characters), and messaging apps between people more
 * (Messenger 2,000, WhatsApp 4,096).
 */
export const WIDGET_CHAT_MESSAGE_MAX_LENGTH = 1_000;

/**
 * Text a caller typed in the chat's box during a call they started from the
 * chat, as the call's receptionist is told it: runs of spaces and line breaks
 * become one space, and the ends are trimmed. Undefined when nothing is left,
 * or more than the box takes. The admin's /api/voice/live/session/text and the
 * worker that holds the call both read it this way.
 */
export function typedCallText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  return text && text.length <= WIDGET_CHAT_MESSAGE_MAX_LENGTH ? text : undefined;
}

/** The most characters each box of the chat's contact form takes, as /api/widget/lead checks them. */
export const WIDGET_LEAD_MAX_LENGTHS = { name: 160, email: 320, phone: 32 } as const;
