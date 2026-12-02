import { sql } from "drizzle-orm";
import { boolean, char, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// What migration 0160 adds for industry starter knowledge
// (docs/features/starter-knowledge.md): the column index.ts spreads into
// businesses, and the two tables. index.ts imports this module before it
// defines its own tables, so nothing here may read one of them while this
// module loads: only the references' callbacks, which Drizzle calls later, do.
// Import it through index.ts, which exports all of it, never directly.
import { businesses, users } from "./index";

/** What 0160 adds to businesses. */
export const starterKnowledgeBusinessColumns = {
  /** The industry picked at onboarding or on the Knowledge page, such as plumbing. Null until one is picked. */
  industry: varchar("industry", { length: 64 }),
};

export type StarterKnowledgeLoadStatus = "queued" | "loading" | "loaded" | "partial" | "failed" | "removed" | "replaced";
export type StarterKnowledgeOrigin = "onboarding" | "knowledge_page" | "api" | "upgrade";
export type StarterKnowledgeTargetKind = "document" | "snippet" | "rule" | "service";

/** What a load did, for the Knowledge page and lobbystack starter status. */
export type StarterKnowledgeOutcome = {
  written?: number;
  kept?: number;
  deleted?: number;
  /** Titles of the owner's changed items it left alone. */
  ownerKept?: string[];
  /** Items it couldn't write, by key, with the reason. */
  failed?: Array<{ key: string; reason: string }>;
  /** Items it skipped because the business already had one like it, such as a service with the same name. */
  skipped?: Array<{ key: string; reason: string }>;
};

/** The statuses of a business's one live load. */
export const LIVE_STARTER_LOAD_STATUSES = ["queued", "loading", "loaded", "partial", "failed"] as const satisfies readonly StarterKnowledgeLoadStatus[];

/**
 * Each time an industry's starter knowledge is applied to a business. At most
 * one load is live; a removed or replaced one stays as history.
 */
export const starterKnowledgeLoads = pgTable(
  "starter_knowledge_loads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    industry: varchar("industry", { length: 64 }).notNull(),
    version: integer("version").notNull(),
    locale: varchar("locale", { length: 8 }).notNull(),
    status: varchar("status", { length: 16 }).$type<StarterKnowledgeLoadStatus>().default("queued").notNull(),
    origin: varchar("origin", { length: 16 }).$type<StarterKnowledgeOrigin>().notNull(),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
    error: text("error"),
    outcome: jsonb("outcome").$type<StarterKnowledgeOutcome>().default({}).notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    loadedAt: timestamp("loaded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("starter_knowledge_loads_live_unique").on(table.businessId).where(sql`${table.status} in ('queued', 'loading', 'loaded', 'partial', 'failed')`),
    index("starter_knowledge_loads_business_created_idx").on(table.businessId, table.createdAt.desc()),
  ],
);

/**
 * Each document, FAQ, text entry, rule or service a load wrote, with the
 * SHA-256 of what it wrote. The target is named by kind and id, without a
 * foreign key, so the owner deleting it leaves this row as the trace.
 */
export const starterKnowledgeItems = pgTable(
  "starter_knowledge_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    loadId: uuid("load_id").notNull().references(() => starterKnowledgeLoads.id, { onDelete: "cascade" }),
    itemKey: varchar("item_key", { length: 200 }).notNull(),
    targetKind: varchar("target_kind", { length: 16 }).$type<StarterKnowledgeTargetKind>().notNull(),
    targetId: uuid("target_id").notNull(),
    storageObjectId: uuid("storage_object_id"),
    managed: boolean("managed").default(false).notNull(),
    version: integer("version").notNull(),
    contentSha256: char("content_sha256", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("starter_knowledge_items_load_key_unique").on(table.loadId, table.itemKey),
    index("starter_knowledge_items_business_target_idx").on(table.businessId, table.targetId),
  ],
);

/** Both tables, for index.ts's schema object. */
export const starterKnowledgeTables = { starterKnowledgeLoads, starterKnowledgeItems };
