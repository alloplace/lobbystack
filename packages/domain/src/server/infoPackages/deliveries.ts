import { and, asc, desc, eq, gte, isNull, lt, ne, or, sql } from "drizzle-orm";

import { auditLogs, businesses, emailSuppressions, infoPackageDeliveries, infoPackageItems, infoPackageSettings, storageObjects, type DatabaseTransaction } from "@lobbystack/db";
import { isUuid, type InfoPackageDeliveryChannel, type InfoPackageDeliveryRequest, type InfoPackageDeliveryStatus, type InfoPackageLinkState } from "@lobbystack/shared";

import { failure } from "../requestHelpers";
import { requestInfoPackageSendInTransaction, type InfoPackageSendOutcome } from "./sending";
import type { InfoPackageLinkToken, InfoPackageUnsubscribeToken } from "./tokens";

// The Sent log, the team's actions on a package email, and what its links
// open (docs/features/info-packages.md#the-sent-log). The dashboard reads and
// acts as a member of the business; the download and unsubscribe pages, which
// strangers open, run as the worker in the business their token names, after
// its MAC was checked (tokens.ts). An email whose call, chat or contact was
// deleted (erased_at, migration 0171) only counts toward the limits: nothing
// here shows it, acts on it or opens its link. A download link a website chat
// showed (status shared, chatLinks.ts) lists beside the emails, with no
// address; its link turns off as an email's does, and it has no email to send
// again.

export type InfoPackageDeliveryView = {
  id: string;
  createdAt: Date;
  sentAt: Date | null;
  packageId: string;
  packageName: string;
  /** Null for a request that wasn't sent and has no address yet, and for a link shared in a chat; a request's address was heard on the call, never confirmed. */
  recipientEmail: string | null;
  firstName: string | null;
  channel: InfoPackageDeliveryChannel;
  request: InfoPackageDeliveryRequest;
  status: InfoPackageDeliveryStatus;
  statusReason: string | null;
  callId: string | null;
  conversationId: string | null;
  contactId: string | null;
  receptionistId: string | null;
  /** The language of the email's own words, one of the interface's four. */
  locale: string;
  downloads: number;
  linkState: InfoPackageLinkState;
  linkExpiresAt: Date;
};

export type InfoPackageDeliveryPage = { deliveries: InfoPackageDeliveryView[]; nextCursor: string | null };

const columns = {
  id: infoPackageDeliveries.id,
  createdAt: infoPackageDeliveries.createdAt,
  sentAt: infoPackageDeliveries.sentAt,
  packageId: infoPackageDeliveries.packageId,
  packageName: infoPackageDeliveries.packageName,
  recipientEmail: infoPackageDeliveries.recipientEmail,
  firstName: infoPackageDeliveries.firstName,
  channel: infoPackageDeliveries.channel,
  request: infoPackageDeliveries.request,
  status: infoPackageDeliveries.status,
  statusReason: infoPackageDeliveries.statusReason,
  callId: infoPackageDeliveries.callId,
  conversationId: infoPackageDeliveries.conversationId,
  contactId: infoPackageDeliveries.contactId,
  receptionistId: infoPackageDeliveries.receptionistId,
  locale: infoPackageDeliveries.locale,
  downloads: infoPackageDeliveries.downloads,
  linkDisabledAt: infoPackageDeliveries.linkDisabledAt,
  linkExpiresAt: infoPackageDeliveries.linkExpiresAt,
};

function linkState(row: { linkDisabledAt: Date | null; linkExpiresAt: Date }, now: Date): InfoPackageLinkState {
  if (row.linkDisabledAt) return "off";
  return row.linkExpiresAt.getTime() <= now.getTime() ? "expired" : "on";
}

async function selectRows(tx: DatabaseTransaction, where: ReturnType<typeof and>, limit: number) {
  return await tx.select(columns).from(infoPackageDeliveries).where(where).orderBy(desc(infoPackageDeliveries.createdAt), desc(infoPackageDeliveries.id)).limit(limit);
}

