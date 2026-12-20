import { NextResponse } from "next/server";

import { loadTextMediaInTransaction } from "@lobbystack/domain";
import { TwilioMediaTooLargeError } from "@lobbystack/providers";
import { isTextPicture, isUuid, TEXT_MEDIA_MAX_BYTES } from "@lobbystack/shared";
import { asApiResponse, jsonError, withOperatorTransaction } from "@/lib/api-helpers";
import { getTwilioProvider, twilioConfigured } from "@/lib/twilio-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A file's place among a text's files: 0 to 9, as Twilio puts at most 10 on a text.
const PLACE = /^\d$/;

// What a downloaded file is called, by its type, so it opens once saved.
const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/bmp": "bmp",
  "video/mp4": "mp4", "video/3gpp": "3gp", "video/quicktime": "mov", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/amr": "amr", "audio/ogg": "ogg",
  "text/vcard": "vcf", "text/x-vcard": "vcf", "text/calendar": "ics", "application/pdf": "pdf",
};

function fileName(kind: "picture" | "file", index: number, contentType: string): string {
  const extension = EXTENSIONS[contentType];
  return `${kind}-${index + 1}${extension ? `.${extension}` : ""}`;
}

/**
 * One picture or file a customer texted, for the signed-in team of the
 * business (docs/features/sms.md#see-the-pictures-people-text). Twilio serves
 * it only with the account's credentials, so this route fetches it by the
 * SIDs the text kept and passes it on: a picture of a kind every browser
 * draws (TEXT_PICTURE_TYPES) as itself, and any other file as a download of
 * no type the browser would open, with nothing it may run or load. 404 for a
 * file the business doesn't have or whose text's content expired, 410 when
 * Twilio no longer has it, 413 past TEXT_MEDIA_MAX_BYTES, 503 where Twilio
 * isn't set up and 502 when it fails.
 */
export async function GET(request: Request, { params }: { params: Promise<{ messageId: string; index: string }> }) {
  try {
    const { messageId, index } = await params;
    if (!isUuid(messageId) || !PLACE.test(index)) return jsonError("File not found.", 404, "not_found");
    const place = Number(index);
    const file = await withOperatorTransaction(request, async ({ businessId, tx }) => await loadTextMediaInTransaction(tx, { businessId, messageId, index: place }));
    if (!file) return jsonError("File not found.", 404, "not_found");
    if (!twilioConfigured()) return jsonError("Texts' pictures can't be shown here: Twilio isn't set up.", 503, "twilio_unavailable");
    let fetched: Awaited<ReturnType<ReturnType<typeof getTwilioProvider>["fetchMessageMedia"]>>;
    try {
      fetched = await getTwilioProvider().fetchMessageMedia({ messageSid: file.messageSid, mediaSid: file.mediaSid, maxBytes: TEXT_MEDIA_MAX_BYTES });
    } catch (error) {
      if (error instanceof TwilioMediaTooLargeError) return jsonError("This file is too large to show here.", 413, "media_too_large");
      throw Object.assign(new Error("Twilio didn't give a text's file.", { cause: error }), { status: 502 });
    }
    if (!fetched) return jsonError("Twilio no longer has this file.", 410, "media_gone");
    const picture = isTextPicture(file.contentType);
    return new NextResponse(new Blob([fetched.body as Uint8Array<ArrayBuffer>]), {
      status: 200,
      headers: {
        "content-type": picture ? file.contentType : "application/octet-stream",
        "content-disposition": `${picture ? "inline" : "attachment"}; filename="${fileName(picture ? "picture" : "file", place, file.contentType)}"`,
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cross-origin-resource-policy": "same-origin",
      },
    });
  } catch (error) {
    return asApiResponse(error);
  }
}
