import { and, asc, eq, gt, inArray, isNull, lt, ne, or } from "drizzle-orm";

import { appointments, enqueueOutbox, schedulerBookings, schedulerConnections, withBusinessTransaction, type DatabaseTransaction, type SchedulerProvider } from "@lobbystack/db";
import { isSchedulerProviderName, SchedulerError, type SchedulerBooking } from "@lobbystack/providers/schedulers/types";
import { getPostHogDistinctIdForBusinessSystem } from "@lobbystack/telemetry";

import { cancelAppointmentInTransaction } from "../booking";
import { updateAppointmentSyncStateInTransaction } from "../calendar";
import type { DomainContext } from "../context";
import { recordProductEventBestEffort } from "../productEvents";
import { schedulerLabel, withSchedulerToken } from "./access";
import { forgetSchedulerOpenTimes, idDigest, moveSchedulerCopyInTransaction } from "./booking";
import { ensureSchedulerWebhook } from "./webhooks";

/** What a calendar.syncAppointment job did with a copy of a scheduler's booking. */
export type SchedulerSyncResult = { status: "completed" | "skipped"; entityId: string };

type Copy = {
  appointmentId: string;
  status: string;
  startsAt: Date;
  endsAt: Date;
  calendarSyncState: string;
  connectionId: string;
  provider: SchedulerProvider;
  connectionStatus: string;
  externalBookingId: string;
  externalInviteeId: string | null;
  cancelledAt: Date | null;
};

async function loadCopy(tx: DatabaseTransaction, input: { businessId: string; appointmentId: string }, lock = false): Promise<Copy | undefined> {
  const query = tx.select({
    appointmentId: appointments.id,
    status: appointments.status,
    startsAt: appointments.startsAt,
    endsAt: appointments.endsAt,
    calendarSyncState: appointments.calendarSyncState,
    connectionId: schedulerBookings.connectionId,
    provider: schedulerBookings.provider,
    connectionStatus: schedulerConnections.status,
    externalBookingId: schedulerBookings.externalBookingId,
    externalInviteeId: schedulerBookings.externalInviteeId,
    cancelledAt: schedulerBookings.cancelledAt,
  }).from(schedulerBookings)
    .innerJoin(appointments, and(eq(appointments.id, schedulerBookings.appointmentId), eq(appointments.businessId, schedulerBookings.businessId)))
    .innerJoin(schedulerConnections, and(eq(schedulerConnections.id, schedulerBookings.connectionId), eq(schedulerConnections.businessId, schedulerBookings.businessId)))
    .where(and(eq(schedulerBookings.businessId, input.businessId), eq(schedulerBookings.appointmentId, input.appointmentId)))
    .limit(1);
  const [row] = lock ? await query.for("update", { of: schedulerBookings }) : await query;
  return row ? { ...row, provider: row.provider as SchedulerProvider } : undefined;
}

const completed = (appointmentId: string): SchedulerSyncResult => ({ status: "completed", entityId: appointmentId });
const skipped = (appointmentId: string): SchedulerSyncResult => ({ status: "skipped", entityId: appointmentId });
const text = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value : undefined;

/**
 * The calendar.syncAppointment job for a copy of a scheduler's booking, or
 * undefined for an appointment LobbyStack booked itself, which the calendar
 * mirror writes. A copy is never written to a mirrored calendar: the
 * scheduler writes the host's own.
 *
 * Actions, from the job's payload:
 *   cancelReplaced: cancel the booking a move replaced (Calendly moves by
 *     booking the new time first)
 *   follow: read the booking again, as after a webhook
 *   anything else: a cancelled copy cancels its booking in the scheduler;
 *     a live one is read again
 */
