import { index, numeric, pgTable, smallint, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// The table migration 0178 adds: where each receptionist is
// (docs/features/receptionists.md#give-each-receptionist-its-location).
// index.ts imports this module, through featureTables.ts, before it defines
// its own tables, so nothing here may read one of them while this module
// loads: only the references' callbacks, which Drizzle calls later, do.
// Import it through index.ts, which exports all of it, never directly.
//
// The database also holds what Drizzle doesn't model here: the foreign key on
// (business_id, receptionist_id) to receptionist_profiles, and the checks that
// a row has a street, city or postal code, a unit or street number only with
// a street, two-letter regions in Canada and the United States, a listing's
// details in range, a price with its currency and an area with its units.
import { businesses } from "./index";

/**
 * A receptionist's location: the address fields a real estate listing uses,
 * named as RESO and CREA's DDF name them, and the summary its prompts read
 * first. At most one per receptionist.
 */
export const receptionistLocations = pgTable(
  "receptionist_locations",
  {
    receptionistId: uuid("receptionist_id").primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    unitNumber: varchar("unit_number", { length: 20 }),
    streetNumber: varchar("street_number", { length: 20 }),
    /** With its direction and suffix, such as West Pender Street. */
    streetName: varchar("street_name", { length: 200 }),
    city: varchar("city", { length: 120 }),
    /** A two-letter code in Canada and the United States; elsewhere the region as written. */
    stateOrProvince: varchar("state_or_province", { length: 120 }),
    postalCode: varchar("postal_code", { length: 20 }),
    countryCode: varchar("country_code", { length: 2 }).notNull(),
    /** About this location: what the receptionist's prompts read before any knowledge. */
    summary: text("summary"),
    // A listing's typed details (migration 0181), under RESO's names.
    /** The asking price, in listPriceCurrency; set exactly when it is. */
    listPrice: numeric("list_price", { precision: 14, scale: 2, mode: "number" }),
    listPriceCurrency: varchar("list_price_currency", { length: 3 }),
    /** RESO StandardStatus in snake case (LISTING_STANDARD_STATUSES in @lobbystack/shared). */
    standardStatus: varchar("standard_status", { length: 30 }),
    bedroomsTotal: smallint("bedrooms_total"),
    bathroomsTotalInteger: smallint("bathrooms_total_integer"),
    /** In livingAreaUnits; set exactly when they are. */
    livingArea: numeric("living_area", { precision: 10, scale: 2, mode: "number" }),
    /** square_feet or square_meters. */
    livingAreaUnits: varchar("living_area_units", { length: 13 }),
    yearBuilt: smallint("year_built"),
    /** The MLS® number. */
    listingId: varchar("listing_id", { length: 40 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("receptionist_locations_business_idx").on(table.businessId)],
);

export const receptionistLocationTables = { receptionistLocations };
