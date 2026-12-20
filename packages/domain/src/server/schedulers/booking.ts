import { createHash } from "node:crypto";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { DateTime } from "luxon";

import { appointments, auditLogs, contacts, enqueueOutbox, schedulerBookings, schedulerConnections, staff, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import type { SchedulerBooking } from "@lobbystack/providers/schedulers/types";
import { SchedulerError } from "@lobbystack/providers/schedulers/types";
import type { AvailabilitySlot } from "@lobbystack/shared";

import { BookingUnavailableError } from "../../availability";
import type { ApiAudit } from "../appointmentChangeAudit";
import { recordCallOutcomeInTransaction } from "../callOutcome";
import { findOrCreateContactByPhone } from "../contacts";
import { recordSmsConsentAnswerInTransaction, type SmsConsentAnswer } from "../contactSmsConsent";
import type { DomainContext } from "../context";
import { emitWebhookEventInTransaction } from "../publicApi/webhooks";
import { schedulerLabel, withSchedulerToken, type SchedulerRoute } from "./access";

/**
 * Booking a service that books in a scheduler needs the person's email
 * address, and none was given (`missing`) or the one given can't be an
 * address (`incomplete`), as when a caller's spelling was misheard.
 */
export class SchedulerEmailRequiredError extends Error {
  constructor(readonly provider: string, readonly problem: "missing" | "incomplete" = "missing") {
    super(problem === "missing" ? `${schedulerLabel(provider)} needs the person's email address to book this service.` : `${schedulerLabel(provider)} needs a complete email address to book this service.`);
    this.name = "SchedulerEmailRequiredError";
  }
}

// Loose on purpose: the scheduler checks the rest. It catches what speech
// gets wrong, such as "ana at example dot com" or a missing domain.
const PLAIN_EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** Whether an email address given for a booking could be one, as a scheduler that needs one takes it. */
export function isPlainEmailAddress(address: string): boolean {
  return PLAIN_EMAIL.test(address);
}

const target = (route: SchedulerRoute, businessId: string) => ({ businessId, connectionId: route.connectionId, provider: route.provider });

function unavailable(route: SchedulerRoute): BookingUnavailableError {
  return new BookingUnavailableError("scheduler_unavailable", `${schedulerLabel(route.provider)} can't take bookings right now.`);
}

// A day's open times, kept briefly: a call asks for a day's times and then
// books one of them within seconds. A refused booking always asks again.
const OPEN_TIMES_TTL_MS = 45_000;
const OPEN_TIMES_LIMIT = 500;
const openTimesCache = new Map<string, { expiresAt: number; times: Promise<string[]> }>();

/** Forgets cached open times. For tests. */
export function clearSchedulerOpenTimesCache(): void {
  openTimesCache.clear();
}

/**
 * Forgets a connection's cached open times once LobbyStack books, moves or
 * cancels there, or hears that a time is taken, so the next caller isn't
 * offered a time that just went or kept from one that just opened. Other
 * processes keep theirs until they expire.
 */
export function forgetSchedulerOpenTimes(connectionId: string): void {
  for (const key of openTimesCache.keys()) if (key.startsWith(`${connectionId}:`)) openTimesCache.delete(key);
}

/**
 * The route's open start times from startsAt up to endsAt, in UTC ISO. A
 * scheduler that can't answer, or a connection that needs connecting again,
 * reads as scheduler_unavailable, for every caller sharing the read. With
 * `rescheduleBookingId`, the times for moving that booking, which nobody
 * else shares.
 */
export async function schedulerOpenTimes(context: DomainContext, route: SchedulerRoute, input: { businessId: string; startsAt: string; endsAt: string; fresh?: boolean; rescheduleBookingId?: string }): Promise<string[]> {
  if (route.connectionStatus !== "connected") throw unavailable(route);
  const settle = async (times: Promise<string[]>, key?: string) => {
    try {
      return (await times).filter((start) => Date.parse(start) > Date.now());
    } catch (error) {
      if (key && openTimesCache.get(key)?.times === times) openTimesCache.delete(key);
      if (error instanceof SchedulerError) throw unavailable(route);
      throw error;
    }
  };
  const read = () => withSchedulerToken(context, target(route, input.businessId), async (client, accessToken) => await client.listOpenTimes({
    accessToken, eventTypeId: route.eventTypeId, startsAt: input.startsAt, endsAt: input.endsAt,
    ...(input.rescheduleBookingId ? { rescheduleBookingId: input.rescheduleBookingId } : {}),
  }));
  if (input.rescheduleBookingId) return await settle(read());
  const key = `${route.connectionId}:${route.eventTypeId}:${input.startsAt}:${input.endsAt}`;
  const now = Date.now();
  const cached = input.fresh ? undefined : openTimesCache.get(key);
  if (cached && cached.expiresAt > now) return await settle(cached.times, key);
  if (openTimesCache.size >= OPEN_TIMES_LIMIT) {
    for (const [entryKey, entry] of openTimesCache) if (entry.expiresAt <= now) openTimesCache.delete(entryKey);
    if (openTimesCache.size >= OPEN_TIMES_LIMIT) openTimesCache.delete(openTimesCache.keys().next().value!);
  }
  const times = read();
  openTimesCache.set(key, { expiresAt: now + OPEN_TIMES_TTL_MS, times });
  return await settle(times, key);
}

/** The local day around a time in the business's zone, as the window open times are asked for. */
export function localDayWindow(startsAt: string, timezone: string): { startsAt: string; endsAt: string } | undefined {
  const local = DateTime.fromISO(startsAt, { zone: "utc" }).setZone(timezone);
  if (!local.isValid) return undefined;
  const day = local.startOf("day");
  return { startsAt: day.toUTC().toISO()!, endsAt: day.plus({ days: 1 }).toUTC().toISO()! };
}

/**
 * A local day's open times in the scheduler, nearest the preferred time
 * first, up to `limit`: the receptionist's day. A day without any is "taken"
 * (closed and fully booked look the same from outside the scheduler).
 */
export async function schedulerDayOpenings(context: DomainContext, route: SchedulerRoute, input: { businessId: string; date: string; timezone: string; limit: number; preferredMinutes?: number }): Promise<{ openings: string[]; reason?: "taken" | "scheduler_unavailable" }> {
  const day = DateTime.fromISO(`${input.date}T00:00:00`, { zone: input.timezone });
  if (!day.isValid) return { openings: [], reason: "taken" };
  let times: string[];
  try {
    times = await schedulerOpenTimes(context, route, { businessId: input.businessId, startsAt: day.toUTC().toISO()!, endsAt: day.plus({ days: 1 }).toUTC().toISO()! });
  } catch (error) {
    if (error instanceof BookingUnavailableError) return { openings: [], reason: "scheduler_unavailable" };
    throw error;
  }
  const minutes = (start: string) => { const local = DateTime.fromISO(start, { zone: "utc" }).setZone(input.timezone); return local.hour * 60 + local.minute; };
  const preferred = input.preferredMinutes;
  const openings = preferred === undefined ? times.slice(0, input.limit) : [...times].sort((left, right) => Math.abs(minutes(left) - preferred) - Math.abs(minutes(right) - preferred) || left.localeCompare(right)).slice(0, input.limit);
  return openings.length ? { openings } : { openings, reason: "taken" };
}

/**
 * Open times on `days` local days from `startDate`, asked a week at a time:
 * the availability API's range, or with `first` the public page's next
 * opening, which stops at the first week that has one.
 */
export async function schedulerOpenings(context: DomainContext, route: SchedulerRoute, input: { businessId: string; timezone: string; startDate: string; days: number; first?: boolean }): Promise<string[]> {
  const start = DateTime.fromISO(`${input.startDate}T00:00:00`, { zone: input.timezone });
  if (!start.isValid) return [];
  const end = start.plus({ days: input.days });
  const times: string[] = [];
  for (let from = start; from < end && !(input.first && times.length); from = from.plus({ days: 7 })) {
    const to = DateTime.min(from.plus({ days: 7 }), end);
    times.push(...await schedulerOpenTimes(context, route, { businessId: input.businessId, startsAt: from.toUTC().toISO()!, endsAt: to.toUTC().toISO()! }));
  }
  return times;
}

/**
 * Whether one time is open in the scheduler, in the shape checkAvailability
 * answers in. `rescheduleBookingId` names the booking a move would change.
 */
export async function checkSchedulerTime(context: DomainContext, route: SchedulerRoute, input: { businessId: string; startsAt: string; timezone: string; fresh?: boolean; rescheduleBookingId?: string }): Promise<{ slots: AvailabilitySlot[]; reason?: "taken" | "scheduler_unavailable" }> {
  const start = Date.parse(input.startsAt);
  const window = localDayWindow(input.startsAt, input.timezone);
  if (!Number.isFinite(start) || !window) throw new Error("A valid appointment time is required.");
  let times: string[];
  try {
    times = await schedulerOpenTimes(context, route, { businessId: input.businessId, ...window, ...(input.fresh ? { fresh: true } : {}), ...(input.rescheduleBookingId ? { rescheduleBookingId: input.rescheduleBookingId } : {}) });
  } catch (error) {
    if (error instanceof BookingUnavailableError) return { slots: [], reason: "scheduler_unavailable" };
    throw error;
  }
  if (!times.some((time) => Date.parse(time) === start)) return { slots: [], reason: "taken" };
  const startsAt = new Date(start).toISOString();
  return { slots: [{ staffId: route.placeholderStaffId ?? "", serviceId: route.serviceId, startsAt, endsAt: new Date(start + route.durationMinutes * 60_000).toISOString() }] };
}

/**
 * Why the scheduler refused a booking or a move: a time it no longer offers
 * is taken; anything else, or a scheduler that didn't answer, leaves the
 * booking to the team.
 */
export async function schedulerRefusal(context: DomainContext, route: SchedulerRoute, input: { businessId: string; startsAt: string; timezone: string; rescheduleBookingId?: string }, error: unknown): Promise<unknown> {
  if (!(error instanceof SchedulerError)) return error;
  if (error.kind !== "rejected") return unavailable(route);
  // What this process remembered of the scheduler's times is out of date.
  forgetSchedulerOpenTimes(route.connectionId);
  const check = await checkSchedulerTime(context, route, { businessId: input.businessId, startsAt: input.startsAt, timezone: input.timezone, fresh: true, ...(input.rescheduleBookingId ? { rescheduleBookingId: input.rescheduleBookingId } : {}) }).catch(() => undefined);
  return new BookingUnavailableError(check && !check.slots.length && check.reason === "taken" ? "taken" : "scheduler_unavailable", check?.reason === "taken" ? "That appointment time is no longer available." : `${schedulerLabel(route.provider)} refused the booking.`);
}

/**
 * The staff entry copies of a connection's bookings carry: inactive, so
 * LobbyStack never offers it, named after the scheduler, which picks the
 * host. Made on first need, as when the one it had was removed.
 */
export async function ensurePlaceholderStaffInTransaction(tx: DatabaseTransaction, input: { businessId: string; connectionId: string; provider: string; timezone: string }): Promise<string> {
  const [connection] = await tx.select({ placeholderStaffId: schedulerConnections.placeholderStaffId }).from(schedulerConnections).where(and(eq(schedulerConnections.id, input.connectionId), eq(schedulerConnections.businessId, input.businessId))).limit(1).for("update");
  if (connection?.placeholderStaffId) return connection.placeholderStaffId;
  const [entry] = await tx.insert(staff).values({ businessId: input.businessId, name: schedulerLabel(input.provider), timezone: input.timezone, active: false }).returning({ id: staff.id });
  if (!entry) throw new Error("The scheduler's staff entry could not be created.");
  await tx.update(schedulerConnections).set({ placeholderStaffId: entry.id, updatedAt: new Date() }).where(and(eq(schedulerConnections.id, input.connectionId), eq(schedulerConnections.businessId, input.businessId)));
  return entry.id;
}

export type SchedulerBookingInput = {
  businessId: string;
  userId?: string | undefined;
  /** Refused: the scheduler picks the host. */
  preferredStaffId?: string | undefined;
  startsAt: string;
  timezone: string;
  contactPhone: string;
  contactName?: string | undefined;
  contactEmail?: string | undefined;
  sourceChannel: string;
  callId?: string | undefined;
  smsConsent?: SmsConsentAnswer | undefined;
  apiAudit?: ApiAudit | undefined;
};

/**
 * Books in the scheduler first, outside any transaction, then records
 * LobbyStack's copy: the appointment, carrying the connection's staff entry,
 * and the scheduler's ids. bookAppointment, which routes here, has checked
 * the user. The scheduler confirms and reminds by email, so the copy queues
 * no texts. A copy that can't be recorded cancels the scheduler's booking,
 * so nobody holds a time LobbyStack doesn't know about, and so does a copy
 * recorded on a transaction that then doesn't commit, as an API request's
 * with an Idempotency-Key (`onRollback`).
 */
export async function bookInScheduler(context: DomainContext, route: SchedulerRoute, input: SchedulerBookingInput): Promise<{ appointmentId: string; contactId: string; staffId: string; bookedIn: SchedulerRoute["provider"] }> {
  if (input.preferredStaffId) throw new BookingUnavailableError("no_staff", `${schedulerLabel(route.provider)} picks who takes this service, so it can't be booked with a staff member.`);
  if (route.connectionStatus !== "connected") throw unavailable(route);
  const given = input.contactEmail?.trim() || undefined;
  // An address the scheduler would refuse: asked for again where it's needed, else left out.
  if (given && !isPlainEmailAddress(given) && route.needsEmail) throw new SchedulerEmailRequiredError(route.provider, "incomplete");
  const email = given && isPlainEmailAddress(given) ? given : undefined;
  if (route.needsEmail && !email) throw new SchedulerEmailRequiredError(route.provider);
  const name = input.contactName?.trim() || await contactNameOf(context, input) || "Customer";
  const startsAt = new Date(input.startsAt).toISOString();
  const attendee = { name, ...(email ? { email } : {}), phone: input.contactPhone, timezone: input.timezone };
  let booking: SchedulerBooking;
  try {
    booking = await withSchedulerToken(context, target(route, input.businessId), async (client, accessToken) => await client.book({
      accessToken,
      eventTypeId: route.eventTypeId,
      startsAt,
      durationMinutes: route.durationMinutes,
      attendee,
      details: route.details,
    }));
  } catch (error) {
    // A booking call that didn't answer, or answered oddly, may still have booked: look before saying it failed.
    const found = error instanceof SchedulerError && error.kind === "unavailable" ? await bookingMadeAnyway(context, route, input.businessId, { startsAt, name, ...(email ? { email } : {}) }) : null;
    if (!found) throw await schedulerRefusal(context, route, input, error);
    booking = found;
  }
  forgetSchedulerOpenTimes(route.connectionId);
  const made = booking;
  const cancelThere = async () => {
    await withSchedulerToken(context, target(route, input.businessId), async (client, accessToken) => await client.cancel({ accessToken, bookingId: made.id, reason: "The booking could not be completed." })).catch(() => undefined);
    forgetSchedulerOpenTimes(route.connectionId);
  };
  let copy: Awaited<ReturnType<typeof recordSchedulerCopy>>;
  try {
    copy = await recordSchedulerCopy(context, route, input, booking, email);
  } catch (error) {
    await cancelThere();
    throw error;
  }
  context.onRollback?.(cancelThere);
  return { ...copy, bookedIn: route.provider };
}

/**
 * The booking LobbyStack asked for, if the scheduler made it although the
 * call failed, and no copy has it yet; null when there's none or the
 * scheduler can't say.
 */
async function bookingMadeAnyway(context: DomainContext, route: SchedulerRoute, businessId: string, input: { startsAt: string; name: string; email?: string }): Promise<SchedulerBooking | null> {
  const account = { id: route.accountId, ...(route.organizationId ? { organizationId: route.organizationId } : {}) };
  const endsAt = new Date(Date.parse(input.startsAt) + route.durationMinutes * 60_000).toISOString();
  const found = await withSchedulerToken(context, target(route, businessId), async (client, accessToken) => await client.findBooking({
    accessToken, account, eventTypeId: route.eventTypeId, startsAt: input.startsAt, endsAt, attendee: { name: input.name, ...(input.email ? { email: input.email } : {}) },
  })).catch(() => null);
  if (!found) return null;
  // Another copy's booking is never taken for this one: a copy that can't be recorded cancels its booking.
  const recorded = await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) =>
    (await tx.select({ id: schedulerBookings.appointmentId }).from(schedulerBookings).where(and(eq(schedulerBookings.businessId, businessId), eq(schedulerBookings.connectionId, route.connectionId), eq(schedulerBookings.externalBookingId, found.id))).limit(1)).length > 0);
  return recorded ? null : found;
}

