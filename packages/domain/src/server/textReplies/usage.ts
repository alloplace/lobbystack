import { and, eq } from "drizzle-orm";

import { billingUsageEvents, textReplyRuns, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";

import type { DomainContext } from "../context";
import { correctUsageInTransaction, enqueueUsageSyncInTransaction, reserveUsageInTransaction, type UsageReservationResult } from "../usage";

// The receptionist's replies to texts on an allowance of their own (migration
// 0187, docs/features/sms.md): the segments a plan includes each month, or a
// pack for its whole length, counted apart from the alert texts the team
// gets. Past the allowance replies stop on every plan, and the team answers:
// nothing bills them past it yet (docs/roadmap/sms-ai-replies.md), no top-up
// pays for them, and no usage row of theirs goes to the billing provider.
//
// Each text the receptionist answers has one usage row, keyed by the text.
// The reply job holds one segment on it before the receptionist writes, so a
// business with none left gets the team's alert without the model running.
// Saving what came of the text settles it: on the reply's segments, or on
// none when nothing is sent. Once the reply is sent, Twilio's count settles
// it again, and a reply that never left gives its segments back.

/** The usage row of the receptionist's reply to a text, keyed by the text. */
export function textReplyUsageKey(textMessageId: string): string {
  return `text_reply:${textMessageId}`;
}

/**
 * Holds one segment for the reply to a text, before the receptionist writes
 * it: refused with ai_sms_limit_reached once the allowance has none left. A
 * retry of the job holds nothing more.
 */
export async function holdTextReplyUsage(context: DomainContext, input: { businessId: string; messageId: string; recordedAt?: Date }): Promise<UsageReservationResult> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await reserveUsageInTransaction(tx, { businessId: input.businessId, usageKind: "ai_sms_segments", sourceKey: textReplyUsageKey(input.messageId), quantity: 1, recordedAt: input.recordedAt }));
}

/**
 * Settles the reply to a text on its segments, or on none when no reply went
 * out, which gives back what was held. The last reply may take the allowance
 * a few segments past its end: the receptionist's tools may already have
 * booked or taken a message, so what it wrote is sent. Settling a text that
 * holds nothing on none records nothing, so the texts the receptionist never
 * wrote for leave no row.
 */
export async function settleTextReplyUsageInTransaction(tx: DatabaseTransaction, input: { businessId: string; messageId: string; segments: number }): Promise<void> {
  const sourceKey = textReplyUsageKey(input.messageId);
  const segments = Math.max(0, Math.trunc(input.segments));
  if (segments === 0) {
    const [held] = await tx.select({ quantity: billingUsageEvents.quantity }).from(billingUsageEvents).where(and(eq(billingUsageEvents.businessId, input.businessId), eq(billingUsageEvents.sourceKey, sourceKey))).limit(1);
    if (!held || held.quantity === 0) return;
  }
  const usageEventId = await correctUsageInTransaction(tx, { businessId: input.businessId, sourceKey, usageKind: "ai_sms_segments", quantity: segments });
  await enqueueUsageSyncInTransaction(tx, { businessId: input.businessId, usageEventId });
}

/** settleTextReplyUsageInTransaction in a transaction of its own. */
export async function settleTextReplyUsage(context: DomainContext, input: { businessId: string; messageId: string; segments: number }): Promise<void> {
  await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await settleTextReplyUsageInTransaction(tx, input));
}

/**
 * Settles a text message's usage when it is the receptionist's reply to a
 * text: on the segments Twilio counted, or on none for one that never went
 * out. A message that isn't such a reply records nothing.
 */
export async function settleTextReplyMessageInTransaction(tx: DatabaseTransaction, input: { businessId: string; replyMessageId: string; segments: number }): Promise<void> {
  const [run] = await tx.select({ textId: textReplyRuns.inboundMessageId }).from(textReplyRuns).where(and(eq(textReplyRuns.businessId, input.businessId), eq(textReplyRuns.replyMessageId, input.replyMessageId))).limit(1);
  if (run) await settleTextReplyUsageInTransaction(tx, { businessId: input.businessId, messageId: run.textId, segments: input.segments });
}
