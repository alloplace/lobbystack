import { and, eq, inArray, sql, type AnyColumn, type SQL } from "drizzle-orm";

import { businesses, enqueueOutbox, LIVE_STARTER_LOAD_STATUSES, starterKnowledgeLoads, type DatabaseTransaction } from "@lobbystack/db";
import { envFlag } from "@lobbystack/shared";

// What the rest of the domain needs from industry starter knowledge
// (docs/features/starter-knowledge.md) without importing its loader, which
// imports the knowledge, rules and catalog modules in turn.

/** Whether the onboarding industry step, the Knowledge page card and the API's starter knowledge are on. */
export function isStarterKnowledgeEnabled(source: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return envFlag(source, "STARTER_KNOWLEDGE_ENABLED");
}

/**
 * True for a row that no starter knowledge load wrote. Readers that describe
 * the business itself, such as its AI summary, its opening hours read from
 * its knowledge and the setup guide's "add your own sources", leave starter
 * items out: they are what any business of the kind would say.
 */
export function notStarterKnowledgeTarget(businessId: AnyColumn, targetId: AnyColumn): SQL {
  return sql`not exists (select 1 from starter_knowledge_items starter_item where starter_item.business_id = ${businessId} and starter_item.target_id = ${targetId})`;
}

/**
 * Locks the business row. Every starter knowledge write takes it before the
 * load's row, as a request does to keep two requests from crossing and as
 * completing an upload does to check the plan's storage, so no two of them
 * wait on each other in opposite orders.
 */
export async function lockStarterBusinessInTransaction(tx: DatabaseTransaction, businessId: string): Promise<void> {
  await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, businessId)).for("update");
}

/** The business's live load, if it has one. */
export async function liveStarterLoadInTransaction(tx: DatabaseTransaction, businessId: string, options: { lock?: boolean } = {}) {
  const query = tx.select().from(starterKnowledgeLoads).where(and(eq(starterKnowledgeLoads.businessId, businessId), inArray(starterKnowledgeLoads.status, [...LIVE_STARTER_LOAD_STATUSES]))).limit(1);
  return (options.lock ? await query.for("update") : await query)[0] ?? null;
}

// Changes within one window share one rewrite, which runs once the window
// ends and reads the facts as they are then.
const FACTS_WINDOW_MS = 60_000;
const FACTS_DELAY_MS = 5_000;

/**
 * Queues a rewrite of the managed answers (contact, hours, location, kind of
 * business) after one of the facts they're written from changed: the name,
 * website, call number, public email or city, or opening hours. Nothing is
 * queued for a business without starter knowledge. Callers write the change in
 * the same transaction.
 */
export async function queueStarterFactsRefreshInTransaction(tx: DatabaseTransaction, businessId: string, now = Date.now()): Promise<void> {
  if (!await liveStarterLoadInTransaction(tx, businessId)) return;
  const window = Math.floor(now / FACTS_WINDOW_MS);
  await enqueueOutbox(tx, {
    topic: "knowledge.refreshStarterFacts",
    businessId,
    aggregateType: "business",
    aggregateId: businessId,
    dedupeKey: `starter-facts:${businessId}:${window}`,
    availableAt: new Date((window + 1) * FACTS_WINDOW_MS + FACTS_DELAY_MS),
    payload: { businessId },
  });
}
