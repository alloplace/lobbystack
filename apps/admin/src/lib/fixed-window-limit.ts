import { createHash } from "node:crypto";

import { countFixedWindow, type FixedWindowLimit } from "@lobbystack/jobs";

import { readyRedis } from "./redis";

// The counters themselves are the jobs package's, so the worker counts the
// limits it shares with the admin, as a visitor's package emails, under the
// same keys.
export { fixedWindowLimit, type FixedWindowLimit } from "@lobbystack/jobs";

export type FixedWindowResult =
  | { allowed: true }
  | { allowed: false; status: 429 | 503; reason: string };

/**
 * Counts one request against every limit, or reports the first exhausted one.
 * Without REDIS_URL outside production every request is allowed; in
 * production a missing or failing Redis rejects with 503.
 */
export async function enforceFixedWindow(limits: FixedWindowLimit[]): Promise<FixedWindowResult> {
  try {
    const store = await readyRedis();
    if (!store) throw new Error("REDIS_URL is required for rate limiting.");
    const blocked = await countFixedWindow(store, limits);
    if (blocked) return { allowed: false, status: 429, reason: blocked.reason };
    return { allowed: true };
  } catch {
    if (process.env.NODE_ENV !== "production" && !process.env.REDIS_URL) return { allowed: true };
    return { allowed: false, status: 503, reason: "rate_limit_unavailable" };
  }
}

/** The SHA-256 digest that stands in for a client's IP address in a counter's key. */
export function clientIpDigest(ip: string): string {
  return createHash("sha256").update(ip).digest("hex");
}
