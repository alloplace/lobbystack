import { and, desc, eq, isNotNull } from "drizzle-orm";

import { conversations, enqueueOutbox, messages, type DatabaseTransaction } from "@lobbystack/db";

// A conversation the team took over goes back to the receptionist when the
// team leaves it without a word: website chats after 10 minutes
// (widgetLiveChat.ts), texts after 12 hours (textReplies/prepare.ts). This
// module reads only the database, so both can use it.

/** How long the team can leave a chat it has without a word before the receptionist answers the visitor again. */
export const TEAM_CHAT_QUIET_MS = 10 * 60_000;

/**
 * Whether the team has gone quiet in a conversation it has: nobody from the
 * team wrote in it or took it over in `quietMs`, 10 minutes unless said. A
 * customer still waiting for someone to join is left to that request.
 */
export function teamChatWentQuiet(chat: { teamRequestedAt: Date | null; automationPausedAt: Date | null; lastTeamMessageAt: Date | null }, now: Date, quietMs: number = TEAM_CHAT_QUIET_MS): boolean {
  if (chat.teamRequestedAt) return false;
  const lastActiveAt = Math.max(chat.automationPausedAt?.getTime() ?? 0, chat.lastTeamMessageAt?.getTime() ?? 0);
  return now.getTime() - lastActiveAt >= quietMs;
}

/**
 * Gives a conversation the team has back to the receptionist when the team
 * has been quiet in it for `quietMs`. Locks the conversation. Returns who
 * answers now.
 */
export async function returnQuietTeamConversationInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; now: Date; quietMs: number }): Promise<"ai_active" | "human_handoff"> {
  const [current] = await tx.select({ automationState: conversations.automationState, automationPausedAt: conversations.automationPausedAt, teamRequestedAt: conversations.teamRequestedAt }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1).for("update");
  if (current?.automationState !== "human_handoff") return "ai_active";
  const [lastTeamMessage] = await tx.select({ createdAt: messages.createdAt }).from(messages).where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, input.conversationId), isNotNull(messages.sentByUserId))).orderBy(desc(messages.createdAt)).limit(1);
  if (!teamChatWentQuiet({ ...current, lastTeamMessageAt: lastTeamMessage?.createdAt ?? null }, input.now, input.quietMs)) return "human_handoff";
  await tx.update(conversations).set({ automationState: "ai_active", automationPausedAt: null, automationPausedByUserId: null, updatedAt: input.now }).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId)));
  await enqueueOutbox(tx, {
    topic: "realtime.publish",
    businessId: input.businessId,
    aggregateType: "conversation",
    aggregateId: input.conversationId,
    dedupeKey: `conversation:${input.conversationId}:team-quiet:${input.now.getTime()}`,
    payload: { type: "conversation.updated", entityId: input.conversationId },
  });
  return "ai_active";
}
