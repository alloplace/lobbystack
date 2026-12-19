import { sql } from "drizzle-orm";
import {
  bigint, boolean, char, customType, date, doublePrecision, index, integer, jsonb, numeric, pgTable, pgView,
  primaryKey, smallint, text, timestamp, uniqueIndex, uuid, varchar,
} from "drizzle-orm/pg-core";
import { topUpCheckoutColumns, topUpCodeColumns, topUpPackPlanColumns, topUpTables, topUpUsageColumns } from "./billingTopUps";
export * from "./billingTopUps";
import { featureTables } from "./featureTables";
export * from "./featureTables";
import { starterKnowledgeBusinessColumns, starterKnowledgeTables } from "./starterKnowledge";
export * from "./starterKnowledge";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

const legacyId = {
  legacyConvexId: text("legacy_convex_id"),
};

// The receptionist that answered a call, conversation or inbox item: always
// set (migration 0143). An insert that leaves it out sends DEFAULT, and the
// database gives the row its business's default receptionist
// (app.fill_default_receptionist).
const answeringReceptionistId = () => uuid("receptionist_id").notNull().$defaultFn(() => sql`default`);

const vector = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector(1536)";
  },
  toDriver(value) {
    return `[${value.join(",")}]`;
  },
  fromDriver(value) {
    const raw = String(value).replace(/^\[/, "").replace(/\]$/, "");
    return raw.length === 0 ? [] : raw.split(",").map(Number);
  },
});

const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return "tsvector";
  },
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name"),
    email: text("email").notNull(),
    normalizedEmail: text("normalized_email").notNull(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    image: text("image"),
    phone: text("phone"),
    phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }),
    passwordHash: text("password_hash"),
    passwordAlgorithm: varchar("password_algorithm", { length: 32 }),
    platformRole: varchar("platform_role", { length: 32 }).default("operator").notNull(),
    activeBusinessId: uuid("active_business_id"),
    preferredLocale: varchar("preferred_locale", { length: 8 }).default("en").notNull(),
    // The PLATFORM_API_KEYS entry and partner whose POST /users made the account. Keys are not rows.
    createdByPlatformKeyId: uuid("created_by_platform_key_id"),
    createdByPartnerId: varchar("created_by_partner_id", { length: 40 }),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("users_normalized_email_unique").on(table.normalizedEmail),
    uniqueIndex("users_legacy_convex_id_unique").on(table.legacyConvexId),
    index("users_phone_idx").on(table.phone),
  ],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    password: text("password"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    idToken: text("id_token"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("accounts_provider_account_unique").on(table.providerId, table.accountId),
    index("accounts_user_idx").on(table.userId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    token: text("token").notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (table) => [uniqueIndex("sessions_token_unique").on(table.token), index("sessions_user_idx").on(table.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

export const businesses = pgTable(
  "businesses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: varchar("slug", { length: 120 }).notNull(),
    name: text("name").notNull(),
    // The person the business is for, as the first onboarding step asks: its
    // owner, or whoever its profile stands for (migration 0176).
    ownerName: text("owner_name"),
    legalName: text("legal_name"),
    timezone: varchar("timezone", { length: 80 }).notNull(),
    defaultLocale: varchar("default_locale", { length: 8 }).default("en").notNull(),
    businessType: varchar("business_type", { length: 64 }).notNull(),
    deploymentMode: varchar("deployment_mode", { length: 32 }).default("cloud").notNull(),
    status: varchar("status", { length: 32 }).default("active").notNull(),
    websiteUrl: text("website_url"),
    onboardingStage: varchar("onboarding_stage", { length: 64 }).default("create_business").notNull(),
    onboardingAttribution: varchar("onboarding_attribution", { length: 120 }),
    setupGuideSkippedSteps: jsonb("setup_guide_skipped_steps").$type<string[]>().default([]).notNull(),
    phoneNumberReplacementReservedAt: timestamp("phone_number_replacement_reserved_at", { withTimezone: true }),
    phoneNumberReplacementUsedAt: timestamp("phone_number_replacement_used_at", { withTimezone: true }),
    telemetryEnabled: boolean("telemetry_enabled").default(true).notNull(),
    // Keep a debug trace of each AI turn (what the model was given and did), see ADR 0009.
    aiTracesEnabled: boolean("ai_traces_enabled").default(false).notNull(),
    // Who may get an email after each call, and whether it holds the whole
    // transcript or only the summary and a link. See migration 0117.
    callTranscriptRecipients: varchar("call_transcript_recipients", { length: 32 }).$type<"nobody" | "owners_and_admins" | "team">().default("owners_and_admins").notNull(),
    callTranscriptContent: varchar("call_transcript_content", { length: 32 }).$type<"summary" | "transcript">().default("summary").notNull(),
    // Who set the opening hours: none yet, AI from the knowledge sources, or a person.
    hoursSource: varchar("hours_source", { length: 16 }).$type<"none" | "generated" | "operator">().default("none").notNull(),
    hoursFingerprint: varchar("hours_fingerprint", { length: 64 }),
    hoursGeneratedAt: timestamp("hours_generated_at", { withTimezone: true }),
    // When and by whom an owner canceled the business (status "canceled"), which closes it to its team and deletes nothing. See migration 0130.
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    canceledByUserId: uuid("canceled_by_user_id").references(() => users.id, { onDelete: "set null" }),
    // Settings every receptionist shares (migration 0133): the business
    // summary, the AI and recording notice and the appointment change rules.
    summary: text("summary").default("").notNull(),
    // Who wrote the summary: "placeholder" (sign-up default), "generated" (AI,
    // from the articles for everyone) or "operator". Generation never replaces
    // an operator's summary.
    summarySource: varchar("summary_source", { length: 16 }).$type<"placeholder" | "generated" | "operator">().default("placeholder").notNull(),
    summaryFingerprint: varchar("summary_fingerprint", { length: 64 }),
    summaryGeneratedAt: timestamp("summary_generated_at", { withTimezone: true }),
    // Whether calls say, after the greeting, that the caller is speaking with
    // an AI and the call is recorded and transcribed.
    recordingNotice: boolean("recording_notice").default(true).notNull(),
    appointmentChangePolicy: jsonb("appointment_change_policy").$type<Record<string, unknown>>(),
    // The language the team reads conversations in: call turns and messages in another one get a translation
    // into it. Null turns translation off. See migration 0159.
    translationLocale: varchar("translation_locale", { length: 8 }).default("en"),
    // The industry picked for starter knowledge (migration 0160).
    ...starterKnowledgeBusinessColumns,
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("businesses_slug_unique").on(table.slug),
    uniqueIndex("businesses_legacy_convex_id_unique").on(table.legacyConvexId),
  ],
);

export const businessMemberships = pgTable(
  "business_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 32 }).notNull(),
    status: varchar("status", { length: 32 }).default("active").notNull(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("business_memberships_business_user_unique").on(table.businessId, table.userId),
    index("business_memberships_user_idx").on(table.userId),
  ],
);

export const businessInvitations = pgTable(
  "business_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    invitedByUserId: uuid("invited_by_user_id").notNull().references(() => users.id),
    email: text("email").notNull(),
    normalizedEmail: text("normalized_email").notNull(),
    role: varchar("role", { length: 32 }).notNull(),
    tokenHash: text("token_hash").notNull(),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // A claim link: accepting it makes the invitee an owner and takes the inviter off the team.
    transfersOwnership: boolean("transfers_ownership").default(false).notNull(),
    acceptedByUserId: uuid("accepted_by_user_id").references(() => users.id),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("business_invitations_token_hash_unique").on(table.tokenHash),
    index("business_invitations_business_status_idx").on(table.businessId, table.status),
    index("business_invitations_email_idx").on(table.normalizedEmail),
  ],
);

/** An owner's request to cancel their account's root business: the emailed link's token, hashed, and until when it works. Migration 0130. */
export const businessCancellationRequests = pgTable(
  "business_cancellation_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    requestedByUserId: uuid("requested_by_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The address the confirmation link went to: the owner's, when they asked. */
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull(),
    status: varchar("status", { length: 32 }).$type<"pending" | "confirmed" | "replaced">().default("pending").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("business_cancellation_requests_token_unique").on(table.tokenHash),
    index("business_cancellation_requests_business_idx").on(table.businessId, table.status),
  ],
);

export const prospectDemos = pgTable(
  "prospect_demos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    status: varchar("status", { length: 32 }).default("preparing").notNull(),
    locale: varchar("locale", { length: 8 }).default("en").notNull(),
    suggestedPrompts: jsonb("suggested_prompts").$type<string[]>().default([]).notNull(),
    recipientEmail: text("recipient_email"),
    recipientName: text("recipient_name"),
    campaignId: text("campaign_id"),
    websiteUrl: text("website_url").notNull(),
    businessName: text("business_name").notNull(),
    operatorUserId: uuid("operator_user_id").notNull().references(() => users.id),
    websiteIngestionJobId: uuid("website_ingestion_job_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    claimedByUserId: uuid("claimed_by_user_id").references(() => users.id),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("prospect_demos_token_hash_unique").on(table.tokenHash),
    uniqueIndex("prospect_demos_business_unique").on(table.businessId),
    index("prospect_demos_status_expires_idx").on(table.status, table.expiresAt),
  ],
);

export const staff = pgTable(
  "staff",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    timezone: varchar("timezone", { length: 80 }).notNull(),
    active: boolean("active").default(true).notNull(),
    transferNumber: text("transfer_number"),
    ...legacyId,
    ...timestamps,
  },
  (table) => [index("staff_business_active_idx").on(table.businessId, table.active)],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: varchar("slug", { length: 120 }).notNull(),
    localizedNames: jsonb("localized_names").$type<Record<string, string>>(),
    description: text("description"),
    durationMinutes: integer("duration_minutes").notNull(),
    active: boolean("active").default(true).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...legacyId,
    ...timestamps,
  },
  (table) => [uniqueIndex("services_business_slug_live_unique").on(table.businessId, table.slug).where(sql`${table.deletedAt} is null`), index("services_business_idx").on(table.businessId)],
);

export const staffServiceAssignments = pgTable(
  "staff_service_assignments",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id").notNull().references(() => services.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (table) => [primaryKey({ columns: [table.staffId, table.serviceId] }), index("assignments_business_idx").on(table.businessId)],
);

export const businessHours = pgTable(
  "business_hours",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    dayOfWeek: integer("day_of_week").notNull(),
    openMinutes: integer("open_minutes").notNull(),
    closeMinutes: integer("close_minutes").notNull(),
    ...timestamps,
  },
  // A day can have several windows, such as a morning and an afternoon around a lunch break.
  (table) => [uniqueIndex("business_hours_business_day_open_unique").on(table.businessId, table.dayOfWeek, table.openMinutes)],
);

export const closures = pgTable(
  "closures",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    reason: text("reason").notNull(),
    ...timestamps,
  },
  (table) => [index("closures_business_starts_idx").on(table.businessId, table.startsAt)],
);

export const phoneNumbers = pgTable(
  "phone_numbers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    e164: varchar("e164", { length: 32 }).notNull(),
    providerPhoneId: varchar("provider_phone_id", { length: 255 }),
    voiceEnabled: boolean("voice_enabled").default(true).notNull(),
    smsEnabled: boolean("sms_enabled").default(true).notNull(),
    status: varchar("status", { length: 32 }).default("active").notNull(),
    reclaimScheduledAt: timestamp("reclaim_scheduled_at", { withTimezone: true }),
    reclaimReason: varchar("reclaim_reason", { length: 64 }),
    voiceWebhookStatus: varchar("voice_webhook_status", { length: 32 }),
    voiceWebhookTargetUrl: text("voice_webhook_target_url"),
    voiceWebhookLastSyncedAt: timestamp("voice_webhook_last_synced_at", { withTimezone: true }),
    voiceWebhookLastError: text("voice_webhook_last_error"),
    smsWebhookStatus: varchar("sms_webhook_status", { length: 32 }),
    smsWebhookTargetUrl: text("sms_webhook_target_url"),
    smsWebhookLastSyncedAt: timestamp("sms_webhook_last_synced_at", { withTimezone: true }),
    smsWebhookLastError: text("sms_webhook_last_error"),
    // Who answers the number; null means the default receptionist. A paused or
    // archived one's calls go to the default (app.effective_receptionist).
    receptionistId: uuid("receptionist_id"),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("phone_numbers_e164_unreclaimed_unique").on(table.e164).where(sql`${table.status} <> 'reclaimed'`),
    uniqueIndex("phone_numbers_provider_id_unique").on(table.providerPhoneId),
    index("phone_numbers_business_idx").on(table.businessId),
    index("phone_numbers_business_receptionist_idx").on(table.businessId, table.receptionistId),
  ],
);

export const onboardingPhoneVerifications = pgTable("onboarding_phone_verifications", {
  id: uuid("id").defaultRandom().primaryKey(), businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), phoneE164: varchar("phone_e164", { length: 32 }).notNull(), countryCode: varchar("country_code", { length: 2 }).notNull(), lineType: varchar("line_type", { length: 32 }), providerVerificationId: varchar("provider_verification_id", { length: 255 }), status: varchar("status", { length: 32 }).default("queued").notNull(), startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), approvedAt: timestamp("approved_at", { withTimezone: true }), attemptCount: integer("attempt_count").default(0).notNull(), lastError: text("last_error"), requestFingerprint: text("request_fingerprint").notNull(), codeHash: text("code_hash"), ...timestamps,
}, (table) => [index("onboarding_phone_verifications_business_user_idx").on(table.businessId, table.userId, table.updatedAt), index("onboarding_phone_verifications_provider_idx").on(table.providerVerificationId), index("onboarding_phone_verifications_user_phone_status_idx").on(table.userId, table.phoneE164, table.status, table.updatedAt)]);

