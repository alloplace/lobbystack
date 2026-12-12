import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

import { infoPackageItems, infoPackageReceptionists, infoPackages, storageObjects, type DatabaseTransaction } from "@lobbystack/db";
import { INFO_PACKAGES_PER_RECEPTIONIST_MAX, infoPackagesEnabled, type SnapshotInfoPackage } from "@lobbystack/shared";

import { loadInfoPackageLimits } from "./limits";
import { infoPackageSettingsComplete, loadInfoPackageSettingsInTransaction } from "./settings";

// The packages each receptionist offers, for the business's snapshot
// (docs/features/info-packages.md#offer-a-package-on-a-call-or-in-a-chat).
// Receptionists read them from there, so a call or chat asks nothing more of
// the database until a person accepts one. A package that goes by email only
// carries chatLink false, so a website chat doesn't show its link
// (docs/features/info-packages.md#share-a-link-in-a-chat).

export type SnapshotInfoPackages = {
  /** Every package some receptionist offers, each once. */
  packages: SnapshotInfoPackage[];
  /** Each receptionist's packages, by its id: the ones chosen for it first, then those for every receptionist, by name. */
  byReceptionist: Map<string, string[]>;
};

const none = (): SnapshotInfoPackages => ({ packages: [], byReceptionist: new Map() });

/**
 * What each receptionist offers: none while PACKAGES_ENABLED is off, the
 * business's plan sends no package email, its sending settings are incomplete
 * or its sending is paused. Otherwise the packages that are on, with a subject
 * and something to send, 10 at most for each receptionist.
 */
export async function loadSnapshotInfoPackages(tx: DatabaseTransaction, input: { businessId: string; receptionistIds: string[] }, env: Readonly<Record<string, string | undefined>> = process.env): Promise<SnapshotInfoPackages> {
  if (!infoPackagesEnabled(env) || !input.receptionistIds.length) return none();
  const settings = await loadInfoPackageSettingsInTransaction(tx, { businessId: input.businessId });
  if (settings.pausedAt || !infoPackageSettingsComplete(settings)) return none();
  if ((await loadInfoPackageLimits(tx, input.businessId)).emailsPerMonth === 0) return none();
  const rows = await tx.select({ id: infoPackages.id, name: infoPackages.name, offerWhen: infoPackages.offerWhen, audience: infoPackages.audience, subject: infoPackages.emailSubject, chatLink: infoPackages.chatLink })
    .from(infoPackages).where(and(eq(infoPackages.businessId, input.businessId), eq(infoPackages.status, "active")))
    .orderBy(asc(sql`lower(${infoPackages.name})`), asc(infoPackages.id));
  const candidates = rows.filter((row) => row.subject.trim());
  if (!candidates.length) return none();
  const ids = candidates.map((row) => row.id);
  const now = new Date();
  // A file counts while it is stored and kept; a link always does.
  const items = await tx.select({ packageId: infoPackageItems.packageId, name: infoPackageItems.displayName, url: infoPackageItems.url, objectId: storageObjects.id })
    .from(infoPackageItems)
    .leftJoin(storageObjects, and(eq(storageObjects.id, infoPackageItems.storageObjectId), eq(storageObjects.businessId, infoPackageItems.businessId), eq(storageObjects.status, "ready"), or(isNull(storageObjects.retentionUntil), gte(storageObjects.retentionUntil, now))))
    .where(and(eq(infoPackageItems.businessId, input.businessId), inArray(infoPackageItems.packageId, ids)))
    .orderBy(asc(infoPackageItems.position), asc(infoPackageItems.createdAt));
  const contents = new Map<string, string[]>();
  for (const item of items) {
    if (!item.url && !item.objectId) continue;
    contents.set(item.packageId, [...(contents.get(item.packageId) ?? []), item.name]);
  }
  const usable = candidates.filter((row) => contents.has(row.id));
  const chosen = await tx.select({ packageId: infoPackageReceptionists.packageId, receptionistId: infoPackageReceptionists.receptionistId })
    .from(infoPackageReceptionists).where(and(eq(infoPackageReceptionists.businessId, input.businessId), inArray(infoPackageReceptionists.packageId, ids)));
  const everyone = usable.filter((row) => row.audience === "all").map((row) => row.id);
  const byReceptionist = new Map<string, string[]>();
  for (const receptionistId of input.receptionistIds) {
    const own = usable.filter((row) => row.audience === "selected" && chosen.some((entry) => entry.packageId === row.id && entry.receptionistId === receptionistId)).map((row) => row.id);
    const offered = [...own, ...everyone].slice(0, INFO_PACKAGES_PER_RECEPTIONIST_MAX);
    if (offered.length) byReceptionist.set(receptionistId, offered);
  }
  const used = new Set([...byReceptionist.values()].flat());
  return {
    // Only an email-only package says so: a missing chatLink means the chat may show the link.
    packages: usable.filter((row) => used.has(row.id)).map((row) => ({ id: row.id, name: row.name, offerWhen: row.offerWhen, contents: contents.get(row.id) ?? [], ...(row.chatLink ? {} : { chatLink: false }) })),
    byReceptionist,
  };
}
