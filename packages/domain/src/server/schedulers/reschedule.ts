import { and, eq } from "drizzle-orm";

import { appointments, contacts, enqueueOutbox, schedulerBookings, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { SchedulerError, type SchedulerBooking } from "@lobbystack/providers/schedulers/types";

import { BookingUnavailableError } from "../../availability";
import { changeAudit, type AppointmentChangeSource } from "../appointmentChangeAudit";
import { consumeAppointmentChangeVerificationInTransaction } from "../appointmentChanges";
import type { DomainContext } from "../context";
import { schedulerLabel, schedulerRouteInTransaction, withSchedulerToken } from "./access";
import { checkSchedulerTime, forgetSchedulerOpenTimes, idDigest, moveSchedulerCopyInTransaction, schedulerRefusal } from "./booking";

type Moved = { appointmentId: string; serviceId: string; startsAt: Date; endsAt: Date };

// Moves of one copy in this process, one after another: a caller's
// verification is used once the scheduler has moved the booking, so two moves
// at once, such as a model's parallel tool calls, would both pass the check
// and both move it. The scheduler call can't share a database transaction.
const moving = new Map<string, Promise<unknown>>();

async function oneMoveAtATime<T>(key: string, move: () => Promise<T>): Promise<T> {
  const before = moving.get(key) ?? Promise.resolve();
  const current = before.catch(() => undefined).then(move);
  moving.set(key, current);
  try {
    return await current;
  } finally {
    if (moving.get(key) === current) moving.delete(key);
  }
}

/**
 * Moves a copy of a scheduler's booking, in the scheduler first. Cal.com
 * moves it in place. Calendly has no move, so it books the new time for the
 * same person and then cancels the old booking: the person is never left
 * without one. A copy that then can't take the move, or takes it on a
 * transaction that doesn't commit (`onRollback`), cancels Calendly's new
 * booking and keeps the old one; Cal.com's move stays, and the copy follows
 * it from the webhook or the six-hourly repair (sync.ts).
 *
 * Undefined when the appointment isn't a live copy, so the caller moves it in
 * LobbyStack; null when the caller's number or verification doesn't match.
 * A caller's verification is checked first and used once the scheduler moved
 * the booking, so a time it refuses keeps the verification for another try.
 * `prepare` runs the caller's own checks first, such as the API's booking mode.
 */
export async function rescheduleSchedulerCopy(context: DomainContext, input: {
  businessId: string;
  appointmentId: string;
  startsAt: string;
  change: AppointmentChangeSource;
  callerPhone?: string;
  verificationId?: string;
  prepare?: (tx: DatabaseTransaction) => Promise<void>;
}): Promise<Moved | null | undefined> {
  return await oneMoveAtATime(`${input.businessId}:${input.appointmentId}`, async () => await moveCopy(context, input));
}

async function moveCopy(context: DomainContext, input: Parameters<typeof rescheduleSchedulerCopy>[1]): Promise<Moved | null | undefined> {
  const { businessId, appointmentId } = input;
  const startsAt = new Date(input.startsAt);
  const verified = async (tx: DatabaseTransaction, peek: boolean) => !input.verificationId || await consumeAppointmentChangeVerificationInTransaction(tx, { businessId, appointmentId, verificationId: input.verificationId, callerPhone: input.callerPhone ?? "", action: "reschedule", peek });
  const loaded = await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => {
    const [row] = await tx.select({
      serviceId: appointments.serviceId,
      status: appointments.status,
      timezone: appointments.timezone,
      contactPhone: contacts.phone,
      contactName: contacts.name,
      connectionId: schedulerBookings.connectionId,
      provider: schedulerBookings.provider,
      bookingId: schedulerBookings.externalBookingId,
      inviteeId: schedulerBookings.externalInviteeId,
    }).from(schedulerBookings)
      .innerJoin(appointments, and(eq(appointments.id, schedulerBookings.appointmentId), eq(appointments.businessId, schedulerBookings.businessId)))
      .innerJoin(contacts, and(eq(contacts.id, appointments.contactId), eq(contacts.businessId, schedulerBookings.businessId)))
      .where(and(eq(schedulerBookings.businessId, businessId), eq(schedulerBookings.appointmentId, appointmentId)))
      .limit(1);
    if (!row || row.status === "canceled") return undefined;
    if (input.callerPhone !== undefined && row.contactPhone !== input.callerPhone) return null;
    if (!Number.isFinite(startsAt.getTime())) throw new Error("A valid appointment start time is required.");
    await input.prepare?.(tx);
    if (!await verified(tx, true)) return null;
    return { row, route: await schedulerRouteInTransaction(tx, { businessId, serviceId: row.serviceId }) };
  });
  if (!loaded) return loaded;
  const { row, route } = loaded;
  const label = schedulerLabel(row.provider);
  // The service must still book in the connection that holds the booking.
  if (!route || route.connectionId !== row.connectionId) throw new BookingUnavailableError("scheduler_unavailable", `${label} can't move this booking now.`);
  // The booking's own time counts as open, where the scheduler can say so, for a move that overlaps it.
  const when = { businessId, startsAt: startsAt.toISOString(), timezone: row.timezone, rescheduleBookingId: row.bookingId };
  const check = await checkSchedulerTime(context, route, { ...when, fresh: true });
  if (!check.slots.length) throw new BookingUnavailableError(check.reason ?? "taken", check.reason === "scheduler_unavailable" ? `${label} can't move this booking now.` : "That appointment time is no longer available.");
  const target = { businessId, connectionId: row.connectionId, provider: row.provider };
  let booking: SchedulerBooking;
  let replaced = false;
  try {
    booking = await withSchedulerToken(context, target, async (client, accessToken) => {
      if (client.reschedule) return await client.reschedule({ accessToken, bookingId: row.bookingId, startsAt: when.startsAt, reason: "Moved through LobbyStack." });
      const current = await client.getBooking({ accessToken, bookingId: row.bookingId, ...(row.inviteeId ? { inviteeId: row.inviteeId } : {}) });
      const email = current?.attendee?.email;
      if (!current || current.status === "cancelled" || !email) throw new SchedulerError("unavailable", `${label} no longer has the booking to move.`);
      replaced = true;
      return await client.book({ accessToken, eventTypeId: route.eventTypeId, startsAt: when.startsAt, durationMinutes: route.durationMinutes, attendee: { name: current.attendee?.name ?? row.contactName ?? "Customer", email, ...(row.contactPhone ? { phone: row.contactPhone } : {}), timezone: row.timezone }, details: route.details });
    });
  } catch (error) {
    throw await schedulerRefusal(context, route, when, error);
  }
  forgetSchedulerOpenTimes(row.connectionId);
  const made = booking;
  const cancelNew = async (reason: string) => {
    await withSchedulerToken(context, target, async (client, accessToken) => await client.cancel({ accessToken, bookingId: made.id, reason })).catch(() => undefined);
    forgetSchedulerOpenTimes(row.connectionId);
  };
  let moved: { revision: number } | null;
  try {
    moved = await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => {
      // The scheduler moved it: the copy follows whether or not the verification is still there to use.
      await verified(tx, false);
      const audit = changeAudit(input.change);
      const updated = await moveSchedulerCopyInTransaction(tx, { businessId, appointmentId, booking: made, audit });
      if (updated && replaced) {
        await enqueueOutbox(tx, { topic: "calendar.syncAppointment", businessId, aggregateType: "appointment", aggregateId: appointmentId, dedupeKey: `appointment:${appointmentId}:scheduler:replaced:${idDigest(row.bookingId)}`, payload: { appointmentId, action: "cancelReplaced", bookingId: row.bookingId } });
      }
      return updated;
    });
  } catch (error) {
    // The copy keeps the old booking, which nothing cancels now, so Calendly's new one goes.
    if (replaced) await cancelNew("The move could not be completed.");
    throw error;
  }
  if (!moved) {
    // Cancelled here while the scheduler moved it: nothing holds the new booking, so it goes too.
    await cancelNew("The appointment was cancelled.");
    return null;
  }
  if (replaced) context.onRollback?.(async () => await cancelNew("The move could not be completed."));
  return { appointmentId, serviceId: row.serviceId, startsAt: new Date(made.startsAt), endsAt: new Date(made.endsAt) };
}
