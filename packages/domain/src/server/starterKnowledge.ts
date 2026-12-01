import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";

import { agentRules, businesses, businessHours, businessPublicProfiles, enqueueOutbox, knowledgeDocuments, knowledgeSnippets, phoneNumbers, services, starterKnowledgeItems, starterKnowledgeLoads, withBusinessTransaction, type DatabaseTransaction, type StarterKnowledgeLoadStatus, type StarterKnowledgeOrigin, type StarterKnowledgeOutcome, type StarterKnowledgeTargetKind } from "@lobbystack/db";
import { findStarterIndustry, formatStarterHours, formatStarterPhone, renderStarterText, resolveStarterTemplate, starterTemplateLocale, type ResolvedStarterTemplate, type StarterFacts, type StarterTemplateLocale } from "@lobbystack/starter-knowledge";
import { getPostHogDistinctIdForBusinessSystem } from "@lobbystack/telemetry";

import { requireBusinessAdmin, requireBusinessMembership } from "../authz";
import { deleteServiceInTransaction } from "./catalog";
import type { DomainContext } from "./context";
import { deleteKnowledgeDocumentInTransaction, deleteKnowledgeSnippetInTransaction } from "./knowledge";
import { recordProductEventInTransaction } from "./productEvents";
import { FAQ_TAG } from "./publicApi/resources";
import { deleteAgentRuleInTransaction } from "./rules";
import { isStarterIndustryOffered } from "./starterKnowledgeOffer";
import { liveStarterLoadInTransaction, lockStarterBusinessInTransaction, starterHashes } from "./starterKnowledgeTracking";

// Industry starter knowledge (docs/features/starter-knowledge.md). An owner
// picks an industry, at the end of onboarding or on the Knowledge page, and
// the worker writes that industry's template for the business: guides as
// uploaded Markdown documents, FAQs and text entries, rules, and suggested
// services switched off, each through the function an upload, an FAQ, a rule
// or a service already takes (starterKnowledgeLoader.ts). Each item it writes
// is recorded with the SHA-256 of what it wrote. An item still as written is
// the template's, and follows a new version, new facts or the owner removing
// it; one the owner changed, switched on or off, limited to some receptionists
// or deleted is theirs, and nothing here touches it again.

export { isStarterIndustryOffered, listOfferedStarterIndustries, offeredStarterIndustryKeys, starterIndustryOffer } from "./starterKnowledgeOffer";
export { isOwnKnowledgeDocument, isOwnKnowledgeSnippet, isStarterKnowledgeEnabled, queueStarterFactsRefreshInTransaction, starterHashes } from "./starterKnowledgeTracking";

/** The tag on every starter document and text entry, which the Knowledge page shows as a badge. */
export const STARTER_TAG = "starter";

export type StarterKnowledgeLoad = typeof starterKnowledgeLoads.$inferSelect;
export type StarterKnowledgeItem = typeof starterKnowledgeItems.$inferSelect;

/** One item of a template, rendered for a business: what the loader writes, and the SHA-256 it records. */
type RenderedBase = { key: string; title: string; managed: boolean; sha256: string };
export type RenderedStarterItem =
  | (RenderedBase & { kind: "document"; fileName: string; markdown: string })
  | (RenderedBase & { kind: "snippet"; content: string; tags: string[]; priority: number })
  | (RenderedBase & { kind: "rule"; content: string })
  | (RenderedBase & { kind: "service"; slug: string; description: string; durationMinutes: number });

export function starterKnowledgeError(status: number, code: string, message: string): Error & { status: number; code: string } {
  return Object.assign(new Error(message), { status, code });
}

/** The refusal for an industry that doesn't exist, or that this deployment doesn't offer. */
export const unknownStarterIndustryError = () => starterKnowledgeError(400, "unknown_industry", "There's no starter knowledge for that industry.");

/** Whether an error is that refusal. */
export function isUnknownStarterIndustryError(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === "unknown_industry";
}

/**
 * The facts the managed answers are written from: the name, the number the
 * receptionist gives out (picked as the snapshot picks it), the website, the
 * public page's email and city while that page is published, and the opening
 * hours as a sentence in the template's language. What an owner typed into a
 * page they haven't published is a draft, which callers aren't told. Null
 * when the business doesn't exist.
 */