async function contactNameOf(context: DomainContext, input: { businessId: string; contactPhone: string }): Promise<string | undefined> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) =>
    (await tx.select({ name: contacts.name }).from(contacts).where(and(eq(contacts.businessId, input.businessId), eq(contacts.phone, input.contactPhone))).limit(1))[0]?.name?.trim() || undefined);
}

async function recordSchedulerCopy(context: DomainContext, route: SchedulerRoute, input: SchedulerBookingInput, booking: SchedulerBooking, email: string | undefined) {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: input.userId ? "operator" : "worker" }, async (tx) => {
    const staffId = await ensurePlaceholderStaffInTransaction(tx, { businessId: input.businessId, connectionId: route.connectionId, provider: route.provider, timezone: input.timezone });
    const { contact, created } = await findOrCreateContactByPhone(tx, { businessId: input.businessId, phone: input.contactPhone, name: input.contactName });
    // The address the scheduler emails; one already on file stays.
    if (email) await tx.update(contacts).set({ email, updatedAt: new Date() }).where(and(eq(contacts.id, contact.id), eq(contacts.businessId, input.businessId), isNull(contacts.email)));
    await recordSmsConsentAnswerInTransaction(tx, { businessId: input.businessId, contactId: contact.id, phone: input.contactPhone, contact, answer: input.smsConsent, source: "appointment_booking" });
    const [appointment] = await tx.insert(appointments).values({
      businessId: input.businessId,
      contactId: contact.id,
      staffId,
      serviceId: route.serviceId,
      startsAt: new Date(booking.startsAt),
      endsAt: new Date(booking.endsAt),
      timezone: input.timezone,
      status: "confirmed",
      sourceChannel: input.sourceChannel,
      // The scheduler writes the host's calendar itself.
      calendarSyncState: "not_required",
    }).returning({ id: appointments.id, revision: appointments.revision });
    if (!appointment) throw new Error("Appointment could not be created.");
    await tx.insert(schedulerBookings).values({
      appointmentId: appointment.id,
      businessId: input.businessId,
      connectionId: route.connectionId,
      provider: route.provider,
      externalBookingId: booking.id,
      ...(booking.inviteeId ? { externalInviteeId: booking.inviteeId } : {}),
      ...(booking.cancelUrl ? { cancelUrl: booking.cancelUrl } : {}),
      ...(booking.rescheduleUrl ? { rescheduleUrl: booking.rescheduleUrl } : {}),
    });
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "appointment", aggregateId: appointment.id, dedupeKey: `appointment:${appointment.id}:updated:${appointment.revision}`, payload: { type: "appointment.updated", entityId: appointment.id, revision: appointment.revision } });
    if (input.callId) await recordCallOutcomeInTransaction(tx, { businessId: input.businessId, callId: input.callId, contactId: contact.id, outcome: { kind: "booked", serviceName: route.serviceName, startsAt: booking.startsAt } });
    if (input.apiAudit) await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.apiAudit.actorUserId, eventType: "api.appointment.booked", entityType: "appointment", entityId: appointment.id, payload: { ...input.apiAudit.payload, bookedIn: route.provider } });
    if (created) await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "contact.created", resourceId: contact.id });
    await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "appointment.booked", resourceId: appointment.id });
    return { appointmentId: appointment.id, contactId: contact.id, staffId };
  });
}

