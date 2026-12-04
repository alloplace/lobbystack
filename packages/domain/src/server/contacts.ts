import { and, asc, count, desc, eq, ilike, isNotNull, or, sql, type SQL } from "drizzle-orm";

import { appointments, auditLogs, calls, contacts, conversations, enqueueOutbox, messages, searchPattern, services, smsConsentEvents, staff, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";

import { requireBusinessAdmin, requireBusinessMembership } from "../authz";
import { contactHistoryInTransaction, deleteCallInTransaction, isCallerOnlyContact } from "./callDeletion";
import { contactPasscodeStatusInTransaction } from "./contactPasscodes";
import type { DomainContext } from "./context";

/**
 * The business's contact for this phone, created when missing. A text and a
 * call (or two texts) from a new number can race here: the second insert waits
 * on the unique (business_id, phone) index, does nothing, and reads the row the
 * first one committed instead of failing the whole request.
 */
export async function findOrCreateContactByPhone(tx: DatabaseTransaction, input: { businessId: string; phone: string; name?: string | undefined }) {
  const columns = { id: contacts.id, smsConsentStatus: contacts.smsConsentStatus, operatorBlockedAt: contacts.operatorBlockedAt };
  const find = async () => (await tx.select(columns).from(contacts).where(and(eq(contacts.businessId, input.businessId), eq(contacts.phone, input.phone))).limit(1))[0];
  const found = await find();
  if (found) return { contact: found, created: false };
  const [inserted] = await tx.insert(contacts).values({ businessId: input.businessId, phone: input.phone, name: input.name }).onConflictDoNothing().returning(columns);
  if (inserted) return { contact: inserted, created: true };
  const raced = await find();
  if (!raced) throw new Error("Contact could not be created.");
  return { contact: raced, created: false };
}

/** Where a block or unblock came from, kept in its audit row. */
export type ContactBlockSource = "call_page" | "contacts" | "receptionist";

/**
 * Blocks or unblocks a contact in the caller's transaction, for a person on
 * the team (`userId`) or the receptionist (`userId` null). A phone contact is
 * one number per business, so this blocks the number: its calls are declined
 * before anyone answers (startCall) and its texts get no replies or alerts
 * (receiveInboundSms). Blocking again keeps the first time, and a request
 * that changes nothing writes nothing. A change writes an audit row naming
 * who and from where, an SMS consent event when a person changed a contact
 * with a number, as before, and refreshes other open dashboards: the contact
 * lists, and the call the block came from. Null when the business has no
 * such contact.
 */
export async function setContactBlockInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; contactId: string; blocked: boolean; userId: string | null; source: ContactBlockSource; callId?: string | undefined },
): Promise<{ contactId: string; blockedAt: Date | null; changed: boolean } | null> {
  const contact = (await tx.select({ id: contacts.id, phone: contacts.phone, blockedAt: contacts.operatorBlockedAt }).from(contacts).where(and(eq(contacts.id, input.contactId), eq(contacts.businessId, input.businessId))).limit(1).for("update"))[0];
  if (!contact) return null;
  if (input.blocked === (contact.blockedAt !== null)) return { contactId: contact.id, blockedAt: contact.blockedAt, changed: false };
  const now = new Date();
  const blockedAt = input.blocked ? now : null;
  await tx.update(contacts).set({ operatorBlockedAt: blockedAt, updatedAt: now }).where(and(eq(contacts.id, contact.id), eq(contacts.businessId, input.businessId)));
  if (input.userId !== null && contact.phone !== null) {
    await tx.insert(smsConsentEvents).values({ businessId: input.businessId, contactId: contact.id, phone: contact.phone, recipientType: "contact", action: input.blocked ? "manual_blocked" : "manual_unblocked", source: `operator:${input.userId}` });
  }
  // The number stays out of the payload: audit rows outlive the business.
  // The row takes the block's own time, not the transaction's start, so the
  // block in force finds its row (getCallDetail) and rows sort in the order
  // their row locks were taken.
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(input.userId !== null ? { actorUserId: input.userId } : {}), eventType: input.blocked ? "contact.blocked" : "contact.unblocked", entityType: "contact", entityId: contact.id, payload: { source: input.source, ...(input.callId ? { callId: input.callId } : {}) }, createdAt: now, updatedAt: now });
  const change = `${input.blocked ? "blocked" : "unblocked"}:${now.getTime()}`;
  // Contact lists refresh on conversation.updated, as when a contact is deleted.
  await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "contact", aggregateId: contact.id, dedupeKey: `contact:${contact.id}:${change}`, payload: { type: "conversation.updated", entityId: contact.id } });
  if (input.callId) {
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "call", aggregateId: input.callId, dedupeKey: `call:${input.callId}:caller:${change}`, payload: { type: "call.updated", entityId: input.callId } });
  }
  return { contactId: contact.id, blockedAt, changed: true };
}

/**
 * The stored channel values a contact used: call transports and conversation
 * channels. A call's conversation is always `voice`, so call transports decide
 * between phone and web calls. Website chats carry their contact on the
 * conversation, so a widget visitor linked to the contact later adds nothing.
 */
