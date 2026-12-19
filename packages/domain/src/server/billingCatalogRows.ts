import type { BillingInterval } from "@lobbystack/shared";

import type { PlanStatus, StoredBillingPack, StoredBillingPackPrice, StoredBillingPlan, StoredBillingPrice } from "./billingCatalog";

// The billing catalog's rows as billingCatalog.ts reads them back: every
// column, times as ISO strings. Kept apart from it, which is at its size
// limit.

type Row = Record<string, unknown>;

export const iso = (value: unknown): string => (value instanceof Date ? value : new Date(String(value))).toISOString();
export const isoOrNull = (value: unknown): string | null => (value === null || value === undefined ? null : iso(value));
const numberOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export function storedPlan(row: Row): StoredBillingPlan {
  return {
    code: String(row.code),
    tier: row.tier as StoredBillingPlan["tier"],
    status: row.status as PlanStatus,
    access: row.access as StoredBillingPlan["access"],
    sold: Boolean(row.sold),
    custom: Boolean(row.custom),
    overage: Boolean(row.overage),
    src: row.src as StoredBillingPlan["src"],
    names: (row.names ?? null) as StoredBillingPlan["names"],
    voice_sec: numberOrNull(row.voice_sec),
    sms_seg: numberOrNull(row.sms_seg),
    calls_out: numberOrNull(row.calls_out),
    chat_units: numberOrNull(row.chat_units),
    // bigint arrives as text.
    kb_bytes: numberOrNull(row.kb_bytes),
    numbers: numberOrNull(row.numbers),
    receptionists: numberOrNull(row.receptionists),
    voice_rate: numberOrNull(row.voice_rate),
    sms_rate: numberOrNull(row.sms_rate),
    call_rate: numberOrNull(row.call_rate),
    ai_sms_seg: numberOrNull(row.ai_sms_seg),
    ai_sms_rate: numberOrNull(row.ai_sms_rate),
    months: numberOrNull(row.months),
    ends: (row.ends ?? null) as StoredBillingPlan["ends"],
    offer_end: isoOrNull(row.offer_end),
    discount: (row.discount ?? null) as StoredBillingPlan["discount"],
    provider_disc: (row.provider_disc ?? null) as string | null,
    terms_hash: String(row.terms_hash),
    frozen_at: isoOrNull(row.frozen_at),
    sort: Number(row.sort),
    run_id: (row.run_id ?? null) as string | null,
    retired_at: isoOrNull(row.retired_at),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

export function storedPrice(row: Row): StoredBillingPrice {
  return {
    id: String(row.id),
    plan: String(row.plan),
    period: row.period as BillingInterval,
    currency: String(row.currency),
    cents: Number(row.cents),
    per_month: Number(row.per_month),
    provider_ref: (row.provider_ref ?? null) as string | null,
    run_id: (row.run_id ?? null) as string | null,
    retired_at: isoOrNull(row.retired_at),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

export function storedPack(row: Row): StoredBillingPack {
  return {
    code: String(row.code),
    kind: row.kind === "top_up" ? "top_up" : "pack",
    status: row.status as PlanStatus,
    names: row.names as StoredBillingPack["names"],
    voice_sec: Number(row.voice_sec),
    // smallint and bigint may arrive as text.
    days: numberOrNull(row.days),
    sms_seg: Number(row.sms_seg),
    calls_out: Number(row.calls_out),
    chat_units: Number(row.chat_units),
    kb_bytes: Number(row.kb_bytes),
    numbers: Number(row.numbers),
    receptionists: Number(row.receptionists),
    ai_sms_seg: Number(row.ai_sms_seg ?? 0),
    terms_hash: String(row.terms_hash),
    frozen_at: isoOrNull(row.frozen_at),
    sort: Number(row.sort),
    run_id: (row.run_id ?? null) as string | null,
    retired_at: isoOrNull(row.retired_at),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

export function storedPackPrice(row: Row): StoredBillingPackPrice {
  return {
    id: String(row.id),
    pack: String(row.pack),
    currency: String(row.currency),
    cents: Number(row.cents),
    provider_ref: (row.provider_ref ?? null) as string | null,
    run_id: (row.run_id ?? null) as string | null,
    retired_at: isoOrNull(row.retired_at),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}
