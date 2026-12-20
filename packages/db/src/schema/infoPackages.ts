import { boolean, char, index, integer, jsonb, pgTable, primaryKey, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// The tables migrations 0167 and 0168 add for info packages, as 0169, 0170, 0171, 0173 and 0191 changed them
// (docs/features/info-packages.md). index.ts imports this module, through
// featureTables.ts, before it defines its own tables, so nothing here may read
// one of them while this module loads: only the references' callbacks, which
// Drizzle calls later, do. Import it through index.ts, which exports all of it.
import { businesses, calls, contacts, conversations, receptionistProfiles, storageObjects, users } from "./index";

type InfoPackageStatus = "draft" | "active" | "paused" | "archived";
type InfoPackageAudience = "all" | "selected";
type InfoPackageDeliveryChannel = "call" | "chat" | "text" | "dashboard";
type InfoPackageDeliveryRequest = "asked" | "accepted_offer" | "team" | "test";
type InfoPackageDeliveryStatus = "requested" | "queued" | "sent" | "delivered" | "bounced" | "complained" | "suppressed" | "failed" | "shared";
/** The email's subject and text in other languages, by interface language (info_packages_email_translations_check). */
type InfoPackageEmailTranslations = Partial<Record<"en" | "fr" | "es" | "sr", { subject: string; body: string }>>;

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
    /** Since 0170: the subject and text in other languages; a language without its own gets the main ones. */
    emailTranslations: jsonb("email_translations").$type<InfoPackageEmailTranslations>().default({}).notNull(),
    linkDays: integer("link_days").default(30).notNull(),
    attachFiles: boolean("attach_files").default(false).notNull(),
    /** Since 0173: a website chat may share the package's download link instead of emailing it. Off: email only. */
    chatLink: boolean("chat_link").default(true).notNull(),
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

/**
 * One package email: who asked for it, from which call or chat, where it went
 * and what became of it. Its link carries its own proof, an HMAC of the id and
 * link_version, so no token is kept. Since 0175 a call or a chat may email a
 * package again, to the address it went to (the domain's limits count them),
 * and keeps one request that wasn't sent of each package
 * (info_package_deliveries_conversation_request_unique). Since 0173 a row with the
 * status shared is a download link a website chat showed, with no email and no
 * address, one of each package a chat (info_package_deliveries_conversation_link_unique).
 */
export const infoPackageDeliveries = pgTable(
  "info_package_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** The package, which must be the business's own (info_package_deliveries_package_fk). */
    packageId: uuid("package_id").notNull(),
    packageName: varchar("package_name", { length: 80 }).notNull(),
    packageRevision: integer("package_revision").notNull(),
    /** Deleting the contact, the call or the chat erases the email (info_package_deliveries_erase, migration 0171): see erasedAt. */
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    callId: uuid("call_id").references(() => calls.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    receptionistId: uuid("receptionist_id").references(() => receptionistProfiles.id, { onDelete: "set null" }),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
    channel: varchar("channel", { length: 16 }).$type<InfoPackageDeliveryChannel>().notNull(),
    request: varchar("request", { length: 16 }).$type<InfoPackageDeliveryRequest>().notNull(),
    requestEvidence: varchar("request_evidence", { length: 500 }).default("").notNull(),
    /** Null for a request that wasn't sent and has no address yet, a link shared in a chat, or an erased email (info_package_deliveries_recipient_unless_requested). */
    recipientEmail: varchar("recipient_email", { length: 320 }),
    /** HMAC-SHA256 of the lower-cased address, keyed from ENCRYPTION_KEY; null while the status is requested, and for a link shared in a chat. */
    recipientHash: char("recipient_hash", { length: 64 }),
    firstName: varchar("first_name", { length: 40 }),
    locale: varchar("locale", { length: 8 }).default("en").notNull(),
    status: varchar("status", { length: 16 }).$type<InfoPackageDeliveryStatus>().default("queued").notNull(),
    statusReason: varchar("status_reason", { length: 64 }),
    provider: varchar("provider", { length: 16 }).$type<"resend" | "smtp">(),
    providerMessageId: varchar("provider_message_id", { length: 255 }),
    linkVersion: integer("link_version").default(1).notNull(),
    linkExpiresAt: timestamp("link_expires_at", { withTimezone: true }).notNull(),
    linkDisabledAt: timestamp("link_disabled_at", { withTimezone: true }),
    downloads: integer("downloads").default(0).notNull(),
    lastDownloadedAt: timestamp("last_downloaded_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    retentionUntil: timestamp("retention_until", { withTimezone: true }).notNull(),
    /**
     * When its call, chat or contact was deleted: the address, first name and
     * words are gone, nothing shows the email, and it only counts toward the
     * limits until the privacy sweep deletes it.
     */
    erasedAt: timestamp("erased_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("info_package_deliveries_package_idx").on(table.businessId, table.packageId, table.createdAt.desc()),
    index("info_package_deliveries_recipient_idx").on(table.recipientHash, table.createdAt.desc()),
    index("info_package_deliveries_created_idx").on(table.createdAt.desc()),
    index("info_package_deliveries_retention_idx").on(table.retentionUntil),
  ],
);

/** Addresses a business sends no package email to, as keyed hashes: the recipient unsubscribed, or the team stopped them. */
export const emailSuppressions = pgTable(
  "email_suppressions",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    addressHash: char("address_hash", { length: 64 }).notNull(),
    reason: varchar("reason", { length: 16 }).$type<"unsubscribed" | "team">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.businessId, table.addressHash] })],
);

/** The info package tables, for the schema object. The deployment's own suppression list is read only through app functions, so it has no table here. */
export const infoPackageTables = { infoPackages, infoPackageItems, infoPackageReceptionists, infoPackageSettings, infoPackageDeliveries, emailSuppressions };