export const onboardingNumberClaimEvents = pgTable("onboarding_number_claim_events", {
  id: uuid("id").defaultRandom().primaryKey(), businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), purpose: varchar("purpose", { length: 32 }).default("onboarding").notNull(), replacingPhoneNumberId: uuid("replacing_phone_number_id").references(() => phoneNumbers.id, { onDelete: "set null" }), requestedE164: varchar("requested_e164", { length: 32 }).notNull(), selectionContext: jsonb("selection_context").$type<Record<string, unknown>>().notNull(), claimTokenHash: text("claim_token_hash").notNull(), idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(), status: varchar("status", { length: 32 }).default("reserved").notNull(), phoneNumberId: uuid("phone_number_id").references(() => phoneNumbers.id, { onDelete: "set null" }), providerPhoneId: varchar("provider_phone_id", { length: 255 }), reservedAt: timestamp("reserved_at", { withTimezone: true }).defaultNow().notNull(), purchasedAt: timestamp("purchased_at", { withTimezone: true }), completedAt: timestamp("completed_at", { withTimezone: true }), attemptCount: integer("attempt_count").default(0).notNull(), lastError: text("last_error"), alternatives: jsonb("alternatives").$type<Array<Record<string, unknown>>>(), ...timestamps,
}, (table) => [uniqueIndex("onboarding_number_claim_events_business_key_unique").on(table.businessId, table.idempotencyKey), uniqueIndex("onboarding_number_claim_events_provider_unique").on(table.providerPhoneId), index("onboarding_number_claim_events_user_purchased_idx").on(table.userId, table.purchasedAt), index("onboarding_number_claim_events_business_status_idx").on(table.businessId, table.status, table.reservedAt)]);

export const receptionistProfiles = pgTable(
  "receptionist_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    greeting: text("greeting").notNull(),
    tone: text("tone").notNull(),
    bookingPolicy: text("booking_policy").notNull(),
    voiceInstructions: text("voice_instructions"),
    smsInstructions: text("sms_instructions"),
    chatInstructions: text("chat_instructions"),
    transferMode: varchar("transfer_mode", { length: 32 }).notNull(),
    transferNumber: text("transfer_number"),
    bookingMode: varchar("booking_mode", { length: 16 }).default("instant").notNull(),
    // One row per receptionist since migration 0133. The settings every
    // receptionist shares are on businesses, and a new business gets its
    // default receptionist from the database (migration 0143).
    name: varchar("name", { length: 80 }).default("Front desk").notNull(),
    // "What it helps with": the picker shows it, and the other receptionists use it to send visitors here.
    description: varchar("description", { length: 160 }).default("").notNull(),
    // The page address /profile/<slug>/<handle>; null on the default receptionist.
    handle: varchar("handle", { length: 60 }),
    // Exactly one per business. A row inserted without saying is the default.
    isDefault: boolean("is_default").default(true).notNull(),
    knowledgeScope: varchar("knowledge_scope", { length: 16 }).$type<"all" | "audience">().default("all").notNull(),
    // Shown in the business page's picker.
    listed: boolean("listed").default(true).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    // The language its calls start in; null uses the business's.
    locale: varchar("locale", { length: 8 }),
    status: varchar("status", { length: 16 }).$type<"active" | "paused">().default("active").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("receptionist_profiles_business_default_unique").on(table.businessId).where(sql`${table.isDefault}`),
    uniqueIndex("receptionist_profiles_business_handle_unique").on(table.businessId, table.handle).where(sql`${table.handle} is not null and ${table.archivedAt} is null`),
    uniqueIndex("receptionist_profiles_business_id_unique").on(table.businessId, table.id),
    index("receptionist_profiles_business_order_idx").on(table.businessId, table.sortOrder, table.name),
  ],
);

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    name: text("name"),
    phone: varchar("phone", { length: 32 }),
    email: text("email"),
    timezone: varchar("timezone", { length: 80 }),
    preferredLocale: varchar("preferred_locale", { length: 8 }),
    smsConsentStatus: varchar("sms_consent_status", { length: 32 }),
    smsConsentUpdatedAt: timestamp("sms_consent_updated_at", { withTimezone: true }),
    smsConsentSource: varchar("sms_consent_source", { length: 64 }),
    // The status a STOP to the shared sender replaced, which START restores.
    smsConsentStatusBeforeOptOut: varchar("sms_consent_status_before_opt_out", { length: 32 }),
    operatorBlockedAt: timestamp("operator_blocked_at", { withTimezone: true }),
    ...legacyId,
    ...timestamps,
  },
  (table) => [uniqueIndex("contacts_business_phone_unique").on(table.businessId, table.phone).where(sql`${table.phone} is not null`), index("contacts_business_email_idx").on(table.businessId, table.email)],
);

