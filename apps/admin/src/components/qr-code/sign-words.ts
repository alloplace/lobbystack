import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import type { EntryLinkView } from "./qr-links";

// What the sign card says about the chosen code: the words its sign starts
// with, and a note when the code opens something other than what it names.
// An external link's sign invites a scan without promising a chat, since the
// web address it opens is another website's, and nobody here answers there.

type Translate = (key: string, options: Record<string, string>) => string;

/** A sign's default words: its headline, its call to scan and its sign-off. */
export type SignWords = { message: string; scanLine: string; credit: "answeredBy" | "codeBy" };

/**
 * The words a code's sign starts with, in the sign's language (`t`): for an
 * external link, plain ones; otherwise the receptionist the link names, and
 * its street when it has one (`personal`, `atStreet`), and a chat when the
 * page has one.
 */
export function signWords(input: { link: EntryLinkView | null; personal: ReceptionistOption | null; atStreet: ReceptionistOption | null; chat: boolean; t: Translate }): SignWords {
  const { link, personal, atStreet, chat, t } = input;
  if (link?.externalUrl) return { message: t("qrCode.sign.defaultMessageLink", {}), scanLine: t("qrCode.sign.scanLink", {}), credit: "codeBy" };
  const message = atStreet?.street
    ? t("qrCode.sign.defaultMessageAt", { name: atStreet.name, street: atStreet.street })
    : personal ? t("qrCode.sign.defaultMessageFor", { name: personal.name }) : t("qrCode.sign.defaultMessage", {});
  const scanLine = chat ? (personal ? t("qrCode.sign.scanChatWith", { name: personal.name }) : t("qrCode.sign.scanChat", {})) : t("qrCode.sign.scanPage", {});
  return { message, scanLine, credit: "answeredBy" };
}

/**
 * Why the chosen link opens something other than what it names, in the
 * dashboard's language: it's paused, or its receptionist is paused or was
 * archived. An external link names no receptionist, so only its pause counts.
 */
export function linkNoteFor(input: { link: EntryLinkView | null; named: ReceptionistOption | undefined; defaultReceptionist: ReceptionistOption | undefined; t: Translate }): string | null {
  const { link, named, defaultReceptionist, t } = input;
  if (!link) return null;
  if (link.status === "paused") return t("qrCode.signCard.linkPaused", {});
  if (link.externalUrl || !defaultReceptionist) return null;
  if (!named) return t("receptionists:entry.archived", { default: defaultReceptionist.name });
  if (named.status === "paused" && !named.isDefault) return t("receptionists:entry.paused", { name: named.name, default: defaultReceptionist.name });
  return null;
}
