import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";

import { auditLogs, businesses, enqueueOutbox, schedulerConnections, schedulerServiceLinks, services, withBusinessTransaction, type DatabaseTransaction, type SchedulerProvider } from "@lobbystack/db";
import { SchedulerError, type SchedulerEventType, type SchedulerTokens, type SchedulerUnsupportedReason } from "@lobbystack/providers/schedulers/types";
import { assertCertificationRecipient } from "@lobbystack/shared";
import { getPostHogDistinctIdForBusinessSystem } from "@lobbystack/telemetry";

import { requireBusinessAdmin, requireBusinessMembership } from "../../authz";
import type { DomainContext } from "../context";
import { recordProductEventBestEffort } from "../productEvents";
import { schedulerClientFor, schedulerLabel, withSchedulerToken } from "./access";
import { ensurePlaceholderStaffInTransaction } from "./booking";
import { ensureSchedulerWebhook } from "./webhooks";

export type SchedulerLinkView = { serviceId: string; serviceName: string; eventTypeId: string; eventTypeName: string; durationMinutes: number; needsEmail: boolean; bookingUrl: string | null };

/** A connected scheduler as the Integrations page shows it. `webhook` false: changes made there reach LobbyStack only with the six-hourly check. */
export type SchedulerConnectionView = {
  id: string;
  provider: SchedulerProvider;
  accountName: string | null;
  accountEmail: string | null;
  status: "connected" | "error";
  lastError: string | null;
  webhook: boolean;
  createdAt: string;
  links: SchedulerLinkView[];
};

const notFound = () => Object.assign(new Error("Scheduler connection not found."), { status: 404, code: "not_found" });
const invalid = (message: string) => Object.assign(new Error(message), { status: 400, code: "invalid_request" });

async function liveConnectionInTransaction(tx: DatabaseTransaction, input: { businessId: string; connectionId: string }, lock = false) {
  const query = tx.select().from(schedulerConnections).where(and(eq(schedulerConnections.id, input.connectionId), eq(schedulerConnections.businessId, input.businessId), ne(schedulerConnections.status, "disconnected"))).limit(1);
  return (lock ? await query.for("update") : await query)[0];
}

/** The business's connected schedulers with their linked services, oldest first. */
export async function listSchedulerConnections(context: DomainContext, input: { userId: string; businessId: string }): Promise<SchedulerConnectionView[]> {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessMembership(tx, input);
    const connections = await tx.select().from(schedulerConnections).where(and(eq(schedulerConnections.businessId, input.businessId), ne(schedulerConnections.status, "disconnected"))).orderBy(asc(schedulerConnections.createdAt), asc(schedulerConnections.id));
    if (!connections.length) return [];
    const links = await tx.select({
      connectionId: schedulerServiceLinks.connectionId,
      serviceId: schedulerServiceLinks.serviceId,
      serviceName: services.name,
      eventTypeId: schedulerServiceLinks.externalEventTypeId,
      eventTypeName: schedulerServiceLinks.eventTypeName,
      durationMinutes: schedulerServiceLinks.durationMinutes,
      needsEmail: schedulerServiceLinks.needsEmail,
      bookingUrl: schedulerServiceLinks.bookingUrl,
    }).from(schedulerServiceLinks)
      .innerJoin(services, and(eq(services.id, schedulerServiceLinks.serviceId), eq(services.businessId, schedulerServiceLinks.businessId)))
      .where(and(eq(schedulerServiceLinks.businessId, input.businessId), inArray(schedulerServiceLinks.connectionId, connections.map((connection) => connection.id)), isNull(services.deletedAt)))
      .orderBy(asc(services.name));
    return connections.map((connection) => ({
      id: connection.id,
      provider: connection.provider,
      accountName: connection.accountName,
      accountEmail: connection.accountEmail,
      status: connection.status === "error" ? "error" : "connected",
      lastError: connection.lastError,
      webhook: Boolean(connection.webhookId),
      createdAt: connection.createdAt.toISOString(),
      links: links.filter((link) => link.connectionId === connection.id).map(({ connectionId: _connectionId, ...link }) => link),
    }));
  });
}

