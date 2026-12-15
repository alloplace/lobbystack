import { and, eq, isNull, ne, sql, type SQL } from "drizzle-orm";

import { schedulerBookings, schedulerConnections, schedulerServiceLinks, services, staff, withBusinessTransaction, type DatabaseTransaction, type SchedulerLinkDetails, type SchedulerProvider } from "@lobbystack/db";
import { SCHEDULER_LABELS, SchedulerError, type SchedulerClient } from "@lobbystack/providers/schedulers/types";

import type { DomainContext } from "../context";
import { queueOperatorAlertInTransaction } from "../notifications";

/** How messages name a scheduler: Cal.com or Calendly. */
export function schedulerLabel(provider: string): string {
  return provider === "calcom" || provider === "calendly" ? SCHEDULER_LABELS[provider] : "The scheduler";
}

/**
 * A condition on `staff` that leaves out each scheduler's stand-in, the
 * inactive entry its copies carry: it never takes LobbyStack's bookings or
 * services, even if something marks it active.
 */
export function notSchedulerStandIn(): SQL {
  return sql`not exists (select 1 from ${schedulerConnections} where ${schedulerConnections.businessId} = ${staff.businessId} and ${schedulerConnections.placeholderStaffId} = ${staff.id})`;
}

/**
 * Where a service books when it's linked to an event type: the connection,
 * the event type, and what its bookings send. Undefined for a service that
 * books in LobbyStack.
 */
export type SchedulerRoute = {
  provider: SchedulerProvider;
  connectionId: string;
  connectionStatus: "connected" | "error";
  /** The connected account, which a booking search names: Calendly's user and organization. */
  accountId: string;
  organizationId: string | null;
  placeholderStaffId: string | null;
  serviceId: string;
  serviceName: string;
  eventTypeId: string;
  durationMinutes: number;
  needsEmail: boolean;
  bookingUrl: string | null;
  details: SchedulerLinkDetails;
};

const routeColumns = {
  provider: schedulerConnections.provider,
  connectionId: schedulerConnections.id,
  connectionStatus: schedulerConnections.status,
  accountId: schedulerConnections.externalAccountId,
  organizationId: schedulerConnections.externalOrganizationId,
  placeholderStaffId: schedulerConnections.placeholderStaffId,
  serviceId: services.id,
  serviceName: services.name,
  eventTypeId: schedulerServiceLinks.externalEventTypeId,
  durationMinutes: schedulerServiceLinks.durationMinutes,
  needsEmail: schedulerServiceLinks.needsEmail,
  bookingUrl: schedulerServiceLinks.bookingUrl,
  details: schedulerServiceLinks.details,
};

/** The scheduler an active service books in, or undefined when it books in LobbyStack. */
export async function schedulerRouteInTransaction(tx: DatabaseTransaction, input: { businessId: string; serviceId: string }): Promise<SchedulerRoute | undefined> {
  const [row] = await tx.select(routeColumns).from(schedulerServiceLinks)
    .innerJoin(schedulerConnections, and(eq(schedulerConnections.id, schedulerServiceLinks.connectionId), eq(schedulerConnections.businessId, schedulerServiceLinks.businessId)))
    .innerJoin(services, and(eq(services.id, schedulerServiceLinks.serviceId), eq(services.businessId, schedulerServiceLinks.businessId)))
    // A service turned off books nowhere: it falls to LobbyStack's own check, which refuses it.
    .where(and(eq(schedulerServiceLinks.businessId, input.businessId), eq(schedulerServiceLinks.serviceId, input.serviceId), ne(schedulerConnections.status, "disconnected"), eq(services.active, true), isNull(services.deletedAt)))
    .limit(1);
  return row ? { ...row, connectionStatus: row.connectionStatus === "error" ? "error" : "connected" } : undefined;
}

/** Each linked service's scheduler, for the receptionist snapshot: those services book there, whatever LobbyStack's hours say. */
export async function schedulerServiceProvidersInTransaction(tx: DatabaseTransaction, businessId: string): Promise<Map<string, SchedulerProvider>> {
  const rows = await tx.select({ serviceId: schedulerServiceLinks.serviceId, provider: schedulerConnections.provider }).from(schedulerServiceLinks)
    .innerJoin(schedulerConnections, and(eq(schedulerConnections.id, schedulerServiceLinks.connectionId), eq(schedulerConnections.businessId, schedulerServiceLinks.businessId)))
    .where(and(eq(schedulerServiceLinks.businessId, businessId), ne(schedulerConnections.status, "disconnected")));
  return new Map(rows.map((row) => [row.serviceId, row.provider as SchedulerProvider]));
}

export async function schedulerRoute(context: DomainContext, input: { businessId: string; serviceId: string }): Promise<SchedulerRoute | undefined> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await schedulerRouteInTransaction(tx, input));
}

/**
 * The scheduler's ids for a live copy: an appointment LobbyStack booked in a
 * scheduler that is still connected. Undefined for one LobbyStack booked
 * itself, and for a copy whose scheduler was disconnected or replaced, which
 * no longer hears from LobbyStack and so is LobbyStack's to tell the person about.
 */
export async function schedulerBookingOfAppointmentInTransaction(tx: DatabaseTransaction, input: { businessId: string; appointmentId: string }) {
  const [row] = await tx.select({
    provider: schedulerBookings.provider,
    connectionId: schedulerBookings.connectionId,
    externalBookingId: schedulerBookings.externalBookingId,
    externalInviteeId: schedulerBookings.externalInviteeId,
    cancelledAt: schedulerBookings.cancelledAt,
    rescheduleUrl: schedulerBookings.rescheduleUrl,
  }).from(schedulerBookings)
    .innerJoin(schedulerConnections, and(eq(schedulerConnections.id, schedulerBookings.connectionId), eq(schedulerConnections.businessId, schedulerBookings.businessId)))
    .where(and(eq(schedulerBookings.businessId, input.businessId), eq(schedulerBookings.appointmentId, input.appointmentId), ne(schedulerConnections.status, "disconnected"))).limit(1);
  return row;
}

