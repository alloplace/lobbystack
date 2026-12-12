import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";

import { auditLogs, infoPackageItems, infoPackageReceptionists, infoPackages, receptionistProfiles, storageObjects, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, MAX_INFO_PACKAGES_PER_BUSINESS, type InfoPackageAudience, type InfoPackageIssue, type InfoPackageStatus, type InfoPackageTranslations } from "@lobbystack/shared";

import { failure, isUniqueViolation } from "../requestHelpers";
import type { InfoPackageCreateInput, InfoPackageItemInput, InfoPackagePatch } from "./input";
import { loadInfoPackageLimits } from "./limits";
import { refreshSnapshotForInfoPackages } from "./refresh";
import { infoPackageSendCounts } from "./sendCounts";
import { infoPackageSettingsComplete, loadInfoPackageSettingsInTransaction } from "./settings";

// The business's library of info packages (migration 0167,
// docs/features/info-packages.md). A package is a draft until an owner or an
// admin switches it on; while it is on, the receptionists in its audience
// offer it, so every change to what they offer refreshes the business's
// snapshot. A package that was ever sent is archived, never deleted, so its
// sends keep their history. Callers authorize: reading is for anyone on the
// team, every change for owners and admins.

export type InfoPackageFile = { id: string; fileName: string; contentType: string; sizeBytes: number | null };
export type InfoPackageItemView = { id: string; position: number; displayName: string; kind: "file" | "link"; url: string | null; file: InfoPackageFile | null };

export type InfoPackageSummary = {
  id: string;
  name: string;
  offerWhen: string;
  status: InfoPackageStatus;
  audience: InfoPackageAudience;
  receptionistIds: string[];
  itemCount: number;
  /** Package emails sent this calendar month (UTC), tests aside. */
  sentThisMonth: number;
  /** Sent at least once, tests aside: such a package is archived, never deleted. */
  everSent: boolean;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
};

export type InfoPackageDetail = InfoPackageSummary & {
  emailSubject: string;
  emailBody: string;
  /** The subject and text in other languages (migration 0170). */
  emailTranslations: InfoPackageTranslations;
  linkDays: number;
  attachFiles: boolean;
  /** Whether a website chat may show its download link instead of emailing it (migration 0173). */
  chatLink: boolean;
  revision: number;
  items: InfoPackageItemView[];
  issues: InfoPackageIssue[];
};

export type InfoPackageListView = "current" | "archived";
export type InfoPackageAction = "activate" | "pause" | "archive" | "restore";

const notFound = () => failure("Package not found.", 404, "info_package_not_found");
const archivedError = () => failure("This package is archived. Restore it to change it.", 409, "info_package_archived");
const nameTaken = () => failure("Another package already has this name.", 409, "info_package_name_taken");
const own = (businessId: string, packageId: string) => and(eq(infoPackages.businessId, businessId), eq(infoPackages.id, packageId));

