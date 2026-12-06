import { enqueueOutbox, type DatabaseTransaction } from "@lobbystack/db";

/**
 * Receptionists read the packages they offer from the business's snapshot
 * (snapshot.ts), so a change to a package that is on, to the sending
 * settings or to a pause refreshes it. `mark` keeps two refreshes of one
 * change from queuing twice.
 */
export async function refreshSnapshotForInfoPackages(tx: DatabaseTransaction, businessId: string, aggregateId: string, mark: string | number): Promise<void> {
  await enqueueOutbox(tx, { topic: "snapshot.refresh", businessId, aggregateType: "info_package", aggregateId, dedupeKey: `snapshot:${businessId}:info_package:${aggregateId}:${mark}`, payload: { businessId, reason: "info_package" } });
}
