import { z } from "zod";

import { id, nullableTimestamp, timestamp } from "./primitives";

// Industry starter knowledge in the v1 contract (docs/features/starter-knowledge.md):
// the industries on offer, a business's starter knowledge, and an operator's
// upgrade of businesses to an industry's new template version.

/** The most businesses one upgrade run takes. */
export const STARTER_UPGRADE_MAX_LIMIT = 500;

const industryKey = z.string().trim().min(1).max(64).describe("An industry's key, as GET /starter-knowledge/industries lists them, such as strata_management.");

export const apiStarterIndustrySchema = z.object({
  key: z.string().describe("What the API and lobbystack starter take, such as strata_management."),
  name: z.string().describe("Its name in English."),
  names: z.object({ en: z.string(), fr: z.string(), es: z.string(), sr: z.string() }).describe("Its name in each interface language."),
  summary: z.string().describe("A line on what its starter knowledge covers, in English, which the picker shows under the name."),
  summaries: z.object({ en: z.string(), fr: z.string(), es: z.string(), sr: z.string() }).describe("That line in each interface language."),
  group: z.string().describe("Where the picker shows it: property, real_estate, home_services, auto, personal_services or other."),
  version: z.number().int().describe("Its template's version now. A new version reaches businesses through POST /starter-knowledge/upgrades."),
  languages: z.array(z.string()).describe("The languages its template is written in: en, and fr where it has one. A business whose calls open in one of them gets that one, and any other gets English."),
}).describe("An industry with starter knowledge: short guides, answers to the questions its callers ask most, safety rules and suggested services, written for any business of its kind.");

const starterItemSchema = z.object({
  key: z.string().describe("The item's key in the template, such as faq:contact."),
  kind: z.enum(["file", "entry", "rule", "service"]).describe("file: a knowledge source of type file. entry: a knowledge entry. rule: a rule, which is on. service: a suggested service, added switched off for the team to check and turn on."),
  id: id.describe("Its id in GET /knowledge/sources, /knowledge, /rules or /services."),
  title: z.string().nullable(),
  changed: z.boolean().describe("true once someone changed it. It is then the business's own: upgrades, a change of industry and removal leave it as it is."),
});

export const apiStarterKnowledgeSchema = z.object({
  industry: z.string().nullable().describe("The industry picked at onboarding, on the Knowledge page or here. It stays when its starter knowledge is removed. Null until one is picked."),
  load: z.object({
    id,
    industry: z.string(),
    version: z.number().int().describe("The template version it applied."),
    latest_version: z.number().int().nullable().describe("The industry's template version now, higher than version when an upgrade is waiting. Null for an industry no longer offered."),
    language: z.string().describe("The template's language: en or fr."),
    status: z.enum(["queued", "loading", "loaded", "partial", "failed"]).describe("queued and loading while the worker adds it, which takes a minute or two. loaded once all of it is in place. partial when some items couldn't be added, which failed lists. failed when the worker stopped before the end, as after repeated errors: what it added before stays, and error says why. POST /starter-knowledge with the same industry tries again from where it stopped, and does the same for one still queued or loading ten minutes after anything last happened to it, whose job was lost."),
    origin: z.enum(["onboarding", "knowledge_page", "api", "upgrade"]).describe("Where it was asked for: onboarding's industry step, the Knowledge page, the API, or an operator's upgrade."),
    error: z.string().nullable().describe("Why it is partial or failed."),
    failed: z.array(z.object({ key: z.string(), reason: z.string() })).describe("The items it couldn't add, with the reason, such as knowledge_storage_full when the plan's knowledge storage is full. A guide that couldn't take the place of an earlier version's leaves that one as it was until the next try."),
    skipped: z.array(z.object({ key: z.string(), reason: z.string() })).describe("The items it left out because the business already had one of its own like it, with the reason: service_exists for a service with the same name, and entry_exists or rule_exists for an active knowledge entry or rule with the same title, such as one the business kept when its starter knowledge was removed."),
    owner_kept: z.array(z.string()).describe("Titles of the items someone had changed, which it left as they were when it replaced an earlier version or industry: those it still lists in items, and those the new template no longer has."),
    items: z.array(starterItemSchema).describe("What it added that still exists."),
    reviewed_at: nullableTimestamp.describe("When someone marked it reviewed on the Knowledge page."),
    loaded_at: nullableTimestamp,
    created_at: timestamp,
  }).nullable().describe("The business's starter knowledge. Null without any, as after it was removed."),
}).describe("A business's industry and its starter knowledge.");

