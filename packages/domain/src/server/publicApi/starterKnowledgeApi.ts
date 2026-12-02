import { sql } from "drizzle-orm";

import { withBusinessTransaction, type StarterKnowledgeTargetKind } from "@lobbystack/db";
import type { ApiStarterIndustry, ApiStarterKnowledge, ApiStarterKnowledgeApply, ApiStarterKnowledgeRemoved, ApiStarterKnowledgeUpgrade, ApiStarterKnowledgeUpgradeCreate } from "@lobbystack/shared";
import { findStarterIndustry } from "@lobbystack/starter-knowledge";

import type { DomainContext } from "../context";
import { getStarterKnowledgeInTransaction, isUnknownStarterIndustryError, listOfferedStarterIndustries, planStarterKnowledgeUpgradeInTransaction, removeStarterKnowledgeInTransaction, requestStarterKnowledgeInTransaction, scheduleStarterKnowledgeUpgradeInTransaction, type StarterKnowledgeUpgradePlan, type StarterKnowledgeView } from "../starterKnowledge";
import { invalidRequest, notFound } from "./errors";
import { audit, inBusiness, type ApiCaller, type PlatformKeyCaller } from "./operations";

// Industry starter knowledge in the v1 API (docs/features/starter-knowledge.md):
// the same loads and the same worker job as onboarding's industry step and the
// Knowledge page, and the operator's upgrade of businesses to an industry's new
// template version. The v1 routes check the deployment's switch, and that an
// operator's platform key asked for an upgrade, before they call these.

type ApiStarterLoad = NonNullable<ApiStarterKnowledge["load"]>;

// The API names an item by what it is in the API: a file source, a knowledge entry, a rule or a service.
const API_KINDS: Record<StarterKnowledgeTargetKind, ApiStarterLoad["items"][number]["kind"]> = {
  document: "file",
  snippet: "entry",
  rule: "rule",
  service: "service",
};

const unknownIndustry = () => invalidRequest("There's no starter knowledge for that industry. GET /starter-knowledge/industries lists the industries on offer.", [{ path: "industry", message: "Not an industry on offer." }]);

function toApiStarterKnowledge(view: StarterKnowledgeView): ApiStarterKnowledge {
  const load = view.load;
  return {
    industry: view.industry,
    load: load && {
      id: load.id,
      industry: load.industry,
      version: load.version,
      latest_version: load.latestVersion,
      language: load.locale,
      // A live load's status is one of these: removed and replaced ones are history.
      status: load.status as ApiStarterLoad["status"],
      origin: load.origin,
      error: load.error,
      failed: load.outcome.failed ?? [],
      skipped: load.outcome.skipped ?? [],
      owner_kept: load.outcome.ownerKept ?? [],
      items: load.items.map((item) => ({ key: item.key, kind: API_KINDS[item.kind], id: item.targetId, title: item.title, changed: item.changed })),
      reviewed_at: load.reviewedAt?.toISOString() ?? null,
      loaded_at: load.loadedAt?.toISOString() ?? null,
      created_at: load.createdAt.toISOString(),
    },
  };
}

/** Every industry this deployment offers, in the picker's order. */
export function listStarterIndustriesForApi(): ApiStarterIndustry[] {
  return listOfferedStarterIndustries().map((industry) => ({ key: industry.key, name: industry.names.en, names: { ...industry.names }, summary: industry.summaries.en, summaries: { ...industry.summaries }, group: industry.group, version: industry.version, languages: [...industry.locales] }));
}

export async function getStarterKnowledgeForApi(context: DomainContext, caller: ApiCaller): Promise<ApiStarterKnowledge> {
  return await inBusiness(context, caller, async (tx) => toApiStarterKnowledge(await getStarterKnowledgeInTransaction(tx, { businessId: caller.businessId })));
}

/** The person a load is recorded as asked by: a platform key's account or an OAuth grant's user. A per-business key names no one. */
function requestedBy(caller: ApiCaller): string | null {
  if (caller.platformKeyId !== undefined) return caller.actingUserId;
  if (caller.grantId !== undefined) return caller.userId;
  return null;
}

/**
 * Picks the industry and queues its starter knowledge, as the Knowledge page
 * does, with origin api. The same industry again changes nothing, except that
 * a partial, failed or stalled load is tried again. An industry the
 * deployment doesn't offer is refused like one that doesn't exist, unless the
 * business already has it.
 */
export async function applyStarterKnowledgeForApi(context: DomainContext, caller: ApiCaller, input: ApiStarterKnowledgeApply): Promise<ApiStarterKnowledge> {
  if (!findStarterIndustry(input.industry)) throw unknownIndustry();
  return await inBusiness(context, caller, async (tx) => {
    const { load, queued } = await requestStarterKnowledgeInTransaction(tx, { businessId: caller.businessId, industry: input.industry, origin: "api", requestedByUserId: requestedBy(caller) }).catch((error: unknown) => {
      throw isUnknownStarterIndustryError(error) ? unknownIndustry() : error;
    });
    if (queued) await audit(tx, caller, { eventType: "api.starter_knowledge.applied", entityType: "starter_knowledge_load", entityId: load.id, payload: { industry: load.industry, version: load.version, locale: load.locale } });
    return toApiStarterKnowledge(await getStarterKnowledgeInTransaction(tx, { businessId: caller.businessId }));
  });
}

