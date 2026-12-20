import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";

import { calls, contacts, conversations, infoPackageDeliveries, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { INFO_PACKAGE_REQUEST_EVIDENCE_MAX_LENGTH, infoPackagesEnabled, isUuid, normalizeInterfaceLocale, type InfoPackageLinkRefusal } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { loadInfoPackageLimits } from "./limits";
import { sendableInfoPackageInTransaction } from "./sending";
import { infoPackageSettingsComplete, loadInfoPackageSettingsInTransaction } from "./settings";
import { createInfoPackageLinkToken } from "./tokens";

// A package's download link, shown in a website chat instead of an email
// (docs/features/info-packages.md#share-a-link-in-a-chat, migration 0173):
// the receptionist's shareInfoPackageLink tool comes here. The link is a
// delivery with the status shared, with no address and no email, and the same
// download page, expiry, download count and Turn link off as an email's link.
// The same package rules as an email apply (on, offered by the chat's
// receptionist, complete, the business's sending neither incomplete nor
// paused, the plan with package emails, the contact not blocked), and the
// package must let chats show its link. A chat shares each package's link
// once: asking again gives the same link, renewed when it expired, unless the
// team turned it off. A renewed link is kept as long as one asked for then,
// so the privacy sweep never deletes a link that still works. No email goes
// out, so no email limit and no plan allowance counts it.
//
// A call from the website chat's call button shows links the same way
// (docs/features/info-packages.md#show-a-link-during-a-website-call, migration
// 0174): the link is a delivery of the call, with the channel call, once a
// package a call under the call's own conversation, and the chat window reads
// the call's links (listCallInfoPackageLinks) to show them under the call's
// captions. A phone call has no screen, so it never shows one.
//
// A text conversation gets the link the same way
// (docs/features/info-packages.md#give-a-package-by-text, migration 0191):
// a delivery with the channel text under the conversation, once a package,
// which the reply job texts at the end of the receptionist's reply.

export type InfoPackageChatLinkRequest = {
  businessId: string;
  packageId: string;
  /** The website chat the link shows in, or the text conversation it is texted in. */
  conversationId: string;
  /** The visitor asked for it, or said yes when the receptionist offered it. */
  request: "asked" | "accepted_offer";
  /** What the visitor wrote that asked for it, in their words. */
  evidence?: string | undefined;
  /** The language of the download page's own words. */
  locale?: string | undefined;
  /** The receptionist that answered, from its view of the snapshot. */
  receptionistId?: string | undefined;
};

/**
 * A link the chat may show: the token for /d/<token>, and until when it opens
 * the documents. `again` when the chat had shared it before.
 */
export type InfoPackageChatLinkOutcome =
  | { status: "shared"; deliveryId: string; packageName: string; token: string; expiresAt: Date; again: boolean }
  | { status: "refused"; reason: InfoPackageLinkRefusal };

/** A link asked for on a call from the website chat's call button, which the call's chat window shows. */
export type InfoPackageCallLinkRequest = Omit<InfoPackageChatLinkRequest, "conversationId"> & {
  /** The website call whose chat window shows the link. */
  callId: string;
};

/** A link a website call showed, as its chat window reads it: the token for /d/<token>, and until when it opens the documents. */
export type InfoPackageCallLink = { packageName: string; token: string; expiresAt: Date };

/**
 * How long after a website call ends its chat window may still read the
 * links it showed: the captions stay on screen after the call, and the
 * window reads them once more as the call ends.
 */
export const CALL_LINKS_AFTER_END_MS = 10 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
const refused = (reason: InfoPackageLinkRefusal): InfoPackageChatLinkOutcome => ({ status: "refused", reason });

/** What a link is shared for: a website chat, a website call (`channel` call, with its call) under the call's own conversation, or a text conversation (`channel` text). */
type ChatLinkInput = InfoPackageChatLinkRequest & { contactId?: string | null | undefined; channel?: "chat" | "call" | "text"; callId?: string | undefined };

async function sharedLink(tx: DatabaseTransaction, input: Pick<ChatLinkInput, "businessId" | "packageId" | "conversationId">) {
  const [row] = await tx.select({ id: infoPackageDeliveries.id, packageName: infoPackageDeliveries.packageName, linkVersion: infoPackageDeliveries.linkVersion, linkExpiresAt: infoPackageDeliveries.linkExpiresAt, linkDisabledAt: infoPackageDeliveries.linkDisabledAt, retentionUntil: infoPackageDeliveries.retentionUntil })
    .from(infoPackageDeliveries)
    .where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.conversationId, input.conversationId), eq(infoPackageDeliveries.packageId, input.packageId), eq(infoPackageDeliveries.status, "shared"), isNull(infoPackageDeliveries.erasedAt)))
    .limit(1);
  return row;
}

