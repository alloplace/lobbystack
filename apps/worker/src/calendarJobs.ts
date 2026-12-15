import { createHash } from "node:crypto";
import { and, asc, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { appointments, businesses, calendarConnections, contacts, services, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { CALENDAR_SYNC_HORIZON_MS, markCalendarConnectionSync, queueUnsyncedAppointmentSyncs, recordProductEvent, repairSchedulerConnections, resolveCalendarAccessToken, syncSchedulerAppointment, updateAppointmentSyncState, updateAppointmentSyncStateInTransaction, upsertBusyBlocks, type DomainContext } from "@lobbystack/domain";
import { getPostHogDistinctIdForBusinessSystem } from "@lobbystack/telemetry";
import { redactOtelExceptionText } from "@lobbystack/telemetry/node";
import { isCalendarProviderName, type CalendarProvider, type CalendarProviderName } from "@lobbystack/providers/calendars/types";
import type { JobResult } from "./handlers";

export type CalendarOperations = Pick<CalendarProvider, "getBusyBlocks" | "upsertEvent" | "deleteEvent" | "refreshAccessToken">;
/**
 * The operations of each calendar provider the worker has keys for, by the
 * name a connection's provider column holds. A connection whose provider has
 * none here is left alone: its mirror goes stale, so booking stops offering
 * its time (MAX_CALENDAR_SYNC_AGE_MS) until the keys come back or an owner
 * disconnects it.
 */
export type CalendarProviders = Partial<Record<CalendarProviderName, CalendarOperations>>;
type Dependencies = { domain: DomainContext; calendar?: CalendarProviders };

function operationsFor(dependencies: Dependencies, provider: string): CalendarOperations | undefined {
  return isCalendarProviderName(provider) ? dependencies.calendar?.[provider] : undefined;
}

async function accessToken(dependencies: Dependencies, operations: CalendarOperations, businessId: string, connectionId: string, forceRefresh = false): Promise<string> {
  const key = process.env.ENCRYPTION_KEY;
  if (!key) throw new Error("Calendar synchronization is not configured.");
  const { SecretBox } = await import("@lobbystack/providers/crypto/secretBox");
  const box = new SecretBox(key);
  return await resolveCalendarAccessToken(dependencies.domain, {
    businessId, connectionId, forceRefresh,
    decryptToken: (value) => box.decrypt(value), encryptToken: (value) => box.encrypt(value),
    refreshAccessToken: (input) => operations.refreshAccessToken(input),
  });
}

export async function syncAppointmentCalendar(dependencies: Dependencies, input: { businessId: string; appointmentId: string; payload?: Record<string, unknown> }): Promise<JobResult> {
  const { businessId, appointmentId } = input;
  if (!appointmentId) return { status: "skipped", entityId: appointmentId };
  // A copy of a scheduler's booking is the scheduler's to change; the mirror never writes it.
  const scheduled = await syncSchedulerAppointment(dependencies.domain, input);
  if (scheduled) return scheduled;
  if (!dependencies.calendar) return { status: "skipped", entityId: appointmentId };
  const load = async (tx: DatabaseTransaction) => (await tx.select({
    id: appointments.id, status: appointments.status, startsAt: appointments.startsAt, endsAt: appointments.endsAt,
    externalEventId: appointments.calendarExternalId, serviceName: services.name, contactName: contacts.name,
    connectionId: calendarConnections.id, calendarId: calendarConnections.selectedCalendarId, connectionStatus: calendarConnections.status,
    provider: calendarConnections.provider,
  }).from(appointments)
    .innerJoin(services, and(eq(services.id, appointments.serviceId), eq(services.businessId, businessId)))
    .leftJoin(contacts, and(eq(contacts.id, appointments.contactId), eq(contacts.businessId, businessId)))
    // Only a connection with a calendar picked can take the appointment: one still waiting
    // for its owner's pick (an Outlook added beside Google, say) mustn't win and leave it unwritten.
    .innerJoin(calendarConnections, and(eq(calendarConnections.businessId, businessId), ne(calendarConnections.status, "disconnected"), isNotNull(calendarConnections.selectedCalendarId), or(isNull(calendarConnections.staffId), eq(calendarConnections.staffId, appointments.staffId))))
    .where(and(eq(appointments.id, appointmentId), eq(appointments.businessId, businessId)))
    // A staff member's own calendar first; among the business's, the one connected first gets the appointments.
    .orderBy(sql`(${calendarConnections.staffId} is not null) desc`, asc(calendarConnections.createdAt), asc(calendarConnections.id)).limit(1))[0];
  const initial = await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, load);
  if (!initial?.calendarId) {
    await updateAppointmentSyncState(dependencies.domain, { businessId, appointmentId, state: "not_required" });
    return { status: "skipped", entityId: appointmentId };
  }
  const provider = operationsFor(dependencies, initial.provider);
  if (!provider) return { status: "skipped", entityId: appointmentId };
  let tokenResolved = false;
  try {
    // Commit refreshed credentials independently before external event writes.
    // No nested pool acquisition while the appointment sync lock is held.
    const token = await accessToken(dependencies, provider, businessId, initial.connectionId, initial.connectionStatus === "error");
    tokenResolved = true;
    return await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`calendar:appointment:${appointmentId}`}, 0))`);
      const current = await load(tx);
      if (!current?.calendarId) return { status: "skipped", entityId: appointmentId };
      if (current.connectionId !== initial.connectionId || current.calendarId !== initial.calendarId) throw new Error("Calendar selection changed during synchronization.");
      const clientEventId = `a${createHash("sha256").update(current.id).digest("hex").slice(0, 31)}`;
      // Durable current state wins over a delayed or out-of-order job payload.
      if (current.status === "canceled" || current.status === "cancelled") {
        // Without a stored id the client id is all there is: Google uses it as the event's id, Outlook finds the event by it.
        await provider.deleteEvent({ accessToken: token, calendarId: current.calendarId, eventId: current.externalEventId ?? clientEventId, ...(current.externalEventId ? {} : { clientEventId }) });
        await updateAppointmentSyncStateInTransaction(tx, { businessId, appointmentId, state: "synced" });
      } else {
        const external = await provider.upsertEvent({ accessToken: token, calendarId: current.calendarId, clientEventId, ...(current.externalEventId ? { eventId: current.externalEventId } : {}), title: current.serviceName, startsAt: current.startsAt.toISOString(), endsAt: current.endsAt.toISOString(), ...(current.contactName ? { description: `Appointment for ${current.contactName}` } : {}) });
        await updateAppointmentSyncStateInTransaction(tx, { businessId, appointmentId, state: "synced", externalEventId: external.externalEventId });
      }
      return { status: "completed", entityId: appointmentId };
    });
  } catch (error) {
    const message = error instanceof Error ? redactOtelExceptionText(error.message) : "Calendar synchronization failed.";
    await updateAppointmentSyncState(dependencies.domain, { businessId, appointmentId, state: "failed", error: message });
    if (message !== "Calendar selection changed during synchronization.") {
      // Booking treats a connection in error as stale, so a failed event write fails only this appointment.
      if (!tokenResolved) await markCalendarConnectionSync(dependencies.domain, { businessId, connectionId: initial.connectionId, error: message });
      try {
        await recordProductEvent(dependencies.domain, {
          name: "integration.calendar_sync_failed",
          businessId,
          distinctId: getPostHogDistinctIdForBusinessSystem(businessId),
          actorType: "worker",
          properties: { appointmentId, provider: initial.provider },
        });
      } catch {
        // Product telemetry is best-effort and must not mask the provider error.
      }
    }
    throw error;
  }
}

export async function reconcileBusinessCalendar(dependencies: Dependencies, businessId: string): Promise<JobResult> {
  // Each connected scheduler's copies are read again here too, every six hours. A repair that
  // fails leaves the calendars' busy times to sync, and fails the job after them, to run again.
  let repaired = 0;
  let repairFailure: { error: unknown } | undefined;
  try {
    repaired = await repairSchedulerConnections(dependencies.domain, { businessId });
  } catch (error) {
    repairFailure = { error };
  }
  if (!dependencies.calendar) {
    if (repairFailure) throw repairFailure.error;
    return { status: repaired ? "completed" : "skipped", entityId: businessId };
  }
  // The business's time zone places all-day events where a provider gives only their dates.
  const connections = await withBusinessTransaction(dependencies.domain.db, { businessId, actorType: "worker" }, async (tx) => tx.select({ id: calendarConnections.id, calendarId: calendarConnections.selectedCalendarId, staffId: calendarConnections.staffId, status: calendarConnections.status, provider: calendarConnections.provider, timezone: businesses.timezone }).from(calendarConnections).innerJoin(businesses, eq(businesses.id, calendarConnections.businessId)).where(and(eq(calendarConnections.businessId, businessId), ne(calendarConnections.status, "disconnected"))));
  let synced = 0;
  let failures = 0;
  for (const connection of connections) {
    const provider = operationsFor(dependencies, connection.provider);
    // Connecting OAuth does not authorize writes to the implicit primary calendar.
    if (!connection.calendarId || !provider) continue;
    try {
      const token = await accessToken(dependencies, provider, businessId, connection.id, connection.status === "error");
      const startsAt = new Date();
      const endsAt = new Date(startsAt.getTime() + CALENDAR_SYNC_HORIZON_MS);
      const blocks = await provider.getBusyBlocks({ accessToken: token, calendarId: connection.calendarId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), timezone: connection.timezone });
      await upsertBusyBlocks(dependencies.domain, { businessId, connectionId: connection.id, calendarId: connection.calendarId, markSynced: true, syncStartedAt: startsAt, blocks: blocks.map((block) => ({ ...block, ...(connection.staffId ? { staffId: connection.staffId } : {}) })) });
      await queueUnsyncedAppointmentSyncs(dependencies.domain, { businessId, connectionId: connection.id });
      synced++;
    } catch (error) {
      const message = error instanceof Error ? redactOtelExceptionText(error.message) : "Calendar synchronization failed.";
      if (message === "Calendar selection changed during synchronization.") continue;
      await markCalendarConnectionSync(dependencies.domain, { businessId, connectionId: connection.id, error: message });
      failures++;
    }
  }
  if (repairFailure) throw repairFailure.error;
  if (failures) throw new Error(`Calendar synchronization failed for ${failures} connection(s).`);
  return { status: synced ? "completed" : "skipped", entityId: `${businessId}:${synced}` };
}
