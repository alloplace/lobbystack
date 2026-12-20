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

/**
 * How a text's files read in the conversation the receptionist is given
 * (docs/features/sms.md#let-the-receptionist-read-pictures): a mark for each
 * after the text's words, "[picture]" or "[file]", so it knows a text came
 * with one, and an AI debug trace keeps the mark, never the picture.
 */
export function textMediaMarks(media: ReadonlyArray<TextMedia>): string {
  return media.map((file) => isTextPicture(file.contentType) ? "[picture]" : "[file]").join(" ");
}

/** The most pictures the receptionist looks at for one reply: the newest of the customer's texts since the last reply. */
export const TEXT_PICTURES_READ = 3;

/** The largest picture the receptionist looks at: the 5 MB Twilio takes for a whole text. */
export const TEXT_PICTURE_READ_MAX_BYTES = 5 * 1024 * 1024;

/**
 * The kinds of picture the receptionist looks at: those text models take. A
 * GIF, which texts often carry animated and models take only still, is left
 * to the team, as a file is.
 */
export const TEXT_PICTURE_READ_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Whether the receptionist looks at a text's file, by its type. */
export function isReadableTextPicture(contentType: string): boolean {
  return (TEXT_PICTURE_READ_TYPES as readonly string[]).includes(contentType);
}

const startsWith = (bytes: Uint8Array, offset: number, expected: ReadonlyArray<number>): boolean => bytes.length >= offset + expected.length && expected.every((value, index) => bytes[offset + index] === value);
const ascii = (text: string): number[] => [...text].map((character) => character.charCodeAt(0));

/**
 * Whether a picture's first bytes are those of the type Twilio gave it, so the
 * model is never sent something else under a picture's type, which would fail
 * the whole reply. Only the types the receptionist looks at pass.
 */
export function textPictureBytesMatch(contentType: string, bytes: Uint8Array): boolean {
  switch (contentType) {
    case "image/jpeg": return startsWith(bytes, 0, [0xff, 0xd8, 0xff]);
    case "image/png": return startsWith(bytes, 0, [0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/webp": return startsWith(bytes, 0, ascii("RIFF")) && startsWith(bytes, 8, ascii("WEBP"));
    default: return false;
  }
}