export async function loadStarterFactsInTransaction(tx: DatabaseTransaction, input: { businessId: string; locale: StarterTemplateLocale }): Promise<StarterFacts | null> {
  const [business] = await tx.select({ name: businesses.name, websiteUrl: businesses.websiteUrl }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
  if (!business) return null;
  const [number] = await tx.select({ e164: phoneNumbers.e164 }).from(phoneNumbers)
    .where(and(eq(phoneNumbers.businessId, input.businessId), eq(phoneNumbers.status, "active"), eq(phoneNumbers.voiceEnabled, true)))
    .orderBy(desc(phoneNumbers.createdAt), asc(phoneNumbers.id)).limit(1);
  const [page] = await tx.select({ email: businessPublicProfiles.publicEmail, city: businessPublicProfiles.city }).from(businessPublicProfiles).where(and(eq(businessPublicProfiles.businessId, input.businessId), eq(businessPublicProfiles.published, true))).limit(1);
  const hours = await tx.select({ dayOfWeek: businessHours.dayOfWeek, openMinutes: businessHours.openMinutes, closeMinutes: businessHours.closeMinutes }).from(businessHours).where(eq(businessHours.businessId, input.businessId));
  return {
    name: business.name,
    phone: number ? formatStarterPhone(number.e164) : undefined,
    email: page?.email,
    website: business.websiteUrl,
    city: page?.city,
    hours: formatStarterHours(hours, input.locale),
  };
}

/**
 * Every item of a template, in the order the loader writes them: rules first,
 * so the safety rule is in place before anything else, then the managed
 * answers and the other entries, the guides, and the suggested services.
 */
export function renderStarterItems(resolved: ResolvedStarterTemplate, facts: StarterFacts): RenderedStarterItem[] {
  const phrase = resolved.industry.phrases[resolved.locale];
  const { template } = resolved;
  return [
    ...template.rules.map((rule): RenderedStarterItem => ({ key: rule.key, kind: "rule", title: rule.title.trim(), content: rule.content.trim(), managed: false, sha256: starterHashes.rule(rule.title, rule.content) })),
    ...template.entries.map((entry): RenderedStarterItem => {
      const title = entry.managed ? renderStarterText(entry.title, facts, phrase, resolved.locale) : entry.title.trim();
      const content = entry.managed ? renderStarterText(entry.content, facts, phrase, resolved.locale) : entry.content.trim();
      const tags = entry.kind === "faq" ? [FAQ_TAG, STARTER_TAG] : [STARTER_TAG];
      return { key: entry.key, kind: "snippet", title, content, tags, priority: entry.priority, managed: entry.managed, sha256: starterHashes.snippet(title, content, entry.priority) };
    }),
    ...template.files.map((file): RenderedStarterItem => ({ key: file.key, kind: "document", title: file.title.trim(), fileName: file.path.split("/").pop() ?? file.path, markdown: file.content, managed: false, sha256: starterHashes.document(file.title, file.content) })),
    ...template.services.map((service): RenderedStarterItem => ({ key: service.key, kind: "service", title: service.name.trim(), slug: service.slug, description: service.description.trim(), durationMinutes: service.durationMinutes, managed: false, sha256: starterHashes.service(service.name, service.description, service.durationMinutes) })),
  ];
}

/** Where an item's target stands: untouched while it is as the loader wrote it, else the owner's; gone when it was deleted. */
export type StarterTargetState = { untouched: boolean; exists: boolean; title: string | null };

/**
 * Reads the targets of these items and tells, for each item by its id, whether
 * it is untouched: still there, with the content written, switched as the
 * loader left it (a document, an entry and a rule on, a service off) and for
 * every receptionist. Anything else is the owner's change.
 */
export async function starterTargetStatesInTransaction(tx: DatabaseTransaction, businessId: string, items: readonly StarterKnowledgeItem[]): Promise<Map<string, StarterTargetState>> {
  const ids = (kind: StarterKnowledgeTargetKind) => items.filter((item) => item.targetKind === kind).map((item) => item.targetId);
  const documentIds = ids("document");
  const snippetIds = ids("snippet");
  const ruleIds = ids("rule");
  const serviceIds = ids("service");
  const documents = documentIds.length ? await tx.select({ id: knowledgeDocuments.id, title: knowledgeDocuments.title, active: knowledgeDocuments.active, audience: knowledgeDocuments.audience, storageObjectId: knowledgeDocuments.storageObjectId }).from(knowledgeDocuments).where(and(eq(knowledgeDocuments.businessId, businessId), inArray(knowledgeDocuments.id, documentIds))) : [];
  const snippets = snippetIds.length ? await tx.select({ id: knowledgeSnippets.id, title: knowledgeSnippets.title, content: knowledgeSnippets.content, priority: knowledgeSnippets.priority, active: knowledgeSnippets.active, audience: knowledgeSnippets.audience }).from(knowledgeSnippets).where(and(eq(knowledgeSnippets.businessId, businessId), inArray(knowledgeSnippets.id, snippetIds))) : [];
  const rules = ruleIds.length ? await tx.select({ id: agentRules.id, title: agentRules.title, content: agentRules.content, active: agentRules.active }).from(agentRules).where(and(eq(agentRules.businessId, businessId), inArray(agentRules.id, ruleIds))) : [];
  const serviceRows = serviceIds.length ? await tx.select({ id: services.id, name: services.name, description: services.description, durationMinutes: services.durationMinutes, active: services.active, deletedAt: services.deletedAt }).from(services).where(and(eq(services.businessId, businessId), inArray(services.id, serviceIds))) : [];
  const states = new Map<string, StarterTargetState>();
  for (const item of items) {
    const sameHash = (hash: string) => hash === item.contentSha256;
    let state: StarterTargetState = { untouched: false, exists: false, title: null };
    if (item.targetKind === "document") {
      const row = documents.find((document) => document.id === item.targetId);
      if (row) state = { exists: true, title: row.title, untouched: row.active && row.audience === "everyone" && row.storageObjectId === item.storageObjectId };
    } else if (item.targetKind === "snippet") {
      const row = snippets.find((snippet) => snippet.id === item.targetId);
      if (row) state = { exists: true, title: row.title, untouched: row.active && row.audience === "everyone" && sameHash(starterHashes.snippet(row.title, row.content, row.priority)) };
    } else if (item.targetKind === "rule") {
      const row = rules.find((rule) => rule.id === item.targetId);
      if (row) state = { exists: true, title: row.title, untouched: row.active && sameHash(starterHashes.rule(row.title, row.content)) };
    } else {
      const row = serviceRows.find((service) => service.id === item.targetId && !service.deletedAt);
      if (row) state = { exists: true, title: row.name, untouched: !row.active && sameHash(starterHashes.service(row.name, row.description, row.durationMinutes)) };
    }
    states.set(item.id, state);
  }
  return states;
}

/** Deletes an item's target with the function the dashboard and the API delete one with. */
export async function deleteStarterTargetInTransaction(tx: DatabaseTransaction, businessId: string, item: StarterKnowledgeItem): Promise<void> {
  if (item.targetKind === "document") await deleteKnowledgeDocumentInTransaction(tx, { businessId, documentId: item.targetId });
  else if (item.targetKind === "snippet") await deleteKnowledgeSnippetInTransaction(tx, { businessId, snippetId: item.targetId });
  else if (item.targetKind === "rule") await deleteAgentRuleInTransaction(tx, { businessId, ruleId: item.targetId });
  else await deleteServiceInTransaction(tx, { businessId, serviceId: item.targetId });
}

/**
 * Lets go of the business's items, all of them or all but one load's: an
 * untouched one's target is deleted, a changed one stays the owner's, now
 * without its starter record, and one already deleted only loses its record.
 */
export async function releaseStarterItemsInTransaction(tx: DatabaseTransaction, input: { businessId: string; exceptLoadId?: string }): Promise<{ deleted: number; ownerKept: string[] }> {
  const items = await tx.select().from(starterKnowledgeItems)
    .where(and(eq(starterKnowledgeItems.businessId, input.businessId), ...(input.exceptLoadId ? [ne(starterKnowledgeItems.loadId, input.exceptLoadId)] : [])))
    .orderBy(asc(starterKnowledgeItems.createdAt), asc(starterKnowledgeItems.id)).for("update");
  if (!items.length) return { deleted: 0, ownerKept: [] };
  const states = await starterTargetStatesInTransaction(tx, input.businessId, items);
  let deleted = 0;
  const ownerKept: string[] = [];
  for (const item of items) {
    const state = states.get(item.id);
    if (state?.untouched) {
      await deleteStarterTargetInTransaction(tx, input.businessId, item);
      deleted += 1;
    } else if (state?.exists && state.title) {
      ownerKept.push(state.title);
    }
  }
  await tx.delete(starterKnowledgeItems).where(and(eq(starterKnowledgeItems.businessId, input.businessId), inArray(starterKnowledgeItems.id, items.map((item) => item.id))));
  return { deleted, ownerKept };
}

/**
 * How long a load may stay queued or loading untouched before it counts as
 * stalled. The worker adds one in a minute or two and marks it failed when it
 * gives up, so one this old lost its job, or its worker died before it could
 * say so.
 */
export const STARTER_LOAD_STALLED_MS = 10 * 60_000;

/** Whether nothing has happened to a queued or loading load for so long that it can be tried again. */
export function isStarterLoadStalled(load: Pick<StarterKnowledgeLoad, "status" | "updatedAt">, now = Date.now()): boolean {
  return (load.status === "queued" || load.status === "loading") && now - load.updatedAt.getTime() > STARTER_LOAD_STALLED_MS;
}

/** What the Knowledge page, the API and lobbystack starter status show. */
export type StarterKnowledgeView = {
  /** The industry picked, which stays when its starter knowledge is removed. */
  industry: string | null;
  load: null | {
    id: string;
    industry: string;
    version: number;
    /** The industry's template version now, higher than version when an upgrade is waiting. */
    latestVersion: number | null;
    locale: string;
    status: StarterKnowledgeLoadStatus;
    /** True for a queued or loading load nothing has happened to for ten minutes, which the same request tries again. */
    stalled: boolean;
    origin: StarterKnowledgeOrigin;
    error: string | null;
    outcome: StarterKnowledgeOutcome;
    reviewedAt: Date | null;
    loadedAt: Date | null;
    createdAt: Date;
    items: Array<{ key: string; kind: StarterKnowledgeTargetKind; targetId: string; managed: boolean; title: string | null; changed: boolean }>;
  };
};

export async function getStarterKnowledgeInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<StarterKnowledgeView> {
  const [business] = await tx.select({ industry: businesses.industry }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
  const load = await liveStarterLoadInTransaction(tx, input.businessId);
  if (!load) return { industry: business?.industry ?? null, load: null };
  const items = await tx.select().from(starterKnowledgeItems).where(and(eq(starterKnowledgeItems.businessId, input.businessId), eq(starterKnowledgeItems.loadId, load.id))).orderBy(asc(starterKnowledgeItems.createdAt), asc(starterKnowledgeItems.id));
  const states = await starterTargetStatesInTransaction(tx, input.businessId, items);
  return {
    industry: business?.industry ?? null,
    load: {
      id: load.id,
      industry: load.industry,
      version: load.version,
      latestVersion: findStarterIndustry(load.industry)?.version ?? null,
      locale: load.locale,
      status: load.status,
      stalled: isStarterLoadStalled(load),
      origin: load.origin,
      error: load.error,
      outcome: load.outcome,
      reviewedAt: load.reviewedAt,
      loadedAt: load.loadedAt,
      createdAt: load.createdAt,
      // Deleted ones are left out: the owner's deletion is the end of them.
      items: items.flatMap((item) => {
        const state = states.get(item.id);
        return state?.exists ? [{ key: item.itemKey, kind: item.targetKind, targetId: item.targetId, managed: item.managed, title: state.title, changed: !state.untouched }] : [];
      }),
    },
  };
}

export async function getStarterKnowledge(context: DomainContext, input: { userId: string; businessId: string }): Promise<StarterKnowledgeView> {
  return await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessMembership(tx, input);
    return await getStarterKnowledgeInTransaction(tx, input);
  });
}

