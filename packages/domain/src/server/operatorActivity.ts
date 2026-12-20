import { and, asc, desc, eq, gte, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import { appointments, calls, contacts, conversations, services, staff, type DatabaseTransaction } from "@lobbystack/db";
import { isTextRepliesEnabled } from "@lobbystack/shared";

import { loadTextReplyModeInTransaction } from "./textReplies/settings";

/**
 * Lists for the operator dashboard. Each row carries the contact's name, phone,
 * and email plus the channel, so the dashboard can label contacts without a
 * saved name. Callers run these inside an operator business transaction.
 */

/** The most recent calls for the home page, leaving out archived ones. */
export async function listRecentCalls(tx: DatabaseTransaction, businessId: string, limit = 5) {
  return await tx.select({
    id: calls.id,
    startedAt: calls.startedAt,
    status: calls.status,
    transport: calls.transport,
    providerDurationSeconds: calls.providerDurationSeconds,
    endedAt: calls.endedAt,
    contactName: contacts.name,
    contactPhone: contacts.phone,
    contactEmail: contacts.email,
  }).from(calls).leftJoin(contacts, eq(calls.contactId, contacts.id)).where(and(eq(calls.businessId, businessId), isNull(calls.archivedAt))).orderBy(desc(calls.startedAt)).limit(limit);
}

/**
 * Conversations the team has taken over, newest first, for Action required on
 * the home page. Closing a conversation ends its take-over; the status check
 * also drops ones closed before that. Archived ones are left out. A text
 * conversation counts only while the receptionist answers its texts (the
 * deployment's AI_TEXT_REPLIES_ENABLED, the business's Answer texts and the
 * answering receptionist's own switch), or while the customer waits for a
 * person: otherwise every text is the team's to answer, and one handed over
 * before replies went off needs nothing more than the others.
 */
export async function listHandoffConversations(tx: DatabaseTransaction, businessId: string, limit = 6) {
  const repliesOn = isTextRepliesEnabled(process.env) && await loadTextReplyModeInTransaction(tx, { businessId }) !== "off";
  const receptionistAnswersTexts = repliesOn
    ? sql`coalesce((select switch.answers from public.text_reply_receptionists switch where switch.business_id = ${conversations.businessId} and switch.receptionist_id = app.effective_receptionist(${conversations.businessId}, ${conversations.receptionistId})), true)`
    : sql`false`;
  return await tx.select({
    id: conversations.id,
    contactName: contacts.name,
    summary: conversations.summary,
    currentIntent: conversations.currentIntent,
    updatedAt: conversations.updatedAt,
  }).from(conversations).leftJoin(contacts, eq(conversations.contactId, contacts.id)).where(and(
    eq(conversations.businessId, businessId),
    eq(conversations.automationState, "human_handoff"),
    eq(conversations.status, "open"),
    isNull(conversations.archivedAt),
    or(ne(conversations.channel, "sms"), isNotNull(conversations.teamRequestedAt), receptionistAnswersTexts),
  )).orderBy(desc(conversations.updatedAt)).limit(limit);
}

/** The next appointments that start at or after `from` and aren't cancelled, for the home page. */
export async function listUpcomingAppointments(tx: DatabaseTransaction, businessId: string, from: Date, limit = 5) {
  return await tx.select({
    id: appointments.id,
    startsAt: appointments.startsAt,
    timezone: appointments.timezone,
    status: appointments.status,
    sourceChannel: appointments.sourceChannel,
    contactName: contacts.name,
    contactPhone: contacts.phone,
    contactEmail: contacts.email,
    serviceName: services.name,
    staffName: staff.name,
  }).from(appointments).leftJoin(contacts, eq(appointments.contactId, contacts.id)).leftJoin(services, eq(appointments.serviceId, services.id)).leftJoin(staff, eq(appointments.staffId, staff.id)).where(and(eq(appointments.businessId, businessId), ne(appointments.status, "canceled"), gte(appointments.startsAt, from))).orderBy(appointments.startsAt).limit(limit);
}

/** Appointments that have not ended by `now` and aren't cancelled, for the appointments page. */
export async function listCurrentAppointments(tx: DatabaseTransaction, businessId: string, now: Date, limit = 100) {
  return await tx.select({
    id: appointments.id,
    startsAt: appointments.startsAt,
    endsAt: appointments.endsAt,
    timezone: appointments.timezone,
    status: appointments.status,
    sourceChannel: appointments.sourceChannel,
    calendarSyncState: appointments.calendarSyncState,
    contactName: contacts.name,
    contactPhone: contacts.phone,
    contactEmail: contacts.email,
    serviceName: services.name,
    staffName: staff.name,
  })
    .from(appointments)
    .innerJoin(contacts, eq(contacts.id, appointments.contactId))
    .innerJoin(services, eq(services.id, appointments.serviceId))
    .innerJoin(staff, eq(staff.id, appointments.staffId))
    .where(and(eq(appointments.businessId, businessId), ne(appointments.status, "canceled"), gte(appointments.endsAt, now)))
    .orderBy(asc(appointments.startsAt))
    .limit(limit);
}