function contactChannelsSql(businessId: string) {
  return sql<string[]>`array(
    select "channel_calls"."transport" from "calls" as "channel_calls" where "channel_calls"."contact_id" = "contacts"."id" and "channel_calls"."business_id" = ${businessId}
    union
    select "channel_conversations"."channel" from "conversations" as "channel_conversations" where "channel_conversations"."contact_id" = "contacts"."id" and "channel_conversations"."business_id" = ${businessId} and "channel_conversations"."channel" <> 'voice'
    order by 1
  )`;
}

/**
 * A contact's conversation ids. Website chats count only when the conversation
 * itself names the contact: the link is set when the chat starts or when its
 * visitor first identifies, and never follows the visitor to a later contact.
 */
function contactConversationIdsSql(businessId: string, contactId: SQL) {
  return sql`(select "owned_conversations"."id" from "conversations" as "owned_conversations" where "owned_conversations"."business_id" = ${businessId} and "owned_conversations"."contact_id" = ${contactId})`;
}

export async function listContacts(
  context: DomainContext,
  input: { userId: string; businessId: string; search?: string; limit?: number; offset?: number; /** Only blocked contacts. */ blocked?: boolean },
) {
  return await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessMembership(tx, input);
    const limit = Math.min(Math.max(Math.trunc(input.limit ?? 50), 1), 100);
    const offset = Math.max(Math.trunc(input.offset ?? 0), 0);
    const search = input.search?.trim();
    const filter = and(eq(contacts.businessId, input.businessId), ...(search ? [or(...[contacts.name, contacts.phone, contacts.email].map((column) => ilike(column, searchPattern(search))))!] : []), ...(input.blocked ? [isNotNull(contacts.operatorBlockedAt)] : []));
    const contactConversationIds = contactConversationIdsSql(input.businessId, sql`"contacts"."id"`);
    // Match the original contact activity order; profile edits are not interactions.
    const lastInteractionAt = sql<Date>`greatest(
      ${contacts.createdAt},
      (select max("activity_calls"."started_at") from "calls" as "activity_calls" where "activity_calls"."contact_id" = "contacts"."id" and "activity_calls"."business_id" = ${input.businessId}),
      (select max("activity_messages"."created_at") from "messages" as "activity_messages" where "activity_messages"."business_id" = ${input.businessId} and "activity_messages"."conversation_id" in ${contactConversationIds}),
      (select max("activity_appointments"."starts_at") from "appointments" as "activity_appointments" where "activity_appointments"."contact_id" = "contacts"."id" and "activity_appointments"."business_id" = ${input.businessId} and "activity_appointments"."starts_at" <= now())
    )`;
    const rows = await tx.select({
      id: contacts.id,
      name: contacts.name,
      phone: contacts.phone,
      email: contacts.email,
      timezone: contacts.timezone,
      preferredLocale: contacts.preferredLocale,
      smsConsentStatus: contacts.smsConsentStatus,
      smsConsentUpdatedAt: contacts.smsConsentUpdatedAt,
      smsConsentSource: contacts.smsConsentSource,
      operatorBlockedAt: contacts.operatorBlockedAt,
      createdAt: contacts.createdAt,
      updatedAt: contacts.updatedAt,
      lastInteractionAt,
      callCount: sql<number>`(select count(*) from "calls" as "contact_calls" where "contact_calls"."contact_id" = "contacts"."id" and "contact_calls"."business_id" = ${input.businessId})`,
      messageCount: sql<number>`(select count(*) from "messages" as "contact_messages" where "contact_messages"."business_id" = ${input.businessId} and "contact_messages"."conversation_id" in ${contactConversationIds})`,
      appointmentCount: sql<number>`(select count(*) from "appointments" as "contact_appointments" where "contact_appointments"."contact_id" = "contacts"."id" and "contact_appointments"."business_id" = ${input.businessId})`,
      channels: contactChannelsSql(input.businessId),
    }).from(contacts).where(filter).orderBy(desc(lastInteractionAt), asc(contacts.id)).limit(limit + 1).offset(offset);
    const total = await tx.select({ count: count() }).from(contacts).where(filter);
    return { contacts: rows.slice(0, limit), pagination: { limit, offset, total: Number(total[0]?.count ?? 0), hasNext: rows.length > limit } };
  });
}