export type StarterKnowledgeRequest = {
  businessId: string;
  industry: string;
  origin: StarterKnowledgeOrigin;
  requestedByUserId?: string | null | undefined;
};

async function queueStarterLoad(tx: DatabaseTransaction, load: StarterKnowledgeLoad, attempt: string): Promise<void> {
  await enqueueOutbox(tx, {
    topic: "knowledge.loadStarter",
    businessId: load.businessId,
    aggregateType: "starter_knowledge_load",
    aggregateId: load.id,
    dedupeKey: `starter-knowledge:${load.id}:${attempt}`,
    payload: { loadId: load.id },
  });
}

/**
 * Picks the industry for the business and queues its starter knowledge in the
 * call language's template, or English. The same industry, version and
 * language as the live load changes nothing, except that a failed, partial or
 * stalled load is tried again from where it stopped; anything else replaces
 * it, and the worker then updates what the two share and lets go of the rest.
 * An industry the deployment doesn't offer (starterKnowledgeOffer.ts) is
 * refused like one that doesn't exist, except for the business that already
 * has it, which may try it again or add it back, and for an operator's
 * upgrade. Callers authorize first.
 */
export async function requestStarterKnowledgeInTransaction(tx: DatabaseTransaction, input: StarterKnowledgeRequest): Promise<{ load: StarterKnowledgeLoad; queued: boolean }> {
  const industry = findStarterIndustry(input.industry);
  if (!industry) throw unknownStarterIndustryError();
  // The business row's lock makes two requests for one business take turns.
  const [business] = await tx.select({ defaultLocale: businesses.defaultLocale, industry: businesses.industry }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1).for("update");
  if (!business) throw starterKnowledgeError(404, "not_found", "Business not found.");
  if (input.origin !== "upgrade" && business.industry !== industry.key && !isStarterIndustryOffered(industry.key)) throw unknownStarterIndustryError();
  if (business.industry !== industry.key) await tx.update(businesses).set({ industry: industry.key, updatedAt: new Date() }).where(eq(businesses.id, input.businessId));
  const locale = starterTemplateLocale(industry, business.defaultLocale);
  const live = await liveStarterLoadInTransaction(tx, input.businessId, { lock: true });
  if (live && live.industry === industry.key && live.version === industry.version && live.locale === locale) {
    if (live.status !== "failed" && live.status !== "partial" && !isStarterLoadStalled(live)) return { load: live, queued: false };
    const [retried] = await tx.update(starterKnowledgeLoads).set({ status: "queued", error: null, updatedAt: new Date() }).where(eq(starterKnowledgeLoads.id, live.id)).returning();
    await queueStarterLoad(tx, retried!, `retry:${Date.now()}`);
    return { load: retried!, queued: true };
  }
  if (live) await tx.update(starterKnowledgeLoads).set({ status: "replaced", updatedAt: new Date() }).where(eq(starterKnowledgeLoads.id, live.id));
  const [load] = await tx.insert(starterKnowledgeLoads).values({ businessId: input.businessId, industry: industry.key, version: industry.version, locale, origin: input.origin, requestedByUserId: input.requestedByUserId ?? null }).returning();
  if (!load) throw new Error("The starter knowledge load could not be recorded.");
  await queueStarterLoad(tx, load, "first");
  return { load, queued: true };
}