export async function syncSchedulerAppointment(context: DomainContext, input: { businessId: string; appointmentId: string; payload?: Record<string, unknown> }): Promise<SchedulerSyncResult | undefined> {
  const copy = await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await loadCopy(tx, input));
  if (!copy) return undefined;
  // A disconnected or replaced scheduler can't be reached: the copy stays as it was, and a
  // cancellation LobbyStack can't pass on shows as failed, so the team cancels it there. That
  // includes the old booking of a Calendly move, which still holds its time.
  if (copy.connectionStatus === "disconnected") {
    const owed = input.payload?.action === "cancelReplaced"
      ? `${schedulerLabel(copy.provider)} is no longer connected, so cancel there the booking this appointment was moved from.`
      : copy.status === "canceled" && !copy.cancelledAt ? `${schedulerLabel(copy.provider)} is no longer connected, so cancel this booking there.` : undefined;
    if (owed && copy.calendarSyncState !== "failed") {
      await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await updateAppointmentSyncStateInTransaction(tx, { businessId: input.businessId, appointmentId: copy.appointmentId, state: "failed", error: owed }));
    }
    return skipped(input.appointmentId);
  }
  if (!context.schedulers) return skipped(input.appointmentId);
  const target = { businessId: input.businessId, connectionId: copy.connectionId, provider: copy.provider };
  if (input.payload?.action === "cancelReplaced") {
    const bookingId = text(input.payload.bookingId);
    if (!bookingId) return skipped(input.appointmentId);
    await withSchedulerToken(context, target, async (client, accessToken) => await client.cancel({ accessToken, bookingId, reason: "Moved to another time." }));
    forgetSchedulerOpenTimes(copy.connectionId);
    return completed(input.appointmentId);
  }
  if (copy.status === "canceled") return await cancelInScheduler(context, copy, target);
  return await followSchedulerBooking(context, copy, target);
}

/**
 * Cancels a cancelled copy's booking in the scheduler, once. A refusal is
 * final: the copy's sync state shows it, and the repair leaves it. Anything
 * else is retried, by the job and by the repair.
 */
async function cancelInScheduler(context: DomainContext, copy: Copy, target: { businessId: string; connectionId: string; provider: SchedulerProvider }): Promise<SchedulerSyncResult> {
  const { businessId, appointmentId } = { businessId: target.businessId, appointmentId: copy.appointmentId };
  if (copy.cancelledAt) {
    if (copy.calendarSyncState !== "synced") await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => await updateAppointmentSyncStateInTransaction(tx, { businessId, appointmentId, state: "synced" }));
    return skipped(appointmentId);
  }
  try {
    await withSchedulerToken(context, target, async (client, accessToken) => await client.cancel({ accessToken, bookingId: copy.externalBookingId, reason: "Cancelled through LobbyStack." }));
  } catch (error) {
    if (!(error instanceof SchedulerError) || error.kind !== "rejected") throw error;
    await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => await updateAppointmentSyncStateInTransaction(tx, { businessId, appointmentId, state: "failed", error: `${schedulerLabel(target.provider)} refused to cancel it: ${error.message}`.slice(0, 500) }));
    return completed(appointmentId);
  }
  forgetSchedulerOpenTimes(copy.connectionId);
  await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => {
    await tx.update(schedulerBookings).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(and(eq(schedulerBookings.appointmentId, appointmentId), eq(schedulerBookings.businessId, businessId), isNull(schedulerBookings.cancelledAt)));
    await updateAppointmentSyncStateInTransaction(tx, { businessId, appointmentId, state: "synced" });
  });
  return completed(appointmentId);
}

// A booking moved again and again in the scheduler is followed this far in one job.
const FOLLOW_HOPS = 5;

/**
 * Reads a copy's booking again and applies what changed there: a cancelled
 * booking cancels the copy, a moved one moves it. The scheduler is the
 * record; LobbyStack only keeps its copy in step.
 */
