import { boolean, index, integer, pgTable, primaryKey, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// The tables migration 0167 adds for info packages
// (docs/features/info-packages.md). index.ts imports this module, through
// featureTables.ts, before it defines its own tables, so nothing here may read
// one of them while this module loads: only the references' callbacks, which
// Drizzle calls later, do. Import it through index.ts, which exports all of it.
import { businesses, storageObjects, users } from "./index";

type InfoPackageStatus = "draft" | "active" | "paused" | "archived";
type InfoPackageAudience = "all" | "selected";

/**
 * A package of files and links a receptionist emails to a caller or visitor
 * who asks for it, with the email's own subject and text. The database keeps
 * an active package's subject filled, an archived one dated, and names unique
 * within a business whatever the capitals (info_packages_business_name_unique,
 * over packages not archived).
 */
export const infoPackages = pgTable(
  "info_packages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    /** One line on when the receptionist offers the package. */
    offerWhen: varchar("offer_when", { length: 300 }).default("").notNull(),
    status: varchar("status", { length: 16 }).$type<InfoPackageStatus>().default("draft").notNull(),
    audience: varchar("audience", { length: 16 }).$type<InfoPackageAudience>().default("all").notNull(),
    emailSubject: varchar("email_subject", { length: 150 }).default("").notNull(),
    emailBody: varchar("email_body", { length: 4000 }).default("").notNull(),
    linkDays: integer("link_days").default(30).notNull(),
    attachFiles: boolean("attach_files").default(false).notNull(),
    revision: integer("revision").default(1).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("info_packages_business_id_unique").on(table.businessId, table.id),
    index("info_packages_business_created_idx").on(table.businessId, table.createdAt.desc()),
  ],
);

/** A file or a link in a package, in order; never both (info_package_items_file_or_link). */
export const infoPackageItems = pgTable(
  "info_package_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** The package, which must be the business's own (info_package_items_package_fk). */
    packageId: uuid("package_id").notNull(),
    position: integer("position").notNull(),
    /** A 'package' upload of the same business (info_package_items_file_check). */
    storageObjectId: uuid("storage_object_id").references(() => storageObjects.id, { onDelete: "cascade" }),
    url: varchar("url", { length: 2000 }),
    displayName: varchar("display_name", { length: 120 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("info_package_items_package_idx").on(table.businessId, table.packageId, table.position)],
);

/** The receptionists that offer a package whose audience is selected. */
export const infoPackageReceptionists = pgTable(
  "info_package_receptionists",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    packageId: uuid("package_id").notNull(),
    /** A receptionist of the same business (info_package_receptionists_receptionist_fk). */
    receptionistId: uuid("receptionist_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.packageId, table.receptionistId] }),
    index("info_package_receptionists_receptionist_idx").on(table.businessId, table.receptionistId),
  ],
);

/** A business's sending settings for packages, one row a business. */
export const infoPackageSettings = pgTable("info_package_settings", {
  businessId: uuid("business_id").primaryKey().references(() => businesses.id, { onDelete: "cascade" }),
  senderName: varchar("sender_name", { length: 80 }).default("").notNull(),
  replyTo: varchar("reply_to", { length: 320 }).default("").notNull(),
  mailingAddress: varchar("mailing_address", { length: 300 }).default("").notNull(),
  contactLine: varchar("contact_line", { length: 200 }).default("").notNull(),
  privacyUrl: varchar("privacy_url", { length: 2000 }),
  /** Set when the business's packages bounce or draw complaints; nothing sends until a person clears it. */
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  pausedReason: varchar("paused_reason", { length: 200 }),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** The info package tables, for the schema object. */
export const infoPackageTables = { infoPackages, infoPackageItems, infoPackageReceptionists, infoPackageSettings };
