import { isReadableTextPicture, TEXT_PICTURES_READ, TEXT_REPLY_HISTORY, textMediaList, textMediaMarks, withoutTextPackageLinks } from "@lobbystack/shared";

import { isSmsKeyword } from "../sms";
import type { TextMediaFile } from "../textMedia";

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
  /** The pictures and files a customer's text came with (messages.media), and the text's SID at Twilio, which serves them. */
  media?: unknown;
  providerMessageId?: string | null;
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
 * one (docs/features/info-packages.md#give-a-package-by-text). A customer's
 * text ends with a mark for each picture or file it came with, "[picture]"
 * or "[file]", and one of only a picture is there as its marks
 * (docs/features/sms.md#let-the-receptionist-read-pictures).
 */
export function textReplyHistory(rows: ReadonlyArray<TextConversationRow>, now: Date): TextHistoryMessage[] {
  const since = now.getTime() - TEXT_REPLY_HISTORY.days * 86_400_000;
  return rows
    .filter((row) => row.channel === "sms" && row.createdAt.getTime() >= since && textContent(row) !== "")
    .filter((row) => row.direction === "inbound" ? !isSmsKeyword(row.body) : row.aiGenerated || row.sentByUserId !== null)
    .slice(-TEXT_REPLY_HISTORY.messages)
    .map((row) => row.direction === "inbound" ? { role: "user" as const, content: textContent(row) } : { role: "assistant" as const, content: withoutTextPackageLinks(row.body) });
}

/**
 * The conversation as the reply to a text reads it: the rows up to the text,
 * with each reply saved after it that answered an older text right after the
 * text it answered. Such a reply went out though the newer text had come in,
 * because the receptionist's tools had acted (saveTextReply): read there, it
 * tells the receptionist what it did, and leaves only the newer texts
 * unanswered.
 */
export function withEarlierReplies(upToText: ReadonlyArray<TextConversationRow>, replies: ReadonlyArray<{ row: TextConversationRow; textId: string }>): TextConversationRow[] {
  const after = new Map<string, TextConversationRow[]>();
  for (const reply of replies) after.set(reply.textId, [...(after.get(reply.textId) ?? []), reply.row]);
  return upToText.flatMap((row) => [row, ...(after.get(row.id) ?? [])]);
}

/** A customer's text as the receptionist reads it: its words, then a mark for each of its files. */
function textContent(row: TextConversationRow): string {
  const marks = row.direction === "inbound" ? textMediaMarks(textMediaList(row.media)) : "";
  return [row.body.trim() ? row.body : "", marks].filter(Boolean).join(" ");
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
  return unansweredRows(rows).map((row) => row.body);
}

/** The customer's texts since the receptionist or the team last texted them, newest first, without keywords. */
function unansweredRows(rows: ReadonlyArray<TextConversationRow>): TextConversationRow[] {
  const texts: TextConversationRow[] = [];
  for (const row of [...rows].reverse()) {
    if (row.direction === "outbound") {
      if (row.aiGenerated || row.sentByUserId !== null) break;
    } else if (!isSmsKeyword(row.body)) {
      texts.push(row);
    }
  }
  return texts;
}

/**
 * The pictures the next reply looks at, where the receptionist reads them
 * (docs/features/sms.md#let-the-receptionist-read-pictures): those of the
 * customer's texts since the receptionist or the team last texted them,
 * keywords aside, of the kinds it looks at (isReadableTextPicture), the newest
 * TEXT_PICTURES_READ, oldest first. A text whose SID at Twilio isn't kept
 * gives none, as Twilio can't be asked for them.
 */
export function unansweredPictures(rows: ReadonlyArray<TextConversationRow>): TextMediaFile[] {
  return unansweredRows(rows).reverse().flatMap((row) => {
    const messageSid = row.providerMessageId;
    if (!messageSid) return [];
    return textMediaList(row.media).filter((file) => isReadableTextPicture(file.contentType)).map((file) => ({ messageSid, mediaSid: file.sid, contentType: file.contentType }));
  }).slice(-TEXT_PICTURES_READ);
}

/**
 * How many pictures and files the customer's texts since the last reply came
 * with, keywords aside: those the receptionist doesn't look at, past
 * unansweredPictures, are ones it says it can't open.
 */
export function unansweredFileCount(rows: ReadonlyArray<TextConversationRow>): number {
  return unansweredRows(rows).reduce((count, row) => count + textMediaList(row.media).length, 0);
}
