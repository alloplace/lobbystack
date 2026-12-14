import { afterEach, describe, expect, it, vi } from "vitest";

import { websiteCallInfoPackages } from "./infoPackageGate";

// Mirrors the Lua script: check every counter, then count against all of them.
function memoryStore() {
  const counts = new Map<string, number>();
  return {
    eval: vi.fn(async (_script: string, numKeys: number, ...rest: string[]) => {
      const keys = rest.slice(0, numKeys);
      for (const [index, key] of keys.entries()) {
        if ((counts.get(key) ?? 0) >= Number(rest[numKeys + index * 2])) return index + 1;
      }
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
      return 0;
    }),
  };
}

const call = { businessId: "biz_1", channel: "web_voice", visitorId: "visitor_1", ipHash: "c".repeat(64) };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a website call's package gate", () => {
  it("lets a visitor ask for 5 package emails an hour, as a chat does", async () => {
    const gate = websiteCallInfoPackages(memoryStore(), call).infoPackages!.gate!;
    const answers: boolean[] = [];
    for (let ask = 0; ask < 6; ask += 1) answers.push(await gate());
    expect(answers).toEqual([true, true, true, true, true, false]);
  });

  it("counts an IP address's 10 an hour across its visitors", async () => {
    const store = memoryStore();
    const answers: boolean[] = [];
    for (let visitor = 0; visitor < 11; visitor += 1) answers.push(await websiteCallInfoPackages(store, { ...call, visitorId: `visitor_${visitor}` }).infoPackages!.gate!());
    expect(answers.filter(Boolean)).toHaveLength(10);
    expect(answers.at(-1)).toBe(false);
  });

  it("gives no gate to a phone call, a call that names nobody, or without Redis", () => {
    expect(websiteCallInfoPackages(memoryStore(), { ...call, channel: "voice" })).toEqual({});
    expect(websiteCallInfoPackages(memoryStore(), { businessId: "biz_1", channel: "web_voice" })).toEqual({});
    expect(websiteCallInfoPackages(undefined, call)).toEqual({});
  });

  it("lets a call from the website chat show 10 links an hour, on the counters a chat's links count, apart from its emails", async () => {
    const store = memoryStore();
    const packages = websiteCallInfoPackages(store, { ...call, links: true }).infoPackages!;
    expect(packages.onLinkShared).toBeTypeOf("function");
    const answers: boolean[] = [];
    for (let link = 0; link < 11; link += 1) answers.push(await packages.linkGate!());
    expect(answers.filter(Boolean)).toHaveLength(10);
    expect(answers.at(-1)).toBe(false);
    expect(store.eval).toHaveBeenLastCalledWith(expect.any(String), 2, expect.stringContaining(":widget:package-link-visitor-hour:biz_1:visitor_1:"), expect.stringContaining(`:widget:package-link-ip-hour:biz_1:${"c".repeat(64)}:`), "10", "3601", "30", "3601");
    // The emails' own counters are untouched.
    await expect(packages.gate!()).resolves.toBe(true);
  });

  it("shows no link on a call whose browser didn't ask for them, a phone call or without Redis", async () => {
    expect(websiteCallInfoPackages(memoryStore(), call).infoPackages).not.toHaveProperty("onLinkShared");
    expect(websiteCallInfoPackages(memoryStore(), call).infoPackages).not.toHaveProperty("linkGate");
    expect(websiteCallInfoPackages(memoryStore(), { ...call, channel: "voice", links: true })).toEqual({});
    expect(websiteCallInfoPackages(undefined, { ...call, links: true })).toEqual({});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const linkGate = websiteCallInfoPackages({ eval: vi.fn().mockRejectedValue(new Error("connection lost")) }, { ...call, links: true }).infoPackages!.linkGate!;
    await expect(linkGate()).resolves.toBe(false);
    expect(warn.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>)).toContainEqual(expect.objectContaining({ message: "info_package.gate_unavailable", businessId: "biz_1" }));
  });

  it("says no and logs info_package.gate_unavailable when Redis fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const gate = websiteCallInfoPackages({ eval: vi.fn().mockRejectedValue(new Error("connection lost")) }, call).infoPackages!.gate!;
    await expect(gate()).resolves.toBe(false);
    const lines = warn.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(lines).toContainEqual(expect.objectContaining({ level: "warn", message: "info_package.gate_unavailable", businessId: "biz_1" }));
    expect(JSON.stringify(lines)).not.toContain("visitor_1");
  });
});
