import { and, eq } from "drizzle-orm";

import { calls, conversations, withBusinessTransaction } from "@lobbystack/db";
import { infoPackagesEnabled, isUuid } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { requestInfoPackageSendInTransaction, type InfoPackageSendOutcome } from "./sending";

// A package email a receptionist asks for on a call, in a website chat or in
// a text conversation
// (docs/features/info-packages.md#offer-a-package-on-a-call-or-in-a-chat):
// the receptionist's sendInfoPackage tool comes here. The call or
// conversation names the contact, so a blocked one gets nothing and an empty
// email is filled, and its conversation, so one call, chat or text
// conversation sends two packages at most.

export type InfoPackageConversationRequest = {
  businessId: string;
  packageId: string;
  /** The address the person confirmed. */
  email: string;
  firstName?: string | undefined;
  /** The person asked for it, or said yes when the receptionist offered it. */
  request: "asked" | "accepted_offer";
  /** What the person said that asked for it, in their words. */
  evidence?: string | undefined;
  /** The language of the email's fixed words. */
  locale?: string | undefined;
  channel: "call" | "chat" | "text";
  callId?: string | undefined;
  conversationId?: string | undefined;
  /** The receptionist that answered, from its view of the snapshot. */
  receptionistId?: string | undefined;
};

/** Saves a package email the person asked for in a call, a chat or a text and queues it, or says why it can't go. */
export async function requestInfoPackageForConversation(context: DomainContext, input: InfoPackageConversationRequest): Promise<InfoPackageSendOutcome> {
  if (!infoPackagesEnabled()) return { status: "refused", reason: "packages_off" };
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [call] = input.callId && isUuid(input.callId)
      ? await tx.select({ conversationId: calls.conversationId, contactId: calls.contactId, receptionistId: calls.receptionistId }).from(calls).where(and(eq(calls.businessId, input.businessId), eq(calls.id, input.callId))).limit(1)
      : [];
    const [conversation] = !call && input.conversationId && isUuid(input.conversationId)
      ? await tx.select({ id: conversations.id, contactId: conversations.contactId, receptionistId: conversations.receptionistId }).from(conversations).where(and(eq(conversations.businessId, input.businessId), eq(conversations.id, input.conversationId))).limit(1)
      : [];
    const found = call ?? conversation;
    // Only a conversation the business's own call, chat or texts name is saved, and counted under the conversation's limits.
    const conversationId = call ? call.conversationId ?? undefined : conversation?.id;
    return await requestInfoPackageSendInTransaction(tx, {
      businessId: input.businessId,
      packageId: input.packageId,
      email: input.email,
      firstName: input.firstName,
      channel: input.channel,
      request: input.request,
      evidence: input.evidence,
      callId: call ? input.callId : undefined,
      conversationId,
      receptionistId: input.receptionistId ?? found?.receptionistId ?? undefined,
      contactId: found?.contactId ?? undefined,
      locale: input.locale,
    });
  });
}
