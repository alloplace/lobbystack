import { and, eq, sql } from "drizzle-orm";
import { contacts, conversations, messages, type DatabaseTransaction } from "@lobbystack/db";
import { EXPIRED_TEXT_BODY, TEXT_STATUSES, textMediaList, type ApiText, type TextSender, type TextStatus } from "@lobbystack/shared";

// Texts in the v1 API (docs/features/api-cli-integrations.md#read-texts): the
// SMS messages of a business's conversations, each way. GET /texts/{text_id}
// (texts.ts) reads one, and the text.received and text.sent webhook events
// carry one (webhooks.ts), so both read it here.

const textColumns = {
  id: messages.id,
  conversationId: messages.conversationId,
  contactId: conversations.contactId,
  contactPhone: contacts.phone,
  receptionistId: conversations.receptionistId,
  direction: messages.direction,
  aiGenerated: messages.aiGenerated,
  sentByUserId: messages.sentByUserId,
  body: messages.body,
  media: messages.media,
  status: messages.status,
  expired: sql<boolean>`coalesce(${messages.contentExpiresAt} <= current_timestamp, false)`,
  createdAt: messages.createdAt,
};

type TextRow = { id: string; conversationId: string; contactId: string | null; contactPhone: string | null; receptionistId: string; direction: string; aiGenerated: boolean; sentByUserId: string | null; body: string; media: unknown; status: string; expired: boolean; createdAt: Date };

/**
 * Who wrote a text: the customer, for one they sent; the receptionist, for a
 * reply it wrote; someone on the team, for one they sent from Messages; and
 * nobody, for a fixed reply such as STOP's confirmation, as the reply job's
 * history reads them (textReplies/history.ts).
 */
export function textSender(row: { direction: string; aiGenerated: boolean; sentByUserId: string | null }): TextSender {
  if (row.direction === "inbound") return "customer";
  if (row.aiGenerated) return "receptionist";
  return row.sentByUserId ? "team" : "automatic";
}

const statuses: ReadonlySet<string> = new Set(TEXT_STATUSES);

function serializeText(row: TextRow): ApiText {
  return {
    id: row.id,
    conversation_id: row.conversationId,
    contact_id: row.contactId,
    contact_phone: row.contactPhone,
    receptionist_id: row.receptionistId,
    direction: row.direction === "inbound" ? "inbound" : "outbound",
    sent_by: textSender(row),
    body: row.expired ? EXPIRED_TEXT_BODY : row.body,
    // The files' types only: where Twilio keeps them stays out of the API (docs/features/sms.md#see-the-pictures-people-text).
    media: row.expired ? [] : textMediaList(row.media).map((file) => ({ content_type: file.contentType })),
    // An outbound text not yet handed to the sending job reads as queued.
    status: statuses.has(row.status) ? row.status as TextStatus : row.direction === "inbound" ? "received" : "queued",
    created_at: row.createdAt.toISOString(),
  };
}

/** One text of the business, either way, or null for an unknown id or a message that isn't a text, such as a website chat's. */
export async function loadTextResource(tx: DatabaseTransaction, businessId: string, textId: string): Promise<ApiText | null> {
  const [row] = await tx.select(textColumns).from(messages)
    .innerJoin(conversations, and(eq(conversations.id, messages.conversationId), eq(conversations.businessId, messages.businessId)))
    .leftJoin(contacts, and(eq(contacts.id, conversations.contactId), eq(contacts.businessId, conversations.businessId)))
    .where(and(eq(messages.businessId, businessId), eq(messages.id, textId), eq(messages.channel, "sms")))
    .limit(1);
  return row ? serializeText(row) : null;
}
