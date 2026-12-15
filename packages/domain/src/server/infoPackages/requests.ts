import { and, count, eq, isNull, ne, notInArray } from "drizzle-orm";

import { auditLogs, businesses, calls, contacts, conversations, infoPackageDeliveries, infoPackages, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { cleanInfoPackageFirstName, normalizeEmailAddress, normalizeInterfaceLocale, type InterfaceLocale } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { failure } from "../requestHelpers";
import { loadInfoPackageLimits } from "./limits";
import { requestInfoPackageSendInTransaction, type InfoPackageSendOutcome } from "./sending";
import { loadSnapshotInfoPackages } from "./snapshot";

// Requests that weren't sent, and the team's sends by hand
// (docs/features/info-packages.md#requests-that-werent-sent). A call's summary
// lists the packages the caller asked for that the receptionist didn't email,
// most often because the address stayed unclear. Each waits on the Sent tab as
// a delivery with the status requested (migration 0169), which the worker never
// sends and no limit counts, until someone on the team sends it, which replaces
// it with the team's own send, or dismisses it. The team also sends a package
// by hand to a contact or a caller, under the same checks as Send again.

const DAY_MS = 24 * 60 * 60 * 1000;

export type InfoPackageForSummary = { id: string; name: string };

/** The packages a call's receptionist offered, which the call's summary may name: none when it offered none. */
export async function infoPackagesForCallSummaryInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string | null }): Promise<InfoPackageForSummary[]> {
  if (!input.receptionistId) return [];
  const offered = await loadSnapshotInfoPackages(tx, { businessId: input.businessId, receptionistIds: [input.receptionistId] });
  return (offered.byReceptionist.get(input.receptionistId) ?? []).flatMap((id) => {
    const found = offered.packages.find((entry) => entry.id === id);
    return found ? [{ id, name: found.name }] : [];
  });
}

export type InfoPackageCallRequest = { packageId: string; email: string | null };

/**
 * An email's language (docs/features/info-packages.md#the-text-in-other-languages):
 * the person's when it is known, English when that is a language the emails
 * don't come in, and the business's when the person's isn't known.
 */
export function infoPackageEmailLocale(person: string | null | undefined, business: string | null | undefined): InterfaceLocale {
  return person ? normalizeInterfaceLocale(person) ?? "en" : normalizeInterfaceLocale(business ?? undefined) ?? "en";
}

/**
 * Saves the packages a call's summary found the caller asked for and didn't
 * get, as requests waiting for the team, with the address heard on the call
 * when there was one. A package the call already emailed is skipped, and so is
 * one it already asked for (info_package_deliveries_conversation_request_unique)
 * or that was archived since. Answers how many it saved.
 */
export async function recordInfoPackageRequests(context: DomainContext, input: { businessId: string; callId: string; callerName?: string | null; requests: readonly InfoPackageCallRequest[] }, now: Date = new Date()): Promise<number> {
  if (!input.requests.length) return 0;
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [call] = await tx.select({ conversationId: calls.conversationId, contactId: calls.contactId, receptionistId: calls.receptionistId, conversationLocale: conversations.locale, businessLocale: businesses.defaultLocale })
      .from(calls)
      .innerJoin(businesses, eq(businesses.id, calls.businessId))
      .leftJoin(conversations, and(eq(conversations.id, calls.conversationId), eq(conversations.businessId, calls.businessId)))
      .where(and(eq(calls.businessId, input.businessId), eq(calls.id, input.callId))).limit(1);
    if (!call) return 0;
    const { retentionDays } = await loadInfoPackageLimits(tx, input.businessId);
    const firstName = cleanInfoPackageFirstName(input.callerName?.trim().split(/\s+/)[0]);
    // A call may email a package more than once, so no unique index stops a request after an email: this does.
    const emailed = new Set((await tx.select({ packageId: infoPackageDeliveries.packageId }).from(infoPackageDeliveries)
      .where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.callId, input.callId), ne(infoPackageDeliveries.channel, "dashboard"), notInArray(infoPackageDeliveries.status, ["shared", "requested"])))).map((row) => row.packageId));
    let saved = 0;
    for (const request of input.requests) {
      if (emailed.has(request.packageId)) continue;
      const [found] = await tx.select({ name: infoPackages.name, revision: infoPackages.revision, linkDays: infoPackages.linkDays, status: infoPackages.status })
        .from(infoPackages).where(and(eq(infoPackages.businessId, input.businessId), eq(infoPackages.id, request.packageId))).limit(1);
      if (!found || found.status === "archived") continue;
      const [row] = await tx.insert(infoPackageDeliveries).values({
        businessId: input.businessId,
        packageId: request.packageId,
        packageName: found.name,
        packageRevision: found.revision,
        contactId: call.contactId,
        callId: input.callId,
        conversationId: call.conversationId,
        receptionistId: call.receptionistId,
        channel: "call",
        request: "asked",
        status: "requested",
        // Heard on the call and never confirmed: the team checks it before sending.
        recipientEmail: request.email ? normalizeEmailAddress(request.email) : null,
        recipientHash: null,
        firstName,
        locale: infoPackageEmailLocale(call.conversationLocale, call.businessLocale),
        linkExpiresAt: new Date(now.getTime() + found.linkDays * DAY_MS),
        retentionUntil: new Date(now.getTime() + retentionDays * DAY_MS),
        createdAt: now,
        updatedAt: now,
      }).onConflictDoNothing().returning({ id: infoPackageDeliveries.id });
      if (row) saved += 1;
    }
    return saved;
  });
}

