import { and, count, eq, gte, ne, notInArray, sql } from "drizzle-orm";

import { auditLogs, contacts, emailSuppressions, enqueueOutbox, infoPackageDeliveries, infoPackageItems, infoPackageReceptionists, infoPackages, type DatabaseTransaction } from "@lobbystack/db";
import {
  cleanInfoPackageFirstName,
  INFO_PACKAGE_REQUEST_EVIDENCE_MAX_LENGTH,
  INFO_PACKAGE_SEND_LIMITS,
  INFO_PACKAGE_UNSENT_STATUSES,
  maskEmailAddress,
  normalizeEmailAddress,
  normalizeInterfaceLocale,
  packageEmailsPerHour,
  type InfoPackageDeliveryChannel,
  type InfoPackageDeliveryRequest,
  type InfoPackageSendRefusal,
} from "@lobbystack/shared";

import { failure } from "../requestHelpers";
import { loadInfoPackageLimits } from "./limits";
import { alertInfoPackageLimitInTransaction } from "./pausing";
import { infoPackageEmailsSince, startOfUtcMonth } from "./sendCounts";
import { infoPackageSettingsComplete, loadInfoPackageSettingsInTransaction } from "./settings";
import { infoPackageAddressHash } from "./tokens";

// Asking for a package email (docs/features/info-packages.md#limits). The
// receptionist's tool, a test from the editor, the team's "Send again" and its
// sends by hand (requests.ts) all come here, in the business's transaction:
// the request is checked against the package, the sending settings, the
// suppression lists and six limits, then saved as a delivery with a
// `package.send` job in the same transaction, which the worker sends. A
// refusal saves nothing and says why, so the receptionist can tell the person
// in words. A download link a website chat, a call from it or a text gave
// (chatLinks.ts) is no email: no limit here counts one.

export type InfoPackageSendRequest = {
  businessId: string;
  packageId: string;
  /** The address the person confirmed. */
  email: string;
  firstName?: string | null | undefined;
  channel: InfoPackageDeliveryChannel;
  request: InfoPackageDeliveryRequest;
  /** What the person said that asked for it, in their words. */
  evidence?: string | undefined;
  callId?: string | null | undefined;
  conversationId?: string | null | undefined;
  receptionistId?: string | null | undefined;
  contactId?: string | null | undefined;
  requestedByUserId?: string | null | undefined;
  /** The language of the email's fixed words; anything but an interface language means English. */
  locale?: string | null | undefined;
  /** Package emails the deployment sends in an hour; PACKAGE_EMAILS_PER_HOUR when left out. */
  deploymentPerHour?: number | undefined;
  /** The audit row a team member's send writes; a test writes info_package.test_sent whatever this says. */
  auditEventType?: "info_package.sent_again" | "info_package.sent_by_hand" | "info_package.request_sent" | undefined;
};

export type InfoPackageSendOutcome =
  | { status: "queued"; deliveryId: string; packageName: string; to: string }
  | { status: "refused"; reason: InfoPackageSendRefusal };

const DAY_MS = 24 * 60 * 60 * 1000;
const refused = (reason: InfoPackageSendRefusal): InfoPackageSendOutcome => ({ status: "refused", reason });

/** Holds the business's sends until the transaction ends, so two requests can't both take the last place under a limit. */
async function lockSends(tx: DatabaseTransaction, businessId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`info_package_sends:${businessId}`}, 0))`);
}

/**
 * Holds every business's sends to one address until the transaction ends, so
 * two businesses can't both take the address's last place for the day. Taken
 * after the business's own lock, and one address a transaction, so two sends
 * never wait on each other in a circle. The deployment's hourly cap has no
 * such lock: a few sends at once may pass it by a few emails.
 */
async function lockAddress(tx: DatabaseTransaction, addressHash: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`info_package_address:${addressHash}`}, 0))`);
}

async function countDeliveries(tx: DatabaseTransaction, where: ReturnType<typeof and>): Promise<number> {
  const [row] = await tx.select({ total: count() }).from(infoPackageDeliveries).where(where);
  return row?.total ?? 0;
}

/** Whether the person or the team stopped this address for the business, or a bounce or a complaint stopped it for every business. */
export async function infoPackageAddressSuppressed(tx: DatabaseTransaction, businessId: string, addressHash: string): Promise<boolean> {
  const [own] = await tx.select({ hash: emailSuppressions.addressHash }).from(emailSuppressions).where(and(eq(emailSuppressions.businessId, businessId), eq(emailSuppressions.addressHash, addressHash))).limit(1);
  if (own) return true;
  const global = await tx.execute<{ suppressed: boolean }>(sql`select app.info_package_global_suppressed(${addressHash}) as suppressed`);
  return global.rows[0]?.suppressed === true;
}

