import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ open: vi.fn(), report: vi.fn(), branding: vi.fn() }));
vi.mock("@lobbystack/domain", () => ({ openInfoPackageLink: mocks.open }));
vi.mock("@/lib/domain-context", () => ({ createWorkerDomainContext: () => ({ db: "worker" }) }));
vi.mock("@/lib/error-reporting", () => ({ reportServerError: mocks.report }));
vi.mock("@/lib/branding", () => ({ loadBranding: mocks.branding }));

import { GET } from "./route";

const TOKEN = "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLi8w";
const page = {
  state: "open",
  packageName: "Move-in <package>",
  senderName: "Maple & Co Strata",
  locale: "fr",
  expiresAt: new Date("2027-01-15T20:00:00Z"),
  timeZone: "America/Vancouver",
  items: [
    { id: "0b6c3c4e-2f43-4a51-9d0e-6a3b8e0f7d21", name: "Bylaws", kind: "file", contentType: "application/pdf", sizeBytes: 1_258_291 },
    { id: "5f0e8f63-3c27-4f0a-8f45-0c1e4cdb6a8e", name: "Elevator booking", kind: "link", contentType: null, sizeBytes: null },
  ],
};

function open(token = TOKEN, locale = "en") {
  return [new Request(`https://app.example.com/d/${token}`, { headers: { "x-lobbystack-locale": locale, "x-lobbystack-locale-source": "header" } }), { params: Promise.resolve({ token }) }] as const;
}

beforeEach(() => {
  mocks.open.mockResolvedValue(page);
  mocks.branding.mockResolvedValue({ appName: "AlloPlace" });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("a package email's download page", () => {
  it("lists the documents in the email's language, each behind its own address, with no script, cache or search engine", async () => {
    const response = await GET(...open());
    expect(response.status).toBe(200);
    expect(mocks.open).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, TOKEN);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await response.text();
    expect(html).toContain('<html lang="fr');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).not.toContain("<script");
    // The business's words are escaped.
    expect(html).toContain("Move-in &#60;package&#62;");
    expect(html).toContain("Envoyé par Maple &#38; Co Strata");
    expect(html).toContain(`href="/d/${TOKEN}/0b6c3c4e-2f43-4a51-9d0e-6a3b8e0f7d21"`);
    expect(html).toContain(">Télécharger</a>");
    expect(html).toContain(">Ouvrir</a>");
    expect(html).toMatch(/PDF · 1,2\s?Mo/);
    expect(html).toContain("15 janvier 2027");
    expect(html).toContain("Partagé par Maple &#38; Co Strata avec AlloPlace.");
  });

  it("says why a link opens nothing: off or expired in the email's language, unknown in the visitor's", async () => {
    mocks.open.mockResolvedValue({ state: "off", senderName: "Maple Strata", locale: "es" });
    const off = await GET(...open());
    expect(off.status).toBe(410);
    expect(await off.text()).toContain("Este enlace está desactivado");
    mocks.open.mockResolvedValue({ state: "expired", senderName: "Maple Strata", locale: "en" });
    const expired = await GET(...open(TOKEN, "fr"));
    expect(expired.status).toBe(410);
    expect(await expired.text()).toContain("This link has expired");
    mocks.open.mockResolvedValue({ state: "missing" });
    const missing = await GET(...open("not-a-token", "sr"));
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain("Ovaj link ništa ne otvara");
  });

  it("sends a website chat's link back to the chat, not to an email", async () => {
    mocks.open.mockResolvedValue({ state: "off", senderName: "Maple Strata", locale: "en", via: "chat" });
    const off = await (await GET(...open())).text();
    expect(off).toContain("Ask in their website chat if you still need the documents.");
    expect(off).not.toContain("email");
    mocks.open.mockResolvedValue({ state: "expired", senderName: "Maple Strata", locale: "fr", via: "chat" });
    expect(await (await GET(...open())).text()).toContain("Redemandez-les dans le chat du site.");
    mocks.open.mockResolvedValue({ ...page, locale: "en", items: [], via: "chat" });
    const empty = await (await GET(...open())).text();
    expect(empty).toContain("Ask for the documents again in the website chat.");
    expect(empty).not.toContain("Reply to the email");
    mocks.open.mockResolvedValue({ ...page, locale: "en", items: [], via: "email" });
    expect(await (await GET(...open())).text()).toContain("Reply to the email to ask for the documents again.");
  });

  it("sends a text's link back to the texts, not to an email or a website chat", async () => {
    mocks.open.mockResolvedValue({ state: "off", senderName: "Maple Strata", locale: "en", via: "text" });
    const off = await (await GET(...open())).text();
    expect(off).toContain("Reply to their text if you still need the documents.");
    expect(off).not.toContain("email");
    expect(off).not.toContain("chat");
    mocks.open.mockResolvedValue({ state: "expired", senderName: "Maple Strata", locale: "fr", via: "text" });
    expect(await (await GET(...open())).text()).toContain("Répondez au texto pour les redemander.");
    mocks.open.mockResolvedValue({ ...page, locale: "en", items: [], via: "text" });
    const empty = await (await GET(...open())).text();
    expect(empty).toContain("Reply to the text to ask for the documents again.");
    expect(empty).not.toContain("Reply to the email");
  });

  it("asks the visitor to try again, and reports why, when the link can't be read", async () => {
    const failure = new Error("connection refused");
    mocks.open.mockRejectedValue(failure);
    const response = await GET(...open());
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("This page couldn&#39;t open");
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, { operation: "info_package.link_open", route: "/d/[token]" });
  });

  it("still opens when the brand can't be read", async () => {
    mocks.branding.mockRejectedValue(new Error("database unavailable"));
    expect((await GET(...open())).status).toBe(200);
  });
});