/**
 * Shares a package's download link in a website chat, on a website call
 * under the call's conversation, or in a text conversation, or says why it
 * can't. Call it in the business's transaction, with the conversation's or
 * the call's contact so a blocked one gets nothing.
 */
export async function shareInfoPackageLinkInTransaction(tx: DatabaseTransaction, input: ChatLinkInput, now: Date = new Date()): Promise<InfoPackageChatLinkOutcome> {
  const channel = input.channel ?? "chat";
  const found = await sendableInfoPackageInTransaction(tx, { businessId: input.businessId, packageId: input.packageId, channel, request: input.request, receptionistId: input.receptionistId });
  if ("refusal" in found) return refused(found.refusal);
  if (!found.chatLink) return refused("email_only");
  const settings = await loadInfoPackageSettingsInTransaction(tx, { businessId: input.businessId });
  if (settings.pausedAt) return refused("sending_paused");
  if (!infoPackageSettingsComplete(settings)) return refused("not_ready");
  // A plan without package emails offers no package at all (snapshot.ts), so it shows no link either.
  const limits = await loadInfoPackageLimits(tx, input.businessId);
  if (limits.emailsPerMonth === 0) return refused("not_ready");
  if (input.contactId) {
    const [contact] = await tx.select({ blockedAt: contacts.operatorBlockedAt }).from(contacts).where(and(eq(contacts.businessId, input.businessId), eq(contacts.id, input.contactId))).limit(1);
    if (contact?.blockedAt) return refused("blocked");
  }
  const linkExpiresAt = new Date(now.getTime() + found.linkDays * DAY_MS);
  const retentionUntil = new Date(now.getTime() + limits.retentionDays * DAY_MS);
  const token = (row: { id: string; linkVersion: number }) => createInfoPackageLinkToken({ businessId: input.businessId, deliveryId: row.id, linkVersion: row.linkVersion });
  const again = async (): Promise<InfoPackageChatLinkOutcome | null> => {
    const existing = await sharedLink(tx, input);
    if (!existing) return null;
    if (existing.linkDisabledAt) return refused("link_off");
    // A link past its days opens again for as long as a new one would, and is kept as long as one.
    if (existing.linkExpiresAt.getTime() <= now.getTime()) {
      const keptUntil = existing.retentionUntil > retentionUntil ? existing.retentionUntil : retentionUntil;
      await tx.update(infoPackageDeliveries).set({ linkExpiresAt, retentionUntil: keptUntil, updatedAt: now }).where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, existing.id)));
      return { status: "shared", deliveryId: existing.id, packageName: existing.packageName, token: token(existing), expiresAt: linkExpiresAt, again: true };
    }
    return { status: "shared", deliveryId: existing.id, packageName: existing.packageName, token: token(existing), expiresAt: existing.linkExpiresAt, again: true };
  };
  const before = await again();
  if (before) return before;
  const [created] = await tx.insert(infoPackageDeliveries).values({
    businessId: input.businessId,
    packageId: input.packageId,
    packageName: found.name,
    packageRevision: found.revision,
    contactId: input.contactId ?? null,
    conversationId: input.conversationId,
    callId: channel === "call" ? input.callId ?? null : null,
    receptionistId: input.receptionistId ?? null,
    channel,
    request: input.request,
    requestEvidence: (input.evidence ?? "").replace(/\s+/g, " ").trim().slice(0, INFO_PACKAGE_REQUEST_EVIDENCE_MAX_LENGTH),
    locale: normalizeInterfaceLocale(input.locale) ?? "en",
    status: "shared",
    linkExpiresAt,
    retentionUntil,
    createdAt: now,
    updatedAt: now,
  }).onConflictDoNothing().returning({ id: infoPackageDeliveries.id, linkVersion: infoPackageDeliveries.linkVersion });
  if (created) return { status: "shared", deliveryId: created.id, packageName: found.name, token: token(created), expiresAt: linkExpiresAt, again: false };
  // Another request of the same chat shared it a moment ago (info_package_deliveries_conversation_link_unique).
  return await again() ?? refused("package_unavailable");
}