export async function getContactDetail(
  context: DomainContext,
  input: { userId: string; businessId: string; contactId: string },
) {
  return await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessMembership(tx, input);
    const found = (await tx.select({ contact: contacts, channels: contactChannelsSql(input.businessId) }).from(contacts).where(and(eq(contacts.id, input.contactId), eq(contacts.businessId, input.businessId))).limit(1))[0];
    if (!found) return { contact: null, channels: [], passcode: null, calls: [], messages: [], appointments: [], activityCounts: { calls: 0, messages: 0, appointments: 0, conversations: 0 } };
    const { contact, channels } = found;
    const contactConversationIds = contactConversationIdsSql(input.businessId, sql`${input.contactId}::uuid`);
    const contactMessages = and(eq(messages.businessId, input.businessId), sql`${messages.conversationId} in ${contactConversationIds}`);
    // Archived calls stay in the contact's history, marked, so their pages can be reached to restore them.
    const recentCalls = await tx.select({ id: calls.id, status: calls.status, disposition: calls.disposition, transport: calls.transport, startedAt: calls.startedAt, endedAt: calls.endedAt, providerDurationSeconds: calls.providerDurationSeconds, archivedAt: calls.archivedAt }).from(calls).where(and(eq(calls.businessId, input.businessId), eq(calls.contactId, input.contactId))).orderBy(desc(calls.startedAt)).limit(25);
    const recentMessages = await tx.select({ id: messages.id, conversationId: messages.conversationId, direction: messages.direction, channel: messages.channel, body: messages.body, status: messages.status, createdAt: messages.createdAt }).from(messages).where(contactMessages).orderBy(desc(messages.createdAt)).limit(50);
    const recentAppointments = await tx.select({ id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt, timezone: appointments.timezone, status: appointments.status, sourceChannel: appointments.sourceChannel, calendarSyncState: appointments.calendarSyncState, serviceName: services.name, staffName: staff.name }).from(appointments).innerJoin(services, and(eq(services.id, appointments.serviceId), eq(services.businessId, input.businessId))).innerJoin(staff, and(eq(staff.id, appointments.staffId), eq(staff.businessId, input.businessId))).where(and(eq(appointments.businessId, input.businessId), eq(appointments.contactId, input.contactId))).orderBy(desc(appointments.startsAt)).limit(25);
    const callCount = await tx.select({ count: count() }).from(calls).where(and(eq(calls.businessId, input.businessId), eq(calls.contactId, input.contactId)));
    const messageCount = await tx.select({ count: count() }).from(messages).where(contactMessages);
    const appointmentCount = await tx.select({ count: count() }).from(appointments).where(and(eq(appointments.businessId, input.businessId), eq(appointments.contactId, input.contactId)));
    const conversationCount = await tx.select({ count: count() }).from(conversations).where(and(eq(conversations.businessId, input.businessId), sql`${conversations.id} in ${contactConversationIds}`));
    // Whether the contact has a keypad PIN, never the PIN or its hash.
    const passcode = await contactPasscodeStatusInTransaction(tx, { businessId: input.businessId, contactId: input.contactId });
    return { contact, channels, passcode, calls: recentCalls, messages: recentMessages, appointments: recentAppointments, activityCounts: { calls: Number(callCount[0]?.count ?? 0), messages: Number(messageCount[0]?.count ?? 0), appointments: Number(appointmentCount[0]?.count ?? 0), conversations: Number(conversationCount[0]?.count ?? 0) } };
  });
}

/**
 * Deletes a contact for the dashboard, owners and admins only. A caller-only
 * contact (isCallerOnlyContact: a website caller, or a phone caller whose
 * number was hidden) goes with its calls, which deleteCallInTransaction
 * deletes for good and which must all have ended. Any other contact, and a
 * caller-only one with a chat or an appointment, is refused with 409
 * `contact_has_history` while calls, conversations or appointments point at
 * it, so its history stays complete. False when the business has no such
 * contact.
 */
export async function deleteContact(
  context: DomainContext,
  input: { userId: string; businessId: string; contactId: string },
): Promise<boolean> {
  return await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async tx => {
    await requireBusinessAdmin(tx, input);
    const contact = (await tx.select({ id: contacts.id, phone: contacts.phone, email: contacts.email }).from(contacts).where(and(eq(contacts.id, input.contactId), eq(contacts.businessId, input.businessId))).limit(1).for("update"))[0];
    if (!contact) return false;
    const ownCalls = isCallerOnlyContact(contact) ? await tx.select({ id: calls.id }).from(calls).where(and(eq(calls.businessId, input.businessId), eq(calls.contactId, contact.id))) : [];
    for (const call of ownCalls) await deleteCallInTransaction(tx, { businessId: input.businessId, callId: call.id, userId: input.userId, source: "contact", deleteEmptyContact: false });
    const history = await contactHistoryInTransaction(tx, { businessId: input.businessId, contactId: contact.id });
    if (history.calls || history.conversations || history.appointments) {
      throw Object.assign(new Error("This contact can't be deleted while it has calls, conversations or appointments."), { status: 409, code: "contact_has_history" });
    }
    await tx.delete(contacts).where(and(eq(contacts.id, input.contactId), eq(contacts.businessId, input.businessId)));
    await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.userId, eventType: "contact.deleted", entityType: "contact", entityId: contact.id, payload: { source: "contacts", calls: ownCalls.length } });
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "contact", aggregateId: input.contactId, dedupeKey: `contact:${input.contactId}:deleted`, payload: { type: "conversation.updated", entityId: input.contactId } });
    return true;
  });
}
