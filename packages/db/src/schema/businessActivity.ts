import { date, integer, pgTable, primaryKey, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// The two tables migration 0157 adds for the All businesses page
// (docs/features/all-businesses.md). index.ts imports this module before it
// defines its own tables, so nothing here may read one of them while this
// module loads: only the references' callbacks, which Drizzle calls later, do.
// Import it through index.ts, which exports all of it, never directly.
import { businesses } from "./index";

/**
 * What happened in each business on each day of its own calendar, counted
 * ahead by the worker (app.refresh_business_activity) so that a page can show
 * hundreds of businesses without reading their calls and messages. Only days
 * with activity have a row, and rows older than 400 days go. Each count
 * follows a screen that already shows it, so the two can't disagree: calls,
 * their seconds, messages and appointments as Home counts them, and
 * chatMessages as Analytics counts SMS and Website chat.
 */
export const businessActivityDaily = pgTable(
  "business_activity_daily",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** The day in the business's time zone as it was when the day was counted. */
    day: date("day").notNull(),
    calls: integer("calls").default(0).notNull(),
    callSeconds: integer("call_seconds").default(0).notNull(),
    messages: integer("messages").default(0).notNull(),
    /** The messages of text and website chat conversations. */
    chatMessages: integer("chat_messages").default(0).notNull(),
    /** Appointments booked that day, whenever they take place. */
    appointments: integer("appointments").default(0).notNull(),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull(),
    /** When the row last changed. */
    countedAt: timestamp("counted_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.businessId, table.day] })],
);

/**
 * For each business, when its days were last counted and in which time zone.
 * A business without a row has not been counted yet, and the count catches up
 * one whose time zone changed or whose row fell behind.
 */
export const businessActivityCoverage = pgTable("business_activity_coverage", {
  businessId: uuid("business_id").primaryKey().references(() => businesses.id, { onDelete: "cascade" }),
  /** The time zone its days were counted in: the business's, or UTC when PostgreSQL does not know that name. */
  timezone: varchar("timezone", { length: 64 }).notNull(),
  /** When its days were last counted, to within half an hour. */
  countedAt: timestamp("counted_at", { withTimezone: true }).notNull(),
});

/** Both tables, for index.ts's schema object. */
export const businessActivityTables = { businessActivityDaily, businessActivityCoverage };
