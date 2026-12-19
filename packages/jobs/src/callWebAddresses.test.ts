import { afterEach, describe, expect, it, vi } from "vitest";

import { addCallWebAddress, CALL_WEB_ADDRESS_LIMIT, callWebAddressesKey, listCallWebAddresses } from "./callWebAddresses";
import type { FixedWindowStore } from "./fixedWindow";

// Mirrors the Lua script: an address the list has stays put, a new one goes
// last, the list keeps the newest CALL_WEB_ADDRESS_LIMIT and lives on.
function memoryStore() {
  const lists = new Map<string, string[]>();
  const ttls = new Map<string, number>();
  const store: FixedWindowStore & { lrange(key: string, start: number, stop: number): Promise<string[]> } = {
    eval: vi.fn(async (_script: string, _numKeys: number, key: string, entry: string, url: string, limit: string, seconds: string) => {
      const list = lists.get(key) ?? [];
      ttls.set(key, Number(seconds));
      if (list.some((shown) => (JSON.parse(shown) as { url: string }).url === url)) return 0;
      lists.set(key, [...list, entry].slice(-Number(limit)));
      return 1;
    }),
    lrange: vi.fn(async (key: string) => lists.get(key) ?? []),
  };
  return { store, lists, ttls };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a call's web addresses", () => {
  it("are kept under the call, in the deployment's Redis prefix", () => {
    vi.stubEnv("REDIS_PREFIX", "test1");
    expect(callWebAddressesKey("call-1")).toBe("test1:live:call-web-addresses:call-1");
  });

  it("are listed in the order they were shown, each once, with the label it was first shown with", async () => {
    const { store, ttls } = memoryStore();
    expect(await addCallWebAddress(store, "call-1", { label: "Sign up", url: "https://example.com/signup" })).toBe(true);
    expect(await addCallWebAddress(store, "call-1", { label: "Pricing", url: "https://example.com/pricing" })).toBe(true);
    expect(await addCallWebAddress(store, "call-1", { label: "Create an account", url: "https://example.com/signup" })).toBe(false);
    expect(await listCallWebAddresses(store, "call-1")).toEqual([
      { label: "Sign up", url: "https://example.com/signup" },
      { label: "Pricing", url: "https://example.com/pricing" },
    ]);
    expect(await listCallWebAddresses(store, "call-2")).toEqual([]);
    // Longer than any call, so the window's read after the end finds them.
    expect(ttls.get(callWebAddressesKey("call-1"))).toBe(7_200);
  });

  it("keep only the newest when a call shows more than the limit", async () => {
    const { store } = memoryStore();
    for (let index = 0; index <= CALL_WEB_ADDRESS_LIMIT; index += 1) {
      await addCallWebAddress(store, "call-1", { label: `Page ${index}`, url: `https://example.com/${index}` });
    }
    const listed = await listCallWebAddresses(store, "call-1");
    expect(listed).toHaveLength(CALL_WEB_ADDRESS_LIMIT);
    expect(listed[0]?.url).toBe("https://example.com/1");
    expect(listed.at(-1)?.url).toBe(`https://example.com/${CALL_WEB_ADDRESS_LIMIT}`);
  });

  it("skip an entry that isn't an address", async () => {
    const store = { lrange: vi.fn(async () => ["not json", "null", JSON.stringify({ url: 5, label: "x" }), JSON.stringify({ label: "Docs", url: "https://example.com/docs" }), JSON.stringify({ label: "Docs again", url: "https://example.com/docs" })]) };
    expect(await listCallWebAddresses(store, "call-1")).toEqual([{ label: "Docs", url: "https://example.com/docs" }]);
  });

  it("send the address, its key and the limit to Redis in one script", async () => {
    vi.stubEnv("REDIS_PREFIX", "test1");
    const store: FixedWindowStore = { eval: vi.fn(async () => 1) };
    await addCallWebAddress(store, "call-1", { label: "Docs", url: "https://example.com/docs" });
    expect(store.eval).toHaveBeenCalledWith(expect.stringContaining("RPUSH"), 1, "test1:live:call-web-addresses:call-1", JSON.stringify({ label: "Docs", url: "https://example.com/docs" }), "https://example.com/docs", String(CALL_WEB_ADDRESS_LIMIT), "7200");
  });
});