async function followSchedulerBooking(context: DomainContext, copy: Copy, target: { businessId: string; connectionId: string; provider: SchedulerProvider }): Promise<SchedulerSyncResult> {
  const read = async (bookingId: string, inviteeId?: string | null) => await withSchedulerToken(context, target, async (client, accessToken) => await client.getBooking({ accessToken, bookingId, ...(inviteeId ? { inviteeId } : {}) }));
  let booking: SchedulerBooking | null = await read(copy.externalBookingId, copy.externalInviteeId);
  for (let hop = 0; booking?.status === "cancelled" && booking.movedTo && hop < FOLLOW_HOPS; hop += 1) booking = await read(booking.movedTo.id, booking.movedTo.inviteeId);
  const { businessId } = target;
  const outcome = await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => {
    const current = await loadCopy(tx, { businessId, appointmentId: copy.appointmentId }, true);
    // Changed while the scheduler was asked: the job that changed it follows it.
    if (!current || current.externalBookingId !== copy.externalBookingId) return "skipped" as const;
    if (!booking || booking.status === "cancelled") {
      await tx.update(schedulerBookings).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(and(eq(schedulerBookings.appointmentId, current.appointmentId), eq(schedulerBookings.businessId, businessId), isNull(schedulerBookings.cancelledAt)));
      if (current.status === "canceled") return "skipped" as const;
      return await cancelAppointmentInTransaction(tx, { businessId, appointmentId: current.appointmentId, change: { source: "scheduler", provider: target.provider } }) === "cancelled" ? "cancelled" as const : "skipped" as const;
    }
    // Cancelled here while it's still booked there: the cancellation job ends it there.
    if (current.status === "canceled") return "skipped" as const;
    if (booking.id === current.externalBookingId && Date.parse(booking.startsAt) === current.startsAt.getTime() && Date.parse(booking.endsAt) === current.endsAt.getTime()) return "skipped" as const;
    await moveSchedulerCopyInTransaction(tx, { businessId, appointmentId: current.appointmentId, booking, audit: { actorUserId: null, payload: { source: "scheduler", provider: target.provider } } });
    return "rescheduled" as const;
  });
  if (outcome === "skipped") return skipped(copy.appointmentId);
  forgetSchedulerOpenTimes(copy.connectionId);
  await recordProductEventBestEffort(context, { name: outcome === "cancelled" ? "appointment.cancelled" : "appointment.rescheduled", businessId, distinctId: getPostHogDistinctIdForBusinessSystem(businessId), actorType: "worker", properties: { appointmentId: copy.appointmentId, source: "scheduler" } });
  return completed(copy.appointmentId);
}

// How often a connection's copies are read again, with the business's
// 15-minute calendar reconcile, and how many in one go.
const REPAIR_EVERY_MS = 6 * 60 * 60_000;
const REPAIR_LIMIT = 200;
const REPAIR_SPACING_MS = 3_000;

/**
 * Every six hours for each connected scheduler: reads its upcoming copies
 * again, since a webhook that never arrived leaves a cancelled or moved
 * booking looking current, retries cancellations it still owes, and
 * subscribes to its webhooks again when that failed before. Jobs are spaced
 * out to stay under the scheduler's rate limits. Returns how many were queued.
 */
