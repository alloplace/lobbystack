import { withBusinessTransaction } from "@lobbystack/db";
import { isUuid } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import {
  loadInfoPackageUnsubscribeInTransaction,
  openInfoPackageLinkInTransaction,
  recordInfoPackageDownloadInTransaction,
  unsubscribeInfoPackageAddressInTransaction,
  type InfoPackageDownloadTarget,
  type InfoPackageLinkPage,
} from "./deliveries";
import { readInfoPackageLinkToken, readInfoPackageUnsubscribeToken } from "./tokens";

// What the download and unsubscribe pages that strangers open read and write
// (docs/features/info-packages.md#links-and-unsubscribing). Each checks its
// token's MAC first, then works as the worker in the one business the token
// names, so a page reaches nothing else. They answer whatever PACKAGES_ENABLED
// says: an email already sent keeps its links working.

/** What a package email's download page shows, from the token in its address. */
export async function openInfoPackageLink(context: DomainContext, token: string, now: Date = new Date()): Promise<InfoPackageLinkPage> {
  const link = readInfoPackageLinkToken(token);
  if (!link) return { state: "missing" };
  return await withBusinessTransaction(context.db, { businessId: link.businessId, actorType: "worker" }, (tx) => openInfoPackageLinkInTransaction(tx, link, now));
}

/** Where one item of a download page sends the browser, counting the download unless `count` is false. Null when the link doesn't open it. */
export async function followInfoPackageDownload(context: DomainContext, input: { token: string; itemId: string; count: boolean }, now: Date = new Date()): Promise<InfoPackageDownloadTarget | null> {
  const link = readInfoPackageLinkToken(input.token);
  // A malformed id would make PostgreSQL throw on the uuid comparison.
  if (!link || !isUuid(input.itemId)) return null;
  return await withBusinessTransaction(context.db, { businessId: link.businessId, actorType: "worker" }, (tx) => recordInfoPackageDownloadInTransaction(tx, { ...link, itemId: input.itemId, count: input.count }, now));
}

/** What an unsubscribe page shows: whose emails it stops and whether the address already stopped them. Null for a link that opens nothing. */
export async function loadInfoPackageUnsubscribe(context: DomainContext, token: string): Promise<{ senderName: string; unsubscribed: boolean } | null> {
  const address = readInfoPackageUnsubscribeToken(token);
  if (!address) return null;
  return await withBusinessTransaction(context.db, { businessId: address.businessId, actorType: "worker" }, (tx) => loadInfoPackageUnsubscribeInTransaction(tx, address));
}

/** Stops the business's package emails to the address in the token, for good. Null for a link that opens nothing. */
export async function unsubscribeInfoPackageAddress(context: DomainContext, token: string): Promise<{ senderName: string } | null> {
  const address = readInfoPackageUnsubscribeToken(token);
  if (!address) return null;
  return await withBusinessTransaction(context.db, { businessId: address.businessId, actorType: "worker" }, (tx) => unsubscribeInfoPackageAddressInTransaction(tx, address));
}
