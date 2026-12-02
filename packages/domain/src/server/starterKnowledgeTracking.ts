import { createHash } from "node:crypto";

import { and, eq, inArray, sql, type SQL } from "drizzle-orm";

import { businesses, enqueueOutbox, knowledgeDocuments, knowledgeSnippets, LIVE_STARTER_LOAD_STATUSES, starterKnowledgeLoads, type DatabaseTransaction } from "@lobbystack/db";
import { envFlag } from "@lobbystack/shared";

// What the rest of the domain needs from industry starter knowledge
// (docs/features/starter-knowledge.md) without importing its loader, which
// imports the knowledge, rules and catalog modules in turn.

/** Whether the onboarding industry step, the Knowledge page card and the API's starter knowledge are on. */
export function isStarterKnowledgeEnabled(source: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return envFlag(source, "STARTER_KNOWLEDGE_ENABLED");
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

// What each kind of item is compared by, as its table keeps it (trimmed on write).
export const starterHashes = {
  document: (title: string, markdown: string) => sha256(`document\n${title.trim()}\n${markdown}`),
  snippet: (title: string, content: string, priority: number) => sha256(`snippet\n${title.trim()}\n${content.trim()}\n${priority}`),
  rule: (title: string, content: string) => sha256(`rule\n${title.trim()}\n${content.trim()}`),
  service: (name: string, description: string | null, durationMinutes: number) => sha256(`service\n${name.trim()}\n${(description ?? "").trim()}\n${durationMinutes}`),
};

/**
 * True for a text entry that is the business's own: no starter knowledge load
 * wrote it, or someone has rewritten it since. Readers that describe the
 * business itself, its AI summary and its opening hours read from its
 * knowledge, leave out a starter entry still as written, which says what any
 * business of the kind would say, and read one the owner made theirs like any
 * other. PostgreSQL hashes the row here as starterHashes.snippet does.
 */
export function isOwnKnowledgeSnippet(): SQL {
  const written = sql`encode(sha256(convert_to('snippet' || chr(10) || ${knowledgeSnippets.title} || chr(10) || ${knowledgeSnippets.content} || chr(10) || ${knowledgeSnippets.priority}::text, 'UTF8')), 'hex')`;
  return sql`not exists (select 1 from starter_knowledge_items starter_item where starter_item.business_id = ${knowledgeSnippets.businessId} and starter_item.target_kind = 'snippet' and starter_item.target_id = ${knowledgeSnippets.id} and starter_item.content_sha256 = ${written})`;
}

/**
 * The same for a document: true unless it is a starter guide that still holds
 * the file its load stored. The setup guide's "add your own sources" leaves
 * those out too.
 */
export function isOwnKnowledgeDocument(): SQL {
  return sql`not exists (select 1 from starter_knowledge_items starter_item where starter_item.business_id = ${knowledgeDocuments.businessId} and starter_item.target_kind = 'document' and starter_item.target_id = ${knowledgeDocuments.id} and starter_item.storage_object_id = ${knowledgeDocuments.storageObjectId})`;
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
