import { and, eq } from "drizzle-orm";

import { conversations, enqueueOutbox, type DatabaseTransaction } from "@lobbystack/db";
import { TEXT_REPLY_DELAY_MS, TEXT_TEAM_QUIET_MS } from "@lobbystack/shared";

import { returnQuietTeamConversationInTransaction } from "../teamHandBack";
import { isCanadianLocalNumber } from "./numbers";
import { answeringReceptionistAnswersInTransaction } from "./receptionists";
import { loadTextReplyModeInTransaction } from "./settings";

// At the webhook (docs/roadmap/sms-ai-replies-design.md, "At the webhook"):
// where a text would alert the team, and only with the deployment's switch
// on, decide whether the receptionist gets to answer it. Everything read
// here is a row the webhook's transaction already touches.

/** The text job's own topic: the worker answers the text it names (apps/worker/src/textReplies.ts). */
export const TEXT_REPLY_JOB = "sms.answer";

/**
 * Queues the reply job 8 seconds after a text, so a burst of texts settles
 * into one reply, and says so. False when the team gets today's alert
 * instead: the business's Answer texts is off, the number texted isn't a
 * Canadian local number, someone switched off the texts of the receptionist
 * that answers the conversation, the customer is waiting for a person, or
 * the team has the conversation and wrote in it or took it over in the last
 * 12 hours. A team quiet for longer gives the conversation back first.
 */
export async function prepareTextReplyInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; messageId: string; to: string; hasMedia: boolean; now?: Date }): Promise<boolean> {
  const now = input.now ?? new Date();
  if (await loadTextReplyModeInTransaction(tx, input) === "off") return false;
  if (!isCanadianLocalNumber(input.to)) return false;
  if (!await answeringReceptionistAnswersInTransaction(tx, input)) return false;
  const [conversation] = await tx.select({ automationState: conversations.automationState }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1);
  if (!conversation) return false;
  if (conversation.automationState !== "ai_active") {
    const answers = await returnQuietTeamConversationInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, now, quietMs: TEXT_TEAM_QUIET_MS });
    if (answers !== "ai_active") return false;
  }
  await enqueueOutbox(tx, {
    topic: TEXT_REPLY_JOB,
    businessId: input.businessId,
    aggregateType: "message",
    aggregateId: input.messageId,
    dedupeKey: `message:${input.messageId}:answer`,
    availableAt: new Date(now.getTime() + TEXT_REPLY_DELAY_MS),
    // The number texted names the listing a text came from, where receptionists are listings.
    payload: { messageId: input.messageId, hasMedia: input.hasMedia, to: input.to },
  });
  return true;
}