/** Holds the business's packages until the transaction ends, so two adds can't both take the last place, nor two saves the same name. */
async function lockInfoPackages(tx: DatabaseTransaction, businessId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`info_packages:${businessId}`}, 0))`);
}

/** A 409 error once the business keeps as many packages as its plan allows, archived ones aside. Call it holding lockInfoPackages. */
async function requireRoom(tx: DatabaseTransaction, businessId: string): Promise<void> {
  const { packages } = await loadInfoPackageLimits(tx, businessId);
  if (packages === 0) throw failure("Your plan doesn't include info packages.", 409, "info_package_plan_limit");
  const most = Math.min(packages ?? MAX_INFO_PACKAGES_PER_BUSINESS, MAX_INFO_PACKAGES_PER_BUSINESS);
  const [counted] = await tx.select({ total: sql<number>`count(*)::int` }).from(infoPackages).where(and(eq(infoPackages.businessId, businessId), ne(infoPackages.status, "archived")));
  if ((counted?.total ?? 0) >= most) throw failure(`Your plan keeps up to ${most} packages. Archive one to add another.`, 409, "info_package_plan_limit");
}

async function writeAudit(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string | null; eventType: string; packageId: string; payload: Record<string, unknown> }): Promise<void> {
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}), eventType: input.eventType, entityType: "info_package", entityId: input.packageId, payload: input.payload });
}

const summaryColumns = {
  id: infoPackages.id,
  name: infoPackages.name,
  offerWhen: infoPackages.offerWhen,
  status: infoPackages.status,
  audience: infoPackages.audience,
  createdAt: infoPackages.createdAt,
  updatedAt: infoPackages.updatedAt,
  archivedAt: infoPackages.archivedAt,
};

async function receptionistIdsByPackage(tx: DatabaseTransaction, businessId: string, packageIds: string[]): Promise<Map<string, string[]>> {
  const byPackage = new Map<string, string[]>();
  if (!packageIds.length) return byPackage;
  const rows = await tx.select({ packageId: infoPackageReceptionists.packageId, receptionistId: infoPackageReceptionists.receptionistId }).from(infoPackageReceptionists)
    .where(and(eq(infoPackageReceptionists.businessId, businessId), inArray(infoPackageReceptionists.packageId, packageIds)))
    .orderBy(asc(infoPackageReceptionists.createdAt), asc(infoPackageReceptionists.receptionistId));
  for (const row of rows) byPackage.set(row.packageId, [...(byPackage.get(row.packageId) ?? []), row.receptionistId]);
  return byPackage;
}

async function itemCounts(tx: DatabaseTransaction, businessId: string, packageIds: string[]): Promise<Map<string, number>> {
  if (!packageIds.length) return new Map();
  const rows = await tx.select({ packageId: infoPackageItems.packageId, total: sql<number>`count(*)::int` }).from(infoPackageItems)
    .where(and(eq(infoPackageItems.businessId, businessId), inArray(infoPackageItems.packageId, packageIds))).groupBy(infoPackageItems.packageId);
  return new Map(rows.map((row) => [row.packageId, row.total]));
}

/** The business's packages in use, newest first, or its archived ones. */
export async function listInfoPackagesInTransaction(tx: DatabaseTransaction, input: { businessId: string; view?: InfoPackageListView }): Promise<InfoPackageSummary[]> {
  const archived = input.view === "archived";
  const rows = await tx.select(summaryColumns).from(infoPackages)
    .where(and(eq(infoPackages.businessId, input.businessId), archived ? eq(infoPackages.status, "archived") : ne(infoPackages.status, "archived")))
    .orderBy(desc(infoPackages.createdAt), asc(infoPackages.id));
  const ids = rows.map((row) => row.id);
  const [receptionists, items, sends] = [await receptionistIdsByPackage(tx, input.businessId, ids), await itemCounts(tx, input.businessId, ids), await infoPackageSendCounts(tx, input.businessId, ids)];
  return rows.map((row) => ({ ...row, receptionistIds: receptionists.get(row.id) ?? [], itemCount: items.get(row.id) ?? 0, sentThisMonth: sends.get(row.id)?.thisMonth ?? 0, everSent: (sends.get(row.id)?.ever ?? 0) > 0 }));
}

async function loadItems(tx: DatabaseTransaction, businessId: string, packageId: string): Promise<InfoPackageItemView[]> {
  const rows = await tx.select({
    id: infoPackageItems.id,
    position: infoPackageItems.position,
    displayName: infoPackageItems.displayName,
    url: infoPackageItems.url,
    fileId: storageObjects.id,
    fileName: storageObjects.fileName,
    contentType: storageObjects.contentType,
    sizeBytes: storageObjects.contentLength,
  }).from(infoPackageItems)
    .leftJoin(storageObjects, and(eq(storageObjects.id, infoPackageItems.storageObjectId), eq(storageObjects.businessId, infoPackageItems.businessId)))
    .where(and(eq(infoPackageItems.businessId, businessId), eq(infoPackageItems.packageId, packageId)))
    .orderBy(asc(infoPackageItems.position), asc(infoPackageItems.createdAt));
  return rows.map((row) => ({
    id: row.id,
    position: row.position,
    displayName: row.displayName,
    kind: row.url ? "link" : "file",
    url: row.url,
    file: row.fileId ? { id: row.fileId, fileName: row.fileName ?? "", contentType: row.contentType ?? "application/octet-stream", sizeBytes: row.sizeBytes } : null,
  }));
}

/** What still keeps a package from being switched on. */
function packageIssues(input: { emailSubject: string; audience: InfoPackageAudience; receptionistIds: string[]; items: InfoPackageItemView[]; settingsComplete: boolean }): InfoPackageIssue[] {
  const issues: InfoPackageIssue[] = [];
  if (!input.emailSubject.trim()) issues.push("no_subject");
  if (!input.items.length) issues.push("no_items");
  if (input.audience === "selected" && !input.receptionistIds.length) issues.push("no_receptionists");
  if (!input.settingsComplete) issues.push("settings_incomplete");
  return issues;
}

/** A package with its files, links and receptionists; null when the business has none by that id. */
export async function getInfoPackageInTransaction(tx: DatabaseTransaction, input: { businessId: string; packageId: string }): Promise<InfoPackageDetail | null> {
  // An address's id that isn't a UUID names no package, rather than failing the query.
  if (!isUuid(input.packageId)) return null;
  const [row] = await tx.select({ ...summaryColumns, emailSubject: infoPackages.emailSubject, emailBody: infoPackages.emailBody, emailTranslations: infoPackages.emailTranslations, linkDays: infoPackages.linkDays, attachFiles: infoPackages.attachFiles, chatLink: infoPackages.chatLink, revision: infoPackages.revision })
    .from(infoPackages).where(own(input.businessId, input.packageId)).limit(1);
  if (!row) return null;
  const items = await loadItems(tx, input.businessId, row.id);
  const receptionistIds = (await receptionistIdsByPackage(tx, input.businessId, [row.id])).get(row.id) ?? [];
  const sends = (await infoPackageSendCounts(tx, input.businessId, [row.id])).get(row.id);
  const settingsComplete = infoPackageSettingsComplete(await loadInfoPackageSettingsInTransaction(tx, { businessId: input.businessId }));
  return {
    ...row,
    receptionistIds,
    itemCount: items.length,
    sentThisMonth: sends?.thisMonth ?? 0,
    everSent: (sends?.ever ?? 0) > 0,
    items,
    issues: packageIssues({ emailSubject: row.emailSubject, audience: row.audience, receptionistIds, items, settingsComplete }),
  };
}

async function requirePackage(tx: DatabaseTransaction, input: { businessId: string; packageId: string }): Promise<InfoPackageDetail> {
  const found = await getInfoPackageInTransaction(tx, input);
  if (!found) throw notFound();
  return found;
}

/** Adds a package as a draft that no receptionist offers. A 409 error once the business keeps all its plan allows, or the name is taken. */
export async function createInfoPackageInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string; package: InfoPackageCreateInput }): Promise<InfoPackageDetail> {
  await lockInfoPackages(tx, input.businessId);
  await requireRoom(tx, input.businessId);
  await requireNameFree(tx, input.businessId, input.package.name);
  const [created] = await tx.insert(infoPackages).values({ businessId: input.businessId, name: input.package.name, offerWhen: input.package.offerWhen ?? "", createdByUserId: input.actorUserId }).returning({ id: infoPackages.id });
  if (!created) throw new Error("The package could not be added.");
  await writeAudit(tx, { businessId: input.businessId, actorUserId: input.actorUserId, eventType: "info_package.created", packageId: created.id, payload: { name: input.package.name } });
  return await requirePackage(tx, { businessId: input.businessId, packageId: created.id });
}

async function requireNameFree(tx: DatabaseTransaction, businessId: string, name: string, exceptId?: string): Promise<void> {
  const [taken] = await tx.select({ id: infoPackages.id }).from(infoPackages)
    .where(and(eq(infoPackages.businessId, businessId), ne(infoPackages.status, "archived"), sql`lower(${infoPackages.name}) = lower(${name})`, exceptId ? ne(infoPackages.id, exceptId) : undefined)).limit(1);
  if (taken) throw nameTaken();
}

async function requireOwnReceptionists(tx: DatabaseTransaction, businessId: string, receptionistIds: string[]): Promise<void> {
  if (!receptionistIds.length) return;
  const found = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), inArray(receptionistProfiles.id, receptionistIds)));
  if (found.length !== receptionistIds.length) throw failure("A receptionist was not found.", 400, "invalid_receptionists");
}

/**
 * Makes the package's files and links the ones given, in that order: an item
 * named by id keeps its file or link and takes the new name and place; one
 * without is added; one left out is removed, and its file is deleted from
 * storage by the next sweep. A file is a finished 'package' upload of the
 * business, in no other item.
 */
async function replaceItems(tx: DatabaseTransaction, businessId: string, packageId: string, items: InfoPackageItemInput[]): Promise<void> {
  const existing = await tx.select({ id: infoPackageItems.id, storageObjectId: infoPackageItems.storageObjectId }).from(infoPackageItems)
    .where(and(eq(infoPackageItems.businessId, businessId), eq(infoPackageItems.packageId, packageId)));
  const existingIds = new Set(existing.map((item) => item.id));
  const keptIds = new Set(items.flatMap((item) => (item.id ? [item.id] : [])));
  if ([...keptIds].some((id) => !existingIds.has(id))) throw failure("An item was not found in this package.", 400, "invalid_items");
  const newFiles = items.flatMap((item) => (!item.id && item.storageObjectId ? [item.storageObjectId] : []));
  if (new Set(newFiles).size !== newFiles.length) throw failure("A file can be added to a package once.", 400, "invalid_items");
  if (newFiles.length) {
    const used = await tx.select({ id: infoPackageItems.id }).from(infoPackageItems).where(and(eq(infoPackageItems.businessId, businessId), inArray(infoPackageItems.storageObjectId, newFiles))).limit(1);
    if (used.length) throw failure("That file is already in a package. Upload it again to use it here too.", 400, "invalid_items");
    // Keeping a file clears the day an unsaved upload has, or the past date a removed one got, so the storage sweep leaves it.
    // A file the sweep already took isn't ready any more, and the save is refused.
    const kept = await tx.update(storageObjects).set({ retentionUntil: null, updatedAt: new Date() })
      .where(and(eq(storageObjects.businessId, businessId), inArray(storageObjects.id, newFiles), eq(storageObjects.purpose, "package"), eq(storageObjects.status, "ready")))
      .returning({ id: storageObjects.id });
    if (kept.length !== newFiles.length) throw failure("A file isn't uploaded yet, or isn't a package file.", 400, "invalid_items");
  }
  const removed = existing.filter((item) => !keptIds.has(item.id));
  if (removed.length) {
    await tx.delete(infoPackageItems).where(and(eq(infoPackageItems.businessId, businessId), inArray(infoPackageItems.id, removed.map((item) => item.id))));
    const files = removed.flatMap((item) => (item.storageObjectId ? [item.storageObjectId] : []));
    // The storage sweep deletes a file whose retention has passed (deleteExpiredObjectsForBusiness).
    if (files.length) await tx.update(storageObjects).set({ retentionUntil: new Date(), updatedAt: new Date() }).where(and(eq(storageObjects.businessId, businessId), inArray(storageObjects.id, files)));
  }
  for (const [position, item] of items.entries()) {
    if (item.id) await tx.update(infoPackageItems).set({ position, displayName: item.displayName }).where(and(eq(infoPackageItems.businessId, businessId), eq(infoPackageItems.id, item.id)));
    else await tx.insert(infoPackageItems).values({ businessId, packageId, position, displayName: item.displayName, storageObjectId: item.storageObjectId ?? null, url: item.url ?? null });
  }
}

async function replaceReceptionists(tx: DatabaseTransaction, businessId: string, packageId: string, receptionistIds: string[]): Promise<void> {
  await requireOwnReceptionists(tx, businessId, receptionistIds);
  await tx.delete(infoPackageReceptionists).where(and(eq(infoPackageReceptionists.businessId, businessId), eq(infoPackageReceptionists.packageId, packageId)));
  if (receptionistIds.length) await tx.insert(infoPackageReceptionists).values(receptionistIds.map((receptionistId) => ({ businessId, packageId, receptionistId })));
}

/**
 * Saves the editor's changes. `revision` is the one the editor read: a 409
 * error when someone saved since. A package that is on stays complete, or
 * the save is refused with what it would lack.
 */
export async function updateInfoPackageInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string; packageId: string; patch: InfoPackagePatch }): Promise<InfoPackageDetail> {
  await lockInfoPackages(tx, input.businessId);
  const current = await requirePackage(tx, input);
  if (current.status === "archived") throw archivedError();
  const { patch } = input;
  if (patch.revision !== current.revision) throw failure("Someone else changed this package. Reload it to see their changes.", 409, "info_package_conflict");
  if (patch.name !== undefined && patch.name.toLowerCase() !== current.name.toLowerCase()) await requireNameFree(tx, input.businessId, patch.name, current.id);
  // Said here, before the table's own check (info_packages_active_has_subject) refuses the save with no words.
  if (current.status === "active" && patch.emailSubject !== undefined && !patch.emailSubject.trim()) throw failure(`A package that is on needs ${issueWords(["no_subject"])}. Pause it first to save it without.`, 409, "info_package_incomplete");
  const fields = { name: patch.name, offerWhen: patch.offerWhen, audience: patch.audience, emailSubject: patch.emailSubject, emailBody: patch.emailBody, emailTranslations: patch.emailTranslations, linkDays: patch.linkDays, attachFiles: patch.attachFiles, chatLink: patch.chatLink };
  const changed = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  try {
    await tx.update(infoPackages).set({ ...changed, revision: current.revision + 1, updatedAt: new Date() }).where(own(input.businessId, current.id));
  } catch (error) {
    if (isUniqueViolation(error, "info_packages_business_name_unique")) throw nameTaken();
    throw error;
  }
  if (patch.items) await replaceItems(tx, input.businessId, current.id, patch.items);
  if (patch.receptionistIds) await replaceReceptionists(tx, input.businessId, current.id, patch.receptionistIds);
  const saved = await requirePackage(tx, input);
  if (saved.status === "active" && saved.issues.length) throw failure(`A package that is on needs ${issueWords(saved.issues)}. Pause it first to save it without.`, 409, "info_package_incomplete");
  const names = [...Object.keys(changed), ...(patch.items ? ["items"] : []), ...(patch.receptionistIds ? ["receptionistIds"] : [])];
  await writeAudit(tx, { businessId: input.businessId, actorUserId: input.actorUserId, eventType: "info_package.updated", packageId: current.id, payload: { fields: names, revision: saved.revision } });
  if (saved.status === "active") await refreshSnapshotForInfoPackages(tx, input.businessId, current.id, saved.revision);
  return saved;
}

function issueWords(issues: InfoPackageIssue[]): string {
  const words: Record<InfoPackageIssue, string> = { no_subject: "an email subject", no_items: "at least one file or link", no_receptionists: "at least one receptionist", settings_incomplete: "the sending settings filled in" };
  return issues.map((issue) => words[issue]).join(", ");
}

const nextStatus: Record<InfoPackageAction, { from: InfoPackageStatus[]; to: InfoPackageStatus }> = {
  activate: { from: ["draft", "paused"], to: "active" },
  pause: { from: ["active"], to: "paused" },
  archive: { from: ["draft", "active", "paused"], to: "archived" },
  restore: { from: ["archived"], to: "draft" },
};

/**
 * Switches a package on, pauses it, archives it or restores it as a draft.
 * Switching on asks for a complete package and filled sending settings;
 * restoring asks for room on the plan and a name no package in use has.
 */
export async function setInfoPackageStatusInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string; packageId: string; action: InfoPackageAction }): Promise<InfoPackageDetail> {
  await lockInfoPackages(tx, input.businessId);
  const current = await requirePackage(tx, input);
  const step = nextStatus[input.action];
  if (!step.from.includes(current.status)) throw failure(`A package that is ${current.status} can't be changed that way.`, 409, "info_package_status");
  if (input.action === "activate" && current.issues.length) throw failure(`To switch it on, the package needs ${issueWords(current.issues)}.`, 409, "info_package_incomplete");
  if (input.action === "restore") {
    await requireRoom(tx, input.businessId);
    await requireNameFree(tx, input.businessId, current.name, current.id);
  }
  await tx.update(infoPackages).set({ status: step.to, archivedAt: step.to === "archived" ? new Date() : null, revision: current.revision + 1, updatedAt: new Date() }).where(own(input.businessId, current.id));
  await writeAudit(tx, { businessId: input.businessId, actorUserId: input.actorUserId, eventType: `info_package.${input.action === "activate" ? "activated" : input.action === "pause" ? "paused" : input.action === "archive" ? "archived" : "restored"}`, packageId: current.id, payload: { from: current.status, to: step.to } });
  if (current.status === "active" || step.to === "active") await refreshSnapshotForInfoPackages(tx, input.businessId, current.id, current.revision + 1);
  return await requirePackage(tx, input);
}

/** Deletes a package that was never sent, with its items; its files are deleted from storage by the next sweep. A 409 error for one that was sent: archive it. */
export async function deleteInfoPackageInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string; packageId: string }): Promise<void> {
  await lockInfoPackages(tx, input.businessId);
  const current = await requirePackage(tx, input);
  if (current.everSent) throw failure("This package was sent, so it is kept for its history. Archive it instead.", 409, "info_package_sent");
  const files = current.items.flatMap((item) => (item.file ? [item.file.id] : []));
  await tx.delete(infoPackages).where(own(input.businessId, current.id));
  if (files.length) await tx.update(storageObjects).set({ retentionUntil: new Date(), updatedAt: new Date() }).where(and(eq(storageObjects.businessId, input.businessId), inArray(storageObjects.id, files)));
  await writeAudit(tx, { businessId: input.businessId, actorUserId: input.actorUserId, eventType: "info_package.deleted", packageId: current.id, payload: { name: current.name } });
  if (current.status === "active") await refreshSnapshotForInfoPackages(tx, input.businessId, current.id, `deleted:${current.revision}`);
}