/** How many requests wait for the team, for the Sent tab. */
export async function countInfoPackageRequestsInTransaction(tx: DatabaseTransaction, businessId: string): Promise<number> {
  const [row] = await tx.select({ total: count() }).from(infoPackageDeliveries).where(and(eq(infoPackageDeliveries.businessId, businessId), eq(infoPackageDeliveries.status, "requested")));
  return row?.total ?? 0;
}

const requestNotFound = () => failure("That request was not found. Someone may have sent or dismissed it.", 404, "info_package_request_not_found");

export type InfoPackageHandSend = {
  businessId: string;
  /** Who on the team sent it; null for an API key, which writes its own audit row. */
  actorUserId: string | null;
  /** The address the team checked with the person. */
  email: string;
  firstName?: string | null | undefined;
  /** The package, unless a request names it. */
  packageId?: string | undefined;
  /** A request that wasn't sent, which this send replaces. */
  requestId?: string | undefined;
  contactId?: string | undefined;
  callId?: string | undefined;
};

/**
 * Sends a package as the team, to an address someone on the team typed: a
 * request that wasn't sent, which the send then replaces, or any package to a
 * contact or a caller. The same checks as Send again, including the plan's
 * emails and the business's pause. A contact's or caller's own language picks
 * the email's fixed words, else the business's.
 */
export async function sendInfoPackageByHandInTransaction(tx: DatabaseTransaction, input: InfoPackageHandSend): Promise<InfoPackageSendOutcome> {
  if (input.requestId) {
    // Locked, so two people sending the same request send it once: the second
    // waits here, then finds it gone.
    const [request] = await tx.select().from(infoPackageDeliveries)
      .where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, input.requestId), eq(infoPackageDeliveries.status, "requested"), isNull(infoPackageDeliveries.erasedAt))).limit(1).for("update");
    if (!request) throw requestNotFound();
    const outcome = await requestInfoPackageSendInTransaction(tx, {
      businessId: input.businessId,
      packageId: request.packageId,
      email: input.email,
      firstName: input.firstName === undefined ? request.firstName : input.firstName,
      channel: "dashboard",
      request: "team",
      evidence: request.requestEvidence,
      callId: request.callId,
      conversationId: request.conversationId,
      receptionistId: request.receptionistId,
      contactId: request.contactId,
      requestedByUserId: input.actorUserId,
      locale: request.locale,
      auditEventType: "info_package.request_sent",
    });
    if (outcome.status === "queued") {
      const removed = await tx.delete(infoPackageDeliveries).where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, request.id), eq(infoPackageDeliveries.status, "requested"))).returning({ id: infoPackageDeliveries.id });
      // Gone meanwhile: throwing rolls the new send back with it.
      if (!removed.length) throw requestNotFound();
    }
    return outcome;
  }
  if (!input.packageId) throw failure("Choose a package to send.", 400, "invalid_package");
  const [call] = input.callId
    ? await tx.select({ conversationId: calls.conversationId, contactId: calls.contactId, receptionistId: calls.receptionistId, locale: conversations.locale })
      .from(calls)
      .leftJoin(conversations, and(eq(conversations.id, calls.conversationId), eq(conversations.businessId, calls.businessId)))
      .where(and(eq(calls.businessId, input.businessId), eq(calls.id, input.callId))).limit(1)
    : [];
  if (input.callId && !call) throw failure("That call was not found.", 404, "not_found");
  const contactId = input.contactId ?? call?.contactId ?? null;
  const [contact] = contactId ? await tx.select({ locale: contacts.preferredLocale }).from(contacts).where(and(eq(contacts.businessId, input.businessId), eq(contacts.id, contactId))).limit(1) : [];
  if (contactId && !contact) throw failure("That contact was not found.", 404, "not_found");
  const [business] = await tx.select({ locale: businesses.defaultLocale }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
  return await requestInfoPackageSendInTransaction(tx, {
    businessId: input.businessId,
    packageId: input.packageId,
    email: input.email,
    firstName: input.firstName,
    channel: "dashboard",
    request: "team",
    callId: input.callId ?? null,
    conversationId: call?.conversationId ?? null,
    receptionistId: call?.receptionistId ?? null,
    contactId,
    requestedByUserId: input.actorUserId,
    // The call's language first: it is the one the person spoke.
    locale: infoPackageEmailLocale(call?.locale ?? contact?.locale, business?.locale),
    auditEventType: "info_package.sent_by_hand",
  });
}

/** Removes a request that wasn't sent from the Sent tab, for good, with an audit row. */
export async function dismissInfoPackageRequestInTransaction(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string; deliveryId: string }): Promise<void> {
  const [removed] = await tx.delete(infoPackageDeliveries)
    .where(and(eq(infoPackageDeliveries.businessId, input.businessId), eq(infoPackageDeliveries.id, input.deliveryId), eq(infoPackageDeliveries.status, "requested")))
    .returning({ packageId: infoPackageDeliveries.packageId, callId: infoPackageDeliveries.callId });
  if (!removed) throw requestNotFound();
  await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.actorUserId, eventType: "info_package.request_dismissed", entityType: "info_package", entityId: removed.packageId, payload: { callId: removed.callId } });
}
