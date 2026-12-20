import { NextResponse } from "next/server";

import { loadTextMediaInTransaction } from "@lobbystack/domain";
import { TwilioMediaTooLargeError } from "@lobbystack/providers";
import { isTextPicture, isUuid, TEXT_MEDIA_MAX_BYTES } from "@lobbystack/shared";
import { asApiResponse, jsonError, withOperatorTransaction } from "@/lib/api-helpers";
import { enforceFixedWindow, fixedWindowLimit } from "@/lib/fixed-window-limit";
import { getTwilioProvider, twilioConfigured } from "@/lib/twilio-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A file's place among a text's files: 0 to 9, as Twilio puts at most 10 on a text.
const PLACE = /^\d$/;

// Each request fetches the file from Twilio again (nothing is kept), so one
// person and one business can each make only so many an hour: generous for
// reading Messages, a stop for a script pulling files in a loop.
const FETCHES_PER_PERSON_AN_HOUR = 600;
const FETCHES_PER_BUSINESS_AN_HOUR = 3_000;
const HOUR = 60 * 60;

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
 * Twilio no longer has it, 413 past TEXT_MEDIA_MAX_BYTES, 429 past the hourly
 * limits, 503 where Twilio isn't set up and 502 when it fails. Nothing is
 * cached.
 */
export async function GET(request: Request, { params }: { params: Promise<{ messageId: string; index: string }> }) {
  try {
    const { messageId, index } = await params;
    if (!isUuid(messageId) || !PLACE.test(index)) return jsonError("File not found.", 404, "not_found");
    const place = Number(index);
    const found = await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({ businessId, userId: session.user.id, file: await loadTextMediaInTransaction(tx, { businessId, messageId, index: place }) }));
    const { file } = found;
    if (!file) return jsonError("File not found.", 404, "not_found");
    if (!twilioConfigured()) return jsonError("Texts' pictures can't be shown here: Twilio isn't set up.", 503, "twilio_unavailable");
    const limit = await enforceFixedWindow([
      fixedWindowLimit("text-media", "user-hour", found.userId, FETCHES_PER_PERSON_AN_HOUR, HOUR, "rate_limit_user_hour"),
      fixedWindowLimit("text-media", "business-hour", found.businessId, FETCHES_PER_BUSINESS_AN_HOUR, HOUR, "rate_limit_business_hour"),
    ]);
    if (!limit.allowed) {
      return limit.status === 429
        ? NextResponse.json({ error: "Too many files opened this hour. Try again later.", code: limit.reason }, { status: 429, headers: { "Retry-After": String(HOUR - (Math.floor(Date.now() / 1_000) % HOUR)), "cache-control": "no-store" } })
        : jsonError("Texts' pictures can't be shown for a moment. Try again shortly.", 503, "rate_limit_unavailable");
    }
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
        // A customer's picture: never kept by the browser or anything between (OWASP ASVS 8.2.1).
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cross-origin-resource-policy": "same-origin",
      },
    });
  } catch (error) {
    return asApiResponse(error);
  }
}
