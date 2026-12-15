import type { Database } from "@lobbystack/db";
import type { SchedulerAccess } from "@lobbystack/providers/schedulers/access";

import type { SnapshotCacheClient } from "./snapshotCache";

export type DomainContext = {
  db: Database;
  embeddings?: { fingerprint?: string; embed(values: string[], onUsage?: (usage: unknown) => Promise<void> | void): Promise<number[][]> };
  snapshotCache?: SnapshotCacheClient;
  /**
   * Cal.com and Calendly, for services that book there
   * (docs/features/calendar-integrations.md). Without it, or without the
   * linked scheduler's client, those services take requests as messages.
   */
  schedulers?: SchedulerAccess;
  /**
   * The worker's database, for work on a scheduler's tokens and webhooks that
   * must run in the worker's role and commit on its own: a dashboard request
   * connecting or linking a scheduler lends it, and an API request with an
   * Idempotency-Key, whose `db` is its transaction, gets it so a renewed token
   * outlasts a rollback. Without it, `db` is used, as in the worker and calls.
   */
  workerDb?: Database;
  /**
   * Set where `db` is a transaction that commits after the domain's work
   * returns, as an API request with an Idempotency-Key's
   * (publicApi/idempotency.ts): work done outside the database, such as a
   * booking made in a scheduler, gives here how to undo it, and it is undone
   * when that transaction doesn't commit. Elsewhere each transaction commits
   * as it ends, and nothing is undone.
   */
  onRollback?: (undo: () => Promise<void>) => void;
};