export const apiStarterKnowledgeApplySchema = z.strictObject({
  industry: industryKey,
}).describe("The industry whose starter knowledge to add.");

export const apiStarterKnowledgeRemovedSchema = z.object({
  deleted: z.number().int().describe("How many starter items were deleted: those nobody had changed."),
  owner_kept: z.array(z.string()).describe("Titles of the items someone had changed, which stay as the business's own."),
});

export const apiStarterKnowledgeUpgradeCreateSchema = z.strictObject({
  industry: industryKey,
  dry_run: z.boolean().default(false).describe("true: lists what the run would change, and changes nothing."),
  limit: z.number().int().min(1).max(STARTER_UPGRADE_MAX_LIMIT).default(100).describe(`How many businesses the run takes, up to ${STARTER_UPGRADE_MAX_LIMIT}, those whose starter knowledge is oldest first.`),
  per_hour: z.number().int().min(1).max(1000).default(60).describe("How many of them the worker starts an hour, spread evenly, so its queue and the embedding provider see a trickle."),
}).describe("Moves businesses whose starter knowledge for an industry is on an older template version, or in another language than their calls now open in, to the current one.");

const upgradeChangesSchema = z.object({
  add: z.number().int(),
  update: z.number().int(),
  remove: z.number().int(),
  unchanged: z.number().int(),
  owner_keeps: z.number().int(),
}).describe("What the current template does to the business's starter items: adds, rewrites, deletes, leaves as they are, and leaves because someone changed or deleted them.");

export const apiStarterKnowledgeUpgradeSchema = z.object({
  industry: z.string(),
  version: z.number().int().describe("The template version the businesses move to."),
  dry_run: z.boolean(),
  businesses: z.array(z.object({
    business_id: id,
    name: z.string(),
    from_version: z.number().int(),
    from_language: z.string(),
    to_language: z.string(),
    status: z.enum(["queued", "would_queue", "skipped"]).describe("queued: the worker applies the current template at available_at, planned again then; until that time the business's starter knowledge stays as it is. would_queue: what a run without dry_run would do. skipped: reason says why."),
    reason: z.string().nullable().describe("Why it was skipped: loading while its starter knowledge is still being added, up_to_date, no_starter_knowledge once it was removed, or error, which the next run tries again."),
    available_at: nullableTimestamp.describe("When the worker may start it. Null unless queued."),
    changes: upgradeChangesSchema,
    owner_kept: z.array(z.string()).describe("Titles of the items someone changed or deleted, which the upgrade leaves as they are."),
  })),
  has_more: z.boolean().describe("true when more businesses wait than limit took. A run without dry_run takes the next ones the next time."),
}).describe("What an upgrade run did, or on a dry run would do, business by business.");

export type ApiStarterIndustry = z.infer<typeof apiStarterIndustrySchema>;
export type ApiStarterKnowledge = z.infer<typeof apiStarterKnowledgeSchema>;
export type ApiStarterKnowledgeApply = z.infer<typeof apiStarterKnowledgeApplySchema>;
export type ApiStarterKnowledgeRemoved = z.infer<typeof apiStarterKnowledgeRemovedSchema>;
export type ApiStarterKnowledgeUpgradeCreate = z.infer<typeof apiStarterKnowledgeUpgradeCreateSchema>;
export type ApiStarterKnowledgeUpgrade = z.infer<typeof apiStarterKnowledgeUpgradeSchema>;
