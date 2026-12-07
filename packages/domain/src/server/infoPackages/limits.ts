import { and, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { infoPackages, storageObjects, type DatabaseTransaction } from "@lobbystack/db";
import { infoPackageLimitsForPlan, infoPackageRetentionDays, type InfoPackagePlanLimits } from "@lobbystack/shared";

import { resolveBusinessBillingPlan } from "../contentRetentionPolicy";
import { infoPackageEmailsThisMonth } from "./sendCounts";

// What a business's plan allows of info packages (docs/features/info-packages.md#plan-limits).
// The limits live beside billing, never in it: nothing here is a price, a
// meter or an allowance Polar or Stripe knows, so no billing apply is needed.

export type InfoPackageLimitsView = InfoPackagePlanLimits & { plan: string; retentionDays: number };

/** The business's plan and what it allows of packages. */
export async function loadInfoPackageLimits(tx: DatabaseTransaction, businessId: string): Promise<InfoPackageLimitsView> {
  const plan = await resolveBusinessBillingPlan(tx, businessId);
  return { plan, ...infoPackageLimitsForPlan(plan), retentionDays: infoPackageRetentionDays(plan) };
}

/**
 * How long a finished package upload that no package holds is kept: the
 * storage sweep deletes it a day after its upload, as when the editor was
 * closed without saving or the file was removed before Save. Saving it into
 * a package keeps it (replaceItems).
 */
export const INFO_PACKAGE_UNSAVED_FILE_MS = 24 * 60 * 60 * 1000;

/**
 * Bytes of package files the business keeps: uploads under way, files in a
 * package, and uploads no package holds yet until their day is up. A file
 * removed from a package stops counting at once, before the sweep deletes it.
 */
export async function infoPackageStorageBytes(tx: DatabaseTransaction, businessId: string, now: Date = new Date()): Promise<number> {
  const [row] = await tx.select({ total: sql<string>`coalesce(sum(${storageObjects.contentLength}), 0)::text` }).from(storageObjects)
    .where(and(eq(storageObjects.businessId, businessId), eq(storageObjects.purpose, "package"), inArray(storageObjects.status, ["pending", "ready"]), or(isNull(storageObjects.retentionUntil), gt(storageObjects.retentionUntil, now))));
  return Number(row?.total ?? 0);
}

/** A 409 error when a file of `length` bytes would take the business's package files past its plan. Call it holding the business's row. */
export async function requireInfoPackageStorageRoom(tx: DatabaseTransaction, businessId: string, length: number, options: { counted?: boolean } = {}): Promise<void> {
  const { storageBytes } = await loadInfoPackageLimits(tx, businessId);
  if (storageBytes === null) return;
  if (storageBytes === 0) throw Object.assign(new Error("Your plan doesn't include info packages."), { status: 409, code: "info_package_plan_limit" });
  // A finished upload is already counted among the pending ones.
  const used = await infoPackageStorageBytes(tx, businessId) + (options.counted ? 0 : length);
  if (used > storageBytes) {
    throw Object.assign(new Error(`Package files can use up to ${Math.round(storageBytes / (1024 * 1024))} MB on your plan. Remove a file to add another.`), { status: 409, code: "info_package_storage_limit" });
  }
}

/** What the business uses of its plan's package limits, for the Autoresponders page and Settings > Usage. */
export type InfoPackageUsage = { limits: InfoPackageLimitsView; packages: number; storageBytes: number; emailsThisMonth: number };

export async function loadInfoPackageUsageInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<InfoPackageUsage> {
  const [counted] = await tx.select({ total: sql<number>`count(*)::int` }).from(infoPackages).where(and(eq(infoPackages.businessId, input.businessId), ne(infoPackages.status, "archived")));
  return {
    limits: await loadInfoPackageLimits(tx, input.businessId),
    packages: counted?.total ?? 0,
    storageBytes: await infoPackageStorageBytes(tx, input.businessId),
    emailsThisMonth: await infoPackageEmailsThisMonth(tx, input.businessId),
  };
}
