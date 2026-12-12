import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// The tables migration 0172 adds for services that book in Cal.com or
// Calendly (docs/features/calendar-integrations.md). index.ts imports this
// module, through featureTables.ts, before it defines its own tables, so
// nothing here may read one of them while this module loads: only the
// references' callbacks, which Drizzle calls later, do. Import it through
// index.ts, which exports all of it, never directly.
import { appointments, businesses, services, staff, users } from "./index";

export type SchedulerProvider = "calcom" | "calendly";
export type SchedulerConnectionStatus = "connected" | "error" | "disconnected";

/** What a booking of a linked event type sends besides the person (SchedulerBookingDetails in @lobbystack/providers). */
export type SchedulerLinkDetails = {
  location?: { kind: string; value?: string; integration?: string; callerPhone?: true };
  phoneField?: true;
  phoneQuestion?: { question: string; position: number };
};

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

/**
 * A business's connected Cal.com or Calendly account. One live connection
 * per scheduler per business; a disconnected one stays, without its tokens,
 * for the bookings it made.
 */
export const schedulerConnections = pgTable(
  "scheduler_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 16 }).$type<SchedulerProvider>().notNull(),
    connectedByUserId: uuid("connected_by_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Cal.com's user id, or Calendly's user URI. */
    externalAccountId: text("external_account_id").notNull(),
    accountName: text("account_name"),
    accountEmail: text("account_email"),
    accountTimezone: varchar("account_timezone", { length: 80 }),
    /** Calendly's organization URI, which its webhook subscriptions name. */
    externalOrganizationId: text("external_organization_id"),
    encryptedAccessToken: text("encrypted_access_token"),
    encryptedRefreshToken: text("encrypted_refresh_token"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    /** The scheduler's id for the webhook that reports cancellations and moves. */
    webhookId: text("webhook_id"),
    encryptedWebhookSecret: text("encrypted_webhook_secret"),
    /** The inactive staff entry copies of its bookings carry. */
    placeholderStaffId: uuid("placeholder_staff_id").references(() => staff.id, { onDelete: "set null" }),
    status: varchar("status", { length: 16 }).$type<SchedulerConnectionStatus>().default("connected").notNull(),
    lastError: text("last_error"),
    /** When the worker last compared the copies of its bookings with the scheduler. */
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("scheduler_connections_business_id_unique").on(table.businessId, table.id),
    uniqueIndex("scheduler_connections_live_unique").on(table.businessId, table.provider).where(sql`${table.status} <> 'disconnected'`),
    index("scheduler_connections_placeholder_idx").on(table.placeholderStaffId).where(sql`${table.placeholderStaffId} is not null`),
  ],
);

/** Which service books in which event type. A service books in one at most; the connection must be the business's own. */
export const schedulerServiceLinks = pgTable(
  "scheduler_service_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    serviceId: uuid("service_id").notNull().references(() => services.id, { onDelete: "cascade" }),
    /** Cal.com's event type id, or Calendly's event type URI. */
    externalEventTypeId: text("external_event_type_id").notNull(),
    eventTypeName: text("event_type_name").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    needsEmail: boolean("needs_email").default(false).notNull(),
    bookingUrl: text("booking_url"),
    details: jsonb("details").$type<SchedulerLinkDetails>().default({}).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("scheduler_service_links_service_unique").on(table.businessId, table.serviceId),
    index("scheduler_service_links_connection_idx").on(table.connectionId),
  ],
);

/** The appointments LobbyStack booked in a scheduler, with the scheduler's ids for each. */
export const schedulerBookings = pgTable(
  "scheduler_bookings",
  {
    appointmentId: uuid("appointment_id").primaryKey().references(() => appointments.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    provider: varchar("provider", { length: 16 }).$type<SchedulerProvider>().notNull(),
    /** Cal.com's booking uid, or Calendly's scheduled event URI. */
    externalBookingId: text("external_booking_id").notNull(),
    /** Calendly's invitee URI. */
    externalInviteeId: text("external_invitee_id"),
    cancelUrl: text("cancel_url"),
    rescheduleUrl: text("reschedule_url"),
    /** When the scheduler's booking was cancelled, at LobbyStack's request or in the scheduler. */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("scheduler_bookings_external_unique").on(table.connectionId, table.externalBookingId),
    index("scheduler_bookings_invitee_idx").on(table.connectionId, table.externalInviteeId).where(sql`${table.externalInviteeId} is not null`),
    index("scheduler_bookings_business_idx").on(table.businessId),
  ],
);

export const schedulerTables = { schedulerConnections, schedulerServiceLinks, schedulerBookings };