type DeliveryRow = Awaited<ReturnType<typeof selectRows>>[number];

function view(row: DeliveryRow, now: Date): InfoPackageDeliveryView {
  const { linkDisabledAt, ...rest } = row;
  return { ...rest, linkState: linkState({ linkDisabledAt, linkExpiresAt: row.linkExpiresAt }, now) };
}

function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString("base64url");
}

/** The page a cursor starts after; a 400 invalid_cursor for one this list didn't give. */
function decodeCursor(cursor: string | undefined): { createdAt: Date; id: string } | null {
  if (!cursor) return null;
  const [at, id] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  const createdAt = new Date(at ?? "");
  if (id && isUuid(id) && Number.isFinite(createdAt.getTime())) return { createdAt, id };
  throw failure("That cursor isn't one this list gave.", 400, "invalid_cursor");
}

/**
 * The business's package emails and chat links, newest first, 50 at a time;
 * `cursor` is the page before's nextCursor. `status` keeps one status, such
 * as the requests waiting for the team; `emailsOnly` leaves the links shared
 * in chats out, as the v1 API does.
 */
export async function listInfoPackageDeliveriesInTransaction(tx: DatabaseTransaction, input: { businessId: string; cursor?: string | undefined; limit?: number | undefined; packageId?: string | undefined; callId?: string | undefined; contactId?: string | undefined; status?: InfoPackageDeliveryStatus | undefined; emailsOnly?: boolean | undefined }, now: Date = new Date()): Promise<InfoPackageDeliveryPage> {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
  const after = decodeCursor(input.cursor);
  const where = and(
    eq(infoPackageDeliveries.businessId, input.businessId),
    isNull(infoPackageDeliveries.erasedAt),
    input.packageId ? eq(infoPackageDeliveries.packageId, input.packageId) : undefined,
    input.callId ? eq(infoPackageDeliveries.callId, input.callId) : undefined,
    input.contactId ? eq(infoPackageDeliveries.contactId, input.contactId) : undefined,
    input.status ? eq(infoPackageDeliveries.status, input.status) : undefined,
    input.emailsOnly ? ne(infoPackageDeliveries.status, "shared") : undefined,
    after ? or(lt(infoPackageDeliveries.createdAt, after.createdAt), and(eq(infoPackageDeliveries.createdAt, after.createdAt), lt(infoPackageDeliveries.id, after.id))) : undefined,
  );
  const rows = await selectRows(tx, where, limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { deliveries: page.map((row) => view(row, now)), nextCursor: rows.length > limit && last ? encodeCursor(last) : null };
}

/** One package email or chat link as the Sent log shows it, or null for one the business doesn't have; `emailsOnly` takes no link shared in a chat. */
export async function getInfoPackageDeliveryInTransaction(tx: DatabaseTransaction, input: { businessId: string; deliveryId: string; emailsOnly?: boolean | undefined }, now: Date = new Date()): Promise<InfoPackageDeliveryView | null> {
  const [row] = await selectRows(tx, and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, input.deliveryId), isNull(infoPackageDeliveries.erasedAt), input.emailsOnly ? ne(infoPackageDeliveries.status, "shared") : undefined), 1);
  return row ? view(row, now) : null;
}

async function requireDelivery(tx: DatabaseTransaction, businessId: string, deliveryId: string) {
  const [row] = await tx.select().from(infoPackageDeliveries).where(and(eq(infoPackageDeliveries.businessId, businessId), eq(infoPackageDeliveries.id, deliveryId), isNull(infoPackageDeliveries.erasedAt))).limit(1);
  if (!row) throw failure("That package email was not found.", 404, "info_package_delivery_not_found");
  return row;
}

