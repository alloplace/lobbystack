// The pictures and files texts come with (docs/features/sms.md#see-the-pictures-people-text).
// Twilio keeps each one and serves it only with the account's credentials, so
// a text keeps only its file's SID and type (messages.media), and the
// dashboard fetches the file for the business's own team.

/** A picture or file a text came with: its SID at Twilio and its type. */
export type TextMedia = { sid: string; contentType: string };

/** The kinds of picture Messages shows in a conversation. Any other file is offered as a download. */
export const TEXT_PICTURE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

/** Whether a text's file is a picture Messages shows, by its type. */
export function isTextPicture(contentType: string): boolean {
  return (TEXT_PICTURE_TYPES as readonly string[]).includes(contentType);
}

/** The largest file of a text the dashboard fetches: twice the 5 MB Twilio takes for a whole text. */
export const TEXT_MEDIA_MAX_BYTES = 10 * 1024 * 1024;

const MEDIA_SID = /^ME[0-9a-f]{32}$/;

/**
 * A text's files as messages.media holds them, in order: each entry with a
 * Twilio media SID and a type. Anything else, such as null once the text's
 * content expired, gives none.
 */
export function textMediaList(value: unknown): TextMedia[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const { sid, contentType } = (entry ?? {}) as { sid?: unknown; contentType?: unknown };
    return typeof sid === "string" && MEDIA_SID.test(sid) && typeof contentType === "string" && contentType ? [{ sid, contentType }] : [];
  });
}
