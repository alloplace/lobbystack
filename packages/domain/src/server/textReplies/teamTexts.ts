import { and, desc, eq, gt, isNotNull, ne } from "drizzle-orm";

import { conversations, messages, type DatabaseTransaction } from "@lobbystack/db";

/**
 * The latest text someone on the team sent a conversation's contact since a
 * time, in any of the contact's conversations: in the text conversation, or
 * from a call's page in Messages, which texts the customer from the call's
 * own conversation while their reply comes to the text conversation. With
 * otherConversationsOnly, only those sent from another conversation.
 * Undefined when there's none, or the conversation has no contact.
 */
export async function teamTextToContactSince(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; since: Date; otherConversationsOnly?: boolean }): Promise<{ createdAt: Date; sentByUserId: string | null } | undefined> {
  const [conversation] = await tx.select({ contactId: conversations.contactId }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1);
  if (!conversation?.contactId) return undefined;
  const [text] = await tx.select({ createdAt: messages.createdAt, sentByUserId: messages.sentByUserId })
    .from(messages)
    .innerJoin(conversations, and(eq(conversations.id, messages.conversationId), eq(conversations.businessId, input.businessId)))
    .where(and(
      eq(messages.businessId, input.businessId),
      eq(conversations.contactId, conversation.contactId),
      eq(messages.channel, "sms"),
      eq(messages.direction, "outbound"),
      isNotNull(messages.sentByUserId),
      gt(messages.createdAt, input.since),
      ...(input.otherConversationsOnly ? [ne(messages.conversationId, input.conversationId)] : []),
    ))
    .orderBy(desc(messages.createdAt)).limit(1);
  return text;
}
