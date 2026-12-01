import { createHash } from "node:crypto";

import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { agentRules, knowledgeSnippets, services, starterKnowledgeItems, starterKnowledgeLoads, withBusinessTransaction, type DatabaseTransaction, type StarterKnowledgeOutcome } from "@lobbystack/db";
import { resolveStarterTemplate, type StarterTemplateLocale } from "@lobbystack/starter-knowledge";
import { getPostHogDistinctIdForBusinessSystem } from "@lobbystack/telemetry";

import { insertServiceInTransaction, updateServiceInTransaction } from "./catalog";
import type { DomainContext } from "./context";
import { createKnowledgeSnippetInTransaction, deleteKnowledgeDocumentInTransaction, KnowledgeStorageLimitError, updateKnowledgeSnippetInTransaction } from "./knowledge";
import { recordProductEventInTransaction } from "./productEvents";
import { insertAgentRuleInTransaction, listAgentRulesInTransaction, reorderAgentRulesInTransaction, updateAgentRuleInTransaction } from "./rules";
import { loadStarterFactsInTransaction, releaseStarterItemsInTransaction, renderStarterItems, STARTER_TAG, starterTargetStatesInTransaction, upgradeStarterKnowledgeInTransaction, type RenderedStarterItem, type StarterKnowledgeItem, type StarterKnowledgeLoad, type StarterKnowledgeUpgradeResult, type StarterTargetState } from "./starterKnowledge";
import { liveStarterLoadInTransaction, lockStarterBusinessInTransaction } from "./starterKnowledgeTracking";
import { completeUploadInTransaction, insertPendingUploadInTransaction, planUpload, type BinaryStorageProvider } from "./storage";

// The worker's side of industry starter knowledge (starterKnowledge.ts): the
// knowledge.loadStarter job writes a load's items one transaction at a time,
// knowledge.refreshStarterFacts rewrites the managed answers when a fact
// they're written from changes, and knowledge.upgradeStarter starts an
// operator's upgrade when the business's turn comes.
//
// A guide is stored and completed as an upload, so knowledge.extractDocument
// reads, chunks and embeds it as it does any Markdown file an owner uploads.
// Entries, rules and services are written by the functions the dashboard and
// the API write them with, which refresh the receptionist's snapshot.
//
// Each item's transaction locks the load first and stops once the load is no
// longer loading, so removing the starter knowledge, or picking another
// industry, stops a running load at its next item. A load stopped by a crash
// starts again where it was: an item already recorded for it is kept while it
// holds what the template says now, and rewritten when a release in between
// changed the template.

export type StarterLoadResult = { status: "loaded" | "partial" | "stopped" | "skipped"; written: number; kept: number; deleted: number; failed: number };

type ItemStep =
  | { outcome: "written" | "kept" | "owner_keeps" | "stopped" }
  | { outcome: "skipped" | "failed"; reason: string };

/** An item to write, and the keys of the template's rules in its order, which places a new rule. */
type ItemInput = { businessId: string; loadId: string; item: RenderedStarterItem; ruleKeys: readonly string[] };
type GuideItem = Extract<RenderedStarterItem, { kind: "document" }>;
type RowItem = Exclude<RenderedStarterItem, { kind: "document" }>;

const GUIDE_CONTENT_TYPE = "text/markdown";

/**
 * Locks the business row and then the load, the order every starter
 * knowledge write takes them in, as completing an upload locks the business
 * row too.
 */
async function lockLoad(tx: DatabaseTransaction, input: { businessId: string; loadId: string }): Promise<StarterKnowledgeLoad | null> {
  await lockStarterBusinessInTransaction(tx, input.businessId);
  const [load] = await tx.select().from(starterKnowledgeLoads).where(and(eq(starterKnowledgeLoads.id, input.loadId), eq(starterKnowledgeLoads.businessId, input.businessId))).limit(1).for("update");
  return load ?? null;
}

type FoundKey = { stopped: true } | { stopped: false; load: StarterKnowledgeLoad; existing: StarterKnowledgeItem | undefined; state: StarterTargetState | undefined };

/** Whether a record is this load's and holds what the item says: an earlier attempt wrote it or took it over, and nothing is left to do. */
const isSettled = (load: StarterKnowledgeLoad, existing: StarterKnowledgeItem, item: RenderedStarterItem) => existing.loadId === load.id && existing.contentSha256 === item.sha256;

