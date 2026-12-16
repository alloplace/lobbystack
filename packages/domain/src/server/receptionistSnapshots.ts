import { and, eq, gt, lte, ne, sql } from "drizzle-orm";

import { businessContextSnapshots, receptionistContextSnapshots, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, type BusinessContextSnapshot } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

import { inactiveListingCandidates, inactiveListingFor, snapshotForReceptionist, type InactiveListingCandidate } from "../snapshot";
import type { DomainContext } from "./context";

// Each receptionist's own view of the business's snapshot
// (docs/features/receptionists.md#each-receptionist-reads-its-own-snapshot,
// migration 0183). The business's snapshot holds every receptionist, 2.3 MB
// for 50, and a chat or call uses one receptionist's view of it, so each
// refresh also stores the view of every active receptionist and the
// default's, and readers take only their own row.

/** A receptionist's stored view, as a reader takes it from the table. */
export type StoredReceptionistView = {
  /** Whose view it is: the receptionist named, or the default answering for it. */
  receptionistId: string;
  isDefault: boolean;
  /** As snapshotForReceptionist cut it, without an inactiveListing. */
  view: BusinessContextSnapshot;
  /** The default's, where receptionists are listings: the paused and archived listings it can name. */
  inactiveCandidates: InactiveListingCandidate[];
};

/**
 * What a reader found in the business's newest snapshot: its version, and
 * the view, or null when that version has none, as a snapshot built before
 * views, whose readers cut the business's snapshot instead. `chars` is about
 * the view's size, for the memory a process keeps them in.
 */
export type ReceptionistViewRead = { version: string; stored: StoredReceptionistView | null; chars: number };

type StoredViewJson = BusinessContextSnapshot & { inactiveCandidates?: InactiveListingCandidate[] };

/**
 * Stores the views of a snapshot refreshBusinessSnapshot has just stored, in
 * a transaction of its own: every active receptionist's and the default's,
 * cut as snapshotForReceptionist cuts them, the default's with the listings
 * it can name. A view carries the snapshot's version and its row's
 * generated_at. Nothing is written for a snapshot that a newer one replaced,
 * or once a newer one's views are stored, and the views older than these
 * go, such as a receptionist's paused since. Best effort: a write that fails
 * is logged, and readers cut the business's snapshot until the next refresh.
 * The refresh stores them before the cache names the snapshot's version, so
 * a reader that sees the version finds its views. Answers how many it stored.
 */
export async function storeReceptionistViews(context: DomainContext, input: { businessId: string; snapshot: BusinessContextSnapshot; listings: boolean }): Promise<number> {
  const { businessId, snapshot, listings } = input;
  const receptionists = snapshot.receptionists ?? [];
  // The one snapshotForReceptionist answers with for a paused, archived or unknown receptionist.
  const fallback = receptionists.find((entry) => entry.isDefault) ?? receptionists[0];
  if (!fallback) return 0;
  try {
    return await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => {
      // One write at a time for a business, so the newest's views are the ones kept.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`receptionist-views:${businessId}`}, 0))`);
      const [own] = await tx.select({ generatedAt: businessContextSnapshots.generatedAt }).from(businessContextSnapshots)
        .where(and(eq(businessContextSnapshots.businessId, businessId), eq(businessContextSnapshots.version, snapshot.version))).limit(1);
      if (!own) return 0;
      const [newer] = await tx.select({ version: receptionistContextSnapshots.version }).from(receptionistContextSnapshots)
        .where(and(eq(receptionistContextSnapshots.businessId, businessId), gt(receptionistContextSnapshots.generatedAt, own.generatedAt))).limit(1);
      if (newer) return 0;
      const candidates = listings ? inactiveListingCandidates(receptionists, snapshot.archivedReceptionists) : [];
      const views = receptionists.filter((entry) => entry === fallback || entry.status === "active").map((entry) => {
        const isDefault = entry === fallback;
        const view: StoredViewJson = { ...snapshotForReceptionist(snapshot, entry.id, { listings }), ...(isDefault && candidates.length ? { inactiveCandidates: candidates } : {}) };
        return { businessId, receptionistId: entry.id, version: snapshot.version, isDefault, snapshot: view as unknown as Record<string, unknown>, generatedAt: own.generatedAt };
      });
      await tx.insert(receptionistContextSnapshots).values(views).onConflictDoUpdate({
        target: [receptionistContextSnapshots.businessId, receptionistContextSnapshots.receptionistId],
        set: { version: sql`excluded.version`, isDefault: sql`excluded.is_default`, snapshot: sql`excluded.snapshot`, generatedAt: sql`excluded.generated_at` },
        setWhere: lte(receptionistContextSnapshots.generatedAt, sql`excluded.generated_at`),
      });
      await tx.delete(receptionistContextSnapshots).where(and(eq(receptionistContextSnapshots.businessId, businessId), ne(receptionistContextSnapshots.version, snapshot.version), lte(receptionistContextSnapshots.generatedAt, own.generatedAt)));
      return views.length;
    });
  } catch (error) {
    logEvent("warn", "snapshot.receptionist_views_failed", { businessId, error });
    return 0;
  }
}