// A contact's keypad PIN for appointment changes, kept apart so the contact row never carries it.
export const contactPasscodes = pgTable(
  "contact_passcodes",
  {
    contactId: uuid("contact_id").primaryKey().references(() => contacts.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    passcodeHash: text("passcode_hash").notNull(),
    // Wrong PINs in a row, across calls. Reaching the limit sets lockedAt until a new PIN is set.
    failedAttempts: integer("failed_attempts").default(0).notNull(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    setAt: timestamp("set_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps,
  },
  (table) => [index("contact_passcodes_business_idx").on(table.businessId)],
);

export const widgetKeys = pgTable(
  "widget_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    keyHash: text("key_hash").notNull(),
    // The key itself, which is public, so the dashboard can show its snippet again. Null on older keys.
    keyValue: text("key_value"),
    label: varchar("label", { length: 120 }),
    status: varchar("status", { length: 32 }).default("active").notNull(),
    allowedOrigins: jsonb("allowed_origins").$type<string[]>().notNull().default([]),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    // Who answers the widget; null means the default receptionist.
    receptionistId: uuid("receptionist_id"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("widget_keys_key_hash_unique").on(table.keyHash),
    index("widget_keys_business_created_idx").on(table.businessId, table.createdAt),
    index("widget_keys_business_receptionist_idx").on(table.businessId, table.receptionistId),
  ],
);

// A business's public page at /profile/<slug>. It is opt-in: no row, or
// published false, means no page. Its widget key may chat from the
// deployment's own domain only while the page is published.
export const businessPublicProfiles = pgTable("business_public_profiles", {
  businessId: uuid("business_id").primaryKey().references(() => businesses.id, { onDelete: "cascade" }),
  published: boolean("published").default(false).notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  category: varchar("category", { length: 80 }),
  description: text("description"),
  addressLine1: text("address_line1"),
  addressLine2: text("address_line2"),
  city: text("city"),
  region: text("region"),
  postalCode: text("postal_code"),
  countryCode: varchar("country_code", { length: 2 }),
  publicEmail: text("public_email"),
  showPhone: boolean("show_phone").default(true).notNull(),
  showHours: boolean("show_hours").default(true).notNull(),
  showServices: boolean("show_services").default(true).notNull(),
  showMap: boolean("show_map").default(true).notNull(),
  widgetKeyId: uuid("widget_key_id").references(() => widgetKeys.id, { onDelete: "set null" }),
  // What the page offers with that widget: the chat, or only the Talk button (migration 0166).
  widgetMode: varchar("widget_mode", { length: 8 }).$type<"chat" | "talk">().default("chat").notNull(),
  // False on a row the first onboarding step made to keep the address: until an
  // owner or the API saves the settings, the page takes the defaults of a page
  // with no row (migration 0176).
  settingsSaved: boolean("settings_saved").default(true).notNull(),
  ...timestamps,
});

// QR short links, /q/<code> (migration 0140). Each opens one receptionist's
// page, or since 0184 an https web address on another website (never both); a
// paused link, or one whose receptionist is paused or archived, opens the
// default receptionist's, so a printed sign always reaches someone.
export const entryLinks = pgTable(
  "entry_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    receptionistId: uuid("receptionist_id"),
    externalUrl: text("external_url"),
    code: varchar("code", { length: 12 }).notNull(),
    label: varchar("label", { length: 80 }).default("").notNull(),
    status: varchar("status", { length: 16 }).$type<"active" | "paused">().default("active").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("entry_links_code_unique").on(table.code),
    uniqueIndex("entry_links_business_id_unique").on(table.businessId, table.id),
    index("entry_links_business_created_idx").on(table.businessId, table.createdAt.desc()),
    index("entry_links_business_receptionist_idx").on(table.businessId, table.receptionistId),
  ],
);

// Scans of each entry link per UTC day. Nothing about the visitor; kept 13 months.
export const entryLinkDailyScans = pgTable(
  "entry_link_daily_scans",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    entryLinkId: uuid("entry_link_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    scans: integer("scans").default(0).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.entryLinkId, table.day] }),
    index("entry_link_daily_scans_business_day_idx").on(table.businessId, table.day),
  ],
);

export const widgetVisitors = pgTable(
  "widget_visitors",
  {
    id: uuid("id").primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    // When the visitor was last linked to a contact. Deleting the contact clears
    // contact_id but not this, so a later link only takes chats that started after it.
    contactLinkedAt: timestamp("contact_linked_at", { withTimezone: true }),
    name: text("name"),
    email: text("email"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps,
  },
  (table) => [
    index("widget_visitors_business_last_seen_idx").on(table.businessId, table.lastSeenAt),
    index("widget_visitors_contact_idx").on(table.businessId, table.contactId),
  ],
);

export const smsConsentEvents = pgTable(
  "sms_consent_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    phone: varchar("phone", { length: 32 }).notNull(),
    recipientType: varchar("recipient_type", { length: 16 }).default("contact").notNull(),
    action: varchar("action", { length: 32 }).notNull(),
    source: varchar("source", { length: 160 }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [uniqueIndex("sms_consent_events_legacy_convex_id_unique").on(table.legacyConvexId), index("sms_consent_events_business_idx").on(table.businessId, table.occurredAt), index("sms_consent_events_phone_idx").on(table.phone, table.occurredAt)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    widgetVisitorId: uuid("widget_visitor_id").references(() => widgetVisitors.id, { onDelete: "set null" }),
    channel: varchar("channel", { length: 32 }).notNull(),
    status: varchar("status", { length: 32 }).default("open").notNull(),
    automationState: varchar("automation_state", { length: 32 }).default("ai_active").notNull(),
    automationPausedAt: timestamp("automation_paused_at", { withTimezone: true }),
    automationPausedByUserId: uuid("automation_paused_by_user_id").references(() => users.id, { onDelete: "set null" }),
    // A website visitor asked for a person and is waiting for someone from the team to join.
    teamRequestedAt: timestamp("team_requested_at", { withTimezone: true }),
    // Set when an owner or admin archives the conversation, which hides it
    // from the Messages list. A new message clears it. Nothing is deleted.
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    summary: text("summary"),
    currentIntent: text("current_intent"),
    locale: varchar("locale", { length: 8 }),
    // The receptionist that answered. An insert may leave it out for the default one.
    receptionistId: answeringReceptionistId(),
    revision: integer("revision").default(0).notNull(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    index("conversations_business_status_idx").on(table.businessId, table.status),
    index("conversations_contact_idx").on(table.businessId, table.contactId),
    index("conversations_business_widget_visitor_idx").on(table.businessId, table.widgetVisitorId),
    index("conversations_business_receptionist_updated_idx").on(table.businessId, table.receptionistId, table.updatedAt.desc()),
    index("conversations_business_waiting_idx").on(table.businessId).where(sql`${table.automationState} = 'human_handoff' and ${table.status} = 'open' and ${table.archivedAt} is null`),
  ],
);

export const conversationSessions = pgTable(
  "conversation_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    callId: uuid("call_id"),
    channel: varchar("channel", { length: 32 }).notNull(),
    status: varchar("status", { length: 32 }).default("open").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).defaultNow().notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    summaryGeneratedAt: timestamp("summary_generated_at", { withTimezone: true }),
    summaryKind: varchar("summary_kind", { length: 32 }),
    summary: jsonb("summary").$type<Record<string, unknown>>(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [index("conversation_sessions_conversation_idx").on(table.conversationId, table.startedAt), uniqueIndex("conversation_sessions_call_unique").on(table.callId).where(sql`${table.callId} is not null`)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    conversationSessionId: uuid("conversation_session_id").references(() => conversationSessions.id, { onDelete: "set null" }),
    direction: varchar("direction", { length: 16 }).notNull(),
    channel: varchar("channel", { length: 32 }).notNull(),
    providerMessageId: varchar("provider_message_id", { length: 255 }),
    providerUpdatedAt: timestamp("provider_updated_at", { withTimezone: true }),
    providerPrice: doublePrecision("provider_price"),
    providerPriceUnit: varchar("provider_price_unit", { length: 16 }),
    providerCostUsd: doublePrecision("provider_cost_usd"),
    providerNumSegments: integer("provider_num_segments"),
    body: text("body").notNull(),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    providerStatus: varchar("provider_status", { length: 64 }),
    senderRole: varchar("sender_role", { length: 32 }),
    // The team member who wrote it, so a website chat can show their name.
    sentByUserId: uuid("sent_by_user_id").references(() => users.id, { onDelete: "set null" }),
    aiGenerated: boolean("ai_generated").default(false).notNull(),
    media: jsonb("media").$type<Array<Record<string, unknown>>>(),
    revision: integer("revision").default(0).notNull(),
    contentExpiresAt: timestamp("content_expires_at", { withTimezone: true }),
    // The message in the business's translation language, the language that is (set once translated, so another
    // value means "not yet") and the one it was written in. See migration 0159.
    translation: text("translation"),
    translationLocale: varchar("translation_locale", { length: 8 }),
    sourceLocale: varchar("source_locale", { length: 8 }),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("messages_provider_id_unique").on(table.providerMessageId),
    index("messages_business_idx").on(table.businessId, table.createdAt),
    index("messages_conversation_idx").on(table.conversationId, table.createdAt),
  ],
);

export const calls = pgTable(
  "calls",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    provider: varchar("provider", { length: 32 }).default("twilio").notNull(),
    providerCallId: varchar("provider_call_id", { length: 255 }).notNull(),
    gatewaySessionId: varchar("gateway_session_id", { length: 255 }),
    // Twilio's SID for the phone leg of a GPT-Live call, when the trunk sent it.
    twilioCallSid: varchar("twilio_call_sid", { length: 64 }),
    transport: varchar("transport", { length: 32 }).notNull(),
    originUrl: text("origin_url"),
    userAgent: text("user_agent"),
    widgetId: varchar("widget_id", { length: 128 }),
    sessionPurpose: varchar("session_purpose", { length: 32 }),
    prospectDemoId: uuid("prospect_demo_id").references(() => prospectDemos.id, { onDelete: "set null" }),
    webCallMaxDurationMs: integer("web_call_max_duration_ms"),
    status: varchar("status", { length: 32 }).default("started").notNull(),
    billingExcluded: boolean("billing_excluded").default(false).notNull(),
    transferState: varchar("transfer_state", { length: 32 }),
    disposition: varchar("disposition", { length: 120 }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    mediaStartedAt: timestamp("media_started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    providerDurationSeconds: integer("provider_duration_seconds"),
    providerUpdatedAt: timestamp("provider_updated_at", { withTimezone: true }),
    providerPrice: doublePrecision("provider_price"),
    providerPriceUnit: varchar("provider_price_unit", { length: 16 }),
    providerCostUsd: doublePrecision("provider_cost_usd"),
    recordingObjectId: uuid("recording_object_id"),
    // Set when an owner or admin archives the call, which hides it from the
    // Calls list and Home's recent calls. Nothing is deleted.
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    // The receptionist that answered. An insert may leave it out for the default one.
    receptionistId: answeringReceptionistId(),
    revision: integer("revision").default(0).notNull(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("calls_provider_call_unique").on(table.provider, table.providerCallId),
    index("calls_business_receptionist_started_idx").on(table.businessId, table.receptionistId, table.startedAt.desc()),
    uniqueIndex("calls_gateway_session_unique").on(table.gatewaySessionId),
    index("calls_business_started_idx").on(table.businessId, table.startedAt),
    index("calls_business_recording_idx").on(table.businessId, table.recordingObjectId).where(sql`${table.recordingObjectId} is not null`),
    index("calls_open_live_started_idx").on(table.startedAt).where(sql`${table.endedAt} is null and ${table.provider} = 'openai_live'`),
  ],
);

export const inboxItems = pgTable(
  "inbox_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 64 }).notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    relatedCallId: uuid("related_call_id").references(() => calls.id, { onDelete: "set null" }),
    status: varchar("status", { length: 32 }).default("open").notNull(),
    contentRetentionStatus: varchar("content_retention_status", { length: 32 }).default("active").notNull(),
    contentExpiresAt: timestamp("content_expires_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    // The receptionist whose call or chat made the item. An insert may leave it out for the default one.
    receptionistId: answeringReceptionistId(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("inbox_items_legacy_convex_id_unique").on(table.legacyConvexId),
    index("inbox_items_business_status_idx").on(table.businessId, table.status),
    index("inbox_items_business_kind_status_idx").on(table.businessId, table.kind, table.status),
    index("inbox_items_related_call_idx").on(table.relatedCallId),
  ],
);

export const transcripts = pgTable(
  "transcripts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    callId: uuid("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    speaker: varchar("speaker", { length: 32 }).notNull(),
    text: text("text").notNull(),
    confidence: integer("confidence"),
    final: boolean("final").default(false).notNull(),
    revision: integer("revision").default(0).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    // The turn in the business's translation language, as on messages. See migration 0159.
    translation: text("translation"),
    translationLocale: varchar("translation_locale", { length: 8 }),
    sourceLocale: varchar("source_locale", { length: 8 }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("transcripts_call_sequence_unique").on(table.callId, table.sequence),
    index("transcripts_business_expires_idx").on(table.businessId, table.expiresAt).where(sql`${table.expiresAt} is not null`),
  ],
);

/**
 * Text an AI turn was built from, stored once and shared by the traces that
 * used it: the business snapshot, or the instructions a model was given. It
 * expires with the last trace that points to it. See ADR 0009.
 */
export const aiTraceContexts = pgTable(
  "ai_trace_contexts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 32 }).$type<"snapshot" | "instructions">().notNull(),
    hash: varchar("hash", { length: 64 }).notNull(),
    content: text("content").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("ai_trace_contexts_business_kind_hash_unique").on(table.businessId, table.kind, table.hash),
    index("ai_trace_contexts_expires_idx").on(table.expiresAt),
  ],
);

/** One AI turn: a website chat reply, a call's voice session, or one delegated request on a call. */
export const aiTraces = pgTable(
  "ai_traces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 32 }).$type<"chat_reply" | "voice_session" | "voice_delegation">().notNull(),
    channel: varchar("channel", { length: 32 }).notNull(),
    callId: uuid("call_id").references(() => calls.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "set null" }),
    delegationId: varchar("delegation_id", { length: 120 }),
    model: varchar("model", { length: 120 }),
    snapshotVersion: varchar("snapshot_version", { length: 120 }),
    snapshotContextId: uuid("snapshot_context_id").references(() => aiTraceContexts.id, { onDelete: "set null" }),
    instructionsContextId: uuid("instructions_context_id").references(() => aiTraceContexts.id, { onDelete: "set null" }),
    input: text("input"),
    steps: jsonb("steps").$type<unknown[]>().default([]).notNull(),
    output: text("output"),
    directAnswer: boolean("direct_answer").default(false).notNull(),
    failed: boolean("failed").default(false).notNull(),
    usage: jsonb("usage").$type<Record<string, number | undefined>>(),
    durationMs: integer("duration_ms"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ai_traces_business_created_idx").on(table.businessId, table.createdAt),
    index("ai_traces_call_idx").on(table.callId),
    index("ai_traces_conversation_idx").on(table.conversationId),
    index("ai_traces_expires_idx").on(table.expiresAt),
  ],
);

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull().references(() => contacts.id),
    staffId: uuid("staff_id").notNull().references(() => staff.id),
    serviceId: uuid("service_id").notNull().references(() => services.id),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    timezone: varchar("timezone", { length: 80 }).notNull(),
    status: varchar("status", { length: 32 }).default("confirmed").notNull(),
    sourceChannel: varchar("source_channel", { length: 32 }).notNull(),
    calendarSyncState: varchar("calendar_sync_state", { length: 32 }).default("not_required").notNull(),
    calendarExternalId: text("calendar_external_id"),
    revision: integer("revision").default(0).notNull(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    index("appointments_business_start_idx").on(table.businessId, table.startsAt),
    index("appointments_staff_start_idx").on(table.staffId, table.startsAt),
    index("appointments_business_created_idx").on(table.businessId, table.createdAt),
    uniqueIndex("appointments_calendar_external_unique").on(table.businessId, table.calendarExternalId),
  ],
);

export const appointmentChangeVerifications = pgTable(
  "appointment_change_verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id").notNull().references(() => appointments.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull().references(() => contacts.id),
    callerPhone: varchar("caller_phone", { length: 32 }).notNull(),
    action: varchar("action", { length: 32 }).notNull(),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    codeHash: text("code_hash"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    attemptCount: integer("attempt_count").default(0).notNull(),
    // The call that asked for it. A keypad PIN accepted on a call counts again only on that call.
    callId: uuid("call_id").references(() => calls.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [index("appointment_verifications_appointment_idx").on(table.appointmentId), index("appointment_verifications_business_idx").on(table.businessId)],
);

export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    sourceType: varchar("source_type", { length: 32 }).notNull(),
    title: text("title").notNull(),
    active: boolean("active").default(true).notNull(),
    tags: jsonb("tags").$type<string[]>().default([]).notNull(),
    sourceUrl: text("source_url"),
    storageObjectId: uuid("storage_object_id"),
    mimeType: varchar("mime_type", { length: 255 }),
    // The database refuses any other status (migration 0144).
    status: varchar("status", { length: 32 }).$type<"pending" | "processing" | "indexed" | "error" | "cancelled">().default("pending").notNull(),
    processingProgress: integer("processing_progress").default(0).notNull(),
    contentHash: varchar("content_hash", { length: 128 }),
    error: text("error"),
    // "everyone", or "chosen": only the receptionists in knowledge_document_receptionists
    // (and those that see every article) use it. Migration 0136.
    audience: varchar("audience", { length: 16 }).$type<"everyone" | "chosen">().default("everyone").notNull(),
    revision: integer("revision").default(0).notNull(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    index("knowledge_documents_business_status_idx").on(table.businessId, table.status),
    index("knowledge_documents_hash_idx").on(table.businessId, table.contentHash),
    uniqueIndex("knowledge_documents_business_url_unique").on(table.businessId, table.sourceUrl),
    index("knowledge_documents_title_keyword_idx").using("gin", sql`to_tsvector('simple', ${table.title})`),
    uniqueIndex("knowledge_documents_business_id_unique").on(table.businessId, table.id),
    // The snapshot's ranking of each receptionist's documents (migration 0141).
    index("knowledge_documents_business_ranked_idx").on(table.businessId, table.updatedAt.desc(), table.id).where(sql`${table.active} and ${table.status} = 'indexed'`),
  ],
);

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").notNull().references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    content: text("content").notNull(),
    contentHash: varchar("content_hash", { length: 128 }).notNull(),
    embedding: vector("embedding"),
    embeddingFingerprint: varchar("embedding_fingerprint", { length: 64 }),
    // The database refuses any other status (migration 0144).
    embeddingStatus: varchar("embedding_status", { length: 16 }).$type<"pending" | "completed" | "failed">().default("pending").notNull(),
    embeddingError: text("embedding_error"),
    tokenCount: integer("token_count"),
    // The passage's words with its document's title, kept by triggers (migration 0145).
    searchWords: tsvector("search_words"),
    ...timestamps,
  },
  (table) => [uniqueIndex("knowledge_chunks_document_sequence_unique").on(table.documentId, table.sequence), index("knowledge_chunks_business_embedding_fingerprint_idx").on(table.businessId, table.embeddingFingerprint), index("knowledge_chunks_reembed_pending_idx").on(table.businessId).where(sql`${table.embedding} is null or ${table.embeddingStatus} in ('pending', 'failed')`)],
);

export const knowledgeSnippets = pgTable(
  "knowledge_snippets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    content: text("content").notNull(),
    tags: jsonb("tags").$type<string[]>().default([]).notNull(),
    priority: integer("priority").default(0).notNull(),
    active: boolean("active").default(true).notNull(),
    // "everyone", or "chosen": see knowledge_snippet_receptionists. Migration 0136.
    audience: varchar("audience", { length: 16 }).$type<"everyone" | "chosen">().default("everyone").notNull(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    index("knowledge_snippets_business_active_idx").on(table.businessId, table.active),
    uniqueIndex("knowledge_snippets_business_id_unique").on(table.businessId, table.id),
    // The snapshot's ranking of each receptionist's text entries (migration 0142).
    index("knowledge_snippets_business_ranked_idx").on(table.businessId, table.priority.desc(), table.updatedAt.desc(), table.id).where(sql`${table.active}`),
  ],
);

// Several receptionists per business (migrations 0136, 0137, 0140). Each row
// names a receptionist of its own business: the composite foreign keys to
// receptionist_profiles (business_id, id) live in the SQL migrations.

// A website rule: pages imported under a path of a website source are for the
// chosen receptionist, added after every crawl.
export const knowledgeWebsiteRules = pgTable(
  "knowledge_website_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    rootDocumentId: uuid("root_document_id").notNull(),
    // Starts and ends with "/", such as "/menu/".
    pathPrefix: varchar("path_prefix", { length: 300 }).notNull(),
    receptionistId: uuid("receptionist_id").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("knowledge_website_rules_unique").on(table.rootDocumentId, table.pathPrefix, table.receptionistId),
    uniqueIndex("knowledge_website_rules_business_id_unique").on(table.businessId, table.id),
    index("knowledge_website_rules_business_receptionist_idx").on(table.businessId, table.receptionistId),
  ],
);

// Who a chosen document is for. A row a website rule added names the rule, and goes with it.
export const knowledgeDocumentReceptionists = pgTable(
  "knowledge_document_receptionists",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").notNull(),
    receptionistId: uuid("receptionist_id").notNull(),
    websiteRuleId: uuid("website_rule_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.documentId, table.receptionistId] }),
    index("knowledge_document_receptionists_receptionist_idx").on(table.businessId, table.receptionistId),
    index("knowledge_document_receptionists_rule_idx").on(table.businessId, table.websiteRuleId).where(sql`${table.websiteRuleId} is not null`),
  ],
);

// Who a chosen text entry is for.
export const knowledgeSnippetReceptionists = pgTable(
  "knowledge_snippet_receptionists",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    snippetId: uuid("snippet_id").notNull(),
    receptionistId: uuid("receptionist_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.snippetId, table.receptionistId] }),
    index("knowledge_snippet_receptionists_receptionist_idx").on(table.businessId, table.receptionistId),
  ],
);

// Questions the receptionist found no knowledge for (migration 0131). The same
// normalized question counts again on its open or dismissed row.
export const unansweredQuestions = pgTable(
  "unanswered_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    normalizedQuestion: text("normalized_question").notNull(),
    lastChannel: varchar("last_channel", { length: 32 }).notNull(),
    timesAsked: integer("times_asked").default(1).notNull(),
    firstAskedAt: timestamp("first_asked_at", { withTimezone: true }).defaultNow().notNull(),
    lastAskedAt: timestamp("last_asked_at", { withTimezone: true }).defaultNow().notNull(),
    lastCallId: uuid("last_call_id").references(() => calls.id, { onDelete: "set null" }),
    lastConversationId: uuid("last_conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    status: varchar("status", { length: 16 }).default("open").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    knowledgeSnippetId: uuid("knowledge_snippet_id").references(() => knowledgeSnippets.id, { onDelete: "set null" }),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id, { onDelete: "set null" }),
    contentExpiresAt: timestamp("content_expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("unanswered_questions_business_question_unique").on(table.businessId, table.normalizedQuestion).where(sql`${table.status} in ('open', 'dismissed')`),
    index("unanswered_questions_business_status_idx").on(table.businessId, table.status, table.timesAsked.desc(), table.lastAskedAt.desc()),
    index("unanswered_questions_business_expiry_idx").on(table.businessId, table.contentExpiresAt).where(sql`${table.contentExpiresAt} is not null`),
    uniqueIndex("unanswered_questions_business_id_unique").on(table.businessId, table.id),
  ],
);

// Which receptionists heard each unanswered question (migration 0137). The
// question row keeps the one answer; these rows show who asked and filter the list.
export const unansweredQuestionReceptionists = pgTable(
  "unanswered_question_receptionists",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    questionId: uuid("question_id").notNull(),
    receptionistId: uuid("receptionist_id").notNull(),
    timesAsked: integer("times_asked").default(1).notNull(),
    lastAskedAt: timestamp("last_asked_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.questionId, table.receptionistId] }),
    index("unanswered_question_receptionists_receptionist_idx").on(table.businessId, table.receptionistId, table.lastAskedAt.desc()),
  ],
);

export const agentRules = pgTable(
  "agent_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    content: text("content").notNull(),
    active: boolean("active").default(true).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [index("agent_rules_business_order_idx").on(table.businessId, table.sortOrder)],
);

export const websiteIngestionJobs = pgTable(
  "website_ingestion_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    rootDocumentId: uuid("root_document_id").references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    websiteUrl: text("website_url").notNull(),
    provider: varchar("provider", { length: 32 }).notNull(),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    importedCount: integer("imported_count").default(0).notNull(),
    indexedCount: integer("indexed_count").default(0).notNull(),
    errorCount: integer("error_count").default(0).notNull(),
    /** The cap the crawl ran with, so a sample stays distinguishable from a full read. */
    pageLimit: integer("page_limit"),
    lastError: text("last_error"),
    ...timestamps,
  },
  (table) => [index("website_jobs_business_status_idx").on(table.businessId, table.status), uniqueIndex("website_jobs_root_document_idx").on(table.rootDocumentId)],
);

export const businessContextSnapshots = pgTable(
  "business_context_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    version: varchar("version", { length: 64 }).notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("context_snapshots_business_version_unique").on(table.businessId, table.version), index("context_snapshots_business_generated_idx").on(table.businessId, table.generatedAt)],
);

export const storageObjects = pgTable(
  "storage_objects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    objectKey: text("object_key").notNull(),
    purpose: varchar("purpose", { length: 32 }).notNull(),
    fileName: text("file_name").notNull(),
    contentType: varchar("content_type", { length: 255 }).notNull(),
    contentLength: integer("content_length"),
    checksum: text("checksum"),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    retentionUntil: timestamp("retention_until", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("storage_objects_key_unique").on(table.objectKey),
    index("storage_objects_business_status_idx").on(table.businessId, table.status),
    index("storage_objects_business_retention_idx").on(table.businessId, table.retentionUntil).where(sql`${table.retentionUntil} is not null and ${table.purpose} <> 'recording'`),
    index("storage_objects_recording_retention_idx").on(table.businessId, table.retentionUntil, table.id).where(sql`${table.purpose} = 'recording' and ${table.status} = 'ready' and ${table.retentionUntil} is not null`),
  ],
);

export const calendarConnections = pgTable(
  "calendar_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id").notNull().references(() => users.id),
    staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
    provider: varchar("provider", { length: 32 }).notNull(),
    externalAccountId: text("external_account_id").notNull(),
    selectedCalendarId: text("selected_calendar_id"),
    encryptedAccessToken: text("encrypted_access_token"),
    encryptedRefreshToken: text("encrypted_refresh_token"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    syncCursor: text("sync_cursor"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    status: varchar("status", { length: 32 }).default("connected").notNull(),
    lastSyncError: text("last_sync_error"),
    ...timestamps,
  },
  (table) => [uniqueIndex("calendar_connections_business_provider_account_unique").on(table.businessId, table.provider, table.externalAccountId), index("calendar_connections_business_idx").on(table.businessId, table.status)],
);

export const calendarBusyBlocks = pgTable(
  "calendar_busy_blocks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull().references(() => calendarConnections.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    externalEventId: text("external_event_id"),
    ...timestamps,
  },
  (table) => [uniqueIndex("calendar_busy_blocks_external_unique").on(table.connectionId, table.externalEventId), index("calendar_busy_blocks_staff_idx").on(table.staffId, table.startsAt), index("calendar_busy_blocks_connection_start_idx").on(table.connectionId, table.startsAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    channel: varchar("channel", { length: 32 }).notNull(),
    kind: varchar("kind", { length: 64 }).notNull(),
    relatedId: uuid("related_id"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    providerMessageId: text("provider_message_id"),
    providerPrice: doublePrecision("provider_price"),
    providerPriceUnit: varchar("provider_price_unit", { length: 16 }),
    providerCostUsd: doublePrecision("provider_cost_usd"),
    providerNumSegments: integer("provider_num_segments"),
    ...legacyId,
    ...timestamps,
  },
  (table) => [uniqueIndex("notifications_event_unique").on(table.businessId, table.kind, table.relatedId), uniqueIndex("notifications_legacy_convex_id_unique").on(table.legacyConvexId), index("notifications_status_schedule_idx").on(table.status, table.scheduledFor)],
);

export const operatorNotificationPreferences = pgTable(
  "operator_notification_preferences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    emailEnabled: boolean("email_enabled").default(true).notNull(),
    smsEnabled: boolean("sms_enabled").default(false).notNull(),
    eventPreferences: jsonb("event_preferences").$type<Record<string, { email: boolean; sms: boolean }>>().notNull(),
    dailySummaryEnabled: boolean("daily_summary_enabled").default(false).notNull(),
    dailySummarySendTime: varchar("daily_summary_send_time", { length: 5 }),
    smsConsentGrantedAt: timestamp("sms_consent_granted_at", { withTimezone: true }),
    smsConsentRevokedAt: timestamp("sms_consent_revoked_at", { withTimezone: true }),
    smsConsentSource: varchar("sms_consent_source", { length: 64 }),
    smsConsentDisclosureVersion: varchar("sms_consent_disclosure_version", { length: 64 }),
    smsConsentPhone: varchar("sms_consent_phone", { length: 32 }),
    ...timestamps,
  },
  (table) => [uniqueIndex("operator_notification_preferences_business_user_unique").on(table.businessId, table.userId), index("operator_notification_preferences_user_idx").on(table.userId, table.businessId)],
);

export const operatorNotificationDeliveries = pgTable(
  "operator_notification_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    eventKind: varchar("event_kind", { length: 64 }).notNull(),
    eventKey: varchar("event_key", { length: 255 }).notNull(),
    channel: varchar("channel", { length: 16 }).notNull(),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    destination: text("destination").notNull(),
    sender: text("sender"), subject: text("subject").notNull(), body: text("body").notNull(), providerMessageId: text("provider_message_id"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).defaultNow().notNull(), sentAt: timestamp("sent_at", { withTimezone: true }),
    contentExpiresAt: timestamp("content_expires_at", { withTimezone: true }).notNull(), lastError: text("last_error"), providerPrice: doublePrecision("provider_price"), providerPriceUnit: varchar("provider_price_unit", { length: 16 }), providerCostUsd: doublePrecision("provider_cost_usd"), providerNumSegments: integer("provider_num_segments"), ...legacyId, ...timestamps,
  },
  (table) => [uniqueIndex("operator_notification_deliveries_event_channel_unique").on(table.eventKey, table.userId, table.channel), uniqueIndex("operator_notification_deliveries_legacy_convex_id_unique").on(table.legacyConvexId), index("operator_notification_deliveries_status_schedule_idx").on(table.status, table.scheduledFor), index("operator_notification_deliveries_business_user_idx").on(table.businessId, table.userId)],
);

export const billingAccounts = pgTable(
  "billing_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** Who bills the business: polar, stripe or managed (the operator, outside the provider). A new account names it. The default stays: reconcile's upsert leaves it out for an account that exists, and PostgreSQL checks NOT NULL before it finds the conflict (migration 0147). */
    source: varchar("source", { length: 32 }).default("polar").notNull(),
    billingKey: text("billing_key").notNull(),
    customerId: text("customer_id"),
    subscriptionId: text("subscription_id"),
    plan: varchar("plan", { length: 64 }),
    billingInterval: varchar("billing_interval", { length: 16 }),
    subscriptionState: varchar("subscription_state", { length: 32 }),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    overageSpendingCapCents: integer("overage_spending_cap_cents"),
    /** The exact plan when it isn't the standard plan of plan's tier, such as a promo plan; null otherwise. Migration 0109. */
    planCode: varchar("plan_code", { length: 48 }).references(() => billingPlans.code),
    /** When a time-limited plan's months run out; it ends at the first renewal from then. An operator's end sets it to the time they asked. */
    planEnds: timestamp("plan_ends", { withTimezone: true }),
    /** The promo code the business subscribed with. */
    codeId: uuid("code_id").references(() => billingCodes.id),
    /** How the plan ends once an operator ends it: the plan's own ending, or tier for one that would keep going; null until then. Migration 0111. */
    endWith: varchar("end_with", { length: 8 }),
    /** When the owners were emailed that the plan ends. */
    endNoticeAt: timestamp("end_notice_at", { withTimezone: true }),
    /** When Polar was told to change or cancel the subscription at the renewal that ends the plan. */
    endSetAt: timestamp("end_set_at", { withTimezone: true }),
    /** The worker run changing the business's Polar subscription, while it does. Migration 0116. */
    subscriptionClaim: uuid("subscription_claim"),
    /** When that run's claim runs out, in case its worker died. */
    subscriptionClaimedUntil: timestamp("subscription_claimed_until", { withTimezone: true }),
    /** Stripe's monthly overage subscription, beside the plan's, or the plan's own when overage is on its checkout (merchant of record); null on Polar. Migration 0146. */
    overageSubscriptionId: text("overage_subscription_id"),
    /** When the subscription ends unless resumed, as the provider last said; null when it renews. */
    cancelAt: timestamp("cancel_at", { withTimezone: true }),
    /** The plan a change waiting for the renewal moves the business to; set with nextInterval and nextChangeAt, or none of them. */
    nextPlanCode: varchar("next_plan_code", { length: 48 }).references(() => billingPlans.code),
    /** monthly or annual: the waiting change's billing interval. */
    nextInterval: varchar("next_interval", { length: 16 }),
    /** When the waiting change takes effect. */
    nextChangeAt: timestamp("next_change_at", { withTimezone: true }),
    /** Where this month's allowances start counting, set only when the business switches between a prepaid pack and a subscription; null means the whole month. Migration 0148. */
    allowancesSince: timestamp("allowances_since", { withTimezone: true }),
    /** The subscription a prepaid pack replaced, which LobbyStack treats as ended while the provider confirms it; null for every other business. */
    replacedSubscriptionId: text("replaced_subscription_id"),
    ...legacyId,
    ...timestamps,
  },
  (table) => [
    uniqueIndex("billing_accounts_business_unique").on(table.businessId),
    uniqueIndex("billing_accounts_billing_key_unique").on(table.billingKey),
    uniqueIndex("billing_accounts_legacy_convex_id_unique").on(table.legacyConvexId),
    index("billing_accounts_customer_idx").on(table.customerId),
    uniqueIndex("billing_accounts_overage_subscription_unique").on(table.overageSubscriptionId).where(sql`${table.overageSubscriptionId} is not null`),
  ],
);

export const billingCheckoutRequests = pgTable(
  "billing_checkout_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    requestedByUserId: uuid("requested_by_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    target: varchar("target", { length: 32 }).notNull(),
    billingInterval: varchar("billing_interval", { length: 16 }).notNull(),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    checkoutId: text("checkout_id"),
    checkoutUrl: text("checkout_url"),
    error: text("error"),
    /** The exact plan sold when it isn't the target's standard plan, such as a promo plan. Migration 0109. */
    planCode: varchar("plan_code", { length: 48 }).references(() => billingPlans.code),
    /** The promo code entered for it. */
    codeId: uuid("code_id").references(() => billingCodes.id),
    /** The email the business's new Polar customer gets instead of the requester's, which another customer has. Migration 0115. */
    billingEmail: varchar("billing_email", { length: 320 }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("billing_checkout_requests_id_unique").on(table.id),
    index("billing_checkout_requests_business_status_idx").on(table.businessId, table.status, table.createdAt),
    index("billing_checkout_requests_plan_code_idx").on(table.businessId, table.planCode, table.createdAt).where(sql`${table.codeId} is not null`),
    // The billing sweep's read of requests no job finished. Migration 0114.
    index("billing_checkout_requests_open_idx").on(table.updatedAt).where(sql`${table.status} in ('pending', 'processing')`),
    // A promo code's open checkouts, which count toward its use limit. Migration 0116.
    index("billing_checkout_requests_code_idx").on(table.codeId, table.createdAt).where(sql`${table.codeId} is not null`),
  ],
);

export const billingTransactions = pgTable(
  "billing_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 32 }).notNull(),
    sourceId: text("source_id").notNull(),
    status: varchar("status", { length: 32 }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    refundedAmountCents: integer("refunded_amount_cents").default(0).notNull(),
    currency: varchar("currency", { length: 8 }).notNull(),
    description: text("description"),
    invoiceUrl: text("invoice_url"),
    orderId: text("order_id"),
    subscriptionId: text("subscription_id"),
    /** The payer's customer at the billing provider. Migration 0146. */
    providerCustomerId: text("provider_customer_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("billing_transactions_kind_source_unique").on(table.kind, table.sourceId), index("billing_transactions_business_occurred_idx").on(table.businessId, table.occurredAt)],
);

export const billingUsageEvents = pgTable(
  "billing_usage_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    periodKey: varchar("period_key", { length: 16 }).notNull(),
    sourceKey: varchar("source_key", { length: 255 }).notNull(),
    usageKind: varchar("usage_kind", { length: 64 }).notNull(),
    quantity: doublePrecision("quantity").notNull(),
    billableQuantity: doublePrecision("billable_quantity"),
    planAtRecordTime: varchar("plan_at_record_time", { length: 32 }),
    // The plan the usage counted under when it isn't its tier's standard plan.
    planCodeAtRecordTime: varchar("plan_code_at_record_time", { length: 48 }).references(() => billingPlans.code),
    billingIntervalAtRecordTime: varchar("billing_interval_at_record_time", { length: 16 }),
    isFinal: boolean("is_final").default(true).notNull(),
    ...legacyId,
    syncStatus: varchar("sync_status", { length: 32 }).default("pending").notNull(),
    /** The billable quantity Polar has, the sum of the events it took; null before the first, and on rows synced before migration 0116. */
    syncedQuantity: doublePrecision("synced_quantity"),
    /** The number of the next event to send Polar: 0 goes out under sourceKey, each later one under sourceKey:<number>. */
    syncSeq: integer("sync_seq").default(0).notNull(),
    /** The difference the event numbered syncSeq carries, once a worker run claimed it and until Polar takes it. */
    sendingQuantity: doublePrecision("sending_quantity"),
    /** Overage cents per unit of the plan the row counted under, set at its first claim, where the provider meters money (Stripe). Migration 0146. */
    rateCents: integer("rate_cents"),
    /** When the row's latest event last went to the provider. */
    syncSentAt: timestamp("sync_sent_at", { withTimezone: true }),
    ...topUpUsageColumns,
    ...timestamps,
  },
  (table) => [uniqueIndex("billing_usage_source_unique").on(table.businessId, table.sourceKey), index("billing_usage_status_idx").on(table.syncStatus, table.createdAt), index("billing_usage_events_plan_code_idx").on(table.businessId, table.planCodeAtRecordTime).where(sql`${table.planCodeAtRecordTime} is not null`)],
);

export const billingUsageMonths = pgTable(
  "billing_usage_months",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    periodKey: varchar("period_key", { length: 16 }).notNull(),
    planAtSnapshot: varchar("plan_at_snapshot", { length: 32 }),
    voiceSecondsUsed: doublePrecision("voice_seconds_used").default(0).notNull(),
    alertSmsSegmentsUsed: doublePrecision("alert_sms_segments_used").default(0).notNull(),
    outboundCallAttemptsUsed: doublePrecision("outbound_call_attempts_used").default(0).notNull(),
    chatAiTokensUsed: doublePrecision("chat_ai_tokens_used").default(0).notNull(),
    voiceBlocked: boolean("voice_blocked").default(false).notNull(),
    alertSmsBlocked: boolean("alert_sms_blocked").default(false).notNull(),
    outboundCallAttemptsBlocked: boolean("outbound_call_attempts_blocked").default(false).notNull(),
    chatAiBlocked: boolean("chat_ai_tokens_blocked").default(false).notNull(),
    overageSpendCents: integer("overage_spend_cents").default(0).notNull(),
    lastRecordedAt: timestamp("last_recorded_at", { withTimezone: true }).defaultNow().notNull(),
    /** The month's overage the provider held at the last daily totals check (Stripe). Migration 0146. */
    providerOverageCents: numeric("provider_overage_cents", { precision: 14, scale: 4 }),
    /** When the daily totals check last compared the month. */
    providerCheckedAt: timestamp("provider_checked_at", { withTimezone: true }),
    /** The number of the next correction the totals check sends for the month. */
    fixSeq: integer("fix_seq").default(0).notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("billing_usage_months_business_period_unique").on(table.businessId, table.periodKey), index("billing_usage_months_business_idx").on(table.businessId, table.lastRecordedAt)],
);

// The billing catalog of migration 0108: every plan of brands/<brand>/billing.json,
// standard or not, its prices, and the runs that wrote them. The tables belong to
// the whole deployment, so they have no business_id; only the worker writes them,
// and rows are retired, never deleted. Checkout, Polar's webhook, the limits and
// the plan screens read them.
export const billingRuns = pgTable(
  "billing_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** catalog (an apply), link (provider objects linked to the catalog) or verify (a check of the file, the tables and the provider). */
    kind: varchar("kind", { length: 8 }).notNull(),
    /** applied or unchanged for a catalog or link run; passed, drift or failed for a verify. */
    status: varchar("status", { length: 10 }).notNull(),
    /** The brand whose file it was. */
    brand: varchar("brand", { length: 64 }).notNull(),
    /** The file's version. */
    ver: smallint("ver").notNull(),
    /** SHA-256 of the normalized file. */
    hash: char("hash", { length: 64 }).notNull(),
    /** The hash of the previous run of the same kind; null on the first. */
    prevHash: char("prev_hash", { length: 64 }),
    /** The file hash built into the code that ran it (BILLING_PROFILE_HASHES); null when the brand has none. */
    codeHash: char("code_hash", { length: 64 }),
    /** The normalized file. The latest catalog run's copy is the current profile. */
    profile: jsonb("profile").$type<Record<string, unknown>>().notNull(),
    /** One entry per row written. */
    changes: jsonb("changes").$type<unknown[]>().notNull().default([]),
    /** Drift a verify found; always empty for a catalog run. */
    problems: jsonb("problems").$type<unknown[]>().notNull().default([]),
    /** polar or stripe: the provider a link or verify run ran against; null for a catalog run. Migration 0146. */
    provider: varchar("provider", { length: 8 }),
    /** sandbox or live: the provider's environment. */
    providerEnv: varchar("provider_env", { length: 8 }),
    /** The provider's account: the Polar organization ID or the Stripe account ID. */
    providerAccount: text("provider_account"),
    /** The provider's objects a link recorded beyond plans and prices, such as Stripe's meters; null for Polar. */
    providerObjects: jsonb("provider_objects").$type<Record<string, unknown>>(),
    /** The operator platform key that asked; null only for a scheduled verify. */
    keyId: uuid("key_id"),
    /** That key's partner. */
    partner: varchar("partner", { length: 40 }),
    /** The request's Idempotency-Key. */
    idemKey: varchar("idem_key", { length: 255 }),
    /** SHA-256 of the request, so a reused key with another body is refused. */
    reqHash: char("req_hash", { length: 64 }),
    /** When it started, kept to the millisecond so the runs cursor is one comparison. */
    startedAt: timestamp("started_at", { withTimezone: true }).default(sql`date_trunc('milliseconds', now())`).notNull(),
    /** When it finished. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("billing_runs_idem_unique").on(table.keyId, table.idemKey).where(sql`${table.idemKey} is not null`),
    index("billing_runs_kind_idx").on(table.kind, table.startedAt, table.id),
    index("billing_runs_started_idx").on(table.startedAt, table.id),
  ],
);

export const billingPlans = pgTable(
  "billing_plans",
  {
    /** Permanent plan code, its key in billing.json. */
    code: varchar("code", { length: 48 }).primaryKey(),
    /** Built-in tier the code treats the plan as: free_cloud, starter, pro or enterprise. Equals code for the standard plans. */
    tier: varchar("tier", { length: 16 }).notNull(),
    /** draft (not sellable yet), active, or retired (no one new may take it). */
    status: varchar("status", { length: 8 }).default("draft").notNull(),
    /** Who can get it: public, code (promo code only) or hidden (operator only). */
    access: varchar("access", { length: 8 }).default("public").notNull(),
    /** Polar sells it; it has prices. */
    sold: boolean("sold").default(false).notNull(),
    /** Priced by hand outside Polar, with no fixed allowances (enterprise). */
    custom: boolean("custom").default(false).notNull(),
    /** Usage past the allowance is billed rather than blocked. */
    overage: boolean("overage").default(false).notNull(),
    /** Where the plan is defined: file (billing.json). The column allows api, which nothing writes. */
    src: varchar("src", { length: 8 }).default("file").notNull(),
    /** Display names by language (en, fr, es, sr); null for standard plans, which use translations. */
    names: jsonb("names").$type<Record<string, string>>(),
    /** Voice seconds included a month. Null only for custom plans. */
    voiceSec: integer("voice_sec"),
    /** Alert SMS segments included a month. */
    smsSeg: integer("sms_seg"),
    /** Outbound call attempts (transfers) included a month. */
    callsOut: integer("calls_out"),
    /** Website chat AI units included a month (billingPlanCatalog calls them tokens). */
    chatUnits: integer("chat_units"),
    /** Knowledge storage limit in bytes. */
    kbBytes: bigint("kb_bytes", { mode: "number" }),
    /** Business phone numbers included. */
    numbers: smallint("numbers"),
    /** Receptionists included, the default one too; null on custom plans, which get the deployment's cap. Not part of terms_hash. */
    receptionists: smallint("receptionists"),
    /** Overage cents per voice minute; null when overage isn't billed at fixed rates. */
    voiceRate: integer("voice_rate"),
    /** Overage cents per alert SMS segment. */
    smsRate: integer("sms_rate"),
    /** Overage cents per outbound call attempt. */
    callRate: integer("call_rate"),
    /** Months the plan lasts from the first charge; null means no end. */
    months: smallint("months"),
    /** After months: tier (back to the tier's standard plan), keep or cancel. */
    ends: varchar("ends", { length: 8 }),
    /** No new subscription after this moment. */
    offerEnd: timestamp("offer_end", { withTimezone: true }),
    /** Code-less Polar discount applied at checkout: type, basis_points or amount_cents, duration, duration_in_months. */
    discount: jsonb("discount").$type<Record<string, unknown>>(),
    /** The provider's discount for the plan, recorded by a link: a Polar discount or a Stripe coupon. Migration 0146. */
    providerDisc: text("provider_disc"),
    /** SHA-256 of the terms subscribers and Polar depend on. A change makes a sold plan draft again. */
    termsHash: char("terms_hash", { length: 64 }).notNull(),
    /** When the first business took it; its terms are fixed from then. */
    frozenAt: timestamp("frozen_at", { withTimezone: true }),
    /** Order on plan cards and lists. */
    sort: smallint("sort").default(100).notNull(),
    /** The run that last changed the row. */
    runId: uuid("run_id").references(() => billingRuns.id),
    /** When the plan was retired; set exactly when status is retired. */
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("billing_plans_provider_disc_unique").on(table.providerDisc).where(sql`${table.providerDisc} is not null`),
  ],
);

