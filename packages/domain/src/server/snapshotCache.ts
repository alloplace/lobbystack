import { snapshotSchema } from "@lobbystack/contracts";
import { isUuid, receptionistsAreListings, type BusinessContextSnapshot } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

import { snapshotForReceptionist } from "../snapshot";
import type { DomainContext } from "./context";
import { loadLatestBusinessSnapshot } from "./knowledge";
import { loadReceptionistView, receptionistViewFor, type ReceptionistViewRead } from "./receptionistSnapshots";

export const SNAPSHOT_CACHE_TTL_SECONDS = 300;
// How long a process keeps a parsed snapshot while Redis still names its
// version, and how much snapshot JSON (in characters) it keeps in all.
export const SNAPSHOT_MEMORY_MAX_AGE_MS = 60_000;
export const SNAPSHOT_MEMORY_MAX_CHARS = 16 * 1024 * 1024;

export type SnapshotCacheClient = {
  get(businessId: string): Promise<BusinessContextSnapshot | null>;
  set(businessId: string, snapshot: BusinessContextSnapshot): Promise<void>;
  /** A receptionist's view this process keeps, while Redis names its version (getCachedReceptionistSnapshot). */
  getView?(businessId: string, receptionist: string): Promise<ReceptionistViewRead | undefined>;
  /** Keeps a view read from the database, and names its version in Redis where nothing names one. */
  keepView?(businessId: string, receptionist: string, read: ReceptionistViewRead): Promise<void>;
};

export function snapshotCacheKey(businessId: string): string {
  return `${process.env.REDIS_PREFIX ?? "lobbystack"}:widget:snapshot:${businessId}`;
}

/**
 * The version of the business's newest snapshot: written by a refresh after
 * the snapshot under snapshotCacheKey, or by a reader that loaded a
 * receptionist's view while no version was named.
 */
export function snapshotVersionKey(businessId: string): string {
  return `${process.env.REDIS_PREFIX ?? "lobbystack"}:widget:snapshot-version:${businessId}`;
}

export function deserializeSnapshot(raw: string | null | undefined): BusinessContextSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = snapshotSchema.loose().safeParse(JSON.parse(raw));
    return parsed.success ? (parsed.data as BusinessContextSnapshot) : null;
  } catch {
    return null;
  }
}

/** The slice of an ioredis client the snapshot cache uses. */
export type SnapshotRedis = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", seconds: number): Promise<unknown>;
  set(key: string, value: string, mode: "EX", seconds: number, condition: "NX"): Promise<unknown>;
};

/** Freezes a parsed snapshot all the way down, since every reader shares it. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as object)) deepFreeze(child);
  }
  return value;
}

/**
 * A snapshot cache over Redis. `redis` is resolved on every call; a missing
 * client or a Redis error reads as a miss and drops the write.
 *
 * Every chat message and call start reads the business's snapshot, which
 * grows with its receptionists (2.3 MB and 7 ms to parse for 50), or one
 * receptionist's view of it, so the cache keeps each parsed snapshot and
 * view in memory and, while Redis names the same version, reads only the
 * version: a refresh shows as soon as Redis has it, as before. A kept
 * snapshot or view is frozen, since every reader shares it. One goes when
 * those kept pass SNAPSHOT_MEMORY_MAX_CHARS, least recently read first, and
 * after SNAPSHOT_MEMORY_MAX_AGE_MS, which bounds how long one shows after an
 * older release, which writes no version, replaced it. With no version in
 * Redis every read parses the snapshot, as before, and reads the view from
 * the database. Keep one cache per process: the memory is the instance's.
 */