/** Shares a package's download link in the business's own website chat or text conversation, or says why it can't. */
export async function shareInfoPackageLinkForConversation(context: DomainContext, input: InfoPackageChatLinkRequest, now: Date = new Date()): Promise<InfoPackageChatLinkOutcome> {
  if (!infoPackagesEnabled()) return refused("packages_off");
  // Only a chat or a text conversation of the business's own gets a link: the receptionist always names its own.
  if (!isUuid(input.conversationId) || !isUuid(input.packageId)) return refused("package_unavailable");
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [written] = await tx.select({ channel: conversations.channel, contactId: conversations.contactId, receptionistId: conversations.receptionistId }).from(conversations)
      .where(and(eq(conversations.businessId, input.businessId), eq(conversations.id, input.conversationId), inArray(conversations.channel, ["web_chat", "sms"]))).limit(1);
    if (!written) return refused("package_unavailable");
    return await shareInfoPackageLinkInTransaction(tx, { ...input, channel: written.channel === "sms" ? "text" : "chat", receptionistId: input.receptionistId ?? written.receptionistId ?? undefined, contactId: written.contactId }, now);
  });
}

/**
 * Shares a package's download link on a call from the business's own website
 * chat, for its chat window to show, or says why it can't. A phone call, or a
 * call the business doesn't have, gets none.
 */
export async function shareInfoPackageLinkForCall(context: DomainContext, input: InfoPackageCallLinkRequest, now: Date = new Date()): Promise<InfoPackageChatLinkOutcome> {
  if (!infoPackagesEnabled()) return refused("packages_off");
  if (!isUuid(input.callId) || !isUuid(input.packageId)) return refused("package_unavailable");
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [call] = await tx.select({ conversationId: calls.conversationId, contactId: calls.contactId, receptionistId: calls.receptionistId }).from(calls)
      .where(and(eq(calls.businessId, input.businessId), eq(calls.id, input.callId), eq(calls.transport, "web_voice"))).limit(1);
    // The call's own conversation keeps it to one link a package (info_package_deliveries_conversation_link_unique).
    if (!call?.conversationId) return refused("package_unavailable");
    return await shareInfoPackageLinkInTransaction(tx, { ...input, channel: "call", conversationId: call.conversationId, receptionistId: input.receptionistId ?? call.receptionistId ?? undefined, contactId: call.contactId }, now);
  });
}

/**
 * The links a call from the business's own website chat showed, in the order
 * it showed them, as its chat window reads them: each one that still opens,
 * while the call runs and for CALL_LINKS_AFTER_END_MS after it ends. Nothing
 * for any other call.
 */
export async function listCallInfoPackageLinks(context: DomainContext, input: { businessId: string; callId: string }, now: Date = new Date()): Promise<InfoPackageCallLink[]> {
  if (!isUuid(input.businessId) || !isUuid(input.callId)) return [];
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [call] = await tx.select({ conversationId: calls.conversationId, endedAt: calls.endedAt }).from(calls)
      .where(and(eq(calls.businessId, input.businessId), eq(calls.id, input.callId), eq(calls.transport, "web_voice"))).limit(1);
    if (!call?.conversationId) return [];
    if (call.endedAt && call.endedAt.getTime() + CALL_LINKS_AFTER_END_MS <= now.getTime()) return [];
    // By the call's conversation, which the shared links' unique index covers.
    const rows = await tx.select({ id: infoPackageDeliveries.id, packageName: infoPackageDeliveries.packageName, linkVersion: infoPackageDeliveries.linkVersion, linkExpiresAt: infoPackageDeliveries.linkExpiresAt })
      .from(infoPackageDeliveries)
      .where(and(
        eq(infoPackageDeliveries.businessId, input.businessId),
        eq(infoPackageDeliveries.conversationId, call.conversationId),
        eq(infoPackageDeliveries.status, "shared"),
        eq(infoPackageDeliveries.callId, input.callId),
        isNull(infoPackageDeliveries.erasedAt),
        isNull(infoPackageDeliveries.linkDisabledAt),
        gt(infoPackageDeliveries.linkExpiresAt, now),
      ))
      .orderBy(asc(infoPackageDeliveries.createdAt), asc(infoPackageDeliveries.id));
    return rows.map((row) => ({ packageName: row.packageName, token: createInfoPackageLinkToken({ businessId: input.businessId, deliveryId: row.id, linkVersion: row.linkVersion }), expiresAt: row.linkExpiresAt }));
  });
}