export const billingPrices = pgTable(
  "billing_prices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** The plan code. */
    plan: varchar("plan", { length: 48 }).notNull().references(() => billingPlans.code),
    /** monthly or annual. */
    period: varchar("period", { length: 8 }).notNull(),
    /** Three lowercase letters, from the file. */
    currency: char("currency", { length: 3 }).notNull(),
    /** Price for one period. */
    cents: integer("cents").notNull(),
    /** Price per month, computed: cents, or for annual cents / 12 rounded to a whole unit (migration 0119). */
    perMonth: integer("per_month").generatedAlwaysAs(sql`CASE WHEN period = 'annual' THEN (round(cents / 1200.0) * 100)::integer ELSE cents END`),
    /** The provider's object that sells it, recorded by a link: a Polar product or a Stripe price. Migration 0146. */
    providerRef: text("provider_ref"),
    /** The run that last changed the row. */
    runId: uuid("run_id").references(() => billingRuns.id),
    /** When this price stopped being sold. The row keeps provider_ref so its subscribers still match. */
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("billing_prices_live_unique").on(table.plan, table.period).where(sql`${table.retiredAt} is null`),
    uniqueIndex("billing_prices_provider_ref_unique").on(table.providerRef).where(sql`${table.providerRef} is not null`),
  ],
);