/** A request that wasn't sent has no email or link yet: the team sends it with its own Send. */
const notSentYet = () => failure("This request wasn't sent yet. Send it from its own Send button.", 409, "info_package_request_not_sent");
/** A link shared in a chat went to no address, so there is nobody to email it to again. */
const linkOnly = () => failure("This link was shown in a website chat, with no email address, so it can't be sent again. Send the package from the contact's page with the address the person gives you.", 409, "info_package_chat_link");

/** Sends a package email's package to the same person again, as the team: the same checks as any send, but the same day is allowed. */
export async function resendInfoPackageDeliveryInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string; deliveryId: string }): Promise<InfoPackageSendOutcome> {
  const original = await requireDelivery(tx, input.businessId, input.deliveryId);
  if (original.request === "test") throw failure("A test can't be sent again from here. Send a new test from the package.", 409, "info_package_delivery_test");
  if (original.status === "shared") throw linkOnly();
  if (original.status === "requested" || !original.recipientEmail) throw notSentYet();
  return await requestInfoPackageSendInTransaction(tx, {
    businessId: input.businessId,
    packageId: original.packageId,
    email: original.recipientEmail,
    firstName: original.firstName,
    channel: "dashboard",
    request: "team",
    evidence: original.requestEvidence,
    callId: original.callId,
    conversationId: original.conversationId,
    receptionistId: original.receptionistId,
    contactId: original.contactId,
    requestedByUserId: input.actorUserId,
    locale: original.locale,
  });
}

/** Turns a package email's link, or a link shared in a chat, off for good: every link made for it stops opening the files. */
export async function turnOffInfoPackageLinkInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string; deliveryId: string }, now: Date = new Date()): Promise<InfoPackageDeliveryView> {
  const current = await requireDelivery(tx, input.businessId, input.deliveryId);
  if (current.status === "requested") throw notSentYet();
  if (!current.linkDisabledAt) {
    await tx.update(infoPackageDeliveries).set({ linkDisabledAt: now, linkVersion: current.linkVersion + 1, updatedAt: now }).where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, current.id)));
    await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.actorUserId, eventType: "info_package.link_turned_off", entityType: "info_package_delivery", entityId: current.id, payload: { packageId: current.packageId } });
  }
  const [row] = await selectRows(tx, and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, current.id)), 1);
  if (!row) throw failure("That package email was not found.", 404, "info_package_delivery_not_found");
  return view(row, now);
}

export type InfoPackageLinkItem = { id: string; name: string; kind: "file" | "link"; contentType: string | null; sizeBytes: number | null };

/** Where the link was given: in an email, in a website chat or in a text, where the page's words point instead of to an email. */
export type InfoPackageLinkSource = "email" | "chat" | "text";

export type InfoPackageLinkPage =
  | { state: "open"; packageName: string; senderName: string; locale: string; expiresAt: Date; timeZone: string; items: InfoPackageLinkItem[]; via: InfoPackageLinkSource }
  | { state: "off" | "expired"; senderName: string; locale: string; via: InfoPackageLinkSource }
  | { state: "missing" };

/** The business's sender name, its name until the settings are saved, and its time zone for dates. */
async function senderOf(tx: DatabaseTransaction, businessId: string): Promise<{ name: string; timeZone: string }> {
  const [row] = await tx.select({ sender: infoPackageSettings.senderName, business: businesses.name, timeZone: businesses.timezone }).from(businesses)
    .leftJoin(infoPackageSettings, eq(infoPackageSettings.businessId, businesses.id)).where(eq(businesses.id, businessId)).limit(1);
  return { name: row?.sender?.trim() || row?.business || "", timeZone: row?.timeZone || "UTC" };
}

async function senderName(tx: DatabaseTransaction, businessId: string): Promise<string> {
  return (await senderOf(tx, businessId)).name;
}

