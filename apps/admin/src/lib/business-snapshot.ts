import { desc, eq } from "drizzle-orm";

import { snapshotSchema } from "@lobbystack/contracts";
import {
  businessContextSnapshots,
  businesses,
  withBusinessTransaction,
} from "@lobbystack/db";
import { getCachedReceptionistSnapshot, refreshBusinessSnapshot, snapshotForReceptionist } from "@lobbystack/domain";
import type { BusinessContextSnapshot } from "@lobbystack/shared";

import { getWorkerDatabase } from "./api-helpers";
import { createWorkerDomainContext } from "./domain-context";

async function readLatestSnapshot(
  businessId: string,
): Promise<unknown | null> {
  return await withBusinessTransaction(
    getWorkerDatabase().db,
    { businessId, actorType: "worker" },
    async (tx) => {
      const [row] = await tx
        .select({ snapshot: businessContextSnapshots.snapshot, telemetryEnabled: businesses.telemetryEnabled })
        .from(businessContextSnapshots)
        .innerJoin(businesses, eq(businessContextSnapshots.businessId, businesses.id))
        .where(eq(businessContextSnapshots.businessId, businessId))
        .orderBy(desc(businessContextSnapshots.generatedAt))
        .limit(1);
      if (!row) return null;
      // Consent is authoritative at call start, even when the content snapshot
      // was cached before the operator changed their analytics preference.
      return row.snapshot && typeof row.snapshot === "object" && !Array.isArray(row.snapshot)
        ? { ...row.snapshot, telemetryEnabled: row.telemetryEnabled === true }
        : row.snapshot;
    },
  );
}

export async function loadValidBusinessSnapshot(
  businessId: string,
): Promise<ReturnType<typeof snapshotSchema.parse> | null> {
  const current = await readLatestSnapshot(businessId);
  const parsed = snapshotSchema.safeParse(current);
  if (parsed.success && parsed.data.businessId === businessId) return parsed.data;

  await refreshBusinessSnapshot(createWorkerDomainContext(), { businessId });
  const refreshed = await readLatestSnapshot(businessId);
  if (refreshed === null) return null;
  const verified = snapshotSchema.parse(refreshed);
  if (verified.businessId !== businessId) throw new Error("Business snapshot identity mismatch.");
  return verified;
}

async function readTelemetryConsent(businessId: string): Promise<boolean> {
  return await withBusinessTransaction(getWorkerDatabase().db, { businessId, actorType: "worker" }, async (tx) => {
    const [row] = await tx.select({ telemetryEnabled: businesses.telemetryEnabled }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    return row?.telemetryEnabled === true;
  });
}

/**
 * One receptionist's view for a call starting now: the one its chats read
 * (getCachedReceptionistSnapshot), its stored view where the refresh wrote
 * one, checked as loadValidBusinessSnapshot checks the business's, with
 * consent read from the business as the call starts. A view that doesn't
 * pass is cut from loadValidBusinessSnapshot instead, which rebuilds a
 * snapshot that doesn't. A paused, archived or unknown receptionist, or none,
 * gets the default's view; cameFromReceptionistId names the listing an entry
 * point belongs to, as for getCachedReceptionistSnapshot.
 */
export async function loadValidReceptionistSnapshot(
  businessId: string,
  input: { receptionistId?: string | null | undefined; cameFromReceptionistId?: string | null | undefined } = {},
): Promise<BusinessContextSnapshot | null> {
  const [view, telemetryEnabled] = await Promise.all([
    getCachedReceptionistSnapshot(createWorkerDomainContext(), { businessId, ...input }),
    readTelemetryConsent(businessId),
  ]);
  const parsed = view ? snapshotSchema.safeParse({ ...view, telemetryEnabled }) : undefined;
  if (parsed?.success && parsed.data.businessId === businessId) return parsed.data as BusinessContextSnapshot;
  const stored = await loadValidBusinessSnapshot(businessId) as BusinessContextSnapshot | null;
  return stored ? snapshotForReceptionist(stored, input.receptionistId, { cameFromReceptionistId: input.cameFromReceptionistId }) : null;
}