/**
 * Promo codes of migration 0109. An operator's platform key issues each for a
 * plan whose access is code, or for a top-up (migration 0154); only the worker
 * reads or writes them, and they are revoked, never deleted. A business finds
 * its code's offer through app.billing_code_offers, by the whole code.
 */
export const billingCodes = pgTable(
  "billing_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** What people type, in upper case; compared regardless of case. */
    code: varchar("code", { length: 32 }).notNull(),
    /** The plan it unlocks; null for a top-up code, which adds what topUpCodeColumns hold instead. */
    plan: varchar("plan", { length: 48 }).references(() => billingPlans.code),
    ...topUpCodeColumns,
    /** The one business that may use it; null for a shared code. */
    businessId: uuid("business_id").references(() => businesses.id, { onDelete: "cascade" }),
    /** How many businesses may subscribe with it; null for no limit, which only a bound code may have. */
    maxUses: integer("max_uses"),
    /** Businesses that subscribed with it. */
    uses: integer("uses").default(0).notNull(),
    /** No new checkout after this moment; required for a shared code. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** active or revoked. */
    status: varchar("status", { length: 8 }).default("active").notNull(),
    /** The operator's note. */
    note: varchar("note", { length: 200 }),
    /** The operator platform key that issued it, and its partner. */
    keyId: uuid("key_id").notNull(),
    partner: varchar("partner", { length: 40 }).notNull(),
    /** The request's Idempotency-Key and SHA-256, so a retry returns the same code. */
    idemKey: varchar("idem_key", { length: 255 }),
    reqHash: char("req_hash", { length: 64 }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** Kept to the millisecond so the codes cursor is one comparison. */
    createdAt: timestamp("created_at", { withTimezone: true }).default(sql`date_trunc('milliseconds', now())`).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("billing_codes_code_unique").on(table.code),
    uniqueIndex("billing_codes_idem_unique").on(table.keyId, table.idemKey).where(sql`${table.idemKey} is not null`),
    index("billing_codes_created_idx").on(table.createdAt, table.id),
    index("billing_codes_plan_idx").on(table.plan, table.createdAt, table.id),
    index("billing_codes_business_idx").on(table.businessId).where(sql`${table.businessId} is not null`),
  ],
);