/**
 * Locks the load and finds the business's record of the item's key: this
 * load's, or else an earlier load's. With it comes where its target stands,
 * which isn't read for a record already settled.
 */
async function findItemKey(tx: DatabaseTransaction, input: ItemInput): Promise<FoundKey> {
  const load = await lockLoad(tx, input);
  if (!load || load.status !== "loading") return { stopped: true };
  const rows = await tx.select().from(starterKnowledgeItems).where(and(eq(starterKnowledgeItems.businessId, input.businessId), eq(starterKnowledgeItems.itemKey, input.item.key))).orderBy(desc(starterKnowledgeItems.createdAt)).for("update");
  const existing = rows.find((row) => row.loadId === load.id) ?? rows[0];
  const state = existing && !isSettled(load, existing, input.item) ? (await starterTargetStatesInTransaction(tx, input.businessId, [existing])).get(existing.id) : undefined;
  return { stopped: false, load, existing, state };
}

/** Makes a record this load's, with what its target now holds. */
async function adoptItem(tx: DatabaseTransaction, load: StarterKnowledgeLoad, item: StarterKnowledgeItem, next: RenderedStarterItem): Promise<void> {
  await tx.update(starterKnowledgeItems).set({ loadId: load.id, version: load.version, managed: next.managed, contentSha256: next.sha256, updatedAt: new Date() }).where(eq(starterKnowledgeItems.id, item.id));
}

/**
 * Moves an earlier load's record of an item the owner changed or deleted to
 * this load as it is, its SHA-256 still that of what was written, so it still
 * reads as theirs. Left with the earlier load, it would be let go when this
 * one finishes, and the next load would add the item again beside the
 * owner's, or bring back the one they deleted.
 */
async function keepOwnersItem(tx: DatabaseTransaction, load: StarterKnowledgeLoad, item: StarterKnowledgeItem): Promise<ItemStep> {
  await tx.update(starterKnowledgeItems).set({ loadId: load.id, updatedAt: new Date() }).where(eq(starterKnowledgeItems.id, item.id));
  return { outcome: "owner_keeps" };
}

/**
 * What the record of the key decides before anything is written: one this
 * load has with what the item says is kept; one the owner changed or deleted
 * stays as they left it, with this load; an untouched one of an earlier load
 * with the same content moves to this load. Undefined leaves the write to the
 * caller: there's no record, or an untouched one holds other content, an
 * earlier load's or what an earlier attempt of this load wrote from a template
 * a release has changed since.
 */
async function settleExistingItem(tx: DatabaseTransaction, found: Extract<FoundKey, { stopped: false }>, item: RenderedStarterItem): Promise<ItemStep | undefined> {
  const { existing, load } = found;
  if (!existing) return undefined;
  if (isSettled(load, existing, item)) return { outcome: "kept" };
  if (!found.state?.untouched) return existing.loadId === load.id ? { outcome: "kept" } : await keepOwnersItem(tx, load, existing);
  if (existing.contentSha256 !== item.sha256) return undefined;
  await adoptItem(tx, load, existing, item);
  return { outcome: "kept" };
}

/**
 * Whether the business has an active entry or rule of its own under this
 * title, which a starter one never comes beside: the receptionist would have
 * two answers to one question. It is how an answer the owner kept when their
 * starter knowledge was removed isn't added a second time when they add the
 * industry again. One a load wrote doesn't count: this load takes its place.
 */
async function hasOwnTitle(tx: DatabaseTransaction, businessId: string, item: Extract<RowItem, { kind: "snippet" | "rule" }>): Promise<boolean> {
  const table = item.kind === "snippet" ? knowledgeSnippets : agentRules;
  const [own] = await tx.select({ id: table.id }).from(table)
    .where(and(eq(table.businessId, businessId), eq(table.active, true), sql`lower(${table.title}) = lower(${item.title})`, sql`not exists (select 1 from starter_knowledge_items starter_item where starter_item.business_id = ${table.businessId} and starter_item.target_id = ${table.id})`)).limit(1);
  return own !== undefined;
}

