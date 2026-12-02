import { and, eq, ne, or, sql } from "drizzle-orm";

import { appointments, auditLogs, calls, contacts, conversationSessions, conversations, enqueueOutbox, inboxItems, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";

import { requireBusinessAdmin } from "../authz";
import type { DomainContext } from "./context";

// Deleting a call for good, from its page or with its caller's contact (docs/features/calls.md#delete-a-call).

/** Statuses a call keeps until it ends, as resolveCallStatus (callEvents.ts) and voiceRecovery.ts read them. */
const LIVE_CALL_STATUSES = new Set(["started", "in_progress", "open", "allocating"]);

/** Where a call was deleted from, kept in its audit row. */
export type CallDeletionSource = "call_page" | "contact";

/**
 * What still points at a contact: its calls, its conversations, chats of the
 * website visitors linked to it included, so a chat not yet attributed keeps
 * the contact and its visitor link in place, and its appointments.
 */
export async function contactHistoryInTransaction(tx: DatabaseTransaction, input: { businessId: string; contactId: string }): Promise<{ calls: boolean; conversations: boolean; appointments: boolean }> {
  const linkedCalls = await tx.select({ id: calls.id }).from(calls).where(and(eq(calls.businessId, input.businessId), eq(calls.contactId, input.contactId))).limit(1);
  const linkedConversations = await tx.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.businessId, input.businessId), or(eq(conversations.contactId, input.contactId), sql`${conversations.widgetVisitorId} in (select "linked_visitors"."id" from "widget_visitors" as "linked_visitors" where "linked_visitors"."business_id" = ${input.businessId} and "linked_visitors"."contact_id" = ${input.contactId})`))).limit(1);
  const linkedAppointments = await tx.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.businessId, input.businessId), eq(appointments.contactId, input.contactId))).limit(1);
  return { calls: linkedCalls.length > 0, conversations: linkedConversations.length > 0, appointments: linkedAppointments.length > 0 };
}

/**
 * Whether a contact has no phone number and no email address. Only a call
 * makes one (startCall: a website call, or a phone call from a hidden
 * number, each gets its own), and no later call, text or chat can find it,
 * so the call is all it ever holds.
 */
export function isCallerOnlyContact(contact: { phone: string | null; email: string | null }): boolean {
  return contact.phone === null && contact.email === null;
}

/**
 * Deletes an ended call for good, in the caller's transaction: the call with
 * its transcript and AI traces, its follow-ups, and its conversation, which
 * holds its summary and the messages taken during it. A conversation another
 * call shares, or one that isn't a call's, keeps all but this call's session.
 * The worker deletes the recording's file (privacy.deleteRecording). The
 * call's usage, cost records and audit rows stay, so billing doesn't change.
 * With `deleteEmptyContact`, a caller-only contact (isCallerOnlyContact) goes
 * too once nothing else points at it. Refuses with 409 `call_in_progress` a
 * call that hasn't ended, whose minutes are still being counted. Null when
 * the business has no such call.
 */
export async function deleteCallInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; callId: string; userId: string; source: CallDeletionSource; deleteEmptyContact: boolean },
): Promise<{ callId: string; contactId: string | null; contactDeleted: boolean } | null> {
  const call = (await tx.select({ id: calls.id, contactId: calls.contactId, conversationId: calls.conversationId, status: calls.status, endedAt: calls.endedAt, transport: calls.transport, recordingObjectId: calls.recordingObjectId }).from(calls).where(and(eq(calls.id, input.callId), eq(calls.businessId, input.businessId))).limit(1).for("update"))[0];
  if (!call) return null;
  if (call.endedAt === null && LIVE_CALL_STATUSES.has(call.status)) {
    throw Object.assign(new Error("This call is still going on. It can be deleted once it ends."), { status: 409, code: "call_in_progress" });
  }
  // The file goes after the commit; the job finds it by its own ID once no call holds it (deleteCallRecording).
  if (call.recordingObjectId) {
    await enqueueOutbox(tx, { topic: "privacy.deleteRecording", businessId: input.businessId, aggregateType: "call", aggregateId: call.id, dedupeKey: `call:${call.id}:deleted:recording:${call.recordingObjectId}`, payload: { callId: call.id, objectId: call.recordingObjectId, source: "manual" } });
  }
  await tx.delete(inboxItems).where(and(eq(inboxItems.businessId, input.businessId), eq(inboxItems.relatedCallId, call.id)));
  if (call.conversationId) {
    // Every call starts a voice conversation of its own (startCall), so this one normally goes whole.
    const conversation = (await tx.select({ channel: conversations.channel }).from(conversations).where(and(eq(conversations.id, call.conversationId), eq(conversations.businessId, input.businessId))).limit(1))[0];
    const shared = await tx.select({ id: calls.id }).from(calls).where(and(eq(calls.businessId, input.businessId), eq(calls.conversationId, call.conversationId), ne(calls.id, call.id))).limit(1);
    if (conversation?.channel === "voice" && !shared.length) {
      await tx.delete(conversations).where(and(eq(conversations.id, call.conversationId), eq(conversations.businessId, input.businessId)));
    }
  }
  // Left behind only in a conversation that stays.
  await tx.delete(conversationSessions).where(and(eq(conversationSessions.businessId, input.businessId), eq(conversationSessions.callId, call.id)));
  await tx.delete(calls).where(and(eq(calls.id, call.id), eq(calls.businessId, input.businessId)));

  let contactDeleted = false;
  if (call.contactId && input.deleteEmptyContact) {
    const contact = (await tx.select({ phone: contacts.phone, email: contacts.email }).from(contacts).where(and(eq(contacts.id, call.contactId), eq(contacts.businessId, input.businessId))).limit(1).for("update"))[0];
    const history = contact && isCallerOnlyContact(contact) ? await contactHistoryInTransaction(tx, { businessId: input.businessId, contactId: call.contactId }) : null;
    if (history && !history.calls && !history.conversations && !history.appointments) {
      await tx.delete(contacts).where(and(eq(contacts.id, call.contactId), eq(contacts.businessId, input.businessId)));
      await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.userId, eventType: "contact.deleted", entityType: "contact", entityId: call.contactId, payload: { source: input.source, callId: call.id } });
      contactDeleted = true;
    }
  }
  // IDs and the kind of call only: audit rows outlive the business.
  await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.userId, eventType: "call.deleted", entityType: "call", entityId: call.id, payload: { source: input.source, transport: call.transport, ...(call.contactId ? { contactId: call.contactId } : {}), ...(contactDeleted ? { contactDeleted: true } : {}) } });
  // Other open dashboards drop the call from their lists, and the contact lists refresh.
  await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "call", aggregateId: call.id, dedupeKey: `call:${call.id}:deleted`, payload: { type: "call.updated", entityId: call.id, deleted: true } });
  if (call.contactId) {
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "contact", aggregateId: call.contactId, dedupeKey: `contact:${call.contactId}:call:${call.id}:deleted`, payload: { type: "conversation.updated", entityId: call.contactId } });
  }
  return { callId: call.id, contactId: call.contactId, contactDeleted };
}

/**
 * Deletes an ended call from its page (deleteCallInTransaction), owners and
 * admins only, as archiving is. A caller-only contact with nothing left goes
 * with it. Null when the business has no such call.
 */
export async function deleteCall(
  context: DomainContext,
  input: { userId: string; businessId: string; callId: string },
): Promise<{ callId: string; contactId: string | null; contactDeleted: boolean } | null> {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    return await deleteCallInTransaction(tx, { ...input, source: "call_page", deleteEmptyContact: true });
  });
}
