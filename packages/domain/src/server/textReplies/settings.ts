import { eq } from "drizzle-orm";

import { auditLogs, textReplySettings, type DatabaseTransaction } from "@lobbystack/db";
import { isTextReplyMode, type TextReplyMode } from "@lobbystack/shared";

// A business's Answer texts setting (migration 0186,
// docs/roadmap/sms-ai-replies.md): off, as every business starts, or always.
// No row means off. The receptionist answers a text only while this is on and
// the deployment's AI_TEXT_REPLIES_ENABLED is on too.

/** The business's Answer texts setting; off when it never saved one. */
export async function loadTextReplyModeInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<TextReplyMode> {
  const [row] = await tx.select({ mode: textReplySettings.mode }).from(textReplySettings).where(eq(textReplySettings.businessId, input.businessId)).limit(1);
  return row && isTextReplyMode(row.mode) ? row.mode : "off";
}

/** Saves the Answer texts setting, with an audit row naming who changed it, unless it is already that. */
export async function saveTextReplyModeInTransaction(tx: DatabaseTransaction, input: { businessId: string; mode: TextReplyMode; audit: { actorUserId?: string | null | undefined; payload?: Record<string, unknown> | undefined } }): Promise<TextReplyMode> {
  const before = await loadTextReplyModeInTransaction(tx, input);
  if (before === input.mode) return before;
  const actorUserId = input.audit.actorUserId ?? null;
  const now = new Date();
  await tx.insert(textReplySettings).values({ businessId: input.businessId, mode: input.mode, updatedByUserId: actorUserId, updatedAt: now })
    .onConflictDoUpdate({ target: textReplySettings.businessId, set: { mode: input.mode, updatedByUserId: actorUserId, updatedAt: now } });
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(actorUserId ? { actorUserId } : {}), eventType: "text_reply_settings.updated", entityType: "business", entityId: input.businessId, payload: { mode: input.mode, previous: before, ...input.audit.payload } });
  return input.mode;
}