/**
 * Each business that subscribed with a promo code, once (migration 0113): a
 * business uses a code once, however its plan later ends. Only the worker
 * writes them, as Polar's webhook puts a business on the code's plan.
 */
export const billingCodeRedemptions = pgTable(
  "billing_code_redemptions",
  {
    codeId: uuid("code_id").notNull().references(() => billingCodes.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** When its subscription first went live on the code's plan. */
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.codeId, table.businessId] }),
    index("billing_code_redemptions_business_idx").on(table.businessId),
  ],
);

/** The plans on offer now: active, offer not ended, each with its live prices. Reads with the caller's row-level security. */
export const billingOffers = pgView("billing_offers", {
  code: varchar("code", { length: 48 }).notNull(),
  tier: varchar("tier", { length: 16 }).notNull(),
  access: varchar("access", { length: 8 }).notNull(),
  sold: boolean("sold").notNull(),
  custom: boolean("custom").notNull(),
  overage: boolean("overage").notNull(),
  names: jsonb("names").$type<Record<string, string>>(),
  voiceSec: integer("voice_sec"),
  smsSeg: integer("sms_seg"),
  callsOut: integer("calls_out"),
  chatUnits: integer("chat_units"),
  kbBytes: bigint("kb_bytes", { mode: "number" }),
  numbers: smallint("numbers"),
  voiceRate: integer("voice_rate"),
  smsRate: integer("sms_rate"),
  callRate: integer("call_rate"),
  months: smallint("months"),
  ends: varchar("ends", { length: 8 }),
  offerEnd: timestamp("offer_end", { withTimezone: true }),
  discount: jsonb("discount").$type<Record<string, unknown>>(),
  sort: smallint("sort").notNull(),
  period: varchar("period", { length: 8 }),
  currency: char("currency", { length: 3 }),
  cents: integer("cents"),
  perMonth: integer("per_month"),
  receptionists: smallint("receptionists"),
  providerDisc: text("provider_disc"),
  providerRef: text("provider_ref"),
}).existing();

// Prepaid minute packs of migration 0148: the packs on sale from billing.json's
// packs section and their prices (the whole deployment's, written only by the
// worker, retired and never deleted, like the plan catalog), each business's
// pack checkouts, the ledger of packs bought, and which pack paid for each call.
// billing_pack_offers, what is on sale now, top-ups too, is in billingTopUps.ts.
export const billingPackPlans = pgTable(
  "billing_pack_plans",
  {
    /** Permanent pack code, its key in billing.json's packs, or a top-up's in its topUps. */
    code: varchar("code", { length: 48 }).primaryKey(),
    /** draft (not sellable yet), active, or retired (no one new may buy it). */
    status: varchar("status", { length: 8 }).default("draft").notNull(),
    ...topUpPackPlanColumns,
    /** Display names by language (en, fr, es, sr). */
    names: jsonb("names").$type<Record<string, string>>().notNull(),
    /** Voice seconds the pack holds for its whole length. */
    voiceSec: integer("voice_sec").notNull(),
    /** How long the pack lasts from its payment, in 24-hour days; null means it never ends. */
    days: smallint("days"),
    /** Alert SMS segments included for the pack's whole length (0151). */
    smsSeg: integer("sms_seg").notNull(),
    /** Outbound call attempts (transfers) included for the pack's whole length. */
    callsOut: integer("calls_out").notNull(),
    /** Website chat AI units included for the pack's whole length. */
    chatUnits: integer("chat_units").notNull(),
    /** Knowledge storage limit in bytes. */
    kbBytes: bigint("kb_bytes", { mode: "number" }).notNull(),
    /** Business phone numbers included. */
    numbers: smallint("numbers").notNull(),
    /** Receptionists included, the default one too. */
    receptionists: smallint("receptionists").notNull(),
    /** SHA-256 of the minutes, length, allowances, limits and price. */
    termsHash: char("terms_hash", { length: 64 }).notNull(),
    /** When the first business bought it; its minutes and length are fixed from then. */
    frozenAt: timestamp("frozen_at", { withTimezone: true }),
    /** Order on pack lists. */
    sort: smallint("sort").default(100).notNull(),
    /** The run that last changed the row. */
    runId: uuid("run_id").references(() => billingRuns.id),
    /** When the pack was retired; set exactly when status is retired. */
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    ...timestamps,
  },
);

export const billingPackPrices = pgTable(
  "billing_pack_prices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** The pack code. */
    pack: varchar("pack", { length: 48 }).notNull().references(() => billingPackPlans.code),
    /** Three lowercase letters, from the file. */
    currency: char("currency", { length: 3 }).notNull(),
    /** The one-time price. */
    cents: integer("cents").notNull(),
    /** The provider's object that sells it, recorded by a link: a Polar product or a Stripe price. */
    providerRef: text("provider_ref"),
    /** The run that last changed the row. */
    runId: uuid("run_id").references(() => billingRuns.id),
    /** When this price stopped being sold. The row keeps provider_ref so payments at it still match. */
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("billing_pack_prices_live_unique").on(table.pack).where(sql`${table.retiredAt} is null`),
    uniqueIndex("billing_pack_prices_provider_ref_unique").on(table.providerRef).where(sql`${table.providerRef} is not null`),
  ],
);

/** A pack's terms as a pack checkout keeps them from when it was asked for (0149): what its payment adds the pack with. */
export type BillingPackCheckoutTerms = { voiceSec: number; days: number | null; smsSeg: number; callsOut: number; chatUnits: number; kbBytes: number; numbers: number; receptionists: number };

export const billingPackCheckouts = pgTable(
  "billing_pack_checkouts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    requestedByUserId: uuid("requested_by_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    pack: varchar("pack", { length: 48 }).notNull().references(() => billingPackPlans.code),
    priceId: uuid("price_id").notNull().references(() => billingPackPrices.id),
    /** pending, processing, ready (the link works), paid, failed or expired. */
    status: varchar("status", { length: 16 }).default("pending").notNull(),
    /** The provider's checkout: a Stripe Checkout Session or a Polar checkout. */
    checkoutId: text("checkout_id"),
    checkoutUrl: text("checkout_url"),
    error: text("error"),
    /** The email a new provider customer gets instead of the requester's. */
    billingEmail: varchar("billing_email", { length: 320 }),
    /** When the checkout stops being open, whatever its status. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** The pack's terms when the checkout was asked for, which its payment adds the pack with; null on a row from before 0149. */
    terms: jsonb("terms").$type<BillingPackCheckoutTerms>(),
    /** The pack the checkout's payment added, once it arrived. */
    packId: uuid("pack_id").references(() => billingPacks.id, { onDelete: "set null" }),
    ...topUpCheckoutColumns,
    /** The subscription live on the account when the checkout was asked for, which its payment replaces; null when none was. Read only on a row with terms: a row from before 0149 has neither. */
    subscriptionId: text("subscription_id"),
    ...timestamps,
  },
  (table) => [
    index("billing_pack_checkouts_business_idx").on(table.businessId, table.status, table.createdAt),
    // The billing sweep's open pack checkouts (0148's sweep section).
    index("billing_pack_checkouts_open_idx").on(table.updatedAt).where(sql`${table.status} in ('pending', 'processing')`),
  ],
);

export const billingPacks = pgTable(
  "billing_packs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** The pack bought, from the catalog. */
    pack: varchar("pack", { length: 48 }).notNull().references(() => billingPackPlans.code),
    /** The price it was bought at. */
    priceId: uuid("price_id").references(() => billingPackPrices.id),
    /** The pack's length in days, copied at purchase; null for a pack that never ends. */
    days: smallint("days"),
    /** polar or stripe. */
    provider: varchar("provider", { length: 8 }).notNull(),
    /** The payment: a Stripe PaymentIntent or a Polar order. */
    providerRef: text("provider_ref").notNull(),
    /** The payment's row in billing_transactions. */
    transactionId: uuid("transaction_id").references(() => billingTransactions.id, { onDelete: "set null" }),
    /** What was paid, in currency. */
    amountCents: integer("amount_cents").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    /** Voice seconds bought. */
    secondsTotal: integer("seconds_total").notNull(),
    /** Voice seconds calls have drawn; never more than bought. */
    secondsUsed: integer("seconds_used").default(0).notNull(),
    /** Alert SMS segments bought, for the pack's whole length (0151). */
    smsSeg: integer("sms_seg").notNull(),
    /** Outbound call attempts (transfers) bought, for the pack's whole length. */
    callsOut: integer("calls_out").notNull(),
    /** Website chat AI units bought, for the pack's whole length. */
    chatUnits: integer("chat_units").notNull(),
    /** What texts, transfers and chats have drawn; never more than bought. */
    smsUsed: integer("sms_used").default(0).notNull(),
    callsUsed: integer("calls_used").default(0).notNull(),
    chatUsed: integer("chat_used").default(0).notNull(),
    kbBytes: bigint("kb_bytes", { mode: "number" }).notNull(),
    numbers: smallint("numbers").notNull(),
    receptionists: smallint("receptionists").notNull(),
    /** When the payment cleared. */
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    /** paid_at plus days times 24 hours, fixed at purchase; null means never. */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** active, expired, replaced (a subscription started), refunded or frozen (a dispute). */
    status: varchar("status", { length: 10 }).default("active").notNull(),
    /** Refunds so far, from the provider's events; a partial refund takes its share of every allowance off the pack. */
    refundedCents: integer("refunded_cents").default(0).notNull(),
    /** When it ended. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** The seconds left when it ended, for the accounts. */
    unusedSeconds: integer("unused_seconds"),
    /** What the daily expiry job already did about the pack: the reminders it sent (low, empty, ends_30, ends_7), and ended once it settled the pack's end. */
    notices: text("notices").array().default(sql`'{}'::text[]`).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("billing_packs_provider_ref_unique").on(table.provider, table.providerRef),
    index("billing_packs_business_idx").on(table.businessId, table.paidAt.desc()),
    index("billing_packs_live_idx").on(table.businessId, table.endsAt).where(sql`${table.status} = 'active'`),
    index("billing_packs_ending_idx").on(table.endsAt).where(sql`${table.status} in ('active', 'frozen') and ${table.endsAt} is not null`),
  ],
);