/** Deletes the starter items nobody changed; the changed ones stay the business's own. */
export async function removeStarterKnowledgeForApi(context: DomainContext, caller: ApiCaller): Promise<ApiStarterKnowledgeRemoved> {
  return await inBusiness(context, caller, async (tx) => {
    const removed = await removeStarterKnowledgeInTransaction(tx, { businessId: caller.businessId });
    if (!removed) throw notFound("Starter knowledge");
    await audit(tx, caller, { eventType: "api.starter_knowledge.removed", entityType: "starter_knowledge_load", entityId: removed.load.id, payload: { industry: removed.load.industry, version: removed.load.version, deleted: removed.deleted, ownerKept: removed.ownerKept.length } });
    return { deleted: removed.deleted, owner_kept: removed.ownerKept };
  });
}

type UpgradeBusiness = ApiStarterKnowledgeUpgrade["businesses"][number];

/** What the plan does to the business's starter items, counted, and the titles of those someone changed. */
function planChanges(plan: StarterKnowledgeUpgradePlan | null): Pick<UpgradeBusiness, "changes" | "owner_kept"> {
  const items = plan?.items ?? [];
  const count = (action: StarterKnowledgeUpgradePlan["items"][number]["action"]) => items.filter((item) => item.action === action).length;
  return {
    changes: { add: count("add"), update: count("update"), remove: count("remove"), unchanged: count("unchanged"), owner_keeps: count("owner_keeps") },
    owner_kept: items.filter((item) => item.action === "owner_keeps").map((item) => item.title),
  };
}

const HOUR_MS = 3_600_000;

/**
 * An operator's upgrade run: the businesses whose starter knowledge for the
 * industry is on an older template version, or in another language than their
 * calls now open in, oldest first, up to limit. Each one is planned or queued
 * in a transaction of its own, so one that fails is reported and the rest go
 * on, and the next run tries it again. Queued upgrades start per_hour an hour,
 * spread evenly, so the worker's queue and the embedding provider see a
 * trickle; until its turn, a business's starter knowledge stays as it is, and
 * the listing leaves it out of the next run. Callers check that an operator's
 * platform key asked.
 */
export async function upgradeStarterKnowledgeForApi(
  context: DomainContext,
  input: { key: Omit<PlatformKeyCaller, "businessId" | "actor">; body: ApiStarterKnowledgeUpgradeCreate; onError?: (error: unknown, businessId: string) => void },
): Promise<ApiStarterKnowledgeUpgrade> {
  const industry = findStarterIndustry(input.body.industry);
  if (!industry) throw unknownIndustry();
  const { limit, per_hour: perHour, dry_run: dryRun } = input.body;
  // A text[] literal, so the driver sends the languages as one parameter.
  const languages = `{${industry.locales.join(",")}}`;
  // Businesses are tenant-isolated, so a resolver reads across them.
  const candidates = await withBusinessTransaction(context.db, { actorType: "worker" }, async (tx) => (await tx.execute<{ business_id: string; name: string; version: number; locale: string }>(sql`select business_id, name, version, locale from app.list_starter_knowledge_upgrades(${industry.key}, ${industry.version}::int, ${languages}::text[], ${limit + 1}::int)`)).rows);
  const started = Date.now();
  let queued = 0;
  const businesses: UpgradeBusiness[] = [];
  for (const candidate of candidates.slice(0, limit)) {
    const caller: PlatformKeyCaller = { ...input.key, businessId: candidate.business_id, actor: "platform_key" };
    const base = { business_id: candidate.business_id, name: candidate.name, from_version: Number(candidate.version), from_language: candidate.locale };
    try {
      const entry = await inBusiness(context, caller, async (tx): Promise<UpgradeBusiness> => {
        if (dryRun) {
          const plan = await planStarterKnowledgeUpgradeInTransaction(tx, { businessId: caller.businessId });
          const reason = !plan ? "no_starter_knowledge" : plan.blocked ?? (plan.upToDate ? "up_to_date" : null);
          return { ...base, to_language: plan?.latestLocale ?? candidate.locale, status: reason ? "skipped" : "would_queue", reason, available_at: null, ...planChanges(reason ? null : plan) };
        }
        const availableAt = new Date(started + Math.floor((queued * HOUR_MS) / perHour));
        const result = await scheduleStarterKnowledgeUpgradeInTransaction(tx, { businessId: caller.businessId, availableAt });
        const toLanguage = result.plan?.latestLocale ?? candidate.locale;
        if (!result.queued || !result.load) return { ...base, to_language: toLanguage, status: "skipped", reason: result.reason, available_at: null, ...planChanges(null) };
        await audit(tx, caller, { eventType: "api.starter_knowledge.upgrade_queued", entityType: "starter_knowledge_load", entityId: result.load.id, payload: { industry: industry.key, fromVersion: base.from_version, version: industry.version, fromLocale: base.from_language, locale: toLanguage, availableAt: availableAt.toISOString() } });
        return { ...base, to_language: toLanguage, status: "queued", reason: null, available_at: availableAt.toISOString(), ...planChanges(result.plan) };
      });
      if (entry.status === "queued") queued += 1;
      businesses.push(entry);
    } catch (error) {
      input.onError?.(error, candidate.business_id);
      businesses.push({ ...base, to_language: candidate.locale, status: "skipped", reason: "error", available_at: null, ...planChanges(null) });
    }
  }
  return { industry: industry.key, version: industry.version, dry_run: dryRun, businesses, has_more: candidates.length > limit };
}
