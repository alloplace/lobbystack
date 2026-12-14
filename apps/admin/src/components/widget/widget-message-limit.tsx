"use client";

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { intlLocale } from "@lobbystack/shared/locales";
import { WIDGET_CHAT_MESSAGE_MAX_LENGTH } from "@lobbystack/shared/widget";

/**
 * As much of `text` as a message holds, without half of a character such as
 * an emoji at the cut. The chat's box takes no more than that as the visitor
 * types, and cuts a paste there. This also holds a value that a script set,
 * as some browser extensions do, to the limit.
 */
export function withinMessageLimit(text: string): string {
  if (text.length <= WIDGET_CHAT_MESSAGE_MAX_LENGTH) return text;
  const cut = text.slice(0, WIDGET_CHAT_MESSAGE_MAX_LENGTH);
  const last = cut.charCodeAt(cut.length - 1);
  // A high surrogate is the first half of a character that takes two, such as an emoji.
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** The most characters a message holds, as the widget's language writes numbers: 1,000 in English, 1 000 in French. */
export function messageLimitLabel(language: string | undefined): string {
  return new Intl.NumberFormat(intlLocale(language)).format(WIDGET_CHAT_MESSAGE_MAX_LENGTH);
}

/**
 * Whether the draft holds as many characters as a message can, and the line
 * that says so. The box takes no more, so the visitor gets there by typing up
 * to the limit or by pasting a longer text, which is cut. Nothing counts down
 * before that (the maintainer's choice). `describedBy` points the box at the
 * line while it shows.
 */
export function useMessageLimit(draft: string): { reached: boolean; note: string; id: string; describedBy: string | undefined } {
  const { t, i18n } = useTranslation("widget");
  const id = useId();
  const reached = draft.length >= WIDGET_CHAT_MESSAGE_MAX_LENGTH;
  return { reached, id, describedBy: reached ? id : undefined, note: reached ? t("chat.characterLimitReached", { max: messageLimitLabel(i18n.language) }) : "" };
}

type MessageLimit = ReturnType<typeof useMessageLimit>;

/**
 * The red line at the limit, in the visitor ID's place under the end of the
 * box. Screen readers hear it as the box's description and from
 * MessageLimitAnnouncement, so it is hidden from them here.
 */
export function MessageLimitNote({ limit }: { limit: MessageLimit }) {
  return <p id={limit.id} aria-hidden="true" className="ml-auto min-w-0 text-right text-xs font-medium text-red-600">{limit.note}</p>;
}

/** Always on the page, so that screen readers read the line out as the limit is reached. */
export function MessageLimitAnnouncement({ limit }: { limit: MessageLimit }) {
  return <p className="sr-only" aria-live="polite">{limit.note}</p>;
}