/** The limits that count this business's sends: the conversation's, the recipient's, the test's and the plan's. */
async function businessRefusal(tx: DatabaseTransaction, input: InfoPackageSendRequest, addressHash: string, now: Date): Promise<InfoPackageSendRefusal | null> {
  const { businessId } = input;
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const sent = notInArray(infoPackageDeliveries.status, [...INFO_PACKAGE_UNSENT_STATUSES]);
  if (input.request === "test") {
    const tests = await countDeliveries(tx, and(eq(infoPackageDeliveries.businessId, businessId), eq(infoPackageDeliveries.request, "test"), gte(infoPackageDeliveries.createdAt, dayAgo)));
    return tests >= INFO_PACKAGE_SEND_LIMITS.testsPerDay ? "test_limit" : null;
  }
  if (input.conversationId && input.channel !== "dashboard") {
    // Only emails that went count: a visitor who had the chat's link may still ask for the email, and one
    // the provider refused or held, as for a misheard address, may still go to the right one. A customer's
    // text conversation stays open for good, so only its last day counts there, as one call's or chat's.
    const lastDay = input.channel === "text" ? gte(infoPackageDeliveries.createdAt, dayAgo) : undefined;
    const inConversation = await tx.select({ packageId: infoPackageDeliveries.packageId, recipientHash: infoPackageDeliveries.recipientHash }).from(infoPackageDeliveries)
      .where(and(eq(infoPackageDeliveries.businessId, businessId), eq(infoPackageDeliveries.conversationId, input.conversationId), ne(infoPackageDeliveries.channel, "dashboard"), sent, lastDay));
    // A call or a chat emails a package again only to the address it went to, never to a second one.
    if (inConversation.some((row) => row.packageId === input.packageId && row.recipientHash !== addressHash)) return "already_sent";
    const packages = new Set(inConversation.map((row) => row.packageId));
    if (!packages.has(input.packageId) && packages.size >= INFO_PACKAGE_SEND_LIMITS.perConversation) return "conversation_limit";
  }
  const toRecipient = await tx.select({ packageId: infoPackageDeliveries.packageId, createdAt: infoPackageDeliveries.createdAt }).from(infoPackageDeliveries)
    .where(and(eq(infoPackageDeliveries.businessId, businessId), eq(infoPackageDeliveries.recipientHash, addressHash), ne(infoPackageDeliveries.request, "test"), sent, gte(infoPackageDeliveries.createdAt, dayAgo)));
  // The person may have a package sent again, as when the email was deleted, went to spam or never came, but
  // the receptionist's request waits a moment after the last, so one request never sends two emails. The
  // team's Send again goes at once.
  const waitedFrom = now.getTime() - INFO_PACKAGE_SEND_LIMITS.sameEmailWaitSeconds * 1000;
  if (input.request !== "team" && toRecipient.some((row) => row.packageId === input.packageId && row.createdAt.getTime() > waitedFrom)) return "just_sent";
  if (toRecipient.length >= INFO_PACKAGE_SEND_LIMITS.perRecipientPerDay) return "recipient_limit";
  const { emailsPerMonth } = await loadInfoPackageLimits(tx, businessId);
  if (emailsPerMonth === null) return null;
  if (emailsPerMonth === 0 || await infoPackageEmailsSince(tx, businessId, startOfUtcMonth(now)) >= emailsPerMonth) return "monthly_limit";
  const perDay = Math.max(1, Math.floor(emailsPerMonth * INFO_PACKAGE_SEND_LIMITS.dailyShareOfMonth));
  return await infoPackageEmailsSince(tx, businessId, dayAgo) >= perDay ? "daily_limit" : null;
}

/** The limits that count every business's sends, through app.info_package_send_counts so no business reads another's. */
async function deploymentRefusal(tx: DatabaseTransaction, input: InfoPackageSendRequest, addressHash: string): Promise<InfoPackageSendRefusal | null> {
  const counted = await tx.execute<{ recipient_day: number; deployment_hour: number }>(sql`select recipient_day, deployment_hour from app.info_package_send_counts(${addressHash})`);
  const row = counted.rows[0];
  if (!row) return null;
  if (input.request !== "test" && row.recipient_day >= INFO_PACKAGE_SEND_LIMITS.perRecipientPerDayAcrossBusinesses) return "recipient_limit";
  return row.deployment_hour >= (input.deploymentPerHour ?? packageEmailsPerHour()) ? "deployment_limit" : null;
}

