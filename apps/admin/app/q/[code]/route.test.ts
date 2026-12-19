import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ follow: vi.fn(), report: vi.fn(), branding: vi.fn() }));
vi.mock("@lobbystack/domain", () => ({ followEntryLink: mocks.follow }));
vi.mock("@/lib/domain-context", () => ({ createWorkerDomainContext: () => ({ db: "worker" }) }));
vi.mock("@/lib/error-reporting", () => ({ reportServerError: mocks.report }));
vi.mock("@/lib/branding", () => ({ loadBranding: mocks.branding }));

import { GET, HEAD } from "./route";

const destination = { kind: "page", businessId: "b1", entryLinkId: "l1", receptionistId: "r1", path: "/profile/acme-dental/kitsilano" };

function scan(code = "a9fp8b", values: { query?: string; headers?: Record<string, string> } = {}) {
  return [new Request(`https://app.example.com/q/${code}${values.query ?? ""}`, { headers: values.headers ?? {} }), { params: Promise.resolve({ code }) }] as const;
}

beforeEach(() => {
  mocks.follow.mockResolvedValue(destination);
  mocks.branding.mockResolvedValue({ appName: "AlloPlace" });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("a scan of a QR link", () => {
  it("counts the scan and opens the receptionist's page on the same domain, never cached", async () => {
    const response = await GET(...scan());
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/profile/acme-dental/kitsilano");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(mocks.follow).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, { code: "a9fp8b", count: true });
  });

  it("opens the business page when the link opens the default receptionist", async () => {
    mocks.follow.mockResolvedValue({ ...destination, path: "/profile/acme-dental" });
    expect((await GET(...scan())).headers.get("location")).toBe("/profile/acme-dental");
  });

  it("keeps a language the sign's address chooses", async () => {
    expect((await GET(...scan("a9fp8b", { query: "?lng=fr" }))).headers.get("location")).toBe("/profile/acme-dental/kitsilano?lng=fr");
  });

  it("drops anything else in the address", async () => {
    for (const query of ["?lng=french", "?lng=%2F%2Fevil.example", "?utm_source=window"]) {
      expect((await GET(...scan("a9fp8b", { query }))).headers.get("location")).toBe("/profile/acme-dental/kitsilano");
    }
  });

  it("adds the sign's code when its listing is paused or archived, so the page's chat can say so", async () => {
    mocks.follow.mockResolvedValue({ ...destination, code: "a9fp8b", path: "/profile/acme-dental", survey: false, inactiveReceptionistId: "00000000-0000-4000-8000-0000000000dd" });
    expect((await GET(...scan("a9fp8b"))).headers.get("location")).toBe("/profile/acme-dental?via=a9fp8b");
    mocks.follow.mockResolvedValue({ ...destination, code: "a9fp8b", path: "/profile/acme-dental", survey: false, inactiveReceptionistId: null });
    expect((await GET(...scan("a9fp8b"))).headers.get("location")).toBe("/profile/acme-dental");
  });

  it("adds the sign's code for a receptionist that runs a survey, so a response can name the sign", async () => {
    mocks.follow.mockResolvedValue({ ...destination, code: "a9fp8b", survey: true });
    // The code as it is stored, whatever the scan sent.
    expect((await GET(...scan("A9FP8B"))).headers.get("location")).toBe("/profile/acme-dental/kitsilano?via=a9fp8b");
    expect((await GET(...scan("a9fp8b", { query: "?lng=fr" }))).headers.get("location")).toBe("/profile/acme-dental/kitsilano?lng=fr&via=a9fp8b");
    // Nothing the scan's own address says about a sign is passed on.
    expect((await GET(...scan("a9fp8b", { query: "?via=zzzzzz&utm_source=window" }))).headers.get("location")).toBe("/profile/acme-dental/kitsilano?via=a9fp8b");
    // A receptionist that runs none keeps its page's address as it was, whatever the scan's address says.
    mocks.follow.mockResolvedValue({ ...destination, code: "a9fp8b", survey: false });
    expect((await GET(...scan("a9fp8b", { query: "?via=a9fp8b" }))).headers.get("location")).toBe("/profile/acme-dental/kitsilano");
  });

  it("follows without counting when a link preview or checker only looks", async () => {
    const response = await HEAD(...scan());
    expect(response.status).toBe(307);
    expect(mocks.follow).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, { code: "a9fp8b", count: false });
  });
});

describe("a scan of an external link", () => {
  const external = { kind: "external", businessId: "b1", entryLinkId: "l2", code: "k7mq2x", url: "https://example.com/menu?table=4#drinks" };
  beforeEach(() => mocks.follow.mockResolvedValue(external));

  it("counts the scan and opens the web address as it was saved, never cached and with no referrer", async () => {
    const response = await GET(...scan("k7mq2x"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://example.com/menu?table=4#drinks");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(mocks.follow).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, { code: "k7mq2x", count: true });
  });

  it("adds nothing from the scan's own address, a language or a sign's code included", async () => {
    expect((await GET(...scan("k7mq2x", { query: "?lng=fr&via=zzzzzz&utm_source=window" }))).headers.get("location")).toBe("https://example.com/menu?table=4#drinks");
  });

  it("goes on without counting when a link preview or checker only looks", async () => {
    const response = await HEAD(...scan("k7mq2x"));
    expect(response.headers.get("location")).toBe("https://example.com/menu?table=4#drinks");
    expect(mocks.follow).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, { code: "k7mq2x", count: false });
  });
});

describe("a code that opens nothing", () => {
  beforeEach(() => mocks.follow.mockResolvedValue(null));

  it("says so in the visitor's language, out of search results", async () => {
    const response = await GET(...scan("zzzzzz", { headers: { "x-lobbystack-locale": "en", "x-lobbystack-locale-source": "header" } }));
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const html = await response.text();
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain("<h1");
    expect(html).toContain("This QR code doesn&#39;t open a page");
  });

  it("speaks French to a French visitor", async () => {
    const html = await (await GET(...scan("zzzzzz", { headers: { "x-lobbystack-locale": "fr", "x-lobbystack-locale-source": "header" } }))).text();
    expect(html).toContain('<html lang="fr');
    expect(html).not.toContain("This QR code");
  });

  it("still answers when the brand can't be read", async () => {
    mocks.branding.mockRejectedValue(new Error("database unavailable"));
    expect((await GET(...scan("zzzzzz"))).status).toBe(404);
  });
});

it("asks the visitor to scan again, and reports why, when the link can't be read", async () => {
  const failure = new Error("connection refused");
  mocks.follow.mockRejectedValue(failure);
  const response = await GET(...scan());
  expect(response.status).toBe(503);
  expect(response.headers.get("retry-after")).toBe("5");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.text()).toBe("The page couldn't open. Try again in a moment.");
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, { operation: "entry_link.follow", route: "/q/[code]" });
});
