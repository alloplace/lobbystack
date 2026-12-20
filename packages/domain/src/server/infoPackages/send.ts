import { and, asc, eq, gte, isNull, or } from "drizzle-orm";

import { businesses, infoPackageDeliveries, infoPackageItems, infoPackages, storageObjects, withBusinessTransaction } from "@lobbystack/db";
import { fillInfoPackageText, infoPackageTextFor, normalizeInterfaceLocale, type InterfaceLocale } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { emitWebhookEventInTransaction } from "../publicApi/webhooks";
import { infoPackageAddressSuppressed } from "./sending";
import { infoPackageSettingsComplete, loadInfoPackageSettingsInTransaction, type InfoPackageSettingsView } from "./settings";

// What the worker's `package.send` job reads and writes
// (docs/features/info-packages.md#sending). It reads everything the email
// needs in one transaction, checks again what the request checked, since a
// package can be paused or an address unsubscribed while the job waits, and
// records what became of the send.

export type InfoPackageSendItem = { name: string; kind: "file" | "link"; contentType: string | null; sizeBytes: number | null; objectKey: string | null };

export type InfoPackageSendWork = {
  delivery: {
    id: string;
    packageId: string;
    status: string;
    request: "asked" | "accepted_offer" | "team" | "test";
    channel: "call" | "chat" | "text" | "dashboard";
    recipientEmail: string;
    recipientHash: string;
    linkVersion: number;
    linkExpiresAt: Date;
    createdAt: Date;
    locale: InterfaceLocale;
  };
  packageName: string;
  /** The package's subject and text in the email's language, or its main ones, with their variables filled for this person. */
  subject: string;
  body: string;
  attachFiles: boolean;
  items: InfoPackageSendItem[];
  settings: Pick<InfoPackageSettingsView, "senderName" | "replyTo" | "mailingAddress" | "contactLine" | "privacyUrl">;
  timeZone: string;
  /** Why the email must not go out now, or null when it may. */
  hold: "packages_off" | "package_off" | "sending_paused" | "not_ready" | "unsubscribed" | null;
};

/** A queued package email with all it needs, or null when it isn't queued any more. */
export async function loadInfoPackageSend(context: DomainContext, input: { businessId: string; deliveryId: string }): Promise<InfoPackageSendWork | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [delivery] = await tx.select().from(infoPackageDeliveries).where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, input.deliveryId))).limit(1);
    // A queued email always has its address (info_package_deliveries_recipient_unless_requested).
    if (!delivery || delivery.status !== "queued" || !delivery.recipientEmail || !delivery.recipientHash) return null;
    const [found] = await tx.select({ name: infoPackages.name, status: infoPackages.status, subject: infoPackages.emailSubject, body: infoPackages.emailBody, translations: infoPackages.emailTranslations, attachFiles: infoPackages.attachFiles }).from(infoPackages)
      .where(and(eq(infoPackages.businessId, input.businessId), eq(infoPackages.id, delivery.packageId))).limit(1);
    const [business] = await tx.select({ name: businesses.name, timezone: businesses.timezone }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
    const now = new Date();
    const items = await tx.select({ name: infoPackageItems.displayName, url: infoPackageItems.url, contentType: storageObjects.contentType, sizeBytes: storageObjects.contentLength, objectKey: storageObjects.objectKey })
      .from(infoPackageItems)
      .leftJoin(storageObjects, and(eq(storageObjects.id, infoPackageItems.storageObjectId), eq(storageObjects.businessId, infoPackageItems.businessId), eq(storageObjects.status, "ready"), or(isNull(storageObjects.retentionUntil), gte(storageObjects.retentionUntil, now))))
      .where(and(eq(infoPackageItems.businessId, input.businessId), eq(infoPackageItems.packageId, delivery.packageId)))
      .orderBy(asc(infoPackageItems.position), asc(infoPackageItems.createdAt));
    const settings = await loadInfoPackageSettingsInTransaction(tx, { businessId: input.businessId });
    const sendable = items.flatMap((item): InfoPackageSendItem[] => item.url ? [{ name: item.name, kind: "link", contentType: null, sizeBytes: null, objectKey: null }]
      : item.objectKey ? [{ name: item.name, kind: "file", contentType: item.contentType, sizeBytes: item.sizeBytes, objectKey: item.objectKey }] : []);
    const senderName = settings.senderName.trim() || business?.name || "";
    const values = { first_name: delivery.firstName ?? "", business_name: senderName, package_name: found?.name ?? delivery.packageName };
    const locale = normalizeInterfaceLocale(delivery.locale) ?? "en";
    const text = infoPackageTextFor({ subject: found?.subject ?? "", body: found?.body ?? "" }, found?.translations, locale);
    const packageOff = !found || found.status === "archived" || (delivery.request !== "test" && found.status !== "active");
    const hold = packageOff ? "package_off"
      : settings.pausedAt ? "sending_paused"
      : !infoPackageSettingsComplete(settings) || !sendable.length || !found.subject.trim() ? "not_ready"
      : await infoPackageAddressSuppressed(tx, input.businessId, delivery.recipientHash) ? "unsubscribed"
      : null;
    return {
      delivery: { id: delivery.id, packageId: delivery.packageId, status: delivery.status, request: delivery.request, channel: delivery.channel, recipientEmail: delivery.recipientEmail, recipientHash: delivery.recipientHash, linkVersion: delivery.linkVersion, linkExpiresAt: delivery.linkExpiresAt, createdAt: delivery.createdAt, locale },
      packageName: found?.name ?? delivery.packageName,
      subject: fillInfoPackageText(text.subject, values).replace(/\s+/g, " ").trim(),
      body: fillInfoPackageText(text.body, values),
      attachFiles: found?.attachFiles ?? false,
      items: sendable,
      settings: { senderName, replyTo: settings.replyTo, mailingAddress: settings.mailingAddress, contactLine: settings.contactLine, privacyUrl: settings.privacyUrl },
      timeZone: business?.timezone || "UTC",
      hold,
    };
  });
}

/**
 * Records what became of a queued package email: sent, with the provider's
 * email ID; not sent because the address is suppressed; or failed, with a
 * short reason. A delivery that is no longer queued is left as it is, so a
 * retried job can't undo a later status. A sent email, tests aside, sends the
 * info_package.sent webhook event to the endpoints that subscribe to it
 * (docs/features/info-packages.md#the-api), once, as only this write moves an
 * email from queued to sent.
 */
export async function finishInfoPackageSend(context: DomainContext, input: { businessId: string; deliveryId: string; status: "sent" | "suppressed" | "failed"; reason?: string | undefined; provider?: "resend" | "smtp" | undefined; providerMessageId?: string | undefined }): Promise<boolean> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const now = new Date();
    const updated = await tx.update(infoPackageDeliveries).set({
      status: input.status,
      statusReason: input.reason?.slice(0, 64) ?? null,
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.providerMessageId ? { providerMessageId: input.providerMessageId.slice(0, 255) } : {}),
      ...(input.status === "sent" ? { sentAt: now } : {}),
      updatedAt: now,
    }).where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, input.deliveryId), eq(infoPackageDeliveries.status, "queued"))).returning({ id: infoPackageDeliveries.id, request: infoPackageDeliveries.request });
    const [finished] = updated;
    if (finished && input.status === "sent" && finished.request !== "test") await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "info_package.sent", resourceId: finished.id });
    return updated.length > 0;
  });
}