/**
 * Puts a rule this load just added in its place in the template's order: right
 * after the nearest rule before it in the template that the business has from
 * this load, or ahead of all the business's rules when there's none, so the
 * safety rule is the first the receptionist reads. No other rule moves, so a
 * load started again, or one that keeps an earlier load's rules, leaves the
 * order the owner gave the rest. It runs as the rule is added, never again.
 */
async function placeNewStarterRule(tx: DatabaseTransaction, input: { businessId: string; load: StarterKnowledgeLoad; ruleKeys: readonly string[]; key: string; ruleId: string }): Promise<void> {
  const earlierKeys = input.ruleKeys.slice(0, Math.max(input.ruleKeys.indexOf(input.key), 0));
  const earlier = earlierKeys.length
    ? await tx.select({ itemKey: starterKnowledgeItems.itemKey, targetId: starterKnowledgeItems.targetId }).from(starterKnowledgeItems)
      .where(and(eq(starterKnowledgeItems.businessId, input.businessId), eq(starterKnowledgeItems.loadId, input.load.id), eq(starterKnowledgeItems.targetKind, "rule"), inArray(starterKnowledgeItems.itemKey, earlierKeys)))
    : [];
  const rules = (await listAgentRulesInTransaction(tx, { businessId: input.businessId })).map((rule) => rule.id);
  const others = rules.filter((id) => id !== input.ruleId);
  // Where the nearest earlier one still is, or -1.
  const after = [...earlierKeys].reverse().map((key) => others.indexOf(earlier.find((item) => item.itemKey === key)?.targetId ?? "")).find((index) => index >= 0) ?? -1;
  const order = [...others.slice(0, after + 1), input.ruleId, ...others.slice(after + 1)];
  if (order.every((id, index) => rules[index] === id)) return;
  await reorderAgentRulesInTransaction(tx, { businessId: input.businessId, ruleIds: order });
}

async function writeStarterRow(tx: DatabaseTransaction, input: ItemInput & { item: RowItem }, found: Extract<FoundKey, { stopped: false }>): Promise<ItemStep> {
  const { businessId, item } = input;
  const { existing } = found;
  // An untouched item whose content changed is rewritten in place, so its id stays.
  if (existing) {
    if (item.kind === "snippet") await updateKnowledgeSnippetInTransaction(tx, { businessId, snippetId: existing.targetId, title: item.title, content: item.content, priority: item.priority });
    else if (item.kind === "rule") await updateAgentRuleInTransaction(tx, { businessId, ruleId: existing.targetId, title: item.title, content: item.content });
    else await updateServiceInTransaction(tx, { businessId, serviceId: existing.targetId, name: item.title, description: item.description, durationMinutes: item.durationMinutes });
    await adoptItem(tx, found.load, existing, item);
    return { outcome: "written" };
  }
  let targetId: string;
  if (item.kind !== "service" && await hasOwnTitle(tx, businessId, item)) return { outcome: "skipped", reason: item.kind === "snippet" ? "entry_exists" : "rule_exists" };
  if (item.kind === "snippet") {
    targetId = (await createKnowledgeSnippetInTransaction(tx, { businessId, title: item.title, content: item.content, tags: item.tags, priority: item.priority, active: true })).id;
  } else if (item.kind === "rule") {
    targetId = (await insertAgentRuleInTransaction(tx, { businessId, title: item.title, content: item.content, active: true })).id;
    await placeNewStarterRule(tx, { businessId, load: found.load, ruleKeys: input.ruleKeys, key: item.key, ruleId: targetId });
  } else {
    // A suggestion never takes the place of a service the business already has.
    const [clash] = await tx.select({ id: services.id }).from(services)
      .where(and(eq(services.businessId, businessId), isNull(services.deletedAt), or(eq(services.slug, item.slug), sql`lower(${services.name}) = lower(${item.title})`))).limit(1);
    if (clash) return { outcome: "skipped", reason: "service_exists" };
    targetId = (await insertServiceInTransaction(tx, { businessId, name: item.title, slug: item.slug, durationMinutes: item.durationMinutes, description: item.description, active: false })).id;
  }
  await tx.insert(starterKnowledgeItems).values({ businessId, loadId: found.load.id, itemKey: item.key, targetKind: item.kind, targetId, managed: item.managed, version: found.load.version, contentSha256: item.sha256 });
  return { outcome: "written" };
}

