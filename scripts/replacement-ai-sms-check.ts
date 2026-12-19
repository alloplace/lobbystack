import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import { billingAccounts, billingPackPlans, billingPacks, billingUsageEvents, billingUsageMonths, businesses, createDatabaseClient, withBusinessTransaction } from "@lobbystack/db";
import { getBillingUsageStatus, grantTopUpInTransaction, holdTextReplyUsage, loadBusinessPlanLimits, reserveAlertSmsUsage, settleTextReplyUsage } from "@lobbystack/domain";

// Certifies the receptionist's replies to texts on their own allowance
// (billing.ai_sms in docs/validation/replacement-parity.json, migration 0187):
// a plan's segments a month and a pack's for its whole length, one segment
// held for each text before the receptionist writes and settled on the
// reply's segments, refused past them on every plan, apart from the alert
// texts, never paid by a top-up and never sent to the billing provider.

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const DAY = 86_400_000;

async function main(): Promise<void> {
  const migrator = createDatabaseClient("lobbystack_migrator");
  const worker = createDatabaseClient("lobbystack_worker");
  const starterId = randomUUID();
  const freeId = randomUUID();
  const packId = randomUUID();
  const packCode = `cert_ai_${randomUUID().slice(0, 8)}`;
  try {
    await migrator.db.insert(businesses).values([starterId, freeId, packId].map((id) => ({ id, slug: `ai-sms-${id}`, name: "AI reply allowance certification", timezone: "UTC", businessType: "test" })));
    await migrator.db.insert(billingAccounts).values([
      { businessId: starterId, billingKey: `business:${starterId}`, plan: "starter", billingInterval: "monthly", subscriptionState: "active" },
      { businessId: freeId, billingKey: `business:${freeId}`, plan: "free_cloud" },
      { businessId: packId, billingKey: `business:${packId}`, plan: "free_cloud" },
    ]);
    const context = { db: worker.db };

    // Starter: its own allowance, which stops replies though Starter bills overage, and leaves the alert texts theirs.
    const { limits } = await withBusinessTransaction(worker.db, { businessId: starterId, actorType: "worker" }, async (tx) => await loadBusinessPlanLimits(tx, starterId));
    const included = limits.aiSmsSegmentsIncluded;
    assert(included !== null && included > 0, "Starter has no allowance of AI reply segments.");
    // One text's reply takes the whole allowance: a segment held, then settled on the reply's segments.
    const text = randomUUID();
    const held = await holdTextReplyUsage(context, { businessId: starterId, messageId: text });
    const retry = await holdTextReplyUsage(context, { businessId: starterId, messageId: text });
    assert(held.allowed && held.quantity === 1 && retry.usageEventId === held.usageEventId, "A text held more than one segment, or a second usage row, before the reply.");
    await settleTextReplyUsage(context, { businessId: starterId, messageId: text, segments: included });
    const over = await holdTextReplyUsage(context, { businessId: starterId, messageId: randomUUID() });
    assert(!over.allowed && over.errorCode === "ai_sms_limit_reached", "A reply past the allowance was allowed.");
    const alert = await reserveAlertSmsUsage(context, { businessId: starterId, sourceKey: `alert_sms:cert:${starterId}`, estimatedSegments: 1 });
    assert(alert.allowed, "Used-up AI replies stopped the alert texts.");
    const [row] = await migrator.db.select({ syncStatus: billingUsageEvents.syncStatus, usageKind: billingUsageEvents.usageKind, quantity: billingUsageEvents.quantity, isFinal: billingUsageEvents.isFinal }).from(billingUsageEvents).where(eq(billingUsageEvents.id, held.usageEventId!));
    assert(row?.usageKind === "ai_sms_segments" && row.quantity === included && row.isFinal, "The reply wasn't settled on its segments.");
    assert(row.syncStatus === "skipped" && !held.syncNeeded, "A reply's usage row was queued for the billing provider.");
    const status = await getBillingUsageStatus(context, { businessId: starterId });
    assert(status.aiSmsSegmentsUsed === included && status.aiSmsBlocked && !status.alertSmsBlocked && status.overageSpendCents === 0, "The usage status didn't report the used-up replies apart from the alert texts.");
    const [month] = await migrator.db.select({ used: billingUsageMonths.aiSmsSegmentsUsed, blocked: billingUsageMonths.aiSmsBlocked }).from(billingUsageMonths).where(and(eq(billingUsageMonths.businessId, starterId), eq(billingUsageMonths.periodKey, status.periodKey)));
    assert(month?.used === included && month.blocked, "The month's usage row didn't record the replies.");
    await settleTextReplyUsage(context, { businessId: starterId, messageId: text, segments: 0 });
    const after = await holdTextReplyUsage(context, { businessId: starterId, messageId: randomUUID() });
    assert(after.allowed, "A reply never sent didn't give its segments back.");

    // Free: none, and a top-up that holds every other kind pays for none.
    await withBusinessTransaction(worker.db, { businessId: freeId, actorType: "worker" }, async (tx) => await grantTopUpInTransaction(tx, { businessId: freeId, grantor: { keyId: randomUUID(), partner: "certification" }, grant: { voiceSec: 600, smsSeg: 50, callsOut: 5, chatUnits: 5, startsAt: new Date(), endsAt: null, note: "AI reply certification" } }));
    const free = await holdTextReplyUsage(context, { businessId: freeId, messageId: randomUUID() });
    assert(!free.allowed && free.errorCode === "ai_sms_limit_reached", "Free sent a reply, or a top-up paid for one.");

    // A pack: what its catalog row gives, for its whole length, drawn from the pack.
    await migrator.db.insert(billingPackPlans).values({ code: packCode, status: "active", names: { en: "Certification pack", fr: "Certification pack", es: "Certification pack", sr: "Certification pack" }, voiceSec: 600, days: 30, smsSeg: 10, callsOut: 1, chatUnits: 1, kbBytes: 1_048_576, numbers: 1, receptionists: 1, aiSmsSeg: 20, termsHash: "0".repeat(64) });
    const paidAt = new Date(Date.now() - DAY);
    const [bought] = await migrator.db.insert(billingPacks).values({ businessId: packId, pack: packCode, days: 30, provider: "stripe", providerRef: `pi_cert_${packId}`, amountCents: 1_000, currency: "cad", secondsTotal: 600, smsSeg: 10, callsOut: 1, chatUnits: 1, kbBytes: 1_048_576, numbers: 1, receptionists: 1, paidAt, endsAt: new Date(paidAt.getTime() + 30 * DAY) }).returning({ id: billingPacks.id });
    const packText = randomUUID();
    const fromPack = await holdTextReplyUsage(context, { businessId: packId, messageId: packText });
    await settleTextReplyUsage(context, { businessId: packId, messageId: packText, segments: 20 });
    const pastPack = await holdTextReplyUsage(context, { businessId: packId, messageId: randomUUID() });
    const [drawn] = await migrator.db.select({ used: billingPacks.aiSmsUsed }).from(billingPacks).where(eq(billingPacks.id, bought!.id));
    assert(fromPack.allowed && fromPack.plan === "prepaid" && !pastPack.allowed && drawn?.used === 20, "A pack didn't give its replies, or gave more than it holds.");

    // The control panel reads the new allowance and usage columns.
    const [control] = (await migrator.db.execute<{ readable: boolean }>(sql`select has_column_privilege('lobbystack_control', 'public.billing_usage_months', 'ai_sms_segments_used', 'select') and has_column_privilege('lobbystack_control', 'public.billing_plans', 'ai_sms_seg', 'select') and has_column_privilege('lobbystack_control', 'public.billing_packs', 'ai_sms_used', 'select') as readable`)).rows;
    assert(control?.readable, "The control panel can't read the AI reply allowance.");

    console.log(JSON.stringify({ ownAllowance: true, heldBeforeWriting: true, settledOnSegments: true, stopsAtAllowance: true, alertTextsSeparate: true, retriesIdempotent: true, neverSentToProvider: true, unsentGivenBack: true, freeGetsNone: true, topUpsPayNone: true, packsGiveTheirs: true, monthRecorded: true, controlReadable: true }));
  } finally {
    for (const id of [starterId, freeId, packId]) await migrator.db.delete(businesses).where(eq(businesses.id, id)).catch(() => undefined);
    await migrator.db.delete(billingPackPlans).where(eq(billingPackPlans.code, packCode)).catch(() => undefined);
    await Promise.all([migrator.pool.end(), worker.pool.end()]);
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
