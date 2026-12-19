import { withBusinessTransaction } from "@lobbystack/db";

import type { DomainContext } from "../context";
import { correctUsageInTransaction, reserveUsageInTransaction, type UsageReservationResult } from "../usage";

// The receptionist's replies to texts on an allowance of their own (migration
// 0187, docs/features/sms.md): the segments a plan includes each month, or a
// pack for its whole length, counted apart from the alert texts the team
// gets. A reply reserves its segments before it is sent and settles them once
// the carrier counted them; one never sent gives them back. Past the
// allowance replies stop on every plan, and the team answers: nothing bills
// them past it yet (part 4b of docs/roadmap/sms-ai-replies.md), no top-up pays
// for them, and no usage row of theirs goes to the billing provider.

/** Reserves a reply's segments, one at least; refused with ai_sms_limit_reached once the allowance can't take them. A repeat with the same key returns the first reservation. */
export async function reserveTextReplyUsage(context: DomainContext, input: { businessId: string; sourceKey: string; estimatedSegments: number; recordedAt?: Date }): Promise<UsageReservationResult> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await reserveUsageInTransaction(tx, { businessId: input.businessId, usageKind: "ai_sms_segments", sourceKey: input.sourceKey, quantity: Math.max(1, Math.trunc(input.estimatedSegments)), recordedAt: input.recordedAt }));
}

/** Settles a reply's segments as the carrier counted them, or at 0 for a reply never sent, which gives its reservation back. */
export async function correctTextReplyUsage(context: DomainContext, input: { businessId: string; sourceKey: string; segments: number; recordedAt?: Date }): Promise<string> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await correctUsageInTransaction(tx, { businessId: input.businessId, sourceKey: input.sourceKey, usageKind: "ai_sms_segments", quantity: Math.max(0, Math.trunc(input.segments)), recordedAt: input.recordedAt }));
}
