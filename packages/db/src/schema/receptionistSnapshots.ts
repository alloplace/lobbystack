import { boolean, jsonb, pgTable, primaryKey, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// The table migration 0183 adds: each receptionist's own view of the
// business's snapshot
// (docs/features/receptionists.md#each-receptionist-reads-its-own-snapshot).
// index.ts imports this module, through featureTables.ts, before it defines
// its own tables, so nothing here may read one of them while this module
// loads: only the references' callbacks, which Drizzle calls later, do.
// Import it through index.ts, which exports all of it, never directly.
//
// The database also holds what Drizzle doesn't model here: the foreign key on
// (business_id, receptionist_id) to receptionist_profiles.
import { businesses } from "./index";

/**
 * One receptionist's view of the business's newest snapshot, cut by each
 * refresh for every active receptionist and the default one, so a chat or
 * call reads only its own. `version` and `generatedAt` are the business
 * snapshot's; readers use only the newest version's views.
 */
export const receptionistContextSnapshots = pgTable(
  "receptionist_context_snapshots",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    receptionistId: uuid("receptionist_id").notNull(),
    version: varchar("version", { length: 64 }).notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.businessId, table.receptionistId] })],
);

export const receptionistSnapshotTables = { receptionistContextSnapshots };
