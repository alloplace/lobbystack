import { afterEach, describe, expect, it, vi } from "vitest";

import { websiteCallWindow } from "./callWindow";

const call = { businessId: "biz_1", callId: "call_1", channel: "web_voice", visitorId: "visitor_1", ipHash: "c".repeat(64) };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what a website call's receptionist may put on the caller's screen", () => {
  it("shows a web address in the chat window of a call from the website chat, kept in Redis under the call", async () => {
    vi.stubEnv("REDIS_PREFIX", "test1");
    const store = { eval: vi.fn(async () => 1) };
    const window = websiteCallWindow(store, { ...call, links: true, webLinks: true });
    expect(window.infoPackages?.onLinkShared).toBeTypeOf("function");
    await expect(window.webAddresses!.show({ label: "Sign-up page", url: "https://example.com/signup" })).resolves.toBe(true);
    expect(store.eval).toHaveBeenCalledWith(expect.stringContaining("RPUSH"), 1, "test1:live:call-web-addresses:call_1", JSON.stringify({ label: "Sign-up page", url: "https://example.com/signup" }), "https://example.com/signup", "10", "7200");
    // The same address again shows once: the window already has it.
    store.eval.mockResolvedValueOnce(0);
    await expect(window.webAddresses!.show({ label: "Sign up", url: "https://example.com/signup" })).resolves.toBe(true);
  });

  it("shows none on a call whose browser didn't ask for links, a phone call or without Redis", () => {
    const store = { eval: vi.fn(async () => 1) };
    expect(websiteCallWindow(store, call)).not.toHaveProperty("webAddresses");
    expect(websiteCallWindow(store, { ...call, channel: "voice", links: true, webLinks: true })).toEqual({});
    expect(websiteCallWindow(undefined, { ...call, links: true, webLinks: true })).toEqual({});
  });

  it("shows none when the admin that started the call asked only for package links, as one from before web links does", () => {
    const window = websiteCallWindow({ eval: vi.fn(async () => 1) }, { ...call, links: true });
    expect(window.infoPackages?.onLinkShared).toBeTypeOf("function");
    expect(window).not.toHaveProperty("webAddresses");
  });

  it("says it can't show the address and logs live.web_address_unsaved when Redis fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const window = websiteCallWindow({ eval: vi.fn().mockRejectedValue(new Error("connection lost")) }, { ...call, links: true, webLinks: true });
    await expect(window.webAddresses!.show({ label: "Docs", url: "https://example.com/docs" })).resolves.toBe(false);
    const lines = warn.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(lines).toContainEqual(expect.objectContaining({ level: "warn", message: "live.web_address_unsaved", businessId: "biz_1", callId: "call_1" }));
    expect(JSON.stringify(lines)).not.toContain("visitor_1");
  });
});
