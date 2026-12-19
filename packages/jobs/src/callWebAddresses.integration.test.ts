import { randomUUID } from "node:crypto";

import Redis from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addCallWebAddress, CALL_WEB_ADDRESS_LIMIT, callWebAddressesKey, listCallWebAddresses } from "./callWebAddresses";

// The script against a real Redis, as CI's database job runs it (REDIS_TEST_URL).
const testUrl = process.env.REDIS_TEST_URL;
const prefix = `lobbystack:web-address-test:${randomUUID()}`;
let redis: Redis;

describe.runIf(Boolean(testUrl))("a call's web addresses in Redis", () => {
  beforeAll(() => {
    process.env.REDIS_PREFIX = prefix;
    redis = new Redis(testUrl!);
  });

  afterAll(async () => {
    await redis.del(callWebAddressesKey("call-1"), callWebAddressesKey("call-2"));
    redis.disconnect();
  });

  it("keeps each address once, in order, and lives on for two hours", async () => {
    expect(await addCallWebAddress(redis, "call-1", { label: "Sign up", url: "https://example.com/signup" })).toBe(true);
    expect(await addCallWebAddress(redis, "call-1", { label: "Pricing", url: "https://example.com/pricing" })).toBe(true);
    expect(await addCallWebAddress(redis, "call-1", { label: "Sign up again", url: "https://example.com/signup" })).toBe(false);
    expect(await listCallWebAddresses(redis, "call-1")).toEqual([
      { label: "Sign up", url: "https://example.com/signup" },
      { label: "Pricing", url: "https://example.com/pricing" },
    ]);
    const ttl = await redis.ttl(callWebAddressesKey("call-1"));
    expect(ttl).toBeGreaterThan(7_100);
    expect(ttl).toBeLessThanOrEqual(7_200);
  });

  it("drops the oldest past the limit", async () => {
    for (let index = 0; index < CALL_WEB_ADDRESS_LIMIT + 3; index += 1) {
      await addCallWebAddress(redis, "call-2", { label: `Page ${index}`, url: `https://example.com/${index}` });
    }
    const listed = await listCallWebAddresses(redis, "call-2");
    expect(listed.map((address) => address.url)).toEqual(Array.from({ length: CALL_WEB_ADDRESS_LIMIT }, (_, index) => `https://example.com/${index + 3}`));
  });
});
