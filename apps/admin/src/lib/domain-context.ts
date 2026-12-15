import { getAppDatabase, getWorkerDatabase } from "./api-helpers";
import { createEmbeddingProvider } from "@lobbystack/providers";
import { createSchedulerAccess } from "@lobbystack/providers/schedulers/access";

import { getAdminSnapshotCache } from "./widget-snapshot-cache";

// Cal.com and Calendly, for services that book there: the clients this
// deployment has variables for, and ENCRYPTION_KEY to open their tokens.
function schedulers() {
  const access = createSchedulerAccess();
  return access ? { schedulers: access } : {};
}

export function createDomainContext() {
  const embeddings = createEmbeddingProvider();
  return { db: getAppDatabase().db, ...(embeddings ? { embeddings } : {}), ...schedulers() };
}

export function createWorkerDomainContext() {
  const embeddings = createEmbeddingProvider();
  return { db: getWorkerDatabase().db, snapshotCache: getAdminSnapshotCache(), ...(embeddings ? { embeddings } : {}), ...schedulers() };
}

/**
 * The dashboard's context for connecting, linking and disconnecting Cal.com
 * or Calendly: it checks the operator as the app does, and refreshes the
 * scheduler's token and sets up its webhook as the worker does.
 */
export function createSchedulerDomainContext() {
  return { ...createDomainContext(), workerDb: getWorkerDatabase().db };
}