/** Applies an industry's starter knowledge for an owner or admin. */
export async function applyStarterKnowledge(context: DomainContext, input: { userId: string; businessId: string; industry: string; origin: StarterKnowledgeOrigin }): Promise<StarterKnowledgeView> {
  return await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    await requestStarterKnowledgeInTransaction(tx, { businessId: input.businessId, industry: input.industry, origin: input.origin, requestedByUserId: input.userId });
    return await getStarterKnowledgeInTransaction(tx, input);
  });
}

/**
 * Removes the business's starter knowledge: what is untouched is deleted, what
 * the owner changed stays theirs. The industry stays picked. A load still
 * running stops at its next item. Null without starter knowledge.
 */
export async function removeStarterKnowledgeInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<{ load: StarterKnowledgeLoad; deleted: number; ownerKept: string[] } | null> {
  await lockStarterBusinessInTransaction(tx, input.businessId);
  const live = await liveStarterLoadInTransaction(tx, input.businessId, { lock: true });
  if (!live) return null;
  const released = await releaseStarterItemsInTransaction(tx, { businessId: input.businessId });
  const [load] = await tx.update(starterKnowledgeLoads).set({ status: "removed", outcome: { ...live.outcome, deleted: released.deleted, ownerKept: released.ownerKept }, updatedAt: new Date() }).where(eq(starterKnowledgeLoads.id, live.id)).returning();
  await recordProductEventInTransaction(tx, { name: "knowledge.starter_removed", distinctId: getPostHogDistinctIdForBusinessSystem(input.businessId), businessId: input.businessId, actorType: "system", properties: { industry: live.industry, version: live.version, status: live.status, deleted: released.deleted, ownerKept: released.ownerKept.length } });
  return { load: load!, ...released };
}