export function redisSnapshotCache(
  redis: () => SnapshotRedis | undefined,
  options: { maxAgeMs?: number; maxChars?: number; now?: () => number } = {},
): SnapshotCacheClient {
  const maxAgeMs = options.maxAgeMs ?? SNAPSHOT_MEMORY_MAX_AGE_MS;
  const maxChars = options.maxChars ?? SNAPSHOT_MEMORY_MAX_CHARS;
  const now = options.now ?? Date.now;
  // Snapshots and views, in the order they were last read, so the first is the one to drop.
  const kept = new Map<string, { value: BusinessContextSnapshot | ReceptionistViewRead; version: string; chars: number; keptAt: number }>();
  let keptChars = 0;
  const forget = (key: string) => {
    const entry = kept.get(key);
    if (!entry) return;
    kept.delete(key);
    keptChars -= entry.chars;
  };
  const keep = (key: string, value: BusinessContextSnapshot | ReceptionistViewRead, version: string, chars: number) => {
    kept.set(key, { value: deepFreeze(value), version, chars, keptAt: now() });
    keptChars += chars;
    for (const [oldest] of kept) {
      if (keptChars <= maxChars) break;
      forget(oldest);
    }
  };
  // What the key keeps, while it is young enough and Redis names its version, as the one read last.
  const fresh = async (client: SnapshotRedis, businessId: string, key: string) => {
    const entry = kept.get(key);
    if (!entry || now() - entry.keptAt >= maxAgeMs) return undefined;
    const version = await client.get(snapshotVersionKey(businessId)).catch(() => null);
    if (version !== entry.version) return undefined;
    if (kept.get(key) === entry) {
      kept.delete(key);
      kept.set(key, entry);
    }
    return entry.value;
  };
  const viewKey = (businessId: string, receptionist: string) => `view:${businessId}:${receptionist}`;
  return {
    async get(businessId) {
      const client = redis();
      if (!client) return null;
      const key = `snapshot:${businessId}`;
      const hit = await fresh(client, businessId, key);
      if (hit) return hit as BusinessContextSnapshot;
      const raw = await client.get(snapshotCacheKey(businessId)).catch(() => null);
      const snapshot = deserializeSnapshot(raw);
      forget(key);
      if (!snapshot || !raw || raw.length > maxChars) return snapshot;
      keep(key, snapshot, snapshot.version, raw.length);
      return snapshot;
    },
    async set(businessId, snapshot) {
      const client = redis();
      if (!client) return;
      // The version only once the snapshot is stored, so Redis never names a
      // version it hasn't got.
      const stored = await client.set(snapshotCacheKey(businessId), JSON.stringify(snapshot), "EX", SNAPSHOT_CACHE_TTL_SECONDS).then(() => true, () => false);
      if (stored) await client.set(snapshotVersionKey(businessId), snapshot.version, "EX", SNAPSHOT_CACHE_TTL_SECONDS).catch(() => undefined);
    },
    async getView(businessId, receptionist) {
      const client = redis();
      if (!client) return undefined;
      return await fresh(client, businessId, viewKey(businessId, receptionist)) as ReceptionistViewRead | undefined;
    },
    async keepView(businessId, receptionist, read) {
      const client = redis();
      if (!client) return;
      const key = viewKey(businessId, receptionist);
      forget(key);
      // A version with no views is kept too, so its readers go straight to the snapshot.
      const chars = Math.max(read.chars, 100);
      if (chars <= maxChars) keep(key, read, read.version, chars);
      // Only where Redis names none: a read can be older than the version a refresh named meanwhile.
      await client.set(snapshotVersionKey(businessId), read.version, "EX", SNAPSHOT_CACHE_TTL_SECONDS, "NX").catch(() => undefined);
    },
  };
}

export async function getCachedBusinessSnapshot(
  context: DomainContext,
  input: { businessId: string },
): Promise<BusinessContextSnapshot | null> {
  const cache = context.snapshotCache;
  if (!cache) {
    return await loadLatestBusinessSnapshot(context, { businessId: input.businessId });
  }
  const cached = await cache.get(input.businessId).catch(() => null);
  if (cached) return cached;
  const snapshot = await loadLatestBusinessSnapshot(context, { businessId: input.businessId });
  if (snapshot) {
    await cache.set(input.businessId, snapshot).catch(() => undefined);
  }
  return snapshot;
}

/**
 * One receptionist's view of the business's snapshot: its own settings and
 * the articles it may use (snapshotForReceptionist). Null, or a receptionist
 * that is paused, archived or unknown, gets the default receptionist's view;
 * the view's `receptionist` says which one answers, for the call or chat's
 * record. cameFromReceptionistId names the receptionist the sign, page or
 * number belongs to, where the entry point answers as another; where
 * receptionists are listings the view then names a paused or archived
 * listing (inactiveListing). It may be a promise, read beside the view.
 *
 * The view is the one the newest refresh stored (receptionistSnapshots),
 * kept in memory while Redis names its version. A business whose newest
 * snapshot has none, as one built before views, or whose view can't be
 * read, gets it cut from the business's snapshot, from the cache like
 * getCachedBusinessSnapshot. Null for a business with no snapshot.
 */
export async function getCachedReceptionistSnapshot(
  context: DomainContext,
  input: { businessId: string; receptionistId?: string | null | undefined; cameFromReceptionistId?: string | null | undefined | PromiseLike<string | null | undefined>; listings?: boolean },
): Promise<BusinessContextSnapshot | null> {
  const listings = input.listings ?? receptionistsAreListings();
  const [read, cameFromReceptionistId] = await Promise.all([cachedReceptionistView(context, input), input.cameFromReceptionistId]);
  if (read === null) return null;
  const cut = { receptionistId: input.receptionistId, cameFromReceptionistId, listings };
  const view = read?.stored ? receptionistViewFor(read.stored, cut) : undefined;
  if (view) return view;
  const snapshot = await getCachedBusinessSnapshot(context, { businessId: input.businessId });
  return snapshot ? snapshotForReceptionist(snapshot, input.receptionistId, cut) : null;
}

/**
 * The stored view for the receptionist: from memory, else from the database,
 * kept for the next read. Null when the business has no snapshot; undefined
 * when the view can't be read.
 */
async function cachedReceptionistView(context: DomainContext, input: { businessId: string; receptionistId?: string | null | undefined }): Promise<ReceptionistViewRead | null | undefined> {
  const cache = context.snapshotCache;
  const receptionist = input.receptionistId && isUuid(input.receptionistId) ? input.receptionistId.toLowerCase() : "default";
  const kept = await cache?.getView?.(input.businessId, receptionist).catch(() => undefined);
  if (kept) return kept;
  try {
    const read = await loadReceptionistView(context, { businessId: input.businessId, receptionistId: input.receptionistId });
    if (!read) return null;
    await cache?.keepView?.(input.businessId, receptionist, read).catch(() => undefined);
    return read;
  } catch (error) {
    // The business's snapshot may still be in Redis.
    logEvent("warn", "snapshot.receptionist_view_unread", { businessId: input.businessId, error });
    return undefined;
  }
}