export async function repairSchedulerConnections(context: DomainContext, input: { businessId: string; now?: Date }): Promise<number> {
  // A deployment without a scheduler's variables has nothing to reach.
  if (!context.schedulers || !Object.keys(context.schedulers.clients).length) return 0;
  const now = input.now ?? new Date();
  const bucket = Math.floor(now.getTime() / REPAIR_EVERY_MS);
  const due = await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const connections = await tx.update(schedulerConnections).set({ lastCheckedAt: now }).where(and(
      eq(schedulerConnections.businessId, input.businessId),
      eq(schedulerConnections.status, "connected"),
      or(isNull(schedulerConnections.lastCheckedAt), lt(schedulerConnections.lastCheckedAt, new Date(now.getTime() - REPAIR_EVERY_MS))),
    )).returning({ id: schedulerConnections.id, provider: schedulerConnections.provider, webhookId: schedulerConnections.webhookId });
    let queued = 0;
    for (const connection of connections) {
      const rows = await tx.select({ appointmentId: appointments.id, status: appointments.status }).from(schedulerBookings)
        .innerJoin(appointments, and(eq(appointments.id, schedulerBookings.appointmentId), eq(appointments.businessId, schedulerBookings.businessId)))
        .where(and(
          eq(schedulerBookings.businessId, input.businessId),
          eq(schedulerBookings.connectionId, connection.id),
          isNull(schedulerBookings.cancelledAt),
          gt(appointments.endsAt, now),
          // A refused cancellation shows as failed and isn't tried again.
          or(ne(appointments.status, "canceled"), eq(appointments.calendarSyncState, "pending")),
        ))
        .orderBy(asc(appointments.startsAt))
        .limit(REPAIR_LIMIT);
      for (const row of rows) {
        await enqueueOutbox(tx, {
          topic: "calendar.syncAppointment",
          businessId: input.businessId,
          aggregateType: "appointment",
          aggregateId: row.appointmentId,
          dedupeKey: `appointment:${row.appointmentId}:scheduler:repair:${bucket}`,
          availableAt: new Date(now.getTime() + queued * REPAIR_SPACING_MS),
          payload: { appointmentId: row.appointmentId, action: row.status === "canceled" ? "cancel" : "follow" },
        });
        queued += 1;
      }
    }
    return { connections, queued };
  });
  for (const connection of due.connections) {
    if (connection.webhookId || !isSchedulerProviderName(connection.provider)) continue;
    await ensureSchedulerWebhook(context, { businessId: input.businessId, connectionId: connection.id, provider: connection.provider }).catch(() => undefined);
  }
  return due.queued;
}

/**
 * A scheduler's webhook delivery for one connection. Its signature must match
 * the connection's own secret. Each booking it names that LobbyStack made is
 * then read again from the scheduler by a calendar.syncAppointment job, so a
 * delivery can only ask for a re-read, never say what changed. "invalid" for
 * a signature or connection that doesn't match.
 */
export async function receiveSchedulerWebhook(context: DomainContext, input: { provider: string; businessId: string; connectionId: string; rawBody: string; headers: Headers }): Promise<"queued" | "ignored" | "invalid"> {
  const access = context.schedulers;
  const client = isSchedulerProviderName(input.provider) ? access?.clients[input.provider] : undefined;
  if (!access || !client) return "invalid";
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "system" }, async (tx) => {
    const [connection] = await tx.select({ provider: schedulerConnections.provider, status: schedulerConnections.status, encryptedWebhookSecret: schedulerConnections.encryptedWebhookSecret }).from(schedulerConnections)
      .where(and(eq(schedulerConnections.id, input.connectionId), eq(schedulerConnections.businessId, input.businessId))).limit(1);
    if (!connection || connection.provider !== input.provider || connection.status === "disconnected" || !connection.encryptedWebhookSecret) return "invalid";
    let secret: string;
    try {
      secret = access.open(connection.encryptedWebhookSecret);
    } catch {
      return "invalid";
    }
    const notice = client.readWebhook({ rawBody: input.rawBody, headers: input.headers, secret });
    if (!notice) return "invalid";
    const ids = notice.bookingIds.slice(0, 20);
    if (!ids.length) return "ignored";
    const copies = await tx.select({ appointmentId: schedulerBookings.appointmentId }).from(schedulerBookings).where(and(
      eq(schedulerBookings.businessId, input.businessId),
      eq(schedulerBookings.connectionId, input.connectionId),
      or(inArray(schedulerBookings.externalBookingId, ids), inArray(schedulerBookings.externalInviteeId, ids)),
    )).limit(20);
    if (!copies.length) return "ignored";
    // A delivery the scheduler sends again queues nothing new.
    const delivery = idDigest(input.rawBody);
    for (const copy of copies) {
      await enqueueOutbox(tx, { topic: "calendar.syncAppointment", businessId: input.businessId, aggregateType: "appointment", aggregateId: copy.appointmentId, dedupeKey: `appointment:${copy.appointmentId}:scheduler:follow:${delivery}`, payload: { appointmentId: copy.appointmentId, action: "follow" } });
    }
    return "queued";
  });
}
