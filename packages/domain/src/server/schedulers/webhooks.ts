import { randomBytes } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";

import { schedulerConnections, withBusinessTransaction, type SchedulerProvider } from "@lobbystack/db";

import type { DomainContext } from "../context";
import { asSchedulerWorker, withSchedulerToken } from "./access";

/**
 * Where a connection's webhook deliveries go: an address for each
 * connection, so each delivery is checked with that connection's own secret.
 */
export function schedulerWebhookUrl(appUrl: string, input: { provider: string; businessId: string; connectionId: string }): string {
  return new URL(`/api/webhooks/${input.provider}/${input.businessId}/${input.connectionId}`, appUrl).toString();
}

/**
 * Subscribes LobbyStack to a connection's cancellations and moves with a new
 * secret, replacing the subscription it had. Without APP_BASE_URL there's no
 * address to give, and the six-hourly repair alone keeps the copies in step.
 * Returns whether a subscription is in place.
 */
export async function ensureSchedulerWebhook(dashboardOrWorker: DomainContext, input: { businessId: string; connectionId: string; provider: SchedulerProvider }): Promise<boolean> {
  const context = asSchedulerWorker(dashboardOrWorker);
  const access = context.schedulers;
  if (!access?.appUrl) return false;
  const where = and(eq(schedulerConnections.id, input.connectionId), eq(schedulerConnections.businessId, input.businessId), ne(schedulerConnections.status, "disconnected"));
  const [connection] = await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) =>
    await tx.select({ accountId: schedulerConnections.externalAccountId, organizationId: schedulerConnections.externalOrganizationId, webhookId: schedulerConnections.webhookId }).from(schedulerConnections).where(where).limit(1));
  if (!connection) return false;
  const target = { businessId: input.businessId, connectionId: input.connectionId, provider: input.provider };
  const oldWebhookId = connection.webhookId;
  const secret = randomBytes(32).toString("hex");
  const account = { id: connection.accountId, ...(connection.organizationId ? { organizationId: connection.organizationId } : {}) };
  const url = schedulerWebhookUrl(access.appUrl, input);
  const created = await withSchedulerToken(context, target, async (client, accessToken) => {
    // The old subscription goes first, since a scheduler may refuse a second one for the same address.
    // Once it's gone the connection says so, so that a new one failing leaves the repair to subscribe again.
    if (oldWebhookId && await client.deleteWebhook({ accessToken, webhookId: oldWebhookId }).then(() => true, () => false)) {
      await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) =>
        await tx.update(schedulerConnections).set({ webhookId: null, encryptedWebhookSecret: null, updatedAt: new Date() }).where(and(where, eq(schedulerConnections.webhookId, oldWebhookId))));
    }
    return { client, accessToken, webhookId: (await client.createWebhook({ accessToken, account, url, secret })).id };
  });
  const stored = await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) =>
    await tx.update(schedulerConnections).set({ webhookId: created.webhookId, encryptedWebhookSecret: access.seal(secret), updatedAt: new Date() }).where(where).returning({ id: schedulerConnections.id }));
  if (!stored.length) {
    // Disconnected meanwhile: take the new subscription away again.
    await created.client.deleteWebhook({ accessToken: created.accessToken, webhookId: created.webhookId }).catch(() => undefined);
    return false;
  }
  return true;
}