/**
 * A guide, as an owner's upload of a Markdown file: recorded as pending, its
 * bytes stored, then completed, which checks the plan's knowledge storage and
 * queues its extraction. A copy left pending by a stopped load expires with
 * every other unfinished upload.
 */
async function writeStarterGuide(context: DomainContext, input: ItemInput & { item: GuideItem }, storage: BinaryStorageProvider): Promise<ItemStep> {
  const { businessId, item } = input;
  const body = new TextEncoder().encode(item.markdown);
  const checksum = createHash("sha256").update(body).digest("base64");
  const upload = { businessId, purpose: "knowledge", fileName: item.fileName, contentType: GUIDE_CONTENT_TYPE, length: body.byteLength, checksum };
  const prepared = await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx): Promise<ItemStep | { planned: { objectId: string; key: string } }> => {
    const found = await findItemKey(tx, input);
    if (found.stopped) return { outcome: "stopped" };
    const settled = await settleExistingItem(tx, found, item);
    if (settled) return settled;
    const planned = planUpload(upload);
    await insertPendingUploadInTransaction(tx, { ...upload, ...planned });
    return { planned };
  });
  if (!("planned" in prepared)) return prepared;
  await storage.putObject({ key: prepared.planned.key, body, contentType: GUIDE_CONTENT_TYPE });
  try {
    const { planned } = prepared;
    return await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx): Promise<ItemStep> => {
      const found = await findItemKey(tx, input);
      if (found.stopped) return { outcome: "stopped" };
      // What happened to the key while the file was being stored.
      const settled = await settleExistingItem(tx, found, item);
      if (settled) return settled;
      // The old copy goes first, so the plan's storage check counts the new one in its place.
      if (found.existing) {
        await deleteKnowledgeDocumentInTransaction(tx, { businessId, documentId: found.existing.targetId });
        await tx.delete(starterKnowledgeItems).where(eq(starterKnowledgeItems.id, found.existing.id));
      }
      const documentId = await completeUploadInTransaction(tx, { businessId, objectId: planned.objectId, purpose: "knowledge", fileName: item.fileName, metadata: { length: body.byteLength, contentType: GUIDE_CONTENT_TYPE, checksum }, title: item.title, tags: [STARTER_TAG] });
      if (!documentId) throw new Error("The starter guide could not be recorded as a document.");
      await tx.insert(starterKnowledgeItems).values({ businessId, loadId: found.load.id, itemKey: item.key, targetKind: "document", targetId: documentId, storageObjectId: planned.objectId, managed: false, version: found.load.version, contentSha256: item.sha256 });
      return { outcome: "written" };
    });
  } catch (error) {
    if (error instanceof KnowledgeStorageLimitError) return { outcome: "failed", reason: "knowledge_storage_full" };
    throw error;
  }
}

async function writeStarterItem(context: DomainContext, input: ItemInput, storage: BinaryStorageProvider): Promise<ItemStep> {
  const { item } = input;
  if (item.kind === "document") return await writeStarterGuide(context, { ...input, item }, storage);
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const found = await findItemKey(tx, input);
    if (found.stopped) return { outcome: "stopped" };
    return await settleExistingItem(tx, found, item) ?? await writeStarterRow(tx, { ...input, item }, found);
  });
}

/**
 * Rewrites the load's managed answers that are still untouched from the
 * business's facts as they are now. The template's current text is used, as
 * a new version of the shared answers is meant for every business at once.
 */
export async function refreshManagedStarterItemsInTransaction(tx: DatabaseTransaction, load: StarterKnowledgeLoad): Promise<number> {
  const resolved = resolveStarterTemplate(load.industry, load.locale as StarterTemplateLocale);
  if (!resolved) return 0;
  const items = await tx.select().from(starterKnowledgeItems).where(and(eq(starterKnowledgeItems.businessId, load.businessId), eq(starterKnowledgeItems.loadId, load.id), eq(starterKnowledgeItems.managed, true), eq(starterKnowledgeItems.targetKind, "snippet"))).for("update");
  if (!items.length) return 0;
  const facts = await loadStarterFactsInTransaction(tx, { businessId: load.businessId, locale: resolved.locale });
  if (!facts) return 0;
  const managedOnly = { ...resolved, template: { files: [], rules: [], services: [], entries: resolved.template.entries.filter((entry) => entry.managed) } };
  const rendered = renderStarterItems(managedOnly, facts);
  const states = await starterTargetStatesInTransaction(tx, load.businessId, items);
  let updated = 0;
  for (const item of items) {
    const next = rendered.find((candidate) => candidate.key === item.itemKey);
    if (!next || next.kind !== "snippet" || next.sha256 === item.contentSha256 || !states.get(item.id)?.untouched) continue;
    await updateKnowledgeSnippetInTransaction(tx, { businessId: load.businessId, snippetId: item.targetId, title: next.title, content: next.content, priority: next.priority });
    await tx.update(starterKnowledgeItems).set({ contentSha256: next.sha256, updatedAt: new Date() }).where(eq(starterKnowledgeItems.id, item.id));
    updated += 1;
  }
  return updated;
}

