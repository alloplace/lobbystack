import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loadWidgetAppearance: vi.fn() }));
vi.mock("@/lib/widget-keys", () => ({ loadWidgetAppearance: mocks.loadWidgetAppearance }));

import { GET } from "./route";

const PRELUDE_PREFIX = 'window["__lobbyStackWidgetAppearance"]=';

afterEach(() => { vi.resetAllMocks(); });

describe("widget loader", () => {
  it("serves the plain loader with a long cache when the URL names no key", async () => {
    const response = await GET(new Request("https://admin.test/embed.js"));
    expect(response.headers.get("cache-control")).toContain("max-age=600");
    expect(await response.text()).not.toContain(PRELUDE_PREFIX);
    expect(mocks.loadWidgetAppearance).not.toHaveBeenCalled();
  });

  it("starts a keyed loader with the look saved in the dashboard and caches it briefly", async () => {
    mocks.loadWidgetAppearance.mockResolvedValue({ color: "#112233", position: "bottom-left" });
    const response = await GET(new Request("https://admin.test/embed.js?key=wk_live_abc-_1"));
    const body = await response.text();
    expect(mocks.loadWidgetAppearance).toHaveBeenCalledWith("wk_live_abc-_1");
    expect(body.startsWith(`${PRELUDE_PREFIX}window["__lobbyStackWidgetAppearance"]||{};window["__lobbyStackWidgetAppearance"]["wk_live_abc-_1"]={"color":"#112233","position":"bottom-left"};\n`)).toBe(true);
    expect(response.headers.get("cache-control")).toBe("public, max-age=60, s-maxage=60");
    // The prelude runs as script and fills the global the loader reads.
    const scope: Record<string, unknown> = {};
    // The point of the test: the prelude has to run as script, the way a browser runs it.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function("window", body.split("\n")[0]!)(scope);
    expect(scope.__lobbyStackWidgetAppearance).toEqual({ "wk_live_abc-_1": { color: "#112233", position: "bottom-left" } });
  });

  it("serves the plain loader for an unknown key, a malformed key, or a failed lookup", async () => {
    mocks.loadWidgetAppearance.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("database down"));
    for (const url of ["https://admin.test/embed.js?key=wk_live_unknown", "https://admin.test/embed.js?key=wk_live_down", "https://admin.test/embed.js?key=%22%3B%20alert(1)"]) {
      const response = await GET(new Request(url));
      expect(response.status).toBe(200);
      expect(await response.text()).not.toContain(PRELUDE_PREFIX);
    }
    expect(mocks.loadWidgetAppearance).toHaveBeenCalledTimes(2);
  });

  it("answers a browser that already has the same loader with 304 Not Modified and no loader", async () => {
    mocks.loadWidgetAppearance.mockResolvedValue({ color: "#445566" });
    const first = await GET(new Request("https://admin.test/embed.js?key=wk_live_etag"));
    const etag = first.headers.get("etag");
    expect(etag).toMatch(/^W\/"[A-Za-z0-9_-]{16,}"$/);
    const again = await GET(new Request("https://admin.test/embed.js?key=wk_live_etag", { headers: { "if-none-match": etag! } }));
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    expect(again.headers.get("etag")).toBe(etag);
    expect(again.headers.get("cache-control")).toBe(first.headers.get("cache-control"));
    // A cache that kept the loader's bytes sends the tag back without its weak mark.
    expect((await GET(new Request("https://admin.test/embed.js?key=wk_live_etag", { headers: { "if-none-match": `"other", ${etag!.slice(2)}` } }))).status).toBe(304);
    // A browser holding an older loader, or a look since changed, gets the whole loader.
    const older = await GET(new Request("https://admin.test/embed.js?key=wk_live_etag", { headers: { "if-none-match": '"older"' } }));
    expect(older.status).toBe(200);
    const plain = await GET(new Request("https://admin.test/embed.js", { headers: { "if-none-match": etag! } }));
    expect(plain.status).toBe(200);
    expect(plain.headers.get("etag")).not.toBe(etag);
  });

  it("serves a look saved in the dashboard on the very next request, so the owner sees it on their site at once", async () => {
    mocks.loadWidgetAppearance.mockResolvedValueOnce({ color: "#112233" }).mockResolvedValueOnce({ color: "#998877" });
    expect(await (await GET(new Request("https://admin.test/embed.js?key=wk_live_saved"))).text()).toContain('"#112233"');
    expect(await (await GET(new Request("https://admin.test/embed.js?key=wk_live_saved"))).text()).toContain('"#998877"');
    expect(mocks.loadWidgetAppearance).toHaveBeenCalledTimes(2);
  });

  it("tries the lookup again on the request after one that failed", async () => {
    mocks.loadWidgetAppearance.mockRejectedValueOnce(new Error("database down")).mockResolvedValue({ color: "#223344" });
    expect(await (await GET(new Request("https://admin.test/embed.js?key=wk_live_retry"))).text()).not.toContain(PRELUDE_PREFIX);
    expect(await (await GET(new Request("https://admin.test/embed.js?key=wk_live_retry"))).text()).toContain('"#223344"');
    expect(mocks.loadWidgetAppearance).toHaveBeenCalledTimes(2);
  });
});
