import type { FixedWindowStore } from "./fixedWindow";

/**
 * The web addresses a call from the website chat's call button shows in the
 * chat window, under the call's captions
 * (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat):
 * the worker adds one when the receptionist shows it (agent-core's
 * webAddresses.ts), and the admin's /api/voice/live/session/links hands them
 * to the window, which reads them with the call's links token. They live in
 * Redis for a few hours rather than with the call: the window reads them
 * during the call and once after it ends, and nothing else needs them.
 */
export type CallWebAddress = { label: string; url: string };

/** A call shows this many at most: a new one past them drops the oldest. */
export const CALL_WEB_ADDRESS_LIMIT = 10;

// A call lasts 30 minutes at most, and the window's last read comes right
// after it ends, so its addresses are long gone from everywhere after this.
const KEEP_SECONDS = 2 * 60 * 60;

/** Where a call's addresses are kept, oldest first. */
export function callWebAddressesKey(callId: string): string {
  return `${process.env.REDIS_PREFIX ?? "lobbystack"}:live:call-web-addresses:${callId}`;
}

// An address the list already has stays where it is, with the label it was
// first shown with; a new one goes last. Either way the list lives on.
const ADD = `
local entries = redis.call('LRANGE', KEYS[1], 0, -1)
for _, entry in ipairs(entries) do
  local ok, shown = pcall(cjson.decode, entry)
  if ok and type(shown) == 'table' and shown.url == ARGV[2] then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
    return 0
  end
end
redis.call('RPUSH', KEYS[1], ARGV[1])
redis.call('LTRIM', KEYS[1], -tonumber(ARGV[3]), -1)
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
return 1`;

/**
 * Adds an address to what a call's chat window shows. True when it is new,
 * false when the window already shows it. A Redis failure throws, so the
 * caller decides what the receptionist hears.
 */
export async function addCallWebAddress(store: FixedWindowStore, callId: string, address: CallWebAddress): Promise<boolean> {
  const added = await store.eval(ADD, 1, callWebAddressesKey(callId), JSON.stringify(address), address.url, String(CALL_WEB_ADDRESS_LIMIT), String(KEEP_SECONDS));
  return Number(added) === 1;
}

/** What the admin needs of a Redis client to read them: ioredis's `lrange`. */
export type CallWebAddressReader = { lrange(key: string, start: number, stop: number): Promise<string[]> };

/**
 * The addresses a call showed, oldest first, each once. An entry that isn't
 * one is skipped; the window checks each address again before it shows it.
 */
export async function listCallWebAddresses(store: CallWebAddressReader, callId: string): Promise<CallWebAddress[]> {
  const addresses: CallWebAddress[] = [];
  for (const entry of await store.lrange(callWebAddressesKey(callId), 0, -1)) {
    try {
      const value = JSON.parse(entry) as Record<string, unknown> | null;
      if (!value || typeof value.url !== "string" || typeof value.label !== "string" || addresses.some((shown) => shown.url === value.url)) continue;
      addresses.push({ label: value.label, url: value.url });
    } catch {
      // Not one of ours: the list holds only what addCallWebAddress wrote.
    }
  }
  return addresses.slice(-CALL_WEB_ADDRESS_LIMIT);
}