/**
 * The view for a receptionist in the business's newest snapshot: the named
 * one's, else the default's, which answers for a paused, archived or
 * unknown receptionist and for none. Undefined without a snapshot.
 */
export async function readReceptionistViewInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistId?: string | null | undefined }): Promise<ReceptionistViewRead | undefined> {
  const named = input.receptionistId && isUuid(input.receptionistId) ? input.receptionistId.toLowerCase() : null;
  type Row = { version: string; receptionist_id: string | null; is_default: boolean | null; snapshot: unknown; chars: number | null };
  const { rows } = await tx.execute<Row>(sql`
    select newest.version, views.receptionist_id, views.is_default, views.snapshot, length(views.snapshot::text) as chars
    from (select version from public.business_context_snapshots where business_id = ${input.businessId} order by generated_at desc limit 1) newest
    left join public.receptionist_context_snapshots views on views.business_id = ${input.businessId} and views.version = newest.version
      and (views.is_default or views.receptionist_id = ${named}::uuid)`);
  const [first] = rows;
  if (!first) return undefined;
  const row = rows.find((entry) => named !== null && entry.receptionist_id === named) ?? rows.find((entry) => entry.is_default === true);
  if (!row?.receptionist_id || !row.snapshot || typeof row.snapshot !== "object" || Array.isArray(row.snapshot)) return { version: first.version, stored: null, chars: 0 };
  const { inactiveCandidates, ...view } = row.snapshot as StoredViewJson;
  return {
    version: row.version,
    chars: Number(row.chars ?? 0),
    stored: { receptionistId: row.receptionist_id, isDefault: row.is_default === true, view, inactiveCandidates: Array.isArray(inactiveCandidates) ? inactiveCandidates : [] },
  };
}

/** readReceptionistViewInTransaction in a worker transaction of its own. */
export async function loadReceptionistView(context: DomainContext, input: { businessId: string; receptionistId?: string | null | undefined }): Promise<ReceptionistViewRead | undefined> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await readReceptionistViewInTransaction(tx, input));
}

/**
 * The view a reader gets from a stored one, as snapshotForReceptionist would
 * cut it: where receptionists are listings, the default answering for a
 * paused or archived listing that the receptionist or the entry point
 * (cameFromReceptionistId) named says which one (inactiveListing).
 * Undefined for a view cut for the other kind of brand, which the business's
 * snapshot then answers.
 */
export function receptionistViewFor(stored: StoredReceptionistView, input: { receptionistId?: string | null | undefined; cameFromReceptionistId?: string | null | undefined; listings: boolean }): BusinessContextSnapshot | undefined {
  if ((stored.view.listing === true) !== input.listings) return undefined;
  const inactiveListing = input.listings && stored.isDefault
    ? inactiveListingFor([input.receptionistId, input.cameFromReceptionistId], { answeringId: stored.receptionistId, candidates: stored.inactiveCandidates })
    : undefined;
  return { ...stored.view, ...(inactiveListing ? { inactiveListing } : {}) };
}
