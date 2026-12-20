import { and, eq, sql } from "drizzle-orm";

import { contacts, conversations, type DatabaseTransaction } from "@lobbystack/db";

import { businessSmsNumber, isSharedSmsSender } from "../smsSender";
import { isCanadianLocalNumber } from "./numbers";

// The numbers a text reply may go between (decision 1 of
// docs/roadmap/sms-ai-replies.md): phase 1 answers from a Canadian local
// number of the business's own, to a Canadian local phone that isn't one of
// the deployment's own numbers. The reply job decides with each reason
// (business_number, texter_number); Messages and a team text ask only
// whether the receptionist may answer the conversation at all.

/** Whether a number is one of the deployment's own, so two businesses' receptionists never answer each other. */
export async function isDeploymentNumber(tx: DatabaseTransaction, phone: string | null): Promise<boolean> {
  if (!phone) return false;
  if (isSharedSmsSender(phone)) return true;
  const result = await tx.execute<{ business_id: string | null }>(sql`select app.resolve_business_by_phone(${phone}) as business_id`);
  return Boolean(result.rows[0]?.business_id);
}

/**
 * Whether the receptionist may text in a conversation: the business texts
 * from a Canadian local number of its own, and the conversation's contact
 * has a Canadian local phone that isn't the deployment's. False for a
 * conversation without a contact, or one the business doesn't have.
 */
export async function textReplyNumbersAllowInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string }): Promise<boolean> {
  if (!isCanadianLocalNumber(await businessSmsNumber(tx, input.businessId))) return false;
  const [conversation] = await tx.select({ phone: contacts.phone })
    .from(conversations)
    .innerJoin(contacts, and(eq(contacts.id, conversations.contactId), eq(contacts.businessId, conversations.businessId)))
    .where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId)))
    .limit(1);
  const phone = conversation?.phone ?? null;
  return isCanadianLocalNumber(phone) && !await isDeploymentNumber(tx, phone);
}