/** What a request reads of the package it may send, or share the link of in a chat. */
export type SendableInfoPackage = { name: string; revision: number; linkDays: number; chatLink: boolean };

/**
 * The package as a request may send it, or share its link in a chat (chatLinks.ts): on, or for a test anything
 * but archived, with a subject, at least one item and, for a receptionist, offered by it.
 */
export async function sendableInfoPackageInTransaction(tx: DatabaseTransaction, input: Pick<InfoPackageSendRequest, "businessId" | "packageId" | "channel" | "request" | "receptionistId">): Promise<{ refusal: "package_unavailable" | "not_ready" } | SendableInfoPackage> {
  const [found] = await tx.select({ name: infoPackages.name, status: infoPackages.status, audience: infoPackages.audience, subject: infoPackages.emailSubject, revision: infoPackages.revision, linkDays: infoPackages.linkDays, chatLink: infoPackages.chatLink })
    .from(infoPackages).where(and(eq(infoPackages.businessId, input.businessId), eq(infoPackages.id, input.packageId))).limit(1);
  if (!found || found.status === "archived" || (input.request !== "test" && found.status !== "active")) return { refusal: "package_unavailable" };
  if (input.receptionistId && input.channel !== "dashboard" && found.audience === "selected") {
    const [offered] = await tx.select({ id: infoPackageReceptionists.receptionistId }).from(infoPackageReceptionists)
      .where(and(eq(infoPackageReceptionists.businessId, input.businessId), eq(infoPackageReceptionists.packageId, input.packageId), eq(infoPackageReceptionists.receptionistId, input.receptionistId))).limit(1);
    if (!offered) return { refusal: "package_unavailable" };
  }
  const [items] = await tx.select({ total: count() }).from(infoPackageItems).where(and(eq(infoPackageItems.businessId, input.businessId), eq(infoPackageItems.packageId, input.packageId)));
  if (!found.subject.trim() || !items?.total) return { refusal: "not_ready" };
  return { name: found.name, revision: found.revision, linkDays: found.linkDays, chatLink: found.chatLink };
}

/**
 * Saves a package email and queues it for the worker, or says why it can't
 * go. Call it in the business's transaction; it holds the business's sends
 * until the transaction ends.
 */