export const billingPackDraws = pgTable(
  "billing_pack_draws",
  {
    packId: uuid("pack_id").notNull().references(() => billingPacks.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    /** The usage row's source_key, such as voice:<call id>. */
    sourceKey: varchar("source_key", { length: 255 }).notNull(),
    /** The usage row's kind (0151): voice_seconds for a call, alert_sms_segments, outbound_call_attempts or chat_ai_tokens. */
    usageKind: varchar("usage_kind", { length: 32 }).default("voice_seconds").notNull(),
    /** What the use took from the pack: seconds for a call, segments for a text, attempts for a transfer, units for a chat. */
    seconds: integer("seconds").notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.packId, table.sourceKey] }),
    index("billing_pack_draws_source_idx").on(table.businessId, table.sourceKey),
  ],
);

export const complianceRecords = pgTable(
  "compliance_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 64 }).notNull(),
    status: varchar("status", { length: 32 }).notNull(),
    providerReference: text("provider_reference"),
    details: jsonb("details").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (table) => [uniqueIndex("compliance_records_business_kind_unique").on(table.businessId, table.kind)],
);

export const feedbackSubmissions = pgTable(
  "feedback_submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    userEmail: text("user_email"),
    userName: text("user_name"),
    businessId: uuid("business_id").references(() => businesses.id, { onDelete: "set null" }),
    businessName: text("business_name"),
    message: text("message").notNull(),
    pagePath: text("page_path"),
    userAgent: text("user_agent"),
    emailStatus: varchar("email_status", { length: 32 }).default("pending_email").notNull(),
    recipientEmail: text("recipient_email"),
    providerMessageId: text("provider_message_id"),
    emailError: text("email_error"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    ...legacyId,
    ...timestamps,
  },
  (table) => [uniqueIndex("feedback_submissions_legacy_convex_id_unique").on(table.legacyConvexId), index("feedback_submissions_business_submitted_idx").on(table.businessId, table.submittedAt), index("feedback_submissions_user_submitted_idx").on(table.userId, table.submittedAt), index("feedback_submissions_status_submitted_idx").on(table.emailStatus, table.submittedAt)],
);

export const affiliateProfiles = pgTable(
  "affiliate_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    referralCode: varchar("referral_code", { length: 64 }).notNull(),
    status: varchar("status", { length: 32 }).default("active").notNull(),
    payoutEmail: text("payout_email"),
    ...timestamps,
  },
  (table) => [uniqueIndex("affiliate_profiles_user_unique").on(table.userId), uniqueIndex("affiliate_profiles_code_unique").on(table.referralCode)],
);

export const affiliateAttributions = pgTable(
  "affiliate_attributions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    affiliateProfileId: uuid("affiliate_profile_id").notNull().references(() => affiliateProfiles.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    referredUserId: uuid("referred_user_id").notNull().references(() => users.id),
    referralCode: varchar("referral_code", { length: 64 }).notNull(),
    source: varchar("source", { length: 64 }).notNull(),
    attributedAt: timestamp("attributed_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("affiliate_attributions_business_unique").on(table.businessId), index("affiliate_attributions_profile_idx").on(table.affiliateProfileId, table.createdAt)],
);

export const affiliateProfileStats = pgTable(
  "affiliate_profile_stats",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    affiliateProfileId: uuid("affiliate_profile_id").notNull().references(() => affiliateProfiles.id, { onDelete: "cascade" }),
    clickCount: integer("click_count").default(0).notNull(),
    referralCount: integer("referral_count").default(0).notNull(),
    conversionCount: integer("conversion_count").default(0).notNull(),
    pendingCommissionCents: integer("pending_commission_cents").default(0).notNull(),
    paidCommissionCents: integer("paid_commission_cents").default(0).notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("affiliate_profile_stats_profile_unique").on(table.affiliateProfileId)],
);

export const affiliateClicks = pgTable(
  "affiliate_clicks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    affiliateProfileId: uuid("affiliate_profile_id").notNull().references(() => affiliateProfiles.id, { onDelete: "cascade" }),
    referralCode: varchar("referral_code", { length: 64 }).notNull(),
    visitorId: text("visitor_id"),
    sourceUrl: text("source_url"),
    clickedAt: timestamp("clicked_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps,
  },
  (table) => [index("affiliate_clicks_profile_clicked_idx").on(table.affiliateProfileId, table.clickedAt), index("affiliate_clicks_code_clicked_idx").on(table.referralCode, table.clickedAt)],
);

