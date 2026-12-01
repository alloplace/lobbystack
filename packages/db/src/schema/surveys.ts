import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// The tables migrations 0160 and 0161 add for surveys (docs/features/surveys.md).
// index.ts imports this module, through featureTables.ts, before it defines
// its own tables, so nothing here may read one of them while this module
// loads: only the references' callbacks, which Drizzle calls later, do.
// Import it through index.ts, which exports all of it, never directly.
import { businesses, calls, contacts, conversations, users } from "./index";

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

/**
 * One conversation's response to a survey (migration 0161): the version it
 * was given, where it came from and how far it got. A row starts with the
 * conversation, and the answers are read from the conversation afterwards.
 * The survey's version and the receptionist must be the business's own
 * (survey_responses_version_fk, survey_responses_receptionist_fk).
 */
export const surveyResponses = pgTable(
  "survey_responses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    surveyId: uuid("survey_id").notNull(),
    /** The version whose questions the conversation was given, which may no longer be the survey's current one. */
    surveyVersionId: uuid("survey_version_id").notNull(),
    receptionistId: uuid("receptionist_id"),
    channel: varchar("channel", { length: 16 }).$type<"voice" | "web_voice" | "web_chat">().notNull(),
    /** A response outlives its call and conversation, which are removed sooner. */
    callId: uuid("call_id").references(() => calls.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    /** The person, when the conversation knows one. Their responses go with them. */
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    /** A call from the dashboard's test button: the team trying its own survey. */
    isTest: boolean("is_test").default(false).notNull(),
    language: varchar("language", { length: 16 }),
    /** started until the conversation's answers are read; then partial, completed or declined. */
    status: varchar("status", { length: 16 }).$type<"started" | "partial" | "completed" | "declined">().default("started").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("survey_responses_call_unique").on(table.callId).where(sql`${table.callId} is not null`),
    index("survey_responses_survey_started_idx").on(table.businessId, table.surveyId, table.startedAt.desc()),
    index("survey_responses_conversation_idx").on(table.conversationId).where(sql`${table.conversationId} is not null`),
    index("survey_responses_contact_idx").on(table.contactId).where(sql`${table.contactId} is not null`),
  ],
);

/** The survey tables, for the schema object. */
export const surveyTables = { surveys, surveyVersions, surveyPlacements, surveyResponses };