type ConnectionTarget = { businessId: string; connectionId: string; provider: SchedulerProvider };

/**
 * The context a scheduler's tokens and webhooks are handled in: the worker's
 * role, which the dashboard lends through `workerDb` when an owner connects
 * or links a scheduler.
 */
export function asSchedulerWorker(context: DomainContext): DomainContext {
  return context.workerDb ? { ...context, db: context.workerDb } : context;
}

/** The deployment's client for a scheduler, or a SchedulerError when it has none. */
export function schedulerClientFor(context: DomainContext, provider: SchedulerProvider): SchedulerClient {
  const client = context.schedulers?.clients[provider];
  if (!client) throw new SchedulerError("unavailable", `${schedulerLabel(provider)} isn't available on this deployment.`);
  return client;
}

/**
 * A current access token. Concurrent refreshes of one connection wait for
 * each other on its row, since both schedulers replace the refresh token
 * with each refresh. The lock leaves out the share lock a new copy's row
 * takes on its connection, so a request that recorded a copy in its own
 * transaction never waits on itself here.
 */
async function schedulerAccessToken(context: DomainContext, target: ConnectionTarget, forceRefresh: boolean): Promise<string> {
  const access = context.schedulers;
  const client = schedulerClientFor(context, target.provider);
  if (!access) throw new SchedulerError("unavailable", `${schedulerLabel(target.provider)} isn't available on this deployment.`);
  return await withBusinessTransaction(context.db, { businessId: target.businessId, actorType: "worker" }, async (tx) => {
    const [connection] = await tx.select().from(schedulerConnections).where(and(eq(schedulerConnections.id, target.connectionId), eq(schedulerConnections.businessId, target.businessId))).limit(1).for("no key update");
    if (!connection || connection.status === "disconnected") throw new SchedulerError("unavailable", `${schedulerLabel(target.provider)} is no longer connected.`);
    const now = Date.now();
    if (!forceRefresh && connection.encryptedAccessToken && connection.tokenExpiresAt && connection.tokenExpiresAt.getTime() > now + 60_000) return access.open(connection.encryptedAccessToken);
    if (!connection.encryptedRefreshToken) throw new SchedulerError("reconnect", `${schedulerLabel(target.provider)} needs to be connected again.`);
    const refreshed = await client.refreshAccessToken({ refreshToken: access.open(connection.encryptedRefreshToken) });
    await tx.update(schedulerConnections).set({
      encryptedAccessToken: access.seal(refreshed.accessToken),
      ...(refreshed.refreshToken ? { encryptedRefreshToken: access.seal(refreshed.refreshToken) } : {}),
      tokenExpiresAt: new Date(now + refreshed.expiresIn * 1000),
      updatedAt: new Date(),
    }).where(and(eq(schedulerConnections.id, target.connectionId), eq(schedulerConnections.businessId, target.businessId)));
    return refreshed.accessToken;
  });
}

/**
 * Marks a connection whose grant the scheduler refused. Its services' bookings
 * become requests until an owner connects again; owners hear once.
 */
export async function markSchedulerConnectionError(context: DomainContext, target: ConnectionTarget, message: string): Promise<void> {
  await withBusinessTransaction(context.db, { businessId: target.businessId, actorType: "worker" }, async (tx) => {
    const changed = await tx.update(schedulerConnections).set({ status: "error", lastError: message.slice(0, 500), updatedAt: new Date() })
      .where(and(eq(schedulerConnections.id, target.connectionId), eq(schedulerConnections.businessId, target.businessId), eq(schedulerConnections.status, "connected")))
      .returning({ id: schedulerConnections.id });
    if (changed.length) {
      const label = schedulerLabel(target.provider);
      await queueOperatorAlertInTransaction(tx, { businessId: target.businessId, eventKind: "calendarSync", eventKey: `schedulerConnection:${target.connectionId}:error:${Date.now()}`, subject: `${label} needs to be connected again`, body: `${label} refused LobbyStack's access, so the receptionist takes appointment requests for its services instead of booking them. Open Integrations and connect ${label} again.` });
    }
  });
}

/**
 * Runs `call` with a current token. A token the scheduler refuses is
 * refreshed once and the call tried again; a refused refresh marks the
 * connection, unless `markRefusal` is false, as for a connection being
 * replaced, and the error goes on to the caller either way.
 */
export async function withSchedulerToken<T>(context: DomainContext, target: ConnectionTarget, call: (client: SchedulerClient, accessToken: string) => Promise<T>, options: { markRefusal?: boolean } = {}): Promise<T> {
  const worker = asSchedulerWorker(context);
  const client = schedulerClientFor(worker, target.provider);
  try {
    try {
      return await call(client, await schedulerAccessToken(worker, target, false));
    } catch (error) {
      if (!(error instanceof SchedulerError) || error.kind !== "reconnect") throw error;
      // A token can be revoked before it expires: a new one may still work.
      return await call(client, await schedulerAccessToken(worker, target, true));
    }
  } catch (error) {
    if (error instanceof SchedulerError && error.kind === "reconnect" && options.markRefusal !== false) await markSchedulerConnectionError(worker, target, error.message).catch(() => undefined);
    throw error;
  }
}
