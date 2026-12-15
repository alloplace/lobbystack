/**
 * Fixed-window counters in Redis, shared by the admin's rate limits
 * (apps/admin/src/lib/fixed-window-limit.ts) and the worker, so a limit
 * both count, such as a website visitor's package emails from a chat and
 * from a call, names the same counter.
 */
export type FixedWindowLimit = {
  name: string;
  key: string;
  limit: number;
  windowSeconds: number;
  reason: string;
};

/**
 * One counter in `namespace`, named by `key` and the current window. The key
 * goes into Redis as it is: ids (a user's, a business's, an API key's) name
 * their counters directly, as the public API's per-key limit does, and an IP
 * address goes in as its SHA-256 digest, so Redis never holds an address.
 */
export function fixedWindowLimit(namespace: string, name: string, key: string, maximum: number, windowSeconds: number, reason: string): FixedWindowLimit {
  const bucket = Math.floor(Date.now() / (windowSeconds * 1_000));
  return {
    name,
    key: `${process.env.REDIS_PREFIX ?? "lobbystack"}:${namespace}:${name}:${key}:${bucket}`,
    limit: maximum,
    windowSeconds,
    reason,
  };
}

/** What the counters need of a Redis client: ioredis's `eval`. */
export type FixedWindowStore = { eval(script: string, numKeys: number, ...args: string[]): Promise<unknown> };

// Check every counter first, then count the request against all of them, so a
// rejected request consumes no quota.
const script = `
  for index, key in ipairs(KEYS) do
    local count = tonumber(redis.call('GET', key) or '0')
    if count >= tonumber(ARGV[index * 2 - 1]) then return index end
  end
  for index, key in ipairs(KEYS) do
    local count = redis.call('INCR', key)
    if count == 1 then redis.call('EXPIRE', key, tonumber(ARGV[index * 2])) end
  end
  return 0
`;

/**
 * Counts one request against every limit and returns undefined, or returns
 * the first exhausted limit and counts nothing. A Redis failure throws, so
 * each caller decides what a missing count means.
 */
export async function countFixedWindow(store: FixedWindowStore, limits: FixedWindowLimit[]): Promise<FixedWindowLimit | undefined> {
  if (limits.length === 0) return undefined;
  const args = limits.flatMap((entry) => [String(entry.limit), String(entry.windowSeconds + 1)]);
  const blockedIndex = Number(await store.eval(script, limits.length, ...limits.map((entry) => entry.key), ...args));
  if (blockedIndex <= 0) return undefined;
  return limits[blockedIndex - 1] ?? { name: "rate_limit", key: "", limit: 0, windowSeconds: 0, reason: "rate_limit" };
}

const HOUR_SECONDS = 60 * 60;

/**
 * A website visitor's package-email limits at one business, the same for a
 * chat and a website call (docs/features/info-packages.md#limits): one counter
 * for the visitor and one for their IP address's digest, each an hour long.
 * The maximums are shared's INFO_PACKAGE_SEND_LIMITS, which callers pass in.
 */
export function infoPackageRequestLimits(
  input: { businessId: string; visitorId?: string | undefined; ipHash?: string | undefined },
  maximum: { perVisitorPerHour: number; perIpPerHour: number },
): FixedWindowLimit[] {
  const limits: FixedWindowLimit[] = [];
  if (input.visitorId) limits.push(fixedWindowLimit("widget", "package-visitor-hour", `${input.businessId}:${input.visitorId}`, maximum.perVisitorPerHour, HOUR_SECONDS, "rate_limit_package_visitor"));
  if (input.ipHash) limits.push(fixedWindowLimit("widget", "package-ip-hour", `${input.businessId}:${input.ipHash}`, maximum.perIpPerHour, HOUR_SECONDS, "rate_limit_package_ip"));
  return limits;
}

/**
 * A website visitor's limits on the download links a chat shows at one
 * business (docs/features/info-packages.md#share-a-link-in-a-chat), counted
 * apart from their package emails: one counter for the visitor and one for
 * their IP address's digest, each an hour long. The maximums are shared's
 * INFO_PACKAGE_LINK_LIMITS, which callers pass in.
 */
export function infoPackageLinkLimits(
  input: { businessId: string; visitorId?: string | undefined; ipHash?: string | undefined },
  maximum: { perVisitorPerHour: number; perIpPerHour: number },
): FixedWindowLimit[] {
  const limits: FixedWindowLimit[] = [];
  if (input.visitorId) limits.push(fixedWindowLimit("widget", "package-link-visitor-hour", `${input.businessId}:${input.visitorId}`, maximum.perVisitorPerHour, HOUR_SECONDS, "rate_limit_package_link_visitor"));
  if (input.ipHash) limits.push(fixedWindowLimit("widget", "package-link-ip-hour", `${input.businessId}:${input.ipHash}`, maximum.perIpPerHour, HOUR_SECONDS, "rate_limit_package_link_ip"));
  return limits;
}
