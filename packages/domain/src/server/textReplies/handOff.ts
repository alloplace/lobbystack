import { and, eq } from "drizzle-orm";

import { conversations, enqueueOutbox, type DatabaseTransaction } from "@lobbystack/db";

/**
 * Hands a text conversation to the team: the receptionist stops answering,
 * and Messages shows it as the team's. With whileReceptionistHasIt, only a
 * conversation the receptionist still has, so a team member's own take-over
 * stays theirs. False when nothing changed.
 */
export async function handToTeamInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; now: Date; requested: boolean; whileReceptionistHasIt?: boolean }): Promise<boolean> {
  const [handed] = await tx.update(conversations).set({ automationState: "human_handoff", automationPausedAt: input.now, automationPausedByUserId: null, teamRequestedAt: input.requested ? input.now : null, updatedAt: input.now })
    .where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId), ...(input.whileReceptionistHasIt ? [eq(conversations.automationState, "ai_active")] : [])))
    .returning({ id: conversations.id });
  if (!handed) return false;
  await enqueueOutbox(tx, {
    topic: "realtime.publish",
    businessId: input.businessId,
    aggregateType: "conversation",
    aggregateId: input.conversationId,
    dedupeKey: `conversation:${input.conversationId}:automation:human_handoff:${input.now.getTime()}`,
    payload: { type: "conversation.updated", entityId: input.conversationId },
  });
  return true;
}
