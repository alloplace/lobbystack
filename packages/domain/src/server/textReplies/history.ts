import { TEXT_REPLY_HISTORY, withoutTextPackageLinks } from "@lobbystack/shared";

import { isSmsKeyword } from "../sms";

// What the receptionist reads of a text conversation
// (docs/roadmap/sms-ai-replies-design.md, "Give it the conversation").

/** A message of the conversation as the job loads it, oldest first. */
export type TextConversationRow = {
  id: string;
  direction: "inbound" | "outbound";
  channel: string;
  body: string;
  aiGenerated: boolean;
  sentByUserId: string | null;
  createdAt: Date;
};

/** One turn the receptionist reads: the customer's text, or a reply from the team or the receptionist. */
export type TextHistoryMessage = { role: "user" | "assistant"; content: string };

/**
 * The texts the receptionist reads, oldest first: the last 20 of the past 30
 * days, the customer's as `user`, the team's and the receptionist's replies
 * as `assistant`. Left out: notes on the dashboard, keyword texts such as
 * STOP or HELP, and the automatic replies to them, which are outbound texts
 * neither the team nor the receptionist wrote. A reply's package links read
 * as a note that a link was texted there, so the receptionist never copies
 * one (docs/features/info-packages.md#give-a-package-by-text).
 */
export function textReplyHistory(rows: ReadonlyArray<TextConversationRow>, now: Date): TextHistoryMessage[] {
  const since = now.getTime() - TEXT_REPLY_HISTORY.days * 86_400_000;
  return rows
    .filter((row) => row.channel === "sms" && row.createdAt.getTime() >= since && row.body.trim() !== "")
    .filter((row) => row.direction === "inbound" ? !isSmsKeyword(row.body) : row.aiGenerated || row.sentByUserId !== null)
    .slice(-TEXT_REPLY_HISTORY.messages)
    .map((row) => row.direction === "inbound" ? { role: "user" as const, content: row.body } : { role: "assistant" as const, content: withoutTextPackageLinks(row.body) });
}

/** How long since the receptionist last answered before its next reply starts a conversation again, and says it's an AI. */
const FIRST_REPLY_AFTER_MS = 24 * 60 * 60_000;

/**
 * Whether the next reply is the first of a conversation, which says it's
 * the business's AI assistant (decision 7): the receptionist hasn't answered
 * in 24 hours, or the team has written since it last did.
 */
export function isFirstTextReply(rows: ReadonlyArray<TextConversationRow>, now: Date): boolean {
  const replies = rows.filter((row) => row.channel === "sms" && row.direction === "outbound");
  const lastAi = replies.filter((row) => row.aiGenerated).at(-1);
  if (!lastAi || now.getTime() - lastAi.createdAt.getTime() >= FIRST_REPLY_AFTER_MS) return true;
  return replies.some((row) => row.sentByUserId !== null && row.createdAt.getTime() > lastAi.createdAt.getTime());
}

/**
 * The texts the next reply answers, newest first: the customer's since the
 * receptionist or the team last texted them, without keywords. A keyword's
 * automatic reply answers nothing they asked, so it ends nothing.
 */
export function unansweredTexts(rows: ReadonlyArray<TextConversationRow>): string[] {
  const bodies: string[] = [];
  for (const row of [...rows].reverse()) {
    if (row.direction === "outbound") {
      if (row.aiGenerated || row.sentByUserId !== null) break;
    } else if (!isSmsKeyword(row.body)) {
      bodies.push(row.body);
    }
  }
  return bodies;
}