export async function requestInfoPackageSendInTransaction(tx: DatabaseTransaction, input: InfoPackageSendRequest, now: Date = new Date()): Promise<InfoPackageSendOutcome> {
  const email = normalizeEmailAddress(input.email);
  if (!email) return refused("invalid_email");
  await lockSends(tx, input.businessId);
  const found = await sendableInfoPackageInTransaction(tx, input);
  if ("refusal" in found) return refused(found.refusal);
  const settings = await loadInfoPackageSettingsInTransaction(tx, { businessId: input.businessId });
  if (settings.pausedAt) return refused("sending_paused");
  if (!infoPackageSettingsComplete(settings)) return refused("not_ready");
  const addressHash = infoPackageAddressHash(email);
  await lockAddress(tx, addressHash);
  if (await infoPackageAddressSuppressed(tx, input.businessId, addressHash)) return refused("unsubscribed");
  let contactEmail: string | null = null;
  if (input.contactId) {
    const [contact] = await tx.select({ blockedAt: contacts.operatorBlockedAt, email: contacts.email }).from(contacts).where(and(eq(contacts.businessId, input.businessId), eq(contacts.id, input.contactId))).limit(1);
    if (contact?.blockedAt) return refused("blocked");
    contactEmail = contact ? contact.email ?? "" : null;
  }
  const limit = await businessRefusal(tx, input, addressHash, now) ?? await deploymentRefusal(tx, input, addressHash);
  // The team hears once a day when the plan's allowance stops a receptionist's send; the dashboard's own sends say so on the page.
  if ((limit === "monthly_limit" || limit === "daily_limit") && input.channel !== "dashboard") await alertInfoPackageLimitInTransaction(tx, { businessId: input.businessId, reason: limit, now });
  if (limit) return refused(limit);
  const { retentionDays } = await loadInfoPackageLimits(tx, input.businessId);
  const [delivery] = await tx.insert(infoPackageDeliveries).values({
    businessId: input.businessId,
    packageId: input.packageId,
    packageName: found.name,
    packageRevision: found.revision,
    contactId: input.contactId ?? null,
    callId: input.callId ?? null,
    conversationId: input.conversationId ?? null,
    receptionistId: input.receptionistId ?? null,
    requestedByUserId: input.requestedByUserId ?? null,
    channel: input.channel,
    request: input.request,
    requestEvidence: (input.evidence ?? "").replace(/\s+/g, " ").trim().slice(0, INFO_PACKAGE_REQUEST_EVIDENCE_MAX_LENGTH),
    recipientEmail: email,
    recipientHash: addressHash,
    firstName: cleanInfoPackageFirstName(input.firstName),
    locale: normalizeInterfaceLocale(input.locale) ?? "en",
    linkExpiresAt: new Date(now.getTime() + found.linkDays * DAY_MS),
    retentionUntil: new Date(now.getTime() + retentionDays * DAY_MS),
    createdAt: now,
    updatedAt: now,
  }).returning({ id: infoPackageDeliveries.id });
  if (!delivery) throw new Error("The package email could not be saved.");
  // An address given in a conversation fills the contact's empty email, and never replaces one, so a misheard address can't take a good one's place.
  if (input.contactId && contactEmail === "") await tx.update(contacts).set({ email, updatedAt: now }).where(and(eq(contacts.businessId, input.businessId), eq(contacts.id, input.contactId)));
  await enqueueOutbox(tx, { topic: "package.send", businessId: input.businessId, aggregateType: "info_package_delivery", aggregateId: delivery.id, dedupeKey: `package-send:${delivery.id}`, payload: { deliveryId: delivery.id } });
  if (input.requestedByUserId) {
    await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.requestedByUserId, eventType: input.request === "test" ? "info_package.test_sent" : input.auditEventType ?? "info_package.sent_again", entityType: "info_package", entityId: input.packageId, payload: { deliveryId: delivery.id } });
  }
  return { status: "queued", deliveryId: delivery.id, packageName: found.name, to: maskEmailAddress(email) };
}

const REFUSAL_ERRORS: Record<InfoPackageSendRefusal, { status: number; code: string; message: string }> = {
  packages_off: { status: 404, code: "not_found", message: "Info packages are off on this deployment." },
  package_unavailable: { status: 409, code: "info_package_not_ready", message: "The package can't be sent: it isn't on." },
  not_ready: { status: 409, code: "info_package_not_ready", message: "The package can't be sent yet: it needs a subject, something to send and the sending settings." },
  sending_paused: { status: 409, code: "info_package_paused", message: "Package emails are paused for this business." },
  invalid_email: { status: 400, code: "invalid_email", message: "That isn't an email address." },
  unsubscribed: { status: 409, code: "info_package_unsubscribed", message: "This address unsubscribed, or its emails bounced, so nothing more is sent to it." },
  blocked: { status: 409, code: "info_package_blocked", message: "This contact is blocked." },
  already_sent: { status: 429, code: "info_package_rate_limited", message: "This package already went to another address from this call or chat." },
  just_sent: { status: 429, code: "info_package_rate_limited", message: "This package went to this address a few seconds ago. Wait a moment before sending it again." },
  conversation_limit: { status: 429, code: "info_package_rate_limited", message: "This conversation already had as many packages as it may." },
  recipient_limit: { status: 429, code: "info_package_rate_limited", message: "This address already got as many package emails as it may today." },
  daily_limit: { status: 429, code: "info_package_rate_limited", message: "The business already sent as many package emails as it may today." },
  monthly_limit: { status: 429, code: "info_package_monthly_limit", message: "The plan's package emails for this month are used up." },
  test_limit: { status: 429, code: "info_package_test_limit", message: "Ten test emails a day at most. Try again tomorrow." },
  deployment_limit: { status: 429, code: "info_package_rate_limited", message: "Too many package emails are going out right now. Try again in an hour." },
};

/** The English words for a refused send, which the dashboard's routes and the v1 API give. */
export function infoPackageRefusalMessage(reason: InfoPackageSendRefusal): string {
  return REFUSAL_ERRORS[reason].message;
}

/** The error a dashboard route answers with when a send is refused: a status, a code the pages translate, and English words. */
export function infoPackageRefusalError(reason: InfoPackageSendRefusal): Error {
  const { status, code, message } = REFUSAL_ERRORS[reason];
  return failure(message, status, code);
}
