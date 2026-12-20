// Answering texts with the receptionist (docs/roadmap/sms-ai-replies.md): the
// deployment's switch (isTextRepliesEnabled in product-capabilities.ts) and
// each business's Answer texts setting. Both start off, and with either off
// every text takes the path it always took: saved in Messages, keywords
// handled, the team alerted.

import { envFlag } from "./env";

/** A business's Answer texts setting: off, or always while it is on. */
export const textReplyModes = ["off", "always"] as const;
export type TextReplyMode = (typeof textReplyModes)[number];

export function isTextReplyMode(value: unknown): value is TextReplyMode {
  return typeof value === "string" && (textReplyModes as readonly string[]).includes(value);
}

/** What came of a text the reply job looked at, as text_reply_runs records it. */
export const textReplyOutcomes = ["answered", "quiet", "passed_to_team", "failed"] as const;
export type TextReplyOutcome = (typeof textReplyOutcomes)[number];

/** How long after a text the reply job looks at it, so a burst of texts gets one reply. */
export const TEXT_REPLY_DELAY_MS = 8_000;

/** A text the job reaches later than this gets the team's alert instead of a late answer: the worker was behind. */
export const TEXT_REPLY_MAX_AGE_MS = 10 * 60_000;

/**
 * How long the team can leave a text conversation it took over without a
 * word before the receptionist answers the customer's next text (decision 6).
 */
export const TEXT_TEAM_QUIET_MS = 12 * 60 * 60_000;

/** The most replies the receptionist sends (decision 14): per conversation in an hour and in a day, and per business in a day. */
export const TEXT_REPLY_CAPS = { conversationHour: 20, conversationDay: 50, businessDay: 300 } as const;

/** Replies to texts the whole deployment sends in a day, every business together, unless AI_TEXT_REPLIES_PER_DAY says otherwise. */
export const TEXT_REPLIES_PER_DAY_DEFAULT = 2_000;

/** AI_TEXT_REPLIES_PER_DAY, which the worker reads, as a whole number from 1 to 1,000,000; anything else means the default. */
export function textRepliesPerDay(env: Readonly<Record<string, string | undefined>> = process.env): number {
  const raw = env.AI_TEXT_REPLIES_PER_DAY?.trim();
  if (!raw || !/^\d+$/.test(raw)) return TEXT_REPLIES_PER_DAY_DEFAULT;
  const value = Number(raw);
  return value >= 1 && value <= 1_000_000 ? value : TEXT_REPLIES_PER_DAY_DEFAULT;
}

/**
 * Whether the receptionist reads the pictures customers text
 * (docs/features/sms.md#let-the-receptionist-read-pictures): the worker's
 * AI_TEXT_REPLIES_PICTURES, off unless an operator turns it on. A picture
 * costs the model more than words, and the deployment's text model has to
 * read pictures. Off, a text of only a picture goes to the team, and the
 * receptionist asks a customer to describe a picture in words.
 */
export function textRepliesReadPictures(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return envFlag(env, "AI_TEXT_REPLIES_PICTURES");
}

/** What the receptionist reads of a conversation: its latest messages, from this many days. */
export const TEXT_REPLY_HISTORY = { messages: 20, days: 30 } as const;

/** Why the receptionist didn't answer a text, as text_reply_runs.reason records it. */
export const textReplyQuietReasons = [
  "switched_off",
  "mode_off",
  /** Someone switched off the texts of the receptionist that answers the conversation (migration 0189). */
  "receptionist_off",
  "newer_text",
  "stale",
  "team_has_it",
  "business_number",
  "texter_number",
  "media_only",
  "cap_conversation_hour",
  "cap_conversation_day",
  "cap_business_day",
  /** The whole deployment sent AI_TEXT_REPLIES_PER_DAY replies in the last day (textRepliesPerDay). */
  "cap_deployment_day",
  "loop_repeated",
  "loop_fast",
  "no_model",
  /** The plan's or the packs' replies to texts are used up (migration 0187). */
  "allowance_used",
  "unreachable",
  "replied_since",
  "opted_out",
] as const;
export type TextReplyQuietReason = (typeof textReplyQuietReasons)[number];