/**
 * Ends a connection inside the caller's transaction: forgets its tokens and
 * secret and unlinks its services, which book in LobbyStack again. Copies of
 * its bookings stay, as LobbyStack's history. Returns the connection it
 * ended, or undefined when it was already gone.
 */
async function disconnectSchedulerInTransaction(tx: DatabaseTransaction, input: { businessId: string; connectionId: string; userId: string }) {
  const connection = await liveConnectionInTransaction(tx, input, true);
  if (!connection) return undefined;
  await tx.update(schedulerConnections).set({ status: "disconnected", encryptedAccessToken: null, encryptedRefreshToken: null, tokenExpiresAt: null, encryptedWebhookSecret: null, webhookId: null, updatedAt: new Date() })
    .where(and(eq(schedulerConnections.id, connection.id), eq(schedulerConnections.businessId, input.businessId)));
  await tx.delete(schedulerServiceLinks).where(and(eq(schedulerServiceLinks.businessId, input.businessId), eq(schedulerServiceLinks.connectionId, connection.id)));
  await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.userId, eventType: "scheduler_connection.disconnected", entityType: "scheduler_connection", entityId: connection.id, payload: { provider: connection.provider } });
  await refreshSnapshotInTransaction(tx, input.businessId, connection.id, "scheduler_disconnected");
  return connection;
}

async function refreshSnapshotInTransaction(tx: DatabaseTransaction, businessId: string, connectionId: string, reason: string): Promise<void> {
  await enqueueOutbox(tx, { topic: "snapshot.refresh", businessId, aggregateType: "scheduler_connection", aggregateId: connectionId, dedupeKey: `scheduler:${connectionId}:snapshot:${Date.now()}`, payload: { businessId, reason } });
}

/**
 * Connects a scheduler account after the owner's OAuth consent: keeps its
 * tokens, sealed, makes the staff entry its bookings carry, and subscribes to
 * its cancellations and moves. Connecting the account already connected keeps
 * its links; another account takes the business's place with that scheduler,
 * and the old account's links go with it.
 */
export async function connectScheduler(context: DomainContext, input: { userId: string; businessId: string; provider: SchedulerProvider; tokens: SchedulerTokens }): Promise<string> {
  const access = context.schedulers;
  const client = schedulerClientFor(context, input.provider);
  if (!access) throw new SchedulerError("unavailable", `${schedulerLabel(input.provider)} isn't available on this deployment.`);
  const account = await client.getAccount({ accessToken: input.tokens.accessToken });
  // A release test connects only the accounts it names, as it does calendars.
  assertCertificationRecipient("email", account.email ?? "");
  const fields = {
    connectedByUserId: input.userId,
    externalAccountId: account.id,
    accountName: account.name ?? null,
    accountEmail: account.email ?? null,
    accountTimezone: account.timezone ?? null,
    externalOrganizationId: account.organizationId ?? null,
    encryptedAccessToken: access.seal(input.tokens.accessToken),
    encryptedRefreshToken: input.tokens.refreshToken ? access.seal(input.tokens.refreshToken) : null,
    tokenExpiresAt: new Date(Date.now() + input.tokens.expiresIn * 1000),
    status: "connected" as const,
    lastError: null,
  };
  // Another account takes the place of the one connected: its webhook goes first, with a
  // token renewed if it expired, since the connection forgets its tokens as it ends.
  const previous = await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    return (await tx.select({ id: schedulerConnections.id, accountId: schedulerConnections.externalAccountId, webhookId: schedulerConnections.webhookId }).from(schedulerConnections)
      .where(and(eq(schedulerConnections.businessId, input.businessId), eq(schedulerConnections.provider, input.provider), ne(schedulerConnections.status, "disconnected"))).limit(1))[0];
  });
  const previousWebhookId = previous && previous.accountId !== account.id ? previous.webhookId : null;
  if (previous && previousWebhookId) {
    await withSchedulerToken(context, { businessId: input.businessId, connectionId: previous.id, provider: input.provider }, async (scheduler, accessToken) => await scheduler.deleteWebhook({ accessToken, webhookId: previousWebhookId }), { markRefusal: false }).catch(() => undefined);
  }
  const result = await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    const [live] = await tx.select({ id: schedulerConnections.id, accountId: schedulerConnections.externalAccountId }).from(schedulerConnections)
      .where(and(eq(schedulerConnections.businessId, input.businessId), eq(schedulerConnections.provider, input.provider), ne(schedulerConnections.status, "disconnected"))).limit(1).for("update");
    if (live && live.accountId === account.id) {
      await tx.update(schedulerConnections).set({ ...fields, updatedAt: new Date() }).where(and(eq(schedulerConnections.id, live.id), eq(schedulerConnections.businessId, input.businessId)));
      await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.userId, eventType: "scheduler_connection.reconnected", entityType: "scheduler_connection", entityId: live.id, payload: { provider: input.provider } });
      return live.id;
    }
    // Another account: the business has one connection to each scheduler, so the old one ends first.
    if (live) await disconnectSchedulerInTransaction(tx, { businessId: input.businessId, connectionId: live.id, userId: input.userId });
    const [created] = await tx.insert(schedulerConnections).values({ businessId: input.businessId, provider: input.provider, ...fields }).returning({ id: schedulerConnections.id });
    if (!created) throw new Error("The scheduler connection could not be saved.");
    const [business] = await tx.select({ timezone: businesses.timezone }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
    await ensurePlaceholderStaffInTransaction(tx, { businessId: input.businessId, connectionId: created.id, provider: input.provider, timezone: business?.timezone ?? account.timezone ?? "UTC" });
    await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.userId, eventType: "scheduler_connection.connected", entityType: "scheduler_connection", entityId: created.id, payload: { provider: input.provider, ...(live ? { replaced: live.id } : {}) } });
    return created.id;
  });
  // Without the webhook, the six-hourly repair keeps the copies in step and tries again.
  await ensureSchedulerWebhook(context, { businessId: input.businessId, connectionId: result, provider: input.provider }).catch(() => undefined);
  await recordProductEventBestEffort(context, { name: "integration.calendar_connected", businessId: input.businessId, distinctId: getPostHogDistinctIdForBusinessSystem(input.businessId), properties: { provider: input.provider, scope: "business" } });
  return result;
}

