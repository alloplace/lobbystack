import { eq, sql } from "drizzle-orm";

import { auditLogs, enqueueOutbox, textReplySettings, type DatabaseTransaction } from "@lobbystack/db";
import { isTextReplyMode, TEXT_TEAM_QUIET_MS, type TextReplyMode } from "@lobbystack/shared";

import { businessSmsNumber } from "../smsSender";
import { isCanadianLocalNumber } from "./numbers";

// A business's Answer texts setting (migration 0186,
// docs/roadmap/sms-ai-replies.md): off, as every business starts, or always.
// No row means off. The receptionist answers a text only while this is on,
// the deployment's AI_TEXT_REPLIES_ENABLED is on too and nobody switched off
// that receptionist's texts (receptionists.ts).

/** The business's Answer texts setting; off when it never saved one. */
export async function loadTextReplyModeInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<TextReplyMode> {
  const [row] = await tx.select({ mode: textReplySettings.mode }).from(textReplySettings).where(eq(textReplySettings.businessId, input.businessId)).limit(1);
  return row && isTextReplyMode(row.mode) ? row.mode : "off";
}

/**
 * The number the receptionist answers texts at: the business's own texting
 * number when it is a Canadian local one, the only kind replies go out from in
 * phase 1; null otherwise. A QR sign can invite texts to it.
 */
export async function textReplyNumberInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<string | null> {
  const number = await businessSmsNumber(tx, input.businessId);
  return isCanadianLocalNumber(number) ? number : null;
}

/**
 * Whether the business texts from a Canadian local number of its own, the
 * number replies go out from: phase 1 answers only there, so AI settings
 * keeps Answer texts off, and says why, for any other business.
 */
export async function textsFromCanadianNumberInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<boolean> {
  return (await textReplyNumberInTransaction(tx, input)) !== null;
}

/**
 * Saves the Answer texts setting, with an audit row naming who changed it,
 * unless it is already that. Turning it on leaves with the team each open
 * text conversation a team member wrote in during the last 12 hours, as if
 * they had taken it over then: every text conversation was the
 * receptionist's on paper while nothing answered, and the receptionist
 * mustn't answer alongside someone who is. Returns the setting and how many
 * conversations stayed with the team.
 */
export async function saveTextReplyModeInTransaction(tx: DatabaseTransaction, input: { businessId: string; mode: TextReplyMode; audit: { actorUserId?: string | null | undefined; payload?: Record<string, unknown> | undefined } }): Promise<{ mode: TextReplyMode; keptWithTeam: number }> {
  const before = await loadTextReplyModeInTransaction(tx, input);
  if (before === input.mode) return { mode: before, keptWithTeam: 0 };
  const actorUserId = input.audit.actorUserId ?? null;
  const now = new Date();
  await tx.insert(textReplySettings).values({ businessId: input.businessId, mode: input.mode, updatedByUserId: actorUserId, updatedAt: now })
    .onConflictDoUpdate({ target: textReplySettings.businessId, set: { mode: input.mode, updatedByUserId: actorUserId, updatedAt: now } });
  const keptWithTeam = before === "off" ? await keepTeamTextsInTransaction(tx, { businessId: input.businessId, now }) : [];
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(actorUserId ? { actorUserId } : {}), eventType: "text_reply_settings.updated", entityType: "business", entityId: input.businessId, payload: { mode: input.mode, previous: before, ...(keptWithTeam.length ? { keptWithTeam: keptWithTeam.length } : {}), ...input.audit.payload } });
  return { mode: input.mode, keptWithTeam: keptWithTeam.length };
}

/**
 * Hands the team the open text conversations it wrote in during the last 12
 * hours, paused at its last message there and by its author: all of the
 * business's, or those one receptionist answers.
 */
export async function keepTeamTextsInTransaction(tx: DatabaseTransaction, input: { businessId: string; now: Date; receptionistId?: string }): Promise<string[]> {
  const since = new Date(input.now.getTime() - TEXT_TEAM_QUIET_MS);
  const answeredBy = input.receptionistId ? sql`and app.effective_receptionist(conversation.business_id, conversation.receptionist_id) = ${input.receptionistId}::uuid` : sql``;
  const result = await tx.execute<{ id: string }>(sql`
    update public.conversations conversation
    set automation_state = 'human_handoff', automation_paused_at = last.created_at, automation_paused_by_user_id = last.sent_by_user_id, updated_at = ${input.now}
    from (
      select distinct on (message.conversation_id) message.conversation_id, message.created_at, message.sent_by_user_id
      from public.messages message
      where message.business_id = ${input.businessId}::uuid and message.channel = 'sms' and message.direction = 'outbound' and message.sent_by_user_id is not null and message.created_at > ${since}
      order by message.conversation_id, message.created_at desc
    ) last
    where conversation.id = last.conversation_id and conversation.business_id = ${input.businessId}::uuid and conversation.channel = 'sms' and conversation.status = 'open' and conversation.automation_state = 'ai_active' ${answeredBy}
    returning conversation.id`);
  for (const { id } of result.rows) {
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "conversation", aggregateId: id, dedupeKey: `conversation:${id}:automation:human_handoff:${input.now.getTime()}`, payload: { type: "conversation.updated", entityId: id } });
  }
  return result.rows.map((row) => row.id);
}