/** A link's delivery when its version is the current one, else null: a link made before the team turned it off opens nothing. */
async function linkDelivery(tx: DatabaseTransaction, token: InfoPackageLinkToken) {
  const [row] = await tx.select({ id: infoPackageDeliveries.id, packageId: infoPackageDeliveries.packageId, packageName: infoPackageDeliveries.packageName, linkVersion: infoPackageDeliveries.linkVersion, linkDisabledAt: infoPackageDeliveries.linkDisabledAt, linkExpiresAt: infoPackageDeliveries.linkExpiresAt, locale: infoPackageDeliveries.locale, status: infoPackageDeliveries.status, channel: infoPackageDeliveries.channel })
    .from(infoPackageDeliveries).where(and(eq(infoPackageDeliveries.businessId, token.businessId), eq(infoPackageDeliveries.id, token.deliveryId), isNull(infoPackageDeliveries.erasedAt))).limit(1);
  return row && row.status !== "suppressed" ? row : null;
}

/** What a package email's download page shows: the package's files and links while the link works, else why it doesn't. */
export async function openInfoPackageLinkInTransaction(tx: DatabaseTransaction, token: InfoPackageLinkToken, now: Date = new Date()): Promise<InfoPackageLinkPage> {
  const delivery = await linkDelivery(tx, token);
  if (!delivery) return { state: "missing" };
  const sender = await senderOf(tx, token.businessId);
  // A website call's link showed in its chat window, so its page points to the chat too.
  const via: InfoPackageLinkSource = delivery.status !== "shared" ? "email" : delivery.channel === "text" ? "text" : "chat";
  if (delivery.linkDisabledAt || delivery.linkVersion !== token.linkVersion) return { state: "off", senderName: sender.name, locale: delivery.locale, via };
  if (delivery.linkExpiresAt.getTime() <= now.getTime()) return { state: "expired", senderName: sender.name, locale: delivery.locale, via };
  const rows = await tx.select({ id: infoPackageItems.id, name: infoPackageItems.displayName, url: infoPackageItems.url, objectId: storageObjects.id, contentType: storageObjects.contentType, sizeBytes: storageObjects.contentLength })
    .from(infoPackageItems)
    .leftJoin(storageObjects, and(eq(storageObjects.id, infoPackageItems.storageObjectId), eq(storageObjects.businessId, infoPackageItems.businessId), eq(storageObjects.status, "ready"), or(isNull(storageObjects.retentionUntil), gte(storageObjects.retentionUntil, now))))
    .where(and(eq(infoPackageItems.businessId, token.businessId), eq(infoPackageItems.packageId, delivery.packageId)))
    .orderBy(asc(infoPackageItems.position), asc(infoPackageItems.createdAt));
  const items = rows.flatMap((row): InfoPackageLinkItem[] => row.url ? [{ id: row.id, name: row.name, kind: "link", contentType: null, sizeBytes: null }]
    : row.objectId ? [{ id: row.id, name: row.name, kind: "file", contentType: row.contentType, sizeBytes: row.sizeBytes }] : []);
  return { state: "open", packageName: delivery.packageName, senderName: sender.name, locale: delivery.locale, expiresAt: delivery.linkExpiresAt, timeZone: sender.timeZone, items, via };
}

export type InfoPackageDownloadTarget = { kind: "file"; objectKey: string } | { kind: "link"; url: string };

