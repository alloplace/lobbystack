import { and, asc, desc, eq, sql } from "drizzle-orm";

import { auditLogs, receptionistProfiles, textReplyReceptionists, type DatabaseTransaction } from "@lobbystack/db";
import { isTextRepliesEnabled } from "@lobbystack/shared";

import { keepTeamTextsInTransaction, loadTextReplyModeInTransaction } from "./settings";
import { textReplyNumbersAllowInTransaction } from "./texterNumbers";

// Answer texts for each receptionist (migration 0189, decision 17 of
// docs/roadmap/sms-ai-replies.md): while the business's Answer texts is on,
// each receptionist answers the texts that come to it, unless someone
// switched it off. Then the team answers them, as if Answer texts were off:
// the webhook alerts the team, the reply job stays quiet, and a team text
// doesn't take the conversation over. No row: it answers.

/** A receptionist that isn't archived, and whether it answers its texts while Answer texts is on. */
export type TextReplyReceptionist = { receptionistId: string; name: string; isDefault: boolean; answers: boolean };

/** Every receptionist of the business that isn't archived, the default first, as the AI agents page orders them. */
export async function listTextReplyReceptionistsInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<TextReplyReceptionist[]> {
  return await tx.select({
    receptionistId: receptionistProfiles.id,
    name: receptionistProfiles.name,
    isDefault: receptionistProfiles.isDefault,
    answers: sql<boolean>`coalesce(${textReplyReceptionists.answers}, true)`,
  })
    .from(receptionistProfiles)
    .leftJoin(textReplyReceptionists, and(eq(textReplyReceptionists.businessId, receptionistProfiles.businessId), eq(textReplyReceptionists.receptionistId, receptionistProfiles.id)))
    .where(and(eq(receptionistProfiles.businessId, input.businessId), sql`${receptionistProfiles.archivedAt} is null`))
    .orderBy(desc(receptionistProfiles.isDefault), asc(receptionistProfiles.sortOrder), asc(receptionistProfiles.name), asc(receptionistProfiles.id));
}

/**
 * Whether the receptionist that answers a text conversation answers texts:
 * the conversation's own, or the default while its own is paused or
 * archived, as for its calls. False for a conversation the business doesn't
 * have.
 */
export async function answeringReceptionistAnswersInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string }): Promise<boolean> {
  const result = await tx.execute<{ answers: boolean }>(sql`
    select coalesce(switch.answers, true) as answers
    from public.conversations conversation
    left join public.text_reply_receptionists switch
      on switch.business_id = conversation.business_id
      and switch.receptionist_id = app.effective_receptionist(conversation.business_id, conversation.receptionist_id)
    where conversation.id = ${input.conversationId}::uuid and conversation.business_id = ${input.businessId}::uuid`);
  return result.rows[0]?.answers === true;
}

/**
 * Whether the receptionist may answer a text conversation now: the
 * deployment's AI_TEXT_REPLIES_ENABLED and the business's Answer texts are
 * on, and so is the answering receptionist's, and the numbers allow a reply
 * (a Canadian local number of the business's own, to a Canadian local phone).
 * Then a team member's text takes the conversation over, and Messages offers
 * Take over and Resume AI; otherwise the reply job would stay quiet, so
 * neither does.
 */
export async function textRepliesOnInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string }): Promise<boolean> {
  return isTextRepliesEnabled(process.env)
    && await loadTextReplyModeInTransaction(tx, input) !== "off"
    && await answeringReceptionistAnswersInTransaction(tx, input)
    && await textReplyNumbersAllowInTransaction(tx, input);
}

export type SaveTextReplyReceptionistResult =
  | { ok: true; answers: boolean; keptWithTeam: number }
  | { ok: false; reason: "not_found" | "archived" };

/**
 * Switches a receptionist's texts on or off, with an audit row naming who did,
 * unless it already is. Switching it back on while Answer texts is on leaves
 * with the team each of its open text conversations a team member wrote in
 * during the last 12 hours, as turning Answer texts on does. Refuses another
 * business's receptionist, and an archived one until it's restored.
 */
export async function saveTextReplyReceptionistInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string; answers: boolean; audit: { actorUserId?: string | null | undefined; payload?: Record<string, unknown> | undefined } }): Promise<SaveTextReplyReceptionistResult> {
  const [receptionist] = await tx.select({ archivedAt: receptionistProfiles.archivedAt, answers: textReplyReceptionists.answers })
    .from(receptionistProfiles)
    .leftJoin(textReplyReceptionists, and(eq(textReplyReceptionists.businessId, receptionistProfiles.businessId), eq(textReplyReceptionists.receptionistId, receptionistProfiles.id)))
    .where(and(eq(receptionistProfiles.businessId, input.businessId), eq(receptionistProfiles.id, input.receptionistId)))
    .limit(1);
  if (!receptionist) return { ok: false, reason: "not_found" };
  if (receptionist.archivedAt) return { ok: false, reason: "archived" };
  const before = receptionist.answers ?? true;
  if (before === input.answers) return { ok: true, answers: before, keptWithTeam: 0 };
  const actorUserId = input.audit.actorUserId ?? null;
  const now = new Date();
  await tx.insert(textReplyReceptionists).values({ businessId: input.businessId, receptionistId: input.receptionistId, answers: input.answers, updatedByUserId: actorUserId, updatedAt: now })
    .onConflictDoUpdate({ target: [textReplyReceptionists.businessId, textReplyReceptionists.receptionistId], set: { answers: input.answers, updatedByUserId: actorUserId, updatedAt: now } });
  const keptWithTeam = input.answers && await loadTextReplyModeInTransaction(tx, input) !== "off"
    ? await keepTeamTextsInTransaction(tx, { businessId: input.businessId, now, receptionistId: input.receptionistId })
    : [];
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(actorUserId ? { actorUserId } : {}), eventType: "text_reply_settings.receptionist_updated", entityType: "receptionist", entityId: input.receptionistId, payload: { answers: input.answers, previous: before, ...(keptWithTeam.length ? { keptWithTeam: keptWithTeam.length } : {}), ...input.audit.payload } });
  return { ok: true, answers: input.answers, keptWithTeam: keptWithTeam.length };
}