/**
 * Whether an appointment is a live copy of a scheduler's booking, for the
 * reads that must leave it to the scheduler. A copy whose scheduler was
 * disconnected or replaced hears nothing more from LobbyStack, so LobbyStack
 * tells the person about it as about its own appointments.
 */
export async function isSchedulerBookingInTransaction(tx: DatabaseTransaction, input: { businessId: string; appointmentId: string }): Promise<boolean> {
  return (await tx.select({ id: schedulerBookings.appointmentId }).from(schedulerBookings)
    .innerJoin(schedulerConnections, and(eq(schedulerConnections.id, schedulerBookings.connectionId), eq(schedulerConnections.businessId, schedulerBookings.businessId)))
    .where(and(eq(schedulerBookings.businessId, input.businessId), eq(schedulerBookings.appointmentId, input.appointmentId), ne(schedulerConnections.status, "disconnected"))).limit(1)).length > 0;
}

/**
 * Applies the scheduler's new time and ids to LobbyStack's copy, bumping its
 * revision and auditing it as any move does. Null when the copy is gone or
 * cancelled.
 */
export async function moveSchedulerCopyInTransaction(tx: DatabaseTransaction, input: { businessId: string; appointmentId: string; booking: SchedulerBooking; audit: { actorUserId: string | null; payload: Record<string, unknown> } }): Promise<{ revision: number } | null> {
  const [updated] = await tx.update(appointments).set({ startsAt: new Date(input.booking.startsAt), endsAt: new Date(input.booking.endsAt), revision: sql`${appointments.revision} + 1`, updatedAt: new Date() })
    .where(and(eq(appointments.id, input.appointmentId), eq(appointments.businessId, input.businessId), ne(appointments.status, "canceled")))
    .returning({ revision: appointments.revision });
  if (!updated) return null;
  await tx.update(schedulerBookings).set({
    externalBookingId: input.booking.id,
    externalInviteeId: input.booking.inviteeId ?? null,
    ...(input.booking.cancelUrl ? { cancelUrl: input.booking.cancelUrl } : {}),
    ...(input.booking.rescheduleUrl ? { rescheduleUrl: input.booking.rescheduleUrl } : {}),
    updatedAt: new Date(),
  }).where(and(eq(schedulerBookings.appointmentId, input.appointmentId), eq(schedulerBookings.businessId, input.businessId)));
  await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.audit.actorUserId, eventType: "appointment_change.rescheduled", entityType: "appointment", entityId: input.appointmentId, payload: { ...input.audit.payload, startsAt: input.booking.startsAt, endsAt: input.booking.endsAt } });
  await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "appointment", aggregateId: input.appointmentId, dedupeKey: `appointment:${input.appointmentId}:updated:${updated.revision}`, payload: { type: "appointment.updated", entityId: input.appointmentId, revision: updated.revision } });
  await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "appointment.rescheduled", resourceId: input.appointmentId });
  return updated;
}

/** A short, stable name for an external id inside an outbox dedupe key. */
export function idDigest(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 24);
}
