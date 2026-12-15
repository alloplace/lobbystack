import { afterEach, describe, expect, it, vi } from "vitest";

/** How the limiter calls EVAL: the script, how many keys follow, then the keys and their arguments. */
type EvalCall = (script: string, numKeys: number, ...rest: string[]) => Promise<number>;
const mocks = vi.hoisted(() => ({ redis: undefined as { eval: EvalCall } | undefined }));
vi.mock("./redis", () => ({ readyRedis: async () => mocks.redis, closeRedis: vi.fn() }));

import { allowInfoPackageLinkRequest, allowInfoPackageRequest, buildWidgetRateLimits, widgetChatDailyPercent } from "./widget-policy";

afterEach(() => {
  mocks.redis = undefined;
  vi.unstubAllEnvs();
});

const keyFor = (operation: "config" | "chat", name: string) =>
  buildWidgetRateLimits({ businessId: "business", widgetKeyId: "key", operation }).find((entry) => entry.name === `${operation}-${name}`)!.key;

describe("widget policy", () => {
  it("gives chat its own per-key counters so widget opens do not spend the chat budget", () => {
    expect(keyFor("chat", "key-minute")).not.toBe(keyFor("config", "key-minute"));
    expect(keyFor("chat", "key-hour")).not.toBe(keyFor("config", "key-hour"));
  });

  it("has no platform-wide counter shared by every business", () => {
    const first = buildWidgetRateLimits({ businessId: "first", widgetKeyId: "key", operation: "chat" }).map((entry) => entry.key);
    const second = buildWidgetRateLimits({ businessId: "second", widgetKeyId: "key", operation: "chat" }).map((entry) => entry.key);
    expect(first.filter((key) => second.includes(key))).toEqual([]);
  });
});

describe("the share of a month's chats one day may start (AUDIT-004)", () => {
  it("is a quarter unless the deployment says otherwise", () => {
    expect(widgetChatDailyPercent({})).toBe(25);
    expect(widgetChatDailyPercent({ WIDGET_CHAT_DAILY_PERCENT: " " })).toBe(25);
  });

  it.each([["1", 1], ["10", 10], [" 50 ", 50], ["99", 99]])("follows WIDGET_CHAT_DAILY_PERCENT=%s", (value, percent) => {
    expect(widgetChatDailyPercent({ WIDGET_CHAT_DAILY_PERCENT: value })).toBe(percent);
  });

  it.each(["100", "250", "off", "OFF", "false"])("turns the daily limit off with %s", (value) => {
    expect(widgetChatDailyPercent({ WIDGET_CHAT_DAILY_PERCENT: value })).toBeNull();
  });

  // A typo keeps the protection rather than dropping it.
  it.each(["0", "-5", "12.5", "lots", "true"])("keeps the default for a value it can't use (%s)", (value) => {
    expect(widgetChatDailyPercent({ WIDGET_CHAT_DAILY_PERCENT: value })).toBe(25);
  });
});

describe("the chat's check", () => {
  it("has its own counters, apart from the chat's and the session's", () => {
    const verify = buildWidgetRateLimits({ businessId: "business", widgetKeyId: "key", visitorId: "visitor", ipHash: "ip", operation: "verify" }).map((entry) => entry.key);
    const chat = buildWidgetRateLimits({ businessId: "business", widgetKeyId: "key", visitorId: "visitor", ipHash: "ip", operation: "chat" }).map((entry) => entry.key);
    const session = buildWidgetRateLimits({ businessId: "business", widgetKeyId: "key", visitorId: "visitor", ipHash: "ip", operation: "session" }).map((entry) => entry.key);
    expect(verify.length).toBeGreaterThan(0);
    expect(verify.filter((key) => chat.includes(key) || session.includes(key))).toEqual([]);
  });
});

describe("the package emails a website visitor asks for", () => {
  // Counts in memory as the limiter's script does: check every counter, then count against all of them.
  function memoryRedis() {
    const store = new Map<string, number>();
    return { eval: async (_script: string, numKeys: number, ...rest: string[]) => {
      const keys = rest.slice(0, numKeys);
      const blocked = keys.findIndex((key, index) => (store.get(key) ?? 0) >= Number(rest[numKeys + index * 2]));
      if (blocked >= 0) return blocked + 1;
      for (const key of keys) store.set(key, (store.get(key) ?? 0) + 1);
      return 0;
    } };
  }

  it("lets a visitor ask for 5 an hour and an IP address for 10, at each business", async () => {
    mocks.redis = memoryRedis();
    const visitor = (visitorId: string, businessId = "business") => allowInfoPackageRequest({ businessId, visitorId, ipHash: "ip" });
    const answers: boolean[] = [];
    for (let ask = 0; ask < 6; ask += 1) answers.push(await visitor("v1"));
    expect(answers).toEqual([true, true, true, true, true, false]);
    for (const visitorId of ["v2", "v2", "v2", "v2", "v3"]) expect(await visitor(visitorId)).toBe(true);
    expect(await visitor("v4")).toBe(false);
    expect(await visitor("v1", "another business")).toBe(true);
  });

  it("says no in production when it can't count", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await allowInfoPackageRequest({ businessId: "business", visitorId: "v1" })).toBe(false);
    expect(await allowInfoPackageLinkRequest({ businessId: "business", visitorId: "v1" })).toBe(false);
  });

  it("lets a visitor have 10 chat links an hour and an IP address 30, apart from their package emails", async () => {
    mocks.redis = memoryRedis();
    const link = (visitorId: string) => allowInfoPackageLinkRequest({ businessId: "business", visitorId, ipHash: "ip" });
    for (let index = 0; index < 10; index += 1) expect(await link("v1")).toBe(true);
    expect(await link("v1")).toBe(false);
    // The visitor's package emails have counters of their own.
    expect(await allowInfoPackageRequest({ businessId: "business", visitorId: "v1", ipHash: "ip" })).toBe(true);
    for (let index = 0; index < 20; index += 1) expect(await link(`other-${index}`)).toBe(true);
    expect(await link("one-more")).toBe(false);
  });
});
