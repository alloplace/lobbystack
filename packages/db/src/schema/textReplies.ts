import { sql } from "drizzle-orm";
import { boolean, index, pgTable, primaryKey, smallint, timestamp, unique, uuid, varchar } from "drizzle-orm/pg-core";

// The tables migration 0186 adds: each business's Answer texts setting, and
// one run for each text the reply job looked at; and migration 0189's, each
// receptionist's own switch (docs/roadmap/sms-ai-replies.md). index.ts imports this module, through
// featureTables.ts, before it defines its own tables, so nothing here may read
// one of them while this module loads: only the references' callbacks, which
// Drizzle calls later, do. Import it through index.ts, which exports all of
// it, never directly.
//
// The database also holds what Drizzle doesn't model here: the checks on mode,
// outcome and segments, that an answer records its segments, and the foreign
// key on a receptionist switch's (business_id, receptionist_id) to
// receptionist_profiles.
import { businesses, conversations, messages, receptionistProfiles, users } from "./index";

/** A business's Answer texts setting. No row means off. */
export const textReplySettings = pgTable("text_reply_settings", {
  businessId: uuid("business_id").primaryKey().references(() => businesses.id, { onDelete: "cascade" }),
  /** "off" or "always" (TextReplyMode in @lobbystack/shared). */
  mode: varchar("mode", { length: 16 }).default("off").notNull(),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * One run for each text the reply job looked at, unique on the text, so a job
 * that runs again never answers it twice. The job marks it writing before the
 * model runs (migration 0192), so a try that stops while the model writes is
 * never followed by a second model run, and the outcome replaces the mark.
 * The conversation's and the business's caps count the answered runs and
 * every other run the model wrote for; the deployment's, the answered ones.
 */
export const textReplyRuns = pgTable(
  "text_reply_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    inboundMessageId: uuid("inbound_message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
    receptionistId: uuid("receptionist_id").references(() => receptionistProfiles.id, { onDelete: "set null" }),
    replyMessageId: uuid("reply_message_id").references(() => messages.id, { onDelete: "set null" }),
    /** writing while the model runs, then answered, quiet, passed_to_team or failed (TextReplyOutcome in @lobbystack/shared). */
    outcome: varchar("outcome", { length: 16 }).notNull(),
    reason: varchar("reason", { length: 64 }),
    segments: smallint("segments"),
    /** Whether the receptionist's model ran for the text, whether or not a reply went out (migration 0192). */
    modelUsed: boolean("model_used").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("text_reply_runs_inbound_message_unique").on(table.inboundMessageId),
    index("text_reply_runs_conversation_answered_idx").on(table.conversationId, table.createdAt).where(sql`${table.outcome} = 'answered'`),
    index("text_reply_runs_business_answered_idx").on(table.businessId, table.createdAt).where(sql`${table.outcome} = 'answered'`),
    // A sent reply's usage settles through its run (migration 0188).
    index("text_reply_runs_reply_message_idx").on(table.replyMessageId).where(sql`${table.replyMessageId} is not null`),
    // The deployment's daily cap counts every business's answers (migration 0190).
    index("text_reply_runs_answered_created_idx").on(table.createdAt).where(sql`${table.outcome} = 'answered'`),
    // A conversation's runs, for its caps, the loop guard and its delete; the runs a business's cap counts; a receptionist's runs, for its delete (migration 0192).
    index("text_reply_runs_conversation_idx").on(table.conversationId, table.createdAt),
    index("text_reply_runs_business_counted_idx").on(table.businessId, table.createdAt).where(sql`${table.outcome} = 'answered' or ${table.modelUsed}`),
    index("text_reply_runs_receptionist_idx").on(table.receptionistId).where(sql`${table.receptionistId} is not null`),
  ],
);

/**
 * Whether a receptionist answers its texts while the business's Answer texts
 * is on. No row: it answers. answers false leaves its texts to the team.
 */
export const textReplyReceptionists = pgTable(
  "text_reply_receptionists",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    receptionistId: uuid("receptionist_id").notNull(),
    answers: boolean("answers").notNull(),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.businessId, table.receptionistId] })],
);

export const textReplyTables = { textReplySettings, textReplyRuns, textReplyReceptionists };