export async function removeStarterKnowledge(context: DomainContext, input: { userId: string; businessId: string }): Promise<{ deleted: number; ownerKept: string[] }> {
  return await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    const removed = await removeStarterKnowledgeInTransaction(tx, input);
    if (!removed) throw starterKnowledgeError(404, "not_found", "This business has no starter knowledge.");
    return { deleted: removed.deleted, ownerKept: removed.ownerKept };
  });
}

/** Records that someone checked the starter knowledge, which ends the Knowledge page's request to review it. Null without starter knowledge. */
export async function markStarterKnowledgeReviewedInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<StarterKnowledgeLoad | null> {
  const live = await liveStarterLoadInTransaction(tx, input.businessId, { lock: true });
  if (!live) return null;
  if (live.reviewedAt) return live;
  const [load] = await tx.update(starterKnowledgeLoads).set({ reviewedAt: new Date(), updatedAt: new Date() }).where(eq(starterKnowledgeLoads.id, live.id)).returning();
  return load ?? null;
}

export async function markStarterKnowledgeReviewed(context: DomainContext, input: { userId: string; businessId: string }): Promise<StarterKnowledgeView> {
  return await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    if (!await markStarterKnowledgeReviewedInTransaction(tx, input)) throw starterKnowledgeError(404, "not_found", "This business has no starter knowledge.");
    return await getStarterKnowledgeInTransaction(tx, input);
  });
}

