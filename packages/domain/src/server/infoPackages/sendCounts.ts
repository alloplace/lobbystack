import { and, eq, gte, inArray, ne, notInArray, sql } from "drizzle-orm";

import { infoPackageDeliveries, type DatabaseTransaction } from "@lobbystack/db";

// Counts of a business's package emails (migration 0168). Test emails never
// count, and neither do the ones that weren't sent, except that a package that
// has any delivery but a test keeps its history: it is archived, never deleted.

/** The first moment of the calendar month (UTC) that `now` is in. */
export function startOfUtcMonth(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Sends of each package: this calendar month (UTC), unsent ones aside, and every delivery ever. */
export async function infoPackageSendCounts(tx: DatabaseTransaction, businessId: string, packageIds: string[]): Promise<Map<string, { thisMonth: number; ever: number }>> {
  if (!packageIds.length) return new Map();
  const monthStart = startOfUtcMonth();
  const rows = await tx.select({
    packageId: infoPackageDeliveries.packageId,
    thisMonth: sql<number>`(count(*) filter (where ${infoPackageDeliveries.createdAt} >= ${monthStart} and ${infoPackageDeliveries.status} not in ('suppressed', 'failed')))::int`,
    ever: sql<number>`count(*)::int`,
  }).from(infoPackageDeliveries)
    .where(and(eq(infoPackageDeliveries.businessId, businessId), inArray(infoPackageDeliveries.packageId, packageIds), ne(infoPackageDeliveries.request, "test")))
    .groupBy(infoPackageDeliveries.packageId);
  return new Map(rows.map((row) => [row.packageId, { thisMonth: row.thisMonth, ever: row.ever }]));
}

/** Package emails the business sent since `since`, tests and unsent ones aside: what the plan's allowance counts. */
export async function infoPackageEmailsSince(tx: DatabaseTransaction, businessId: string, since: Date): Promise<number> {
  const [row] = await tx.select({ total: sql<number>`count(*)::int` }).from(infoPackageDeliveries)
    .where(and(eq(infoPackageDeliveries.businessId, businessId), ne(infoPackageDeliveries.request, "test"), notInArray(infoPackageDeliveries.status, ["suppressed", "failed"]), gte(infoPackageDeliveries.createdAt, since)));
  return row?.total ?? 0;
}

/** Package emails the business sent this calendar month (UTC), tests and unsent ones aside. */
export async function infoPackageEmailsThisMonth(tx: DatabaseTransaction, businessId: string): Promise<number> {
  return await infoPackageEmailsSince(tx, businessId, startOfUtcMonth());
}
