import { isTextRepliesEnabled } from "@lobbystack/shared";

import { jsonError } from "@/lib/api-helpers";

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * Whether the deployment answers texts: AI_TEXT_REPLIES_ENABLED is on
 * (docs/roadmap/sms-ai-replies.md). AI settings shows Answer texts and the
 * SMS instructions, and Notifications the failed-reply alert, only then.
 */
export function textRepliesEnabled(env: Environment = process.env): boolean {
  return isTextRepliesEnabled(env);
}

/**
 * Throws a 404 answer for an Answer texts route while AI_TEXT_REPLIES_ENABLED
 * is off, as if the route weren't there (docs/roadmap/sms-ai-replies.md), so a
 * deployment shows nothing of it until its operator turns it on.
 */
export function requireTextRepliesEnabled(env: Environment = process.env): void {
  if (!textRepliesEnabled(env)) throw jsonError("Not found.", 404, "not_found");
}
