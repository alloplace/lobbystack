// Answering texts with the receptionist (docs/roadmap/sms-ai-replies.md): the
// deployment's switch (isTextRepliesEnabled in product-capabilities.ts) and
// each business's Answer texts setting. Both start off, and with either off
// every text takes the path it always took: saved in Messages, keywords
// handled, the team alerted.

/** A business's Answer texts setting: off, or always while it is on. */
export const textReplyModes = ["off", "always"] as const;
export type TextReplyMode = (typeof textReplyModes)[number];

export function isTextReplyMode(value: unknown): value is TextReplyMode {
  return typeof value === "string" && (textReplyModes as readonly string[]).includes(value);
}

/** What came of a text the reply job looked at, as text_reply_runs records it. */
export const textReplyOutcomes = ["answered", "quiet", "passed_to_team", "failed"] as const;
export type TextReplyOutcome = (typeof textReplyOutcomes)[number];