export const affiliateVoidedSources = pgTable(
  "affiliate_voided_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceKey: varchar("source_key", { length: 255 }).notNull(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    billingTransactionId: uuid("billing_transaction_id").notNull().references(() => billingTransactions.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    currency: varchar("currency", { length: 8 }).notNull(),
    status: varchar("status", { length: 32 }).notNull(),
    reason: varchar("reason", { length: 64 }).notNull(),
    voidedAt: timestamp("voided_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("affiliate_voided_sources_key_unique").on(table.sourceKey), index("affiliate_voided_sources_business_idx").on(table.businessId)],
);

export const affiliatePayoutRuns = pgTable(
  "affiliate_payout_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    periodKey: varchar("period_key", { length: 16 }).notNull(),
    status: varchar("status", { length: 32 }).default("draft").notNull(),
    totalCents: integer("total_cents").default(0).notNull(),
    currency: varchar("currency", { length: 8 }).default("usd").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (table) => [uniqueIndex("affiliate_payout_runs_period_unique").on(table.periodKey), index("affiliate_payout_runs_status_created_idx").on(table.status, table.createdAt)],
);

export const affiliatePayoutItems = pgTable(
  "affiliate_payout_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    payoutRunId: uuid("payout_run_id").notNull().references(() => affiliatePayoutRuns.id, { onDelete: "cascade" }),
    affiliateProfileId: uuid("affiliate_profile_id").notNull().references(() => affiliateProfiles.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    currency: varchar("currency", { length: 8 }).notNull(),
    status: varchar("status", { length: 32 }).default("draft").notNull(),
    payoutEmail: text("payout_email").notNull(),
    affiliateEmail: text("affiliate_email"),
    affiliateName: text("affiliate_name"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    externalReference: text("external_reference"),
    note: text("note"),
    ...timestamps,
  },
  (table) => [uniqueIndex("affiliate_payout_items_run_profile_unique").on(table.payoutRunId, table.affiliateProfileId), index("affiliate_payout_items_profile_created_idx").on(table.affiliateProfileId, table.createdAt), index("affiliate_payout_items_run_status_idx").on(table.payoutRunId, table.status)],
);

export const affiliateCommissions = pgTable(
  "affiliate_commissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    affiliateProfileId: uuid("affiliate_profile_id").notNull().references(() => affiliateProfiles.id, { onDelete: "cascade" }),
    referredBusinessId: uuid("referred_business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    sourceKey: varchar("source_key", { length: 255 }).notNull(),
    billingTransactionId: uuid("billing_transaction_id").notNull().references(() => billingTransactions.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    commissionCents: integer("commission_cents").notNull(),
    currency: varchar("currency", { length: 8 }).notNull(),
    status: varchar("status", { length: 32 }).default("pending").notNull(),
    payoutState: varchar("payout_state", { length: 32 }).default("unassigned").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    clearsAt: timestamp("clears_at", { withTimezone: true }).notNull(),
    payoutItemId: uuid("payout_item_id"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: varchar("void_reason", { length: 64 }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [uniqueIndex("affiliate_commissions_source_unique").on(table.sourceKey), index("affiliate_commissions_profile_status_idx").on(table.affiliateProfileId, table.status), index("affiliate_commissions_status_clears_idx").on(table.status, table.payoutState, table.clearsAt), index("affiliate_commissions_business_idx").on(table.referredBusinessId)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // No foreign key since migration 0152: a business's audit log outlives it.
    businessId: uuid("business_id").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    eventType: varchar("event_type", { length: 120 }).notNull(),
    entityType: varchar("entity_type", { length: 120 }).notNull(),
    entityId: uuid("entity_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    ...legacyId,
    ...timestamps,
  },
  (table) => [uniqueIndex("audit_logs_legacy_convex_id_unique").on(table.legacyConvexId), index("audit_logs_business_created_idx").on(table.businessId, table.createdAt), index("audit_logs_entity_idx").on(table.entityType, table.entityId)],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    scope: varchar("scope", { length: 120 }).notNull(),
    key: varchar("key", { length: 255 }).notNull(),
    businessId: uuid("business_id").references(() => businesses.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 32 }).default("processing").notNull(),
    resourceType: varchar("resource_type", { length: 120 }),
    resourceId: uuid("resource_id"),
    response: jsonb("response").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (table) => [uniqueIndex("idempotency_scope_key_unique").on(table.scope, table.key), index("idempotency_business_idx").on(table.businessId)],
);

export const providerEvents = pgTable(
  "provider_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: varchar("provider", { length: 64 }).notNull(),
    providerEventId: varchar("provider_event_id", { length: 255 }).notNull(),
    eventType: varchar("event_type", { length: 160 }).notNull(),
    businessId: uuid("business_id").references(() => businesses.id, { onDelete: "set null" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: varchar("status", { length: 32 }).default("received").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("provider_events_provider_id_unique").on(table.provider, table.providerEventId),
    index("provider_events_business_idx").on(table.businessId, table.createdAt),
    // The billing sweep's read of either billing provider's events still waiting to apply. Migration 0146.
    index("provider_events_billing_received_idx").on(table.createdAt).where(sql`${table.status} = 'received' and ${table.provider} in ('polar', 'stripe')`),
  ],
);

export const outboxMessages = pgTable(
  "outbox_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    topic: varchar("topic", { length: 160 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    businessId: uuid("business_id").references(() => businesses.id, { onDelete: "set null" }),
    aggregateType: varchar("aggregate_type", { length: 120 }).notNull(),
    aggregateId: uuid("aggregate_id"),
    dedupeKey: varchar("dedupe_key", { length: 255 }).notNull(),
    availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(),
    attempts: integer("attempts").default(0).notNull(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedBy: varchar("locked_by", { length: 255 }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    deadLetteredAt: timestamp("dead_lettered_at", { withTimezone: true }),
    lastError: text("last_error"),
    traceparent: text("traceparent"),
    tracestate: text("tracestate"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("outbox_dedupe_key_unique").on(table.dedupeKey),
    index("outbox_available_idx").on(table.publishedAt, table.availableAt),
    index("outbox_dead_letter_idx").on(table.deadLetteredAt, table.createdAt),
    index("outbox_business_idx").on(table.businessId),
  ],
);

export const productEvents = pgTable(
  "product_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    distinctId: varchar("distinct_id", { length: 255 }).notNull(),
    businessId: uuid("business_id").references(() => businesses.id, { onDelete: "set null" }),
    properties: jsonb("properties").$type<Record<string, unknown>>().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("product_events_pending_idx").on(table.sentAt, table.occurredAt),
    index("product_events_business_idx").on(table.businessId, table.occurredAt),
  ],
);

export const unitEconomicsEvents = pgTable(
  "unit_economics_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    monthKey: varchar("month_key", { length: 16 }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    eventKey: varchar("event_key", { length: 255 }).notNull(),
    eventKind: varchar("event_kind", { length: 64 }).notNull(),
    channel: varchar("channel", { length: 32 }).notNull(),
    costUsd: doublePrecision("cost_usd"),
    quantity: doublePrecision("quantity"),
    quantityUnit: varchar("quantity_unit", { length: 32 }),
    provider: varchar("provider", { length: 64 }),
    model: varchar("model", { length: 160 }),
    operation: varchar("operation", { length: 160 }),
    pricingVersion: varchar("pricing_version", { length: 64 }),
    pricingSource: varchar("pricing_source", { length: 500 }),
    pricingEffectiveDate: varchar("pricing_effective_date", { length: 10 }),
    pricingRates: jsonb("pricing_rates").$type<Record<string, number>>(),
    tokenUsage: jsonb("token_usage").$type<Record<string, number>>(),
    callId: uuid("call_id").references(() => calls.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "set null" }),
    notificationId: uuid("notification_id").references(() => notifications.id, { onDelete: "set null" }),
    operatorNotificationDeliveryId: uuid("operator_notification_delivery_id").references(() => operatorNotificationDeliveries.id, { onDelete: "set null" }),
    ...legacyId,
    ...timestamps,
  },
  (table) => [uniqueIndex("unit_economics_events_business_event_key_unique").on(table.businessId, table.eventKey), uniqueIndex("unit_economics_events_legacy_convex_id_unique").on(table.legacyConvexId), index("unit_economics_events_business_month_idx").on(table.businessId, table.monthKey, table.occurredAt), index("unit_economics_events_kind_idx").on(table.businessId, table.eventKind, table.occurredAt)],
);

export const unitEconomicsRollups = pgTable(
  "unit_economics_rollups",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    monthKey: varchar("month_key", { length: 16 }).notNull(),
    totalCostUsd: doublePrecision("total_cost_usd").default(0).notNull(),
    providerCostUsd: doublePrecision("provider_cost_usd").default(0).notNull(),
    aiCostUsd: doublePrecision("ai_cost_usd").default(0).notNull(),
    infraCostUsd: doublePrecision("infra_cost_usd").default(0).notNull(),
    voiceCostUsd: doublePrecision("voice_cost_usd").default(0).notNull(),
    smsCostUsd: doublePrecision("sms_cost_usd").default(0).notNull(),
    alertSmsCostUsd: doublePrecision("alert_sms_cost_usd").default(0).notNull(),
    voiceCallCount: integer("voice_call_count").default(0).notNull(),
    voiceMinutes: doublePrecision("voice_minutes").default(0).notNull(),
    outboundSmsCount: integer("outbound_sms_count").default(0).notNull(),
    smsThreadCount: integer("sms_thread_count").default(0).notNull(),
    activeUserCount: integer("active_user_count").default(0).notNull(),
    costPerVoiceCallUsd: doublePrecision("cost_per_voice_call_usd").default(0).notNull(),
    costPerVoiceMinuteUsd: doublePrecision("cost_per_voice_minute_usd").default(0).notNull(),
    costPerOutboundSmsUsd: doublePrecision("cost_per_outbound_sms_usd").default(0).notNull(),
    costPerSmsThreadUsd: doublePrecision("cost_per_sms_thread_usd").default(0).notNull(),
    costPerActiveUserUsd: doublePrecision("cost_per_active_user_usd").default(0).notNull(),
    costPerBusinessUsd: doublePrecision("cost_per_business_usd").default(0).notNull(),
    recomputedAt: timestamp("recomputed_at", { withTimezone: true }).defaultNow().notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex("unit_economics_rollups_business_month_unique").on(table.businessId, table.monthKey), index("unit_economics_rollups_month_idx").on(table.monthKey)],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    prefix: varchar("prefix", { length: 32 }).notNull(),
    keyHash: text("key_hash").notNull(),
    scopes: jsonb("scopes").$type<string[]>().notNull().default([]),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, { onDelete: "set null" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("api_keys_key_hash_unique").on(table.keyHash),
    uniqueIndex("api_keys_prefix_unique").on(table.prefix),
    index("api_keys_business_created_idx").on(table.businessId, table.createdAt),
  ],
);

// Platform keys live in the PLATFORM_API_KEYS environment variable, not in a
// table. A partner's keys reach the businesses linked to the partner here.
export const platformPartnerBusinesses = pgTable(
  "platform_partner_businesses",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    partnerId: varchar("partner_id", { length: 40 }).notNull(),
    createdByPlatformKeyId: uuid("created_by_platform_key_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.businessId, table.partnerId] }),
    index("platform_partner_businesses_partner_idx").on(table.partnerId, table.createdAt),
  ],
);

// The app name and logo the deployment shows in place of LobbyStack, chosen
// once in onboarding. One row at most; a brand file the deployment picks wins
// over it. Only app.save_initial_branding writes it.
export const deploymentBranding = pgTable("deployment_branding", {
  id: smallint("id").default(1).primaryKey(),
  appName: text("app_name"),
  logo: bytea("logo"),
  logoContentType: varchar("logo_content_type", { length: 32 }),
  logoVersion: text("logo_version").generatedAlwaysAs(sql`encode(sha256(logo), 'hex')`),
  savedByUserId: uuid("saved_by_user_id").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    description: varchar("description", { length: 200 }),
    events: jsonb("events").$type<string[]>().notNull().default([]),
    encryptedSecret: text("encrypted_secret").notNull(),
    status: varchar("status", { length: 16 }).default("enabled").notNull(),
    disabledReason: varchar("disabled_reason", { length: 16 }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdByApiKeyId: uuid("created_by_api_key_id").references(() => apiKeys.id, { onDelete: "set null" }),
    // A platform key has no api_keys row, so its PLATFORM_API_KEYS entry and partner are recorded instead.
    createdByPlatformKeyId: uuid("created_by_platform_key_id"),
    createdByPartnerId: varchar("created_by_partner_id", { length: 40 }),
    consecutiveFailures: integer("consecutive_failures").default(0).notNull(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [index("webhook_endpoints_business_status_idx").on(table.businessId, table.status)],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 64 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("webhook_events_business_created_idx").on(table.businessId, table.createdAt)],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    endpointId: uuid("endpoint_id").notNull().references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").notNull().references(() => webhookEvents.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 16 }).default("pending").notNull(),
    attemptCount: integer("attempt_count").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    lastResponseStatus: integer("last_response_status"),
    lastError: text("last_error"),
    succeededAt: timestamp("succeeded_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("webhook_deliveries_endpoint_created_idx").on(table.endpointId, table.createdAt),
    index("webhook_deliveries_business_created_idx").on(table.businessId, table.createdAt),
    index("webhook_deliveries_event_idx").on(table.eventId),
  ],
);

export const webhookDeliveryAttempts = pgTable(
  "webhook_delivery_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    deliveryId: uuid("delivery_id").notNull().references(() => webhookDeliveries.id, { onDelete: "cascade" }),
    attemptNumber: integer("attempt_number").notNull(),
    responseStatus: integer("response_status"),
    error: text("error"),
    durationMs: integer("duration_ms"),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("webhook_delivery_attempts_delivery_number_unique").on(table.deliveryId, table.attemptNumber),
    index("webhook_delivery_attempts_business_created_idx").on(table.businessId, table.createdAt),
  ],
);

// OAuth 2.1 for MCP clients, owned by Better Auth's oauth-provider plugin and
// written with the lobbystack_auth role. Property names are the plugin's field
// names. A grant is an oauth_consents row: one client, one user, one business
// (reference_id holds the business id).
const oauthId = { id: text("id").primaryKey().default(sql`gen_random_uuid()::text`) };

export const oauthClients = pgTable(
  "oauth_clients",
  {
    ...oauthId,
    clientId: text("client_id").notNull(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes").array(),
    clientCredentialsScopes: text("client_credentials_scopes").array().default(sql`'{}'::text[]`),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts").array(),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").array().notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types").array(),
    responseTypes: text("response_types").array(),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata"),
  },
  (table) => [uniqueIndex("oauth_clients_client_id_unique").on(table.clientId), index("oauth_clients_user_idx").on(table.userId)],
);

export const oauthResources = pgTable(
  "oauth_resources",
  {
    ...oauthId,
    identifier: text("identifier").notNull(),
    name: text("name").notNull(),
    accessTokenTtl: integer("access_token_ttl"),
    refreshTokenTtl: integer("refresh_token_ttl"),
    signingAlgorithm: text("signing_algorithm"),
    signingKeyId: text("signing_key_id"),
    allowedScopes: text("allowed_scopes").array(),
    customClaims: jsonb("custom_claims"),
    dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
    disabled: boolean("disabled").default(false),
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    policyVersion: integer("policy_version").default(1),
    metadata: jsonb("metadata"),
  },
  (table) => [uniqueIndex("oauth_resources_identifier_unique").on(table.identifier)],
);

export const oauthClientResources = pgTable(
  "oauth_client_resources",
  {
    ...oauthId,
    clientId: text("client_id").notNull().references(() => oauthClients.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id").notNull().references(() => oauthResources.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }),
  },
  (table) => [uniqueIndex("oauth_client_resources_unique").on(table.clientId, table.resourceId), index("oauth_client_resources_resource_idx").on(table.resourceId)],
);

export const oauthRefreshTokens = pgTable(
  "oauth_refresh_tokens",
  {
    ...oauthId,
    token: text("token").notNull(),
    clientId: text("client_id").notNull().references(() => oauthClients.clientId, { onDelete: "cascade" }),
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }),
    revoked: timestamp("revoked", { withTimezone: true }),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at", { withTimezone: true }),
    authTime: timestamp("auth_time", { withTimezone: true }),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    uniqueIndex("oauth_refresh_tokens_token_unique").on(table.token),
    index("oauth_refresh_tokens_grant_idx").on(table.clientId, table.userId, table.referenceId),
    index("oauth_refresh_tokens_session_idx").on(table.sessionId),
    index("oauth_refresh_tokens_code_idx").on(table.authorizationCodeId),
  ],
);

export const oauthAccessTokens = pgTable(
  "oauth_access_tokens",
  {
    ...oauthId,
    token: text("token"),
    clientId: text("client_id").notNull().references(() => oauthClients.clientId, { onDelete: "cascade" }),
    sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    refreshId: text("refresh_id").references(() => oauthRefreshTokens.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }),
    revoked: timestamp("revoked", { withTimezone: true }),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    uniqueIndex("oauth_access_tokens_token_unique").on(table.token),
    index("oauth_access_tokens_grant_idx").on(table.clientId, table.userId, table.referenceId),
    index("oauth_access_tokens_refresh_idx").on(table.refreshId),
    index("oauth_access_tokens_session_idx").on(table.sessionId),
    index("oauth_access_tokens_code_idx").on(table.authorizationCodeId),
  ],
);

export const oauthConsents = pgTable(
  "oauth_consents",
  {
    ...oauthId,
    clientId: text("client_id").notNull().references(() => oauthClients.clientId, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    // LobbyStack's own column: when the grant last made an MCP request.
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => [index("oauth_consents_grant_idx").on(table.clientId, table.userId, table.referenceId), index("oauth_consents_reference_idx").on(table.referenceId)],
);

export const oauthClientAssertions = pgTable("oauth_client_assertions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const allTenantTables = [
  businesses,
  businessMemberships,
  businessInvitations,
  prospectDemos,
  staff,
  services,
  staffServiceAssignments,
  businessHours,
  closures,
  phoneNumbers,
  onboardingPhoneVerifications,
  onboardingNumberClaimEvents,
  receptionistProfiles,
  contacts,
  widgetKeys,
  businessPublicProfiles,
  entryLinks,
  entryLinkDailyScans,
  widgetVisitors,
  smsConsentEvents,
  conversations,
  conversationSessions,
  messages,
  calls,
  transcripts,
  aiTraceContexts,
  aiTraces,
  appointments,
  appointmentChangeVerifications,
  knowledgeDocuments,
  knowledgeChunks,
  knowledgeSnippets,
  knowledgeWebsiteRules,
  knowledgeDocumentReceptionists,
  knowledgeSnippetReceptionists,
  unansweredQuestions,
  unansweredQuestionReceptionists,
  agentRules,
  websiteIngestionJobs,
  businessContextSnapshots,
  storageObjects,
  calendarConnections,
  calendarBusyBlocks,
  notifications,
  operatorNotificationPreferences,
  operatorNotificationDeliveries,
  billingAccounts,
  billingCheckoutRequests,
  billingCodeRedemptions,
  billingTransactions,
  billingUsageEvents,
  billingUsageMonths,
  complianceRecords,
  feedbackSubmissions,
  affiliateAttributions,
  affiliateVoidedSources,
  affiliateCommissions,
  auditLogs,
  idempotencyKeys,
  providerEvents,
  outboxMessages,
  productEvents,
  unitEconomicsEvents,
  unitEconomicsRollups,
  apiKeys,
  platformPartnerBusinesses,
  webhookEndpoints,
  webhookEvents,
  webhookDeliveries,
  webhookDeliveryAttempts,
] as const;

export const schema = {
  users,
  accounts,
  sessions,
  verifications,
  businesses,
  businessMemberships,
  businessInvitations,
  prospectDemos,
  staff,
  services,
  staffServiceAssignments,
  businessHours,
  closures,
  phoneNumbers,
  onboardingPhoneVerifications,
  onboardingNumberClaimEvents,
  receptionistProfiles,
  contacts,
  widgetKeys,
  businessPublicProfiles,
  entryLinks,
  entryLinkDailyScans,
  widgetVisitors,
  smsConsentEvents,
  conversations,
  conversationSessions,
  messages,
  calls,
  transcripts,
  aiTraceContexts,
  aiTraces,
  appointments,
  appointmentChangeVerifications,
  knowledgeDocuments,
  knowledgeChunks,
  knowledgeSnippets,
  knowledgeWebsiteRules,
  knowledgeDocumentReceptionists,
  knowledgeSnippetReceptionists,
  unansweredQuestions,
  unansweredQuestionReceptionists,
  agentRules,
  websiteIngestionJobs,
  businessContextSnapshots,
  storageObjects,
  calendarConnections,
  calendarBusyBlocks,
  notifications,
  operatorNotificationPreferences,
  operatorNotificationDeliveries,
  billingAccounts,
  billingCheckoutRequests,
  billingTransactions,
  billingUsageEvents,
  billingUsageMonths,
  billingRuns,
  billingPlans,
  billingPrices,
  billingCodes,
  billingCodeRedemptions,
  ...topUpTables,
  ...featureTables,
  ...starterKnowledgeTables,
  complianceRecords,
  feedbackSubmissions,
  affiliateProfiles,
  affiliateAttributions,
  affiliateProfileStats,
  affiliateClicks,
  affiliateVoidedSources,
  affiliatePayoutRuns,
  affiliatePayoutItems,
  affiliateCommissions,
  auditLogs,
  idempotencyKeys,
  providerEvents,
  outboxMessages,
  productEvents,
  unitEconomicsEvents,
  unitEconomicsRollups,
  apiKeys,
  platformPartnerBusinesses,
  deploymentBranding,
  webhookEndpoints,
  webhookEvents,
  webhookDeliveries,
  webhookDeliveryAttempts,
  oauthClients,
  oauthResources,
  oauthClientResources,
  oauthRefreshTokens,
  oauthAccessTokens,
  oauthConsents,
  oauthClientAssertions,
};

export type Schema = typeof schema;