export type StarterUpgradeAction = "add" | "update" | "unchanged" | "remove" | "owner_keeps";

/** What applying the industry's current template would do, item by item, without doing it. */
export type StarterKnowledgeUpgradePlan = {
  industry: string;
  version: number;
  latestVersion: number;
  locale: string;
  latestLocale: StarterTemplateLocale;
  upToDate: boolean;
  /** Why it can't be upgraded now, when it can't. */
  blocked: null | "no_starter_knowledge" | "loading" | "industry_retired";
  items: Array<{ key: string; kind: StarterKnowledgeTargetKind; title: string; action: StarterUpgradeAction }>;
};

/**
 * Compares the live load with the industry's current template in the call
 * language, with today's facts, as the loader will: an untouched item is
 * updated or removed, one the owner changed or deleted stays as they left it,
 * and new keys are added. Null without starter knowledge.
 */
export async function planStarterKnowledgeUpgradeInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<StarterKnowledgeUpgradePlan | null> {
  const live = await liveStarterLoadInTransaction(tx, input.businessId);
  if (!live) return null;
  const industry = findStarterIndustry(live.industry);
  const [business] = await tx.select({ defaultLocale: businesses.defaultLocale }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
  const latestLocale = industry ? starterTemplateLocale(industry, business?.defaultLocale) : "en";
  const base = { industry: live.industry, version: live.version, latestVersion: industry?.version ?? live.version, locale: live.locale, latestLocale };
  const resolved = industry ? resolveStarterTemplate(industry.key, latestLocale) : undefined;
  const facts = await loadStarterFactsInTransaction(tx, { businessId: input.businessId, locale: latestLocale });
  if (!resolved || !facts) return { ...base, upToDate: false, blocked: "industry_retired", items: [] };
  const upToDate = live.version === resolved.version && live.locale === resolved.locale;
  if (live.status === "queued" || live.status === "loading") return { ...base, upToDate, blocked: "loading", items: [] };
  const items = await tx.select().from(starterKnowledgeItems).where(eq(starterKnowledgeItems.businessId, input.businessId));
  const states = await starterTargetStatesInTransaction(tx, input.businessId, items);
  const rendered = renderStarterItems(resolved, facts);
  const planned: StarterKnowledgeUpgradePlan["items"] = rendered.map((next) => {
    // The live load's record of the key, else one a load it replaced left before it stopped.
    const current = items.find((item) => item.itemKey === next.key && item.loadId === live.id) ?? items.find((item) => item.itemKey === next.key);
    const state = current ? states.get(current.id) : undefined;
    const action: StarterUpgradeAction = !current ? "add" : !state?.untouched ? "owner_keeps" : current.contentSha256 === next.sha256 ? "unchanged" : "update";
    // One the owner changed goes by the title they gave it.
    return { key: next.key, kind: next.kind, title: action === "owner_keeps" ? state?.title ?? next.title : next.title, action };
  });
  for (const item of items) {
    const state = states.get(item.id);
    if (rendered.some((next) => next.key === item.itemKey) || !state?.exists) continue;
    planned.push({ key: item.itemKey, kind: item.targetKind, title: state.title ?? item.itemKey, action: state.untouched ? "remove" : "owner_keeps" });
  }
  return { ...base, upToDate, blocked: null, items: planned };
}

export type StarterKnowledgeUpgradeResult = { queued: boolean; reason: "queued" | "up_to_date" | NonNullable<StarterKnowledgeUpgradePlan["blocked"]>; load: StarterKnowledgeLoad | null; plan: StarterKnowledgeUpgradePlan | null };

/** Plans the upgrade with the business row locked, as every other change to its starter knowledge takes it, and says why there's nothing to queue, if so. */
async function lockAndPlanUpgrade(tx: DatabaseTransaction, businessId: string): Promise<StarterKnowledgeUpgradeResult> {
  await lockStarterBusinessInTransaction(tx, businessId);
  const plan = await planStarterKnowledgeUpgradeInTransaction(tx, { businessId });
  if (!plan) return { queued: false, reason: "no_starter_knowledge", load: null, plan };
  const load = await liveStarterLoadInTransaction(tx, businessId);
  if (plan.blocked) return { queued: false, reason: plan.blocked, load, plan };
  if (plan.upToDate) return { queued: false, reason: "up_to_date", load, plan };
  return { queued: true, reason: "queued", load, plan };
}

/**
 * Queues the industry's current template now for a business whose starter
 * knowledge is on an older version or another language, as the
 * knowledge.upgradeStarter job does when the business's turn in an operator's
 * upgrade comes. What the owner changed or deleted stays as they left it.
 */
export async function upgradeStarterKnowledgeInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<StarterKnowledgeUpgradeResult> {
  const result = await lockAndPlanUpgrade(tx, input.businessId);
  if (!result.queued || !result.plan) return result;
  const { load } = await requestStarterKnowledgeInTransaction(tx, { businessId: input.businessId, industry: result.plan.industry, origin: "upgrade" });
  return { ...result, load };
}

/**
 * An operator's upgrade, for one business: when its starter knowledge is on an
 * older version or another language, queues knowledge.upgradeStarter for
 * availableAt. Until then it stays as it is, on the Knowledge page too, and
 * the job plans the upgrade again when it runs, so whatever the owner does in
 * between wins. The load the result names is the live one the upgrade will
 * replace. For an operator's platform key only.
 */
export async function scheduleStarterKnowledgeUpgradeInTransaction(tx: DatabaseTransaction, input: { businessId: string; availableAt: Date }): Promise<StarterKnowledgeUpgradeResult> {
  const result = await lockAndPlanUpgrade(tx, input.businessId);
  if (!result.queued || !result.load || !result.plan) return result;
  await enqueueOutbox(tx, {
    topic: "knowledge.upgradeStarter",
    businessId: input.businessId,
    aggregateType: "starter_knowledge_load",
    aggregateId: result.load.id,
    dedupeKey: `starter-upgrade:${result.load.id}:${input.availableAt.getTime()}`,
    availableAt: input.availableAt,
    payload: { industry: result.plan.industry },
  });
  return result;
}