/** Says where to send the browser for one item, the file's storage key or the link's address, and counts the download unless `count` is false. Null when the link doesn't open it. */
export async function recordInfoPackageDownloadInTransaction(tx: DatabaseTransaction, input: InfoPackageLinkToken & { itemId: string; count?: boolean }, now: Date = new Date()): Promise<InfoPackageDownloadTarget | null> {
  const delivery = await linkDelivery(tx, input);
  if (!delivery || delivery.linkDisabledAt || delivery.linkVersion !== input.linkVersion || delivery.linkExpiresAt.getTime() <= now.getTime()) return null;
  const [item] = await tx.select({ url: infoPackageItems.url, objectKey: storageObjects.objectKey })
    .from(infoPackageItems)
    .leftJoin(storageObjects, and(eq(storageObjects.id, infoPackageItems.storageObjectId), eq(storageObjects.businessId, infoPackageItems.businessId), eq(storageObjects.status, "ready"), or(isNull(storageObjects.retentionUntil), gte(storageObjects.retentionUntil, now))))
    .where(and(eq(infoPackageItems.businessId, input.businessId), eq(infoPackageItems.packageId, delivery.packageId), eq(infoPackageItems.id, input.itemId))).limit(1);
  const target: InfoPackageDownloadTarget | null = item?.url ? { kind: "link", url: item.url } : item?.objectKey ? { kind: "file", objectKey: item.objectKey } : null;
  if (target && input.count !== false) await tx.update(infoPackageDeliveries).set({ downloads: sql`${infoPackageDeliveries.downloads} + 1`, lastDownloadedAt: now }).where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, delivery.id)));
  return target;
}

/** What an unsubscribe page shows: whose emails it stops, and whether the address already stopped them. */
export async function loadInfoPackageUnsubscribeInTransaction(tx: DatabaseTransaction, token: InfoPackageUnsubscribeToken): Promise<{ senderName: string; unsubscribed: boolean } | null> {
  const sender = await senderName(tx, token.businessId);
  if (!sender) return null;
  const [row] = await tx.select({ hash: emailSuppressions.addressHash }).from(emailSuppressions).where(and(eq(emailSuppressions.businessId, token.businessId), eq(emailSuppressions.addressHash, token.addressHash))).limit(1);
  return { senderName: sender, unsubscribed: Boolean(row) };
}

/** Stops the business's package emails to the address, for good. Doing it twice changes nothing. */
export async function unsubscribeInfoPackageAddressInTransaction(tx: DatabaseTransaction, token: InfoPackageUnsubscribeToken): Promise<{ senderName: string } | null> {
  const sender = await senderName(tx, token.businessId);
  if (!sender) return null;
  await tx.insert(emailSuppressions).values({ businessId: token.businessId, addressHash: token.addressHash, reason: "unsubscribed" }).onConflictDoNothing();
  return { senderName: sender };
}

/** How long a package email may wait to go before the privacy sweep stops it. The send job's own tries end after about 3 hours. */
export const INFO_PACKAGE_SEND_DEADLINE_MS = 24 * 60 * 60 * 1000;

/**
 * Marks failed, as `not_sent_in_time`, the business's package emails still
 * queued a day after they were asked for. Their job is gone, as when the
 * database was down for its last try, so nothing would send them, and a
 * queued email counts toward the limits. The hourly privacy sweep calls it.
 */
export async function stopStaleInfoPackageDeliveriesInTransaction(tx: DatabaseTransaction, input: { businessId: string; now: Date }): Promise<number> {
  const stopped = await tx.update(infoPackageDeliveries)
    .set({ status: "failed", statusReason: "not_sent_in_time", updatedAt: input.now })
    .where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.status, "queued"), lt(infoPackageDeliveries.createdAt, new Date(input.now.getTime() - INFO_PACKAGE_SEND_DEADLINE_MS))))
    .returning({ id: infoPackageDeliveries.id });
  return stopped.length;
}

/**
 * Deletes the business's package emails past their keeping date, 30 days on
 * Free and 365 on paid plans as `retention_until` recorded when each was
 * asked for. The hourly privacy sweep calls it. The suppression lists keep
 * only keyed hashes, and stay.
 */
export async function deleteExpiredInfoPackageDeliveriesInTransaction(tx: DatabaseTransaction, input: { businessId: string; now: Date }): Promise<number> {
  const deleted = await tx.delete(infoPackageDeliveries)
    .where(and(eq(infoPackageDeliveries.businessId, input.businessId), lt(infoPackageDeliveries.retentionUntil, input.now)))
    .returning({ id: infoPackageDeliveries.id });
  return deleted.length;
}