/**
 * Disconnects a scheduler: takes its webhook away while its token still
 * works, then forgets the connection. Its services book in LobbyStack again.
 */
export async function disconnectScheduler(context: DomainContext, input: { userId: string; businessId: string; connectionId: string }): Promise<void> {
  const connection = await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    return await liveConnectionInTransaction(tx, input);
  });
  if (!connection) throw notFound();
  const webhookId = connection.webhookId;
  if (webhookId && context.schedulers?.clients[connection.provider]) {
    // Leaving, a refused token isn't news to alert anyone about.
    await withSchedulerToken(context, { businessId: input.businessId, connectionId: connection.id, provider: connection.provider }, async (client, accessToken) => await client.deleteWebhook({ accessToken, webhookId }), { markRefusal: false }).catch(() => undefined);
  }
  await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    await disconnectSchedulerInTransaction(tx, input);
  });
}

export type SchedulerLinkService = { id: string; name: string; durationMinutes: number; active: boolean; link: { connectionId: string; eventTypeId: string } | null };

/** The account's event types and the business's services, for linking one to the other. */
export async function schedulerLinkOptions(context: DomainContext, input: { userId: string; businessId: string; connectionId: string }): Promise<{ eventTypes: SchedulerEventType[]; services: SchedulerLinkService[] }> {
  const connection = await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    return await liveConnectionInTransaction(tx, input);
  });
  if (!connection) throw notFound();
  const eventTypes = await eventTypesOf(context, connection);
  const serviceRows = await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    const rows = await tx.select({ id: services.id, name: services.name, durationMinutes: services.durationMinutes, active: services.active }).from(services).where(and(eq(services.businessId, input.businessId), isNull(services.deletedAt))).orderBy(asc(services.name), asc(services.id));
    const links = await tx.select({ serviceId: schedulerServiceLinks.serviceId, connectionId: schedulerServiceLinks.connectionId, eventTypeId: schedulerServiceLinks.externalEventTypeId }).from(schedulerServiceLinks).where(eq(schedulerServiceLinks.businessId, input.businessId));
    return rows.map((row) => {
      const link = links.find((item) => item.serviceId === row.id);
      return { ...row, link: link ? { connectionId: link.connectionId, eventTypeId: link.eventTypeId } : null };
    });
  });
  return { eventTypes, services: serviceRows };
}

