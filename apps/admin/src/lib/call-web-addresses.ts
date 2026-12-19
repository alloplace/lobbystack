import { listCallWebAddresses, type CallWebAddress } from "@lobbystack/jobs";

import { getRedis, waitForRedis } from "./redis";

/**
 * The web addresses a call from the website chat showed in its chat window
 * (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat),
 * which the worker keeps in Redis under the call. None without Redis, where
 * no call could keep one; undefined when Redis doesn't answer, so the window
 * keeps those it shows until its next read.
 */
export async function readCallWebAddresses(callId: string): Promise<CallWebAddress[] | undefined> {
  const redis = getRedis();
  if (!redis) return [];
  try {
    await waitForRedis(redis);
    return await listCallWebAddresses(redis, callId);
  } catch {
    return undefined;
  }
}
