import { index, pgTable, primaryKey, smallint, timestamp, uuid } from "drizzle-orm/pg-core";

// The table migration 0182 adds: a receptionist's own opening hours
// (docs/features/receptionists.md#give-a-receptionist-its-own-opening-hours).
// index.ts imports this module, through featureTables.ts, before it defines
// its own tables, so nothing here may read one of them while this module
// loads: only the references' callbacks, which Drizzle calls later, do.
// Import it through index.ts, which exports all of it, never directly.
//
// The database also holds what Drizzle doesn't model here: the foreign key on
// (business_id, receptionist_id) to receptionist_profiles, and the checks that
// a day is 0 to 6 and a window closes after it opens, by midnight.
import { businesses } from "./index";

/**
 * A receptionist's own weekly opening hours, in business_hours' shape: windows
 * in local minutes from midnight, several a day around a lunch break. None
 * means the business's hours; the default receptionist always keeps those.
 */
export const receptionistHours = pgTable(
  "receptionist_hours",
  {
    receptionistId: uuid("receptionist_id").notNull(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** 0 is Sunday. */
    dayOfWeek: smallint("day_of_week").notNull(),
    openMinutes: smallint("open_minutes").notNull(),
    /** 1440 is midnight at the end of the day. */
    closeMinutes: smallint("close_minutes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.receptionistId, table.dayOfWeek, table.openMinutes] }),
    index("receptionist_hours_business_idx").on(table.businessId, table.receptionistId),
  ],
);

export const receptionistHourTables = { receptionistHours };
