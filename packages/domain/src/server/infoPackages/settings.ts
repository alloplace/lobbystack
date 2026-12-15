import { and, eq, isNotNull } from "drizzle-orm";

import { auditLogs, businessPublicProfiles, businesses, infoPackageSettings, type DatabaseTransaction } from "@lobbystack/db";

import type { InfoPackageSettingsInput } from "./input";
import { refreshSnapshotForInfoPackages } from "./refresh";

// A business's sending settings for info packages (migration 0167): whose
// name the emails go out under, where replies go, and the mailing address and
// contact line anti-spam law asks every message to carry
// (docs/features/info-packages.md#fill-in-the-sending-settings).

export type InfoPackageSettingsView = {
  senderName: string;
  replyTo: string;
  mailingAddress: string;
  contactLine: string;
  privacyUrl: string | null;
  /** Set when the business's packages bounced or drew complaints: nothing sends until a person clears it. */
  pausedAt: Date | null;
  pausedReason: string | null;
  /** Saved at least once. */
  saved: boolean;
  /** Values to start an empty form from: the business's name and its public page's address. */
  suggested: { senderName: string; mailingAddress: string };
};

/** Whether a package can go out under these settings: a sender name, a reply-to inbox and a mailing address. */
export function infoPackageSettingsComplete(settings: Pick<InfoPackageSettingsView, "senderName" | "replyTo" | "mailingAddress">): boolean {
  return Boolean(settings.senderName.trim() && settings.replyTo.trim() && settings.mailingAddress.trim());
}

async function suggestions(tx: DatabaseTransaction, businessId: string): Promise<InfoPackageSettingsView["suggested"]> {
  const [business] = await tx.select({ name: businesses.name }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  const [profile] = await tx.select({ line1: businessPublicProfiles.addressLine1, line2: businessPublicProfiles.addressLine2, city: businessPublicProfiles.city, region: businessPublicProfiles.region, postalCode: businessPublicProfiles.postalCode })
    .from(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, businessId)).limit(1);
  const cityLine = [profile?.city, [profile?.region, profile?.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return { senderName: (business?.name ?? "").slice(0, 80), mailingAddress: [profile?.line1, profile?.line2, cityLine].filter(Boolean).join(", ").slice(0, 300) };
}

export async function loadInfoPackageSettingsInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<InfoPackageSettingsView> {
  const [row] = await tx.select().from(infoPackageSettings).where(eq(infoPackageSettings.businessId, input.businessId)).limit(1);
  const suggested = await suggestions(tx, input.businessId);
  if (!row) return { senderName: "", replyTo: "", mailingAddress: "", contactLine: "", privacyUrl: null, pausedAt: null, pausedReason: null, saved: false, suggested };
  return { senderName: row.senderName, replyTo: row.replyTo, mailingAddress: row.mailingAddress, contactLine: row.contactLine, privacyUrl: row.privacyUrl, pausedAt: row.pausedAt, pausedReason: row.pausedReason, saved: true, suggested };
}

/** Saves the sending settings. A pause stays as it was: only resuming sending clears it. Receptionists offer packages only under complete settings, so it refreshes the snapshot. */
export async function saveInfoPackageSettingsInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string; settings: InfoPackageSettingsInput }): Promise<InfoPackageSettingsView> {
  const values = { ...input.settings, updatedByUserId: input.actorUserId, updatedAt: new Date() };
  await tx.insert(infoPackageSettings).values({ businessId: input.businessId, ...values }).onConflictDoUpdate({ target: infoPackageSettings.businessId, set: values });
  await refreshSnapshotForInfoPackages(tx, input.businessId, input.businessId, `settings:${values.updatedAt.getTime()}`);
  await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.actorUserId, eventType: "info_package_settings.updated", entityType: "info_package_settings", entityId: input.businessId, payload: { fields: Object.keys(input.settings) } });
  return await loadInfoPackageSettingsInTransaction(tx, input);
}

/** Lets a paused business send again, once a person has looked at why it was paused. */
export async function resumeInfoPackageSendingInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string }): Promise<InfoPackageSettingsView> {
  // Only a paused business changes: resuming one that is sending leaves no
  // audit row and no snapshot refresh behind.
  const [row] = await tx.update(infoPackageSettings).set({ pausedAt: null, pausedReason: null, updatedByUserId: input.actorUserId, updatedAt: new Date() })
    .where(and(eq(infoPackageSettings.businessId, input.businessId), isNotNull(infoPackageSettings.pausedAt))).returning({ businessId: infoPackageSettings.businessId });
  if (row) {
    await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.actorUserId, eventType: "info_package_sending.resumed", entityType: "info_package_settings", entityId: input.businessId, payload: {} });
    // A paused business's receptionists offer no package, so resuming brings them back.
    await refreshSnapshotForInfoPackages(tx, input.businessId, input.businessId, `resumed:${Date.now()}`);
  }
  return await loadInfoPackageSettingsInTransaction(tx, input);
}