type Tally = { written: number; kept: number; failed: Array<{ key: string; reason: string }>; skipped: Array<{ key: string; reason: string }> };

async function finishStarterLoad(context: DomainContext, input: { businessId: string; loadId: string; tally: Tally }): Promise<StarterLoadResult> {
  const { tally } = input;
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const load = await lockLoad(tx, input);
    if (!load || load.status !== "loading") return { status: "stopped", written: tally.written, kept: tally.kept, deleted: 0, failed: tally.failed.length };
    // An item that couldn't take the place of an earlier load's, as a guide past the plan's storage: the earlier one
    // stays, its record now this load's, so it isn't let go below and the next try replaces it.
    for (const failure of tally.failed) {
      const [earlier] = await tx.select({ id: starterKnowledgeItems.id }).from(starterKnowledgeItems)
        .where(and(eq(starterKnowledgeItems.businessId, input.businessId), eq(starterKnowledgeItems.itemKey, failure.key), ne(starterKnowledgeItems.loadId, load.id))).orderBy(desc(starterKnowledgeItems.createdAt)).limit(1);
      if (earlier) await tx.update(starterKnowledgeItems).set({ loadId: load.id, updatedAt: new Date() }).where(eq(starterKnowledgeItems.id, earlier.id));
    }
    // What earlier loads wrote and this one didn't take over: deleted while untouched, else left to the owner.
    const released = await releaseStarterItemsInTransaction(tx, { businessId: input.businessId, exceptLoadId: load.id });
    // The owner's changed items this load took over from earlier ones and left as they were.
    const mine = await tx.select().from(starterKnowledgeItems).where(and(eq(starterKnowledgeItems.businessId, input.businessId), eq(starterKnowledgeItems.loadId, load.id))).orderBy(asc(starterKnowledgeItems.createdAt), asc(starterKnowledgeItems.id));
    const states = await starterTargetStatesInTransaction(tx, input.businessId, mine);
    const keptHere = mine.flatMap((item) => {
      const state = states.get(item.id);
      return state?.exists && !state.untouched && state.title ? [state.title] : [];
    });
    // A fact that changed while the load ran.
    await refreshManagedStarterItemsInTransaction(tx, load);
    const status = tally.failed.length ? "partial" : "loaded";
    const outcome: StarterKnowledgeOutcome = { written: tally.written, kept: tally.kept, deleted: released.deleted, ownerKept: [...keptHere, ...released.ownerKept], ...(tally.failed.length ? { failed: tally.failed } : {}), ...(tally.skipped.length ? { skipped: tally.skipped } : {}) };
    await tx.update(starterKnowledgeLoads).set({ status, outcome, error: tally.failed.length ? `${tally.failed.length} of the starter items couldn't be added.` : null, loadedAt: new Date(), updatedAt: new Date() }).where(eq(starterKnowledgeLoads.id, load.id));
    await recordProductEventInTransaction(tx, { name: "knowledge.starter_loaded", distinctId: getPostHogDistinctIdForBusinessSystem(input.businessId), businessId: input.businessId, actorType: "worker", properties: { industry: load.industry, status, version: load.version, locale: load.locale, origin: load.origin, written: tally.written, kept: tally.kept, failed: tally.failed.length } });
    return { status, written: tally.written, kept: tally.kept, deleted: released.deleted, failed: tally.failed.length };
  });
}

/**
 * The knowledge.loadStarter job: writes every item of a queued or loading
 * load, then lets go of what earlier loads wrote that this one didn't take
 * over, and marks it loaded, or partial when some items couldn't be written,
 * such as guides past the plan's knowledge storage. Skipped for a load that
 * was removed, replaced or already finished.
 */
