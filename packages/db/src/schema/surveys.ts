import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// The tables migrations 0161 to 0165 add for surveys (docs/features/surveys.md).
// index.ts imports this module, through featureTables.ts, before it defines
// its own tables, so nothing here may read one of them while this module
// loads: only the references' callbacks, which Drizzle calls later, do.
// Import it through index.ts, which exports all of it, never directly.
import { businesses, calls, contacts, conversations, users, widgetVisitors } from "./index";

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
 * One conversation's response to a survey (migration 0162): the version it
 * was given, where it came from and how far it got. A row starts with the
 * conversation. A website chat saves its answers as they are given; a call's
 * are read from the call afterwards. The survey's version, the receptionist
 * and the QR link must be the business's own (survey_responses_version_fk,
 * survey_responses_receptionist_fk, survey_responses_entry_link_fk). So must
 * the response a repeat names, which is never itself, and a test names none
 * (survey_responses_repeat_of_fk and the two checks beside it).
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
    /** The QR link whose sign brought the respondent, when the conversation came from one (migration 0163). */
    entryLinkId: uuid("entry_link_id"),
    /** The browser it came from, as the website chat knows it: a chat's visitor, and a browser call's when its page has one (migration 0165). */
    widgetVisitorId: uuid("widget_visitor_id").references(() => widgetVisitors.id, { onDelete: "set null" }),
    /** For a repeat, the response of the same person that counts in its place (migration 0165, surveyRepeats.ts). One that names none counts. */
    repeatOf: uuid("repeat_of"),
    /** A call from the dashboard's test button: the team trying its own survey. */
    isTest: boolean("is_test").default(false).notNull(),
    language: varchar("language", { length: 16 }),
    /** started while the conversation runs; then partial, completed or declined. A chat's tools set it as they go, a call's when its answers are read. */
    status: varchar("status", { length: 16 }).$type<"started" | "partial" | "completed" | "declined">().default("started").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("survey_responses_business_id_unique").on(table.businessId, table.id),
    uniqueIndex("survey_responses_call_unique").on(table.callId).where(sql`${table.callId} is not null`),
    /** A website chat is one response to a survey at most. */
    uniqueIndex("survey_responses_chat_unique").on(table.conversationId, table.surveyId).where(sql`${table.channel} = 'web_chat' and ${table.conversationId} is not null`),
    index("survey_responses_survey_started_idx").on(table.businessId, table.surveyId, table.startedAt.desc()),
    index("survey_responses_conversation_idx").on(table.conversationId).where(sql`${table.conversationId} is not null`),
    index("survey_responses_contact_idx").on(table.contactId).where(sql`${table.contactId} is not null`),
    index("survey_responses_entry_link_idx").on(table.businessId, table.entryLinkId, table.startedAt.desc()).where(sql`${table.entryLinkId} is not null`),
    index("survey_responses_widget_visitor_idx").on(table.widgetVisitorId).where(sql`${table.widgetVisitorId} is not null`),
    index("survey_responses_repeat_of_idx").on(table.repeatOf).where(sql`${table.repeatOf} is not null`),
  ],
);

/**
 * One question's place in one response (migration 0163): whether it was
 * answered, its value in the question's type, and the respondent's own words
 * when they were kept. One row for a question in a response; a new answer
 * replaces it. The response must be the business's own
 * (survey_answers_response_fk), and an answer goes with it.
 */
export const surveyAnswers = pgTable(
  "survey_answers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    responseId: uuid("response_id").notNull(),
    /** The question, by its key in the version the response was asked. */
    questionKey: varchar("question_key", { length: 40 }).notNull(),
    status: varchar("status", { length: 16 }).$type<"answered" | "unclear" | "declined" | "not_asked">().notNull(),
    /** Text, a number, true or false, a choice's key, several choices' keys, or a date as YYYY-MM-DD. Null unless answered. */
    value: jsonb("value").$type<string | number | boolean | string[]>(),
    /** The respondent's own words, up to 500 characters, when they were kept. */
    quote: text("quote"),
    source: varchar("source", { length: 16 }).$type<"voice" | "keypad" | "chat" | "edit">().notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("survey_answers_response_question_unique").on(table.responseId, table.questionKey),
    index("survey_answers_business_response_idx").on(table.businessId, table.responseId),
  ],
);

/**
 * A group of a survey's responses that a rule defines (migration 0164): up to
 * five conditions on answers, joined by all or any, in the shape of shared's
 * surveys/cohorts.ts. Each change of the rule raises `revision`;
 * `appliedRevision` is the one the survey's earlier responses were last
 * sorted by, so it is lower while a changed rule is still being applied. The
 * survey must be the business's own (survey_cohorts_survey_fk), and two
 * cohorts of a survey can't share a name (survey_cohorts_name_unique).
 */
export const surveyCohorts = pgTable(
  "survey_cohorts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    surveyId: uuid("survey_id").notNull(),
    /** rule: conditions on answers decide who belongs. */
    kind: varchar("kind", { length: 16 }).$type<"rule">().default("rule").notNull(),
    name: varchar("name", { length: 60 }).notNull(),
    description: varchar("description", { length: 200 }).default("").notNull(),
    rule: jsonb("rule").$type<Record<string, unknown>>().notNull(),
    /** none: nobody is told. team: the team is told of each response that joins. */
    alert: varchar("alert", { length: 16 }).$type<"none" | "team">().default("none").notNull(),
    revision: integer("revision").default(1).notNull(),
    appliedRevision: integer("applied_revision").default(0).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("survey_cohorts_business_id_unique").on(table.businessId, table.id),
    index("survey_cohorts_survey_idx").on(table.businessId, table.surveyId, table.createdAt),
    uniqueIndex("survey_cohorts_name_unique").on(table.surveyId, sql`lower(${table.name})`),
  ],
);

/**
 * One response's place in one cohort (migration 0164), with the comparison
 * that put it there and the cohort's revision whose rule did. Written once a
 * response is over, and again for every response when the cohort's rule
 * changes. The response and the cohort must be the business's own
 * (survey_response_cohorts_response_fk, survey_response_cohorts_cohort_fk),
 * and a membership goes with either.
 */
export const surveyResponseCohorts = pgTable(
  "survey_response_cohorts",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    responseId: uuid("response_id").notNull(),
    cohortId: uuid("cohort_id").notNull(),
    /** The conditions that held, in a few signs. */
    reason: varchar("reason", { length: 500 }).notNull(),
    revision: integer("revision").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.responseId, table.cohortId] }),
    index("survey_response_cohorts_cohort_idx").on(table.businessId, table.cohortId, table.responseId),
    index("survey_response_cohorts_response_idx").on(table.businessId, table.responseId),
  ],
);

/** The survey tables, for the schema object. */
export const surveyTables = { surveys, surveyVersions, surveyPlacements, surveyResponses, surveyAnswers, surveyCohorts, surveyResponseCohorts };
