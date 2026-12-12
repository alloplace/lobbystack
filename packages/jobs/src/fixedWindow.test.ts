import { afterEach, describe, expect, it, vi } from "vitest";

import { countFixedWindow, fixedWindowLimit, infoPackageLinkLimits, infoPackageRequestLimits, type FixedWindowStore } from "./fixedWindow";

// Mirrors the Lua script: check every counter, then INCR all and EXPIRE on the first increment.
function memoryStore() {
  const counts = new Map<string, number>();
  const ttls = new Map<string, number>();
  const store: FixedWindowStore = {
    eval: vi.fn(async (_script: string, numKeys: number, ...rest: string[]) => {
      const keys = rest.slice(0, numKeys);
      const argv = rest.slice(numKeys);
      for (const [index, key] of keys.entries()) {
        if ((counts.get(key) ?? 0) >= Number(argv[index * 2])) return index + 1;
      }
      for (const [index, key] of keys.entries()) {
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        if (count === 1) ttls.set(key, Number(argv[index * 2 + 1]));
      }
      return 0;
    }),
  };
  return { store, counts, ttls };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("fixed-window counters", () => {
  it("names a counter by its namespace, name, key and current window", () => {
    const now = Date.UTC(2026, 11, 7, 5, 30);
    vi.useFakeTimers({ now });
    vi.stubEnv("REDIS_PREFIX", "test1");
    expect(fixedWindowLimit("widget", "package-visitor-hour", "b1:v1", 3, 3_600, "rate_limit_package_visitor")).toEqual({
      name: "package-visitor-hour",
      key: `test1:widget:package-visitor-hour:b1:v1:${Math.floor(now / 3_600_000)}`,
      limit: 3,
      windowSeconds: 3_600,
      reason: "rate_limit_package_visitor",
    });
  });

  it("counts against every counter, and nothing once one is full", async () => {
    const { store, counts, ttls } = memoryStore();
    const limits = [fixedWindowLimit("t", "minute", "k", 2, 60, "minute"), fixedWindowLimit("t", "day", "k", 5, 86_400, "day")];
    expect(await countFixedWindow(store, limits)).toBeUndefined();
    expect(await countFixedWindow(store, limits)).toBeUndefined();
    expect((await countFixedWindow(store, limits))?.reason).toBe("minute");
    expect([...counts.values()]).toEqual([2, 2]);
    expect([...ttls.values()]).toEqual([61, 86_401]);
    expect(await countFixedWindow(store, [])).toBeUndefined();
    expect(store.eval).toHaveBeenCalledTimes(3);
  });

  it("lets a Redis failure through to the caller", async () => {
    const store: FixedWindowStore = { eval: vi.fn().mockRejectedValue(new Error("connection lost")) };
    await expect(countFixedWindow(store, [fixedWindowLimit("t", "minute", "k", 2, 60, "minute")])).rejects.toThrow("connection lost");
  });

  it("gives a visitor's package emails one counter for the visitor and one for the IP address, at each business", () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 7, 5, 30) });
    const limits = infoPackageRequestLimits({ businessId: "b1", visitorId: "v1", ipHash: "f".repeat(64) }, { perVisitorPerHour: 3, perIpPerHour: 10 });
    expect(limits.map(({ name, limit, windowSeconds, reason }) => ({ name, limit, windowSeconds, reason }))).toEqual([
      { name: "package-visitor-hour", limit: 3, windowSeconds: 3_600, reason: "rate_limit_package_visitor" },
      { name: "package-ip-hour", limit: 10, windowSeconds: 3_600, reason: "rate_limit_package_ip" },
    ]);
    expect(limits[0]!.key).toContain(":widget:package-visitor-hour:b1:v1:");
    expect(limits[1]!.key).toContain(`:widget:package-ip-hour:b1:${"f".repeat(64)}:`);
    expect(infoPackageRequestLimits({ businessId: "b1" }, { perVisitorPerHour: 3, perIpPerHour: 10 })).toEqual([]);
  });

  it("counts a visitor's chat links apart from their package emails", () => {
    const links = infoPackageLinkLimits({ businessId: "b1", visitorId: "v1", ipHash: "f".repeat(64) }, { perVisitorPerHour: 10, perIpPerHour: 30 });
    expect(links.map(({ name, limit, windowSeconds, reason }) => ({ name, limit, windowSeconds, reason }))).toEqual([
      { name: "package-link-visitor-hour", limit: 10, windowSeconds: 3_600, reason: "rate_limit_package_link_visitor" },
      { name: "package-link-ip-hour", limit: 30, windowSeconds: 3_600, reason: "rate_limit_package_link_ip" },
    ]);
    const emails = infoPackageRequestLimits({ businessId: "b1", visitorId: "v1", ipHash: "f".repeat(64) }, { perVisitorPerHour: 3, perIpPerHour: 10 });
    expect(links.map((limit) => limit.key).filter((key) => emails.some((email) => email.key === key))).toEqual([]);
    expect(infoPackageLinkLimits({ businessId: "b1" }, { perVisitorPerHour: 10, perIpPerHour: 30 })).toEqual([]);
  });
});