export async function loadStarterKnowledge(context: DomainContext, input: { businessId: string; loadId: string }, storage: BinaryStorageProvider): Promise<StarterLoadResult> {
  const none: StarterLoadResult = { status: "skipped", written: 0, kept: 0, deleted: 0, failed: 0 };
  const start = await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const load = await lockLoad(tx, input);
    if (!load || (load.status !== "queued" && load.status !== "loading")) return null;
    const resolved = resolveStarterTemplate(load.industry, load.locale as StarterTemplateLocale);
    if (!resolved) {
      await tx.update(starterKnowledgeLoads).set({ status: "failed", error: "This industry has no starter knowledge any more.", updatedAt: new Date() }).where(eq(starterKnowledgeLoads.id, load.id));
      return null;
    }
    const facts = await loadStarterFactsInTransaction(tx, { businessId: input.businessId, locale: resolved.locale });
    if (!facts) return null;
    // The template may have moved on since the request: the load records what it applies.
    await tx.update(starterKnowledgeLoads).set({ status: "loading", version: resolved.version, locale: resolved.locale, error: null, updatedAt: new Date() }).where(eq(starterKnowledgeLoads.id, load.id));
    return renderStarterItems(resolved, facts);
  });
  if (!start) return none;
  const tally: Tally = { written: 0, kept: 0, failed: [], skipped: [] };
  const ruleKeys = start.filter((item) => item.kind === "rule").map((item) => item.key);
  for (const item of start) {
    const step = await writeStarterItem(context, { businessId: input.businessId, loadId: input.loadId, item, ruleKeys }, storage);
    if (step.outcome === "stopped") return { ...none, status: "stopped", written: tally.written, kept: tally.kept };
    if (step.outcome === "written") tally.written += 1;
    else if (step.outcome === "kept") tally.kept += 1;
    else if (step.outcome === "failed") tally.failed.push({ key: item.key, reason: step.reason });
    else if (step.outcome === "skipped") tally.skipped.push({ key: item.key, reason: step.reason });
  }
  return await finishStarterLoad(context, { ...input, tally });
}

/** Marks a load failed once the worker gives up on it, so the Knowledge page offers to try again. */
export async function markStarterKnowledgeLoadFailed(context: DomainContext, input: { businessId: string; loadId: string; error: string }): Promise<void> {
  await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    await tx.update(starterKnowledgeLoads).set({ status: "failed", error: input.error, updatedAt: new Date() })
      .where(and(eq(starterKnowledgeLoads.id, input.loadId), eq(starterKnowledgeLoads.businessId, input.businessId), inArray(starterKnowledgeLoads.status, ["queued", "loading"])));
  });
}

/**
 * The knowledge.refreshStarterFacts job: rewrites the untouched managed
 * answers of the business's starter knowledge from its facts, including those
 * a failed load wrote before it stopped. The number rewritten, or null without
 * starter knowledge or while a load is queued or running, which reads the
 * facts again as it finishes.
 */
export async function refreshStarterFacts(context: DomainContext, input: { businessId: string }): Promise<number | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    await lockStarterBusinessInTransaction(tx, input.businessId);
    const load = await liveStarterLoadInTransaction(tx, input.businessId, { lock: true });
    if (!load || load.status === "queued" || load.status === "loading") return null;
    return await refreshManagedStarterItemsInTransaction(tx, load);
  });
}

/**
 * The knowledge.upgradeStarter job, which an operator's upgrade queues for the
 * business's turn: queues the industry's current template, planned as things
 * stand now. Starter knowledge removed, moved to another industry, being added
 * or already current is left as it is.
 */
export async function runStarterKnowledgeUpgrade(context: DomainContext, input: { businessId: string; industry: string }): Promise<{ queued: boolean; reason: StarterKnowledgeUpgradeResult["reason"] | "industry_changed" }> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    await lockStarterBusinessInTransaction(tx, input.businessId);
    const live = await liveStarterLoadInTransaction(tx, input.businessId);
    if (live && live.industry !== input.industry) return { queued: false, reason: "industry_changed" };
    const { queued, reason } = await upgradeStarterKnowledgeInTransaction(tx, { businessId: input.businessId });
    return { queued, reason };
  });
}
