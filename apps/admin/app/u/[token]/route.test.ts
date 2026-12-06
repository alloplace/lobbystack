import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ load: vi.fn(), unsubscribe: vi.fn(), report: vi.fn(), branding: vi.fn() }));
vi.mock("@lobbystack/domain", () => ({ loadInfoPackageUnsubscribe: mocks.load, unsubscribeInfoPackageAddress: mocks.unsubscribe }));
vi.mock("@/lib/domain-context", () => ({ createWorkerDomainContext: () => ({ db: "worker" }) }));
vi.mock("@/lib/error-reporting", () => ({ reportServerError: mocks.report }));
vi.mock("@/lib/branding", () => ({ loadBranding: mocks.branding }));

import { GET as oneClickGet, POST as oneClick } from "./one-click/route";
import { GET, POST } from "./route";

const TOKEN = "AgIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLi8w";

function visit(method = "GET", locale = "en", body?: string) {
  return [new Request(`https://app.example.com/u/${TOKEN}`, { method, headers: { "x-lobbystack-locale": locale, "x-lobbystack-locale-source": "header" }, ...(body === undefined ? {} : { body }) }), { params: Promise.resolve({ token: TOKEN }) }] as const;
}

beforeEach(() => {
  mocks.load.mockResolvedValue({ senderName: "Maple Strata", unsubscribed: false });
  mocks.unsubscribe.mockResolvedValue({ senderName: "Maple Strata" });
  mocks.branding.mockResolvedValue({ appName: "AlloPlace" });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("a package email's unsubscribe page", () => {
  it("asks first, with a button that posts back, since opening a link changes nothing", async () => {
    const response = await GET(...visit("GET", "fr"));
    expect(response.status).toBe(200);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
    const html = await response.text();
    expect(html).toContain('<html lang="fr');
    expect(html).toContain(`<form method="post" action="/u/${TOKEN}"`);
    expect(html).toContain(">Me désabonner</button>");
    expect(html).toContain("Maple Strata ne vous enverra plus de courriels avec des documents à cette adresse.");
    expect(html).not.toContain("<script");
  });

  it("stops the emails on the button and shows the page again, now saying so", async () => {
    const posted = await POST(...visit("POST"));
    expect(posted.status).toBe(303);
    expect(posted.headers.get("location")).toBe(`/u/${TOKEN}`);
    expect(mocks.unsubscribe).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, TOKEN);
    mocks.load.mockResolvedValue({ senderName: "Maple Strata", unsubscribed: true });
    const html = await (await GET(...visit())).text();
    expect(html).toContain("You&#39;re unsubscribed");
    expect(html).not.toContain("<form");
  });

  it("says a link opens nothing when its token is unknown", async () => {
    mocks.load.mockResolvedValue(null);
    mocks.unsubscribe.mockResolvedValue(null);
    expect((await GET(...visit())).status).toBe(404);
    expect((await POST(...visit("POST"))).status).toBe(404);
  });

  it("asks the visitor to try again, and reports why, when the list can't be reached", async () => {
    const failure = new Error("connection refused");
    mocks.unsubscribe.mockRejectedValue(failure);
    expect((await POST(...visit("POST"))).status).toBe(503);
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, { operation: "info_package.unsubscribe", route: "/u/[token]" });
  });
});

describe("one-click unsubscribing from a mail app", () => {
  it("stops the emails on the app's post and answers in words, never with a redirect", async () => {
    const response = await oneClick(...visit("POST", "en", "List-Unsubscribe=One-Click"));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("Unsubscribed.");
    expect(mocks.unsubscribe).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, TOKEN);
  });

  it("sends a browser that opens the address to the page, which asks first", async () => {
    const response = await oneClickGet(...visit());
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/u/${TOKEN}`);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown token and 503 when the list can't be reached", async () => {
    mocks.unsubscribe.mockResolvedValue(null);
    expect((await oneClick(...visit("POST", "en", "List-Unsubscribe=One-Click"))).status).toBe(404);
    mocks.unsubscribe.mockRejectedValue(new Error("connection refused"));
    expect((await oneClick(...visit("POST", "en", "List-Unsubscribe=One-Click"))).status).toBe(503);
  });
});
