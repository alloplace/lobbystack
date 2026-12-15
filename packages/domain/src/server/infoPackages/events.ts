import { and, eq, inArray, sql } from "drizzle-orm";

import { infoPackageDeliveries, type DatabaseTransaction } from "@lobbystack/db";
import type { InfoPackageDeliveryStatus, InfoPackagePauseReason } from "@lobbystack/shared";

import { pauseInfoPackageSendingIfNeededInTransaction } from "./pausing";

// What Resend's webhook says became of a package email
// (docs/features/info-packages.md#know-what-became-of-an-email). The webhook
// stores the event and the worker's email.reconcileDelivery job applies it
// here, in the business's transaction, finding the email by the ID Resend
// handed back when it was sent. An email sent over SMTP has no such ID, so
// its status stops at sent.

type EventStatus = Extract<InfoPackageDeliveryStatus, "delivered" | "bounced" | "complained" | "suppressed" | "failed">;

export type InfoPackageEmailEventChange = {
  status: EventStatus;
  /** Kept as the email's status reason: the bounce's kind, or why Resend didn't send it. */
  reason: string | null;
  /** The statuses this event may replace, so a later event never undoes a stronger one, such as a delivery after a complaint. */
  from: readonly InfoPackageDeliveryStatus[];
  /** The deployment's suppression list takes the address: a bounce for good, a complaint, or an address on Resend's own list. */
  suppress: "bounced" | "complained" | null;
  /** A bounce for good or a complaint, which may pause the business. */
  checkPause: boolean;
};

/** Resend's bounce types; an email.bounced event without one is a bounce for good, as Resend describes the event. */
const BOUNCE_KINDS: Record<string, "permanent" | "transient" | "undetermined"> = { permanent: "permanent", transient: "transient", temporary: "transient", undetermined: "undetermined" };

/**
 * Resend's failure reason as a short code, such as reached_daily_quota: its
 * words of letters and digits joined by underscores. Split, not trimmed with
 * /^_+|_+$/, a pattern that goes back over a long run of underscores.
 */
function failureReason(value: string | undefined): string {
  const code = (value ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join("_").slice(0, 64);
  return code || "provider_failed";
}

/** What a Resend event changes on a package email, or null for an event that changes nothing, such as email.sent or email.delivery_delayed. */
export function infoPackageEmailEventChange(eventType: string, details: { bounceType?: string | undefined; failedReason?: string | undefined } = {}): InfoPackageEmailEventChange | null {
  switch (eventType) {
    case "email.delivered":
      return { status: "delivered", reason: null, from: ["queued", "sent", "failed"], suppress: null, checkPause: false };
    case "email.bounced": {
      const kind = details.bounceType?.trim() ? BOUNCE_KINDS[details.bounceType.trim().toLowerCase()] ?? "undetermined" : "permanent";
      const permanent = kind === "permanent";
      return { status: "bounced", reason: kind, from: ["queued", "sent", "delivered", "failed"], suppress: permanent ? "bounced" : null, checkPause: permanent };
    }
    case "email.complained":
      return { status: "complained", reason: null, from: ["queued", "sent", "delivered", "bounced", "failed"], suppress: "complained", checkPause: true };
    // Resend didn't send it, because the address bounced or complained on the account before.
    case "email.suppressed":
      return { status: "suppressed", reason: "provider_suppressed", from: ["queued", "sent", "failed"], suppress: "bounced", checkPause: false };
    case "email.failed":
      return { status: "failed", reason: failureReason(details.failedReason), from: ["queued", "sent"], suppress: null, checkPause: false };
    default:
      return null;
  }
}

export type InfoPackageEmailEventInput = {
  businessId: string;
  /** Resend's email ID, as the email's delivery keeps it. */
  emailId: string;
  eventType: string;
  bounceType?: string | undefined;
  failedReason?: string | undefined;
  now?: Date | undefined;
};

/**
 * Applies a Resend event to the package email with its ID: the email's
 * status, the deployment's suppression list for a bounce for good or a
 * complaint, and a pause when the business's emails bounce or are marked as
 * spam too often. Answers what changed, or null when no package email has
 * that ID or the event changes nothing.
 */
export async function applyInfoPackageEmailEventInTransaction(tx: DatabaseTransaction, input: InfoPackageEmailEventInput): Promise<{ deliveryId: string; status: EventStatus; paused: InfoPackagePauseReason | null } | null> {
  const change = infoPackageEmailEventChange(input.eventType, input);
  if (!change) return null;
  const now = input.now ?? new Date();
  const wentOut = change.status === "delivered" || change.status === "bounced" || change.status === "complained";
  const [updated] = await tx.update(infoPackageDeliveries).set({
    status: change.status,
    statusReason: change.reason,
    // An email the worker marked failed, such as on a timeout, may still have gone out.
    ...(wentOut ? { sentAt: sql`coalesce(${infoPackageDeliveries.sentAt}, ${now})` } : {}),
    updatedAt: now,
  }).where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.providerMessageId, input.emailId), inArray(infoPackageDeliveries.status, [...change.from])))
    .returning({ id: infoPackageDeliveries.id, recipientHash: infoPackageDeliveries.recipientHash, request: infoPackageDeliveries.request });
  if (!updated) return null;
  // Only the worker may add to the deployment's list, through the one function granted to it.
  if (change.suppress) await tx.execute(sql`select app.add_info_package_global_suppression(${updated.recipientHash}, ${change.suppress})`);
  const paused = change.checkPause && updated.request !== "test" ? await pauseInfoPackageSendingIfNeededInTransaction(tx, { businessId: input.businessId, now }) : null;
  return { deliveryId: updated.id, status: change.status, paused };
}
