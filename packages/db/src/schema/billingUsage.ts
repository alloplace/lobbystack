import { boolean, doublePrecision, index, integer, numeric, pgTable, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

// Each business's month of usage (billing_usage_months), kept here rather
// than in index.ts, which is at its size limit, and the columns the allowance
// for AI replies to texts adds to the billing tables (migration 0187,
// docs/features/sms.md). index.ts imports this module, through
// featureTables.ts, before it defines its own tables, so nothing here may read
// one of them while this module loads: only the references' callbacks, which
// Drizzle calls later, do. Import it through index.ts, which exports all of
// it, never directly.
import { businesses } from "./index";

/** billing_plans' AI reply allowance, which terms_hash leaves out. */
export const aiSmsPlanColumns = {
  /** AI reply segments included a month; null on a custom plan (no limit), and on a row from before migration 0187, which reads its tier's built-in number. */
  aiSmsSeg: integer("ai_sms_seg"),
  /** Overage cents per AI reply segment where the billing provider bills them; null on Free and custom plans. */
  aiSmsRate: integer("ai_sms_rate"),
};

/** billing_pack_plans' AI reply segments for a pack's whole length: 0 on a top-up. A bought pack reads its pack's number now, as terms_hash leaves it out. */
export const aiSmsPackPlanColumns = { aiSmsSeg: integer("ai_sms_seg").default(0).notNull() };

/** billing_packs' AI reply segments replies drew. */
export const aiSmsPackColumns = { aiSmsUsed: integer("ai_sms_used").default(0).notNull() };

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
    /** AI reply segments the month counts against the plan. Migration 0187. */
    aiSmsSegmentsUsed: doublePrecision("ai_sms_segments_used").default(0).notNull(),
    voiceBlocked: boolean("voice_blocked").default(false).notNull(),
    alertSmsBlocked: boolean("alert_sms_blocked").default(false).notNull(),
    outboundCallAttemptsBlocked: boolean("outbound_call_attempts_blocked").default(false).notNull(),
    chatAiBlocked: boolean("chat_ai_tokens_blocked").default(false).notNull(),
    /** AI replies to texts are used up for the month and stop. Migration 0187. */
    aiSmsBlocked: boolean("ai_sms_blocked").default(false).notNull(),
    overageSpendCents: integer("overage_spend_cents").default(0).notNull(),
    lastRecordedAt: timestamp("last_recorded_at", { withTimezone: true }).defaultNow().notNull(),
    /** The month's overage the provider held at the last daily totals check (Stripe). Migration 0146. */
    providerOverageCents: numeric("provider_overage_cents", { precision: 14, scale: 4 }),
    /** When the daily totals check last compared the month. */
    providerCheckedAt: timestamp("provider_checked_at", { withTimezone: true }),
    /** The number of the next correction the totals check sends for the month. */
    fixSeq: integer("fix_seq").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("billing_usage_months_business_period_unique").on(table.businessId, table.periodKey), index("billing_usage_months_business_idx").on(table.businessId, table.lastRecordedAt)],
);

/** The tables of this module, for index.ts's schema object. */
export const billingUsageTables = { billingUsageMonths };
