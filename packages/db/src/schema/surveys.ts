import { index, integer, jsonb, pgTable, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// The tables migration 0160 adds for surveys (docs/features/surveys.md).
// index.ts imports this module, through featureTables.ts, before it defines
// its own tables, so nothing here may read one of them while this module
// loads: only the references' callbacks, which Drizzle calls later, do.
// Import it through index.ts, which exports all of it, never directly.
import { businesses, users } from "./index";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

/**
 * A survey a receptionist runs on a call or in a chat: its name, whether it
 * runs, and the draft being edited. Conversations run its current version,
 * never the draft. The database also keeps a running or paused survey
 * published, an archived one dated, and its current version one of its own
 * (surveys_current_version_fk).
 */
export const surveys = pgTable(
  "surveys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    kind: varchar("kind", { length: 16 }).$type<"survey" | "form">().default("survey").notNull(),
    status: varchar("status", { length: 16 }).$type<"draft" | "active" | "paused" | "archived">().default("draft").notNull(),
    /** The definition being edited, in the shape of shared's surveys/definition.ts. */
    draft: jsonb("draft").$type<Record<string, unknown>>().default({}).notNull(),
    /** Goes up with every saved edit of the draft. */
    draftRevision: integer("draft_revision").default(1).notNull(),
    /** The version new conversations run; null until the survey is first published. */
    currentVersionId: uuid("current_version_id"),
    /** Days before the same phone or browser counts as a new respondent again. */
    repeatDays: integer("repeat_days").default(30).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("surveys_business_id_unique").on(table.businessId, table.id),
    index("surveys_business_created_idx").on(table.businessId, table.createdAt.desc()),
  ],
);

/** Each publication of a survey: its definition, frozen. A response names the version it answered. */
export const surveyVersions = pgTable(
  "survey_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** The survey, which must be the business's own (survey_versions_survey_fk). */
    surveyId: uuid("survey_id").notNull(),
    /** 1 for the first publication, then 2, 3 and so on. */
    version: integer("version").notNull(),
    definition: jsonb("definition").$type<Record<string, unknown>>().notNull(),
    publishedByUserId: uuid("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_versions_survey_version_unique").on(table.surveyId, table.version),
    uniqueIndex("survey_versions_business_survey_id_unique").on(table.businessId, table.surveyId, table.id),
  ],
);

/** Which receptionist runs which survey. A receptionist runs one survey at most; both must be the business's own. */
export const surveyPlacements = pgTable(
  "survey_placements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    surveyId: uuid("survey_id").notNull(),
    receptionistId: uuid("receptionist_id").notNull(),
    /** conversation: the receptionist's conversations are the survey. end_of_call: offered when a caller is done, built later. */
    mode: varchar("mode", { length: 16 }).$type<"conversation" | "end_of_call">().default("conversation").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_placements_receptionist_unique").on(table.businessId, table.receptionistId),
    index("survey_placements_survey_idx").on(table.businessId, table.surveyId),
  ],
);

/** The survey tables, for the schema object. */
export const surveyTables = { surveys, surveyVersions, surveyPlacements };
