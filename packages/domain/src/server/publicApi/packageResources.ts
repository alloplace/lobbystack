import type { DatabaseTransaction } from "@lobbystack/db";
import { interfaceLocales, normalizeInterfaceLocale, type ApiInfoPackage, type ApiInfoPackageDetail, type ApiInfoPackageEmail, type InfoPackageEmailStatus } from "@lobbystack/shared";

import { getInfoPackageDeliveryInTransaction, type InfoPackageDeliveryView } from "../infoPackages/deliveries";
import type { InfoPackageDetail, InfoPackageSummary } from "../infoPackages/library";

// Info packages and their emails as the v1 API and the info_package.sent
// webhook event write them out (docs/features/info-packages.md#the-api),
// from what the dashboard's own functions read. Every field the contract
// names is present, null where it doesn't apply. The links a website chat
// showed are no emails, so the API reads its deliveries with emailsOnly.

const iso = (value: Date) => value.toISOString();

export function serializeInfoPackage(found: InfoPackageSummary): ApiInfoPackage {
  return {
    id: found.id,
    name: found.name,
    offer_when: found.offerWhen,
    status: found.status,
    audience: found.audience,
    receptionist_ids: found.audience === "selected" ? found.receptionistIds : [],
    item_count: found.itemCount,
    emails_this_month: found.sentThisMonth,
    created_at: iso(found.createdAt),
    updated_at: iso(found.updatedAt),
    archived_at: found.archivedAt ? iso(found.archivedAt) : null,
  };
}

export function serializeInfoPackageDetail(found: InfoPackageDetail): ApiInfoPackageDetail {
  return {
    ...serializeInfoPackage(found),
    email_subject: found.emailSubject,
    email_body: found.emailBody,
    // In the interface's order, so the same package always reads the same.
    email_translations: interfaceLocales.flatMap((language) => {
      const text = found.emailTranslations[language];
      return text ? [{ language, subject: text.subject, body: text.body }] : [];
    }),
    link_days: found.linkDays,
    attach_files: found.attachFiles,
    chat_link: found.chatLink,
    revision: found.revision,
    items: found.items.map((item) => ({
      id: item.id,
      position: item.position,
      name: item.displayName,
      kind: item.kind,
      url: item.url,
      file: item.file ? { name: item.file.fileName, content_type: item.file.contentType, size_bytes: item.file.sizeBytes } : null,
    })),
    ever_sent: found.everSent,
    issues: found.issues,
  };
}

export function serializeInfoPackageEmail(delivery: InfoPackageDeliveryView): ApiInfoPackageEmail {
  return {
    id: delivery.id,
    package_id: delivery.packageId,
    package_name: delivery.packageName,
    email: delivery.recipientEmail,
    first_name: delivery.firstName,
    // Read with emailsOnly, so never a chat's link.
    status: delivery.status as InfoPackageEmailStatus,
    status_reason: delivery.statusReason,
    channel: delivery.channel,
    request: delivery.request,
    language: normalizeInterfaceLocale(delivery.locale) ?? "en",
    call_id: delivery.callId,
    conversation_id: delivery.conversationId,
    contact_id: delivery.contactId,
    receptionist_id: delivery.receptionistId,
    downloads: delivery.downloads,
    link: delivery.linkState,
    link_expires_at: iso(delivery.linkExpiresAt),
    created_at: iso(delivery.createdAt),
    sent_at: delivery.sentAt ? iso(delivery.sentAt) : null,
  };
}

/** One package email in the API's shape, or null for one the business doesn't have: GET /package-emails/{email_id} and the info_package.sent event. */
export async function loadInfoPackageEmailResource(tx: DatabaseTransaction, businessId: string, deliveryId: string): Promise<ApiInfoPackageEmail | null> {
  const delivery = await getInfoPackageDeliveryInTransaction(tx, { businessId, deliveryId, emailsOnly: true });
  return delivery ? serializeInfoPackageEmail(delivery) : null;
}
