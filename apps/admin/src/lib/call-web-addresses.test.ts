import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ redis: undefined as undefined | { lrange: ReturnType<typeof vi.fn> }, wait: vi.fn(async () => undefined) }));

vi.mock("./redis", () => ({ getRedis: () => mocks.redis, waitForRedis: mocks.wait }));

import { readCallWebAddresses } from "./call-web-addresses";

afterEach(() => {
  mocks.redis = undefined;
  mocks.wait.mockReset();
  vi.unstubAllEnvs();
});

describe("reading a call's web addresses for its chat window", () => {
  it("reads those the worker kept under the call", async () => {
    vi.stubEnv("REDIS_PREFIX", "test1");
    mocks.redis = { lrange: vi.fn(async () => [JSON.stringify({ label: "Docs", url: "https://example.com/docs" })]) };
    await expect(readCallWebAddresses("call-1")).resolves.toEqual([{ label: "Docs", url: "https://example.com/docs" }]);
    expect(mocks.redis.lrange).toHaveBeenCalledWith("test1:live:call-web-addresses:call-1", 0, -1);
  });

  it("has none without Redis, and none to give when Redis doesn't answer", async () => {
    await expect(readCallWebAddresses("call-1")).resolves.toEqual([]);
    mocks.redis = { lrange: vi.fn() };
    mocks.wait.mockRejectedValueOnce(new Error("Redis readiness timed out."));
    await expect(readCallWebAddresses("call-1")).resolves.toBeUndefined();
    mocks.redis.lrange.mockRejectedValueOnce(new Error("connection lost"));
    await expect(readCallWebAddresses("call-1")).resolves.toBeUndefined();
  });
});
