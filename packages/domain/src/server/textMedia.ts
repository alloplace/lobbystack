import { and, eq, isNotNull, lt, sql } from "drizzle-orm";

import { enqueueOutbox, messages, type DatabaseTransaction } from "@lobbystack/db";
import { textMediaList } from "@lobbystack/shared";

// The pictures and files texts come with (docs/features/sms.md#see-the-pictures-people-text).
// receiveInboundSms keeps each one's SID at Twilio and its type on the text
// (messages.media); Messages shows them through GET
// /api/messages/{messageId}/media/{index}, which finds one here and fetches it
// from Twilio; and once the text's content expires, the retention sweep asks
// Twilio to delete its copy (the sms.deleteMedia job) as it blanks the text.
// Deleting the business asks for every text's files at once
// (businessDeletion.ts), as the texts go with it.

/** One of a text's files, as Twilio serves it: the text's SID, the file's and its type. */
export type TextMediaFile = { messageSid: string; mediaSid: string; contentType: string };

/**
 * A customer's text's file at its place among the text's files, for the
 * business's team. Null for another business's message, a message that isn't
 * a text from a customer, a place it has no file at, and a text whose content
 * expired.
 */
export async function loadTextMediaInTransaction(tx: DatabaseTransaction, input: { businessId: string; messageId: string; index: number }): Promise<TextMediaFile | null> {
  const [row] = await tx.select({ messageSid: messages.providerMessageId, media: messages.media, expired: sql<boolean>`coalesce(${messages.contentExpiresAt} <= current_timestamp, false)` })
    .from(messages)
    .where(and(eq(messages.businessId, input.businessId), eq(messages.id, input.messageId), eq(messages.channel, "sms"), eq(messages.direction, "inbound")))
    .limit(1);
  if (!row?.messageSid || row.expired) return null;
  const file = textMediaList(row.media)[input.index];
  return file ? { messageSid: row.messageSid, mediaSid: file.sid, contentType: file.contentType } : null;
}

/**
 * Asks Twilio to delete its copy of the files of each text whose content
 * expired by now, before the retention sweep blanks the text and its list of
 * files: one sms.deleteMedia job a text. Returns how many it asked for.
 */
export async function queueExpiredTextMediaDeletionInTransaction(tx: DatabaseTransaction, input: { businessId: string; now: Date }): Promise<number> {
  const expired = await tx.select({ id: messages.id, messageSid: messages.providerMessageId, media: messages.media })
    .from(messages)
    .where(and(eq(messages.businessId, input.businessId), eq(messages.channel, "sms"), eq(messages.direction, "inbound"), isNotNull(messages.media), isNotNull(messages.providerMessageId), isNotNull(messages.contentExpiresAt), lt(messages.contentExpiresAt, input.now)));
  return await queueTextMediaDeletion(tx, input.businessId, expired);
}

/** The business's texts that came with pictures or files Twilio still keeps: every one, as deleting the business deletes them. */
export async function textsWithMediaInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<TextWithMedia[]> {
  return await tx.select({ id: messages.id, messageSid: messages.providerMessageId, media: messages.media })
    .from(messages)
    .where(and(eq(messages.businessId, input.businessId), eq(messages.channel, "sms"), eq(messages.direction, "inbound"), isNotNull(messages.media), isNotNull(messages.providerMessageId)));
}

type TextWithMedia = { id: string; messageSid: string | null; media: unknown };

/**
 * Queues one sms.deleteMedia job a text, with the SIDs it holds: the job is
 * the only place they stay once the text is blanked or deleted, and needs no
 * business. Returns how many it queued.
 */
export async function queueTextMediaDeletion(tx: DatabaseTransaction, businessId: string, texts: ReadonlyArray<TextWithMedia>): Promise<number> {
  let queued = 0;
  for (const row of texts) {
    const mediaSids = textMediaList(row.media).map((file) => file.sid);
    if (!row.messageSid || mediaSids.length === 0) continue;
    await enqueueOutbox(tx, { topic: "sms.deleteMedia", businessId, aggregateType: "message", aggregateId: row.id, dedupeKey: `message:${row.id}:deleteMedia`, payload: { messageSid: row.messageSid, mediaSids } });
    queued += 1;
  }
  return queued;
}