async function eventTypesOf(context: DomainContext, connection: typeof schedulerConnections.$inferSelect): Promise<SchedulerEventType[]> {
  const account = { id: connection.externalAccountId, ...(connection.externalOrganizationId ? { organizationId: connection.externalOrganizationId } : {}) };
  return await withSchedulerToken(context, { businessId: connection.businessId, connectionId: connection.id, provider: connection.provider }, async (client, accessToken) => await client.listEventTypes({ accessToken, account }));
}

const UNSUPPORTED_TEXT: Record<SchedulerUnsupportedReason, string> = {
  paid: "it takes a payment",
  seats: "several people share each time",
  recurring: "one booking makes a series",
  confirmation: "the host confirms each booking first",
  questions: "it asks a required question LobbyStack can't answer",
  location: "the person must say where the meeting happens",
  poll: "it's a meeting poll",
};

/**
 * Links services to the account's event types, or with a null event type
 * unlinks them. A linked service books in the scheduler, with the event
 * type's length; a service linked elsewhere moves to this connection.
 * Event types LobbyStack can't book are refused with the reason.
 */
export async function saveSchedulerLinks(context: DomainContext, input: { userId: string; businessId: string; connectionId: string; links: Array<{ serviceId: string; eventTypeId: string | null }> }): Promise<void> {
  if (input.links.length > 200) throw invalid("Link up to 200 services at a time.");
  const connection = await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    return await liveConnectionInTransaction(tx, input);
  });
  if (!connection) throw notFound();
  const eventTypes = input.links.some((link) => link.eventTypeId) ? await eventTypesOf(context, connection) : [];
  await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    if (!await liveConnectionInTransaction(tx, input, true)) throw notFound();
    const serviceIds = [...new Set(input.links.map((link) => link.serviceId))];
    const known = serviceIds.length ? (await tx.select({ id: services.id }).from(services).where(and(eq(services.businessId, input.businessId), inArray(services.id, serviceIds), isNull(services.deletedAt)))).map((row) => row.id) : [];
    let linked = 0;
    let unlinked = 0;
    for (const link of input.links) {
      if (!known.includes(link.serviceId)) throw invalid("One of the services wasn't found.");
      if (!link.eventTypeId) {
        unlinked += (await tx.delete(schedulerServiceLinks).where(and(eq(schedulerServiceLinks.businessId, input.businessId), eq(schedulerServiceLinks.serviceId, link.serviceId), eq(schedulerServiceLinks.connectionId, connection.id))).returning({ id: schedulerServiceLinks.id })).length;
        continue;
      }
      const eventType = eventTypes.find((item) => item.id === link.eventTypeId);
      if (!eventType) throw invalid(`That event type isn't in the ${schedulerLabel(connection.provider)} account any more.`);
      if (eventType.unsupported) throw invalid(`LobbyStack can't book "${eventType.name}": ${UNSUPPORTED_TEXT[eventType.unsupported]}.`);
      const values = { connectionId: connection.id, externalEventTypeId: eventType.id, eventTypeName: eventType.name.slice(0, 255), durationMinutes: eventType.durationMinutes, needsEmail: eventType.needsEmail, bookingUrl: eventType.bookingUrl ?? null, details: eventType.details };
      await tx.insert(schedulerServiceLinks).values({ businessId: input.businessId, serviceId: link.serviceId, createdByUserId: input.userId, ...values })
        .onConflictDoUpdate({ target: [schedulerServiceLinks.businessId, schedulerServiceLinks.serviceId], set: { ...values, updatedAt: new Date() } });
      linked += 1;
    }
    await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: input.userId, eventType: "scheduler_links.updated", entityType: "scheduler_connection", entityId: connection.id, payload: { provider: connection.provider, linked, unlinked } });
    await refreshSnapshotInTransaction(tx, input.businessId, connection.id, "scheduler_links_updated");
  });
}
