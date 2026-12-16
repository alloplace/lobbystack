import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultWidgetConfig, widgetConfigSchema } from "@lobbystack/shared";

const lookups = vi.hoisted(() => ({
  keys: [] as Array<{ business_id: string; widget_key_id: string }>,
  rows: [] as Array<{ config: unknown }>,
}));

vi.mock("./api-helpers", () => ({
  getWorkerDatabase: () => ({ db: { execute: async () => ({ rows: lookups.keys }) } }),
}));
vi.mock("@lobbystack/db", async (importOriginal) => {
  // The key's row, read through a transaction's select chain.
  const query = { from: () => query, where: () => query, limit: async () => lookups.rows };
  return {
    ...(await importOriginal<typeof import("@lobbystack/db")>()),
    withBusinessTransaction: async (_db: unknown, _context: unknown, run: (tx: unknown) => unknown) => await run({ select: () => query }),
  };
});

import { createReceptionistPageToken, createWidgetSessionToken, defaultWidgetKeyOrigin, hashWidgetKey, isAllowedWidgetOrigin, isPublicProfileWidgetOrigin, loadWidgetAppearance, normalizeOrigin, normalizeAllowedOrigins, requestIpHash, serializeWidgetKeyConfig, verifyReceptionistPageToken, verifyWidgetSessionToken, WIDGET_SESSION_TTL_SECONDS } from "./widget-keys";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("widget key hashing and origin policy", () => {
  it("hashes widget keys deterministically", () => {
    expect(hashWidgetKey("wk_live_abc")).toBe(hashWidgetKey("  wk_live_abc  "));
    expect(hashWidgetKey("wk_live_abc")).not.toBe(hashWidgetKey("wk_live_abd"));
  });

  it("hashes every address in one IPv6 /64 as one client", () => {
    vi.stubEnv("TRUSTED_CLIENT_IP_HEADER", "x-real-ip");
    const hash = (ip: string) => requestIpHash(new Request("https://app.example.test", { headers: { "x-real-ip": ip } }));
    expect(hash("2001:db8::1")).toBe(hash("2001:db8::abcd:2"));
    expect(hash("2001:db8::1")).not.toBe(hash("2001:db8:0:1::1"));
    expect(hash("203.0.113.10")).not.toBe(hash("203.0.113.11"));
  });

  it("normalizes origins, stripping trailing slashes", () => {
    expect(normalizeOrigin("https://example.com/")).toBe("https://example.com");
    expect(normalizeOrigin("https://example.com:8443")).toBe("https://example.com:8443");
    expect(normalizeAllowedOrigins(["https://a.com", "https://a.com/", 42, "https://b.com"])).toEqual(new Set(["https://a.com", "https://b.com"]));
  });

  it("mirrors the static web voice allowlist and trusts the admin origin for the iframe", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("APP_BASE_URL", "https://app.lobbystack.com");
    const allowed = ["https://example.com", "https://www.example.com"];
    expect(isAllowedWidgetOrigin("https://example.com", allowed)).toBe(true);
    expect(isAllowedWidgetOrigin("https://example.com/", allowed)).toBe(true);
    expect(isAllowedWidgetOrigin("https://evil.com", allowed)).toBe(false);
    expect(isAllowedWidgetOrigin("http://localhost:3000", allowed)).toBe(true);
    expect(isAllowedWidgetOrigin("https://app.lobbystack.com", allowed)).toBe(true);
  });

  it("never lets a key that lists the deployment's own address run on every website", () => {
    // A new key's list starts with that address, so it must open that address alone, strict check or not.
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "https://app.lobbystack.com");
    const allowed = ["https://app.lobbystack.com", "https://shop.example"];
    for (const options of [{}, { allowAdminOrigin: false, allowLocalhost: false }]) {
      expect(isAllowedWidgetOrigin("https://app.lobbystack.com", allowed, options)).toBe(true);
      expect(isAllowedWidgetOrigin("https://shop.example", allowed, options)).toBe(true);
      expect(isAllowedWidgetOrigin("https://evil.example", allowed, options)).toBe(false);
    }
  });

  it("starts a new key's allowed origins at the deployment's own address, or at nothing when it has none", () => {
    vi.stubEnv("APP_BASE_URL", "https://dev2.realinfobot.example/");
    expect(defaultWidgetKeyOrigin()).toBe("https://dev2.realinfobot.example");
    vi.stubEnv("APP_BASE_URL", "https://app.lobbystack.example/dashboard");
    expect(defaultWidgetKeyOrigin()).toBe("https://app.lobbystack.example");
    vi.stubEnv("APP_BASE_URL", "http://localhost:13000");
    expect(defaultWidgetKeyOrigin()).toBe("http://localhost:13000");
    // Unset, or not a web address, the field starts empty, as it did before.
    for (const value of ["", "localhost:3000", "dev2.realinfobot.example", "ftp://files.example"]) {
      vi.stubEnv("APP_BASE_URL", value);
      expect(defaultWidgetKeyOrigin(), value).toBe("");
    }
  });

  it("lets a widget run on its business's published profile page, on the deployment's own domain", () => {
    vi.stubEnv("APP_BASE_URL", "https://app.alloplace.com");
    const published = { published: true, widgetKeyId: "key_1" };
    expect(isPublicProfileWidgetOrigin("https://app.alloplace.com", published, "key_1")).toBe(true);
    expect(isPublicProfileWidgetOrigin("https://app.alloplace.com/", published, "key_1")).toBe(true);
    // Another widget, a page that isn't published or doesn't exist, or another site.
    expect(isPublicProfileWidgetOrigin("https://app.alloplace.com", published, "key_2")).toBe(false);
    expect(isPublicProfileWidgetOrigin("https://app.alloplace.com", { published: false, widgetKeyId: "key_1" }, "key_1")).toBe(false);
    expect(isPublicProfileWidgetOrigin("https://app.alloplace.com", { published: null, widgetKeyId: null }, "key_1")).toBe(false);
    expect(isPublicProfileWidgetOrigin("https://app.alloplace.com", null, "key_1")).toBe(false);
    expect(isPublicProfileWidgetOrigin("https://evil.example", published, "key_1")).toBe(false);
    // A sandboxed page sends the origin "null", which must never match.
    vi.stubEnv("APP_BASE_URL", "localhost:3000");
    expect(isPublicProfileWidgetOrigin("null", published, "key_1")).toBe(false);
    vi.stubEnv("APP_BASE_URL", "");
    expect(isPublicProfileWidgetOrigin("", published, "key_1")).toBe(false);
  });

  it("serializes config with defaults and strict schema output", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("APP_BASE_URL", "");
    const row = {
      id: "00000000-0000-4000-8000-000000000001",
      status: "active",
      label: "Site",
      allowedOrigins: ["https://example.com/"],
      config: { color: "#123456" },
      lastUsedAt: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    };
    const key = serializeWidgetKeyConfig(row);
    expect(key.config.color).toBe("#123456");
    expect(key.config.position).toBe(defaultWidgetConfig.position);
    expect(key.allowedOrigins).toEqual(["https://example.com"]);
    expect(widgetConfigSchema.safeParse(key.config).success).toBe(true);
  });

  it("binds signed sessions to the visitor and normalized parent origin", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("WIDGET_SESSION_SECRET", "session-secret");
    const created = createWidgetSessionToken({
      widgetKeyId: "00000000-0000-4000-8000-000000000010",
      businessId: "00000000-0000-4000-8000-000000000011",
      visitorId: "00000000-0000-4000-8000-000000000012",
      origin: "https://example.com/",
    });
    expect(verifyWidgetSessionToken(created.token)).toMatchObject({
      widgetKeyId: "00000000-0000-4000-8000-000000000010",
      businessId: "00000000-0000-4000-8000-000000000011",
      visitorId: "00000000-0000-4000-8000-000000000012",
      origin: "https://example.com",
    });
  });

  it("rejects expired or tampered widget sessions", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("WIDGET_SESSION_SECRET", "session-secret");
    const expired = createWidgetSessionToken({
      widgetKeyId: "00000000-0000-4000-8000-000000000010",
      businessId: "00000000-0000-4000-8000-000000000011",
      visitorId: "00000000-0000-4000-8000-000000000012",
      origin: "https://example.com",
      ttlSeconds: -1,
    });
    expect(verifyWidgetSessionToken(expired.token)).toBeNull();
    expect(verifyWidgetSessionToken(`${expired.token.slice(0, -1)}x`)).toBeNull();
  });

  // The loader times its renewal by these seconds, so a visitor's slow clock can't let the session lapse first.
  it("says how many seconds a new session lasts, next to when it ends", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("WIDGET_SESSION_SECRET", "session-secret");
    vi.useFakeTimers({ now: new Date("2026-11-14T12:00:00Z"), toFake: ["Date"] });
    try {
      const created = createWidgetSessionToken({ widgetKeyId: "00000000-0000-4000-8000-000000000010", businessId: "00000000-0000-4000-8000-000000000011", visitorId: "00000000-0000-4000-8000-000000000012", origin: "https://example.com" });
      expect(created.expiresIn).toBe(WIDGET_SESSION_TTL_SECONDS);
      expect(created.expiresAt).toBe("2026-11-14T13:00:00.000Z");
    } finally {
      vi.useRealTimers();
    }
  });

  // AUDIT-004: only the check's route signs a session as checked, and the chat route reads it back.
  it("carries when the visitor passed the chat's check, and nothing on a session that didn't", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("WIDGET_SESSION_SECRET", "session-secret");
    const session = { widgetKeyId: "00000000-0000-4000-8000-000000000010", businessId: "00000000-0000-4000-8000-000000000011", visitorId: "00000000-0000-4000-8000-000000000012", origin: "https://example.com" };
    expect(verifyWidgetSessionToken(createWidgetSessionToken({ ...session, verifiedAt: 1_794_000_000 }).token)).toMatchObject({ ...session, verifiedAt: 1_794_000_000 });
    expect(verifyWidgetSessionToken(createWidgetSessionToken(session).token)).not.toHaveProperty("verifiedAt");
  });
});

describe("the receptionist a page names for its chat", () => {
  const BUSINESS = "00000000-0000-4000-8000-000000000011";
  const KEY = "00000000-0000-4000-8000-000000000010";
  const RECEPTIONIST = "00000000-0000-4000-8000-0000000000aa";
  const session = { widgetKeyId: KEY, businessId: BUSINESS, visitorId: "00000000-0000-4000-8000-000000000012", origin: "https://app.example.com" };

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("WIDGET_SESSION_SECRET", "session-secret");
  });

  it("carries the receptionist in the chat's session when the page named one", () => {
    const created = createWidgetSessionToken({ ...session, receptionistId: RECEPTIONIST });
    expect(verifyWidgetSessionToken(created.token)).toMatchObject({ ...session, receptionistId: RECEPTIONIST });
    expect(verifyWidgetSessionToken(createWidgetSessionToken(session).token)).not.toHaveProperty("receptionistId");
  });

  it("refuses a session whose receptionist isn't an id, however it was signed", () => {
    const created = createWidgetSessionToken({ ...session, receptionistId: "front-desk" });
    expect(verifyWidgetSessionToken(created.token)).toBeNull();
  });

  it("carries the QR sign's link from the page's token to the chat's session, when the page named one", () => {
    const LINK = "00000000-0000-4000-8000-0000000000cc";
    const pageToken = createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST, entryLinkId: LINK.toUpperCase() });
    expect(verifyReceptionistPageToken(pageToken)).toMatchObject({ receptionistId: RECEPTIONIST, entryLinkId: LINK });
    expect(verifyReceptionistPageToken(createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST }))).not.toHaveProperty("entryLinkId");
    const created = createWidgetSessionToken({ ...session, receptionistId: RECEPTIONIST, entryLinkId: LINK });
    expect(verifyWidgetSessionToken(created.token)).toMatchObject({ ...session, receptionistId: RECEPTIONIST, entryLinkId: LINK });
    expect(verifyWidgetSessionToken(createWidgetSessionToken({ ...session, receptionistId: RECEPTIONIST }).token)).not.toHaveProperty("entryLinkId");
  });

  it("carries the listing a sign or old page address named from the page's token to the chat's session", () => {
    const SOLD = "00000000-0000-4000-8000-0000000000dd";
    const pageToken = createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST, cameFromReceptionistId: SOLD.toUpperCase() });
    expect(verifyReceptionistPageToken(pageToken)).toMatchObject({ receptionistId: RECEPTIONIST, cameFromReceptionistId: SOLD });
    expect(verifyReceptionistPageToken(createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST }))).not.toHaveProperty("cameFromReceptionistId");
    const created = createWidgetSessionToken({ ...session, receptionistId: RECEPTIONIST, cameFromReceptionistId: SOLD });
    expect(verifyWidgetSessionToken(created.token)).toMatchObject({ ...session, receptionistId: RECEPTIONIST, cameFromReceptionistId: SOLD });
    expect(verifyWidgetSessionToken(createWidgetSessionToken({ ...session, receptionistId: RECEPTIONIST }).token)).not.toHaveProperty("cameFromReceptionistId");
    // Either token refuses one that isn't an id, however it was signed.
    expect(verifyReceptionistPageToken(createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST, cameFromReceptionistId: "sold-listing" }))).toBeNull();
    expect(verifyWidgetSessionToken(createWidgetSessionToken({ ...session, cameFromReceptionistId: "sold-listing" }).token)).toBeNull();
  });

  it("refuses a token whose sign isn't an id, however it was signed", () => {
    expect(verifyReceptionistPageToken(createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST, entryLinkId: "front-window" }))).toBeNull();
    expect(verifyWidgetSessionToken(createWidgetSessionToken({ ...session, entryLinkId: "front-window" }).token)).toBeNull();
  });

  it("signs the page's token for one business, widget and receptionist, for 30 days", () => {
    vi.useFakeTimers({ now: new Date("2026-11-03T12:00:00Z"), toFake: ["Date"] });
    try {
      const token = createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST.toUpperCase() });
      expect(verifyReceptionistPageToken(token)).toEqual({
        v: 1,
        purpose: "receptionist_page",
        businessId: BUSINESS,
        widgetKeyId: KEY,
        receptionistId: RECEPTIONIST,
        exp: Math.floor(Date.parse("2026-12-03T12:00:00Z") / 1000),
      });
      vi.setSystemTime(new Date("2026-12-03T12:00:01Z"));
      expect(verifyReceptionistPageToken(token)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a tampered page token, or one signed with another secret", () => {
    const token = createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST });
    const [header, , signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ v: 1, purpose: "receptionist_page", businessId: BUSINESS, widgetKeyId: KEY, receptionistId: "00000000-0000-4000-8000-0000000000bb", exp: 4_102_444_800 })).toString("base64url");
    expect(verifyReceptionistPageToken(`${header}.${forged}.${signature}`)).toBeNull();
    expect(verifyReceptionistPageToken(`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`)).toBeNull();
    expect(verifyReceptionistPageToken("not-a-token")).toBeNull();
    vi.stubEnv("WIDGET_SESSION_SECRET", "another-secret");
    expect(verifyReceptionistPageToken(token)).toBeNull();
  });

  it("never lets a page token pass for a chat's session, or a session for a page token", () => {
    const pageToken = createReceptionistPageToken({ businessId: BUSINESS, widgetKeyId: KEY, receptionistId: RECEPTIONIST });
    expect(verifyWidgetSessionToken(pageToken)).toBeNull();
    const sessionToken = createWidgetSessionToken({ ...session, receptionistId: RECEPTIONIST }).token;
    expect(verifyReceptionistPageToken(sessionToken)).toBeNull();
  });
});

describe("what the loader takes from the dashboard", () => {
  beforeEach(() => {
    lookups.keys = [{ business_id: "00000000-0000-4000-8000-000000000011", widget_key_id: "00000000-0000-4000-8000-000000000010" }];
  });

  it("sends the bubble look without a language when the key sets none, so the chat follows the visitor's browser", async () => {
    lookups.rows = [{ config: { color: "#112233" } }];
    await expect(loadWidgetAppearance("wk_live_abc")).resolves.toEqual({ color: "#112233" });
    lookups.rows = [{ config: {} }];
    await expect(loadWidgetAppearance("wk_live_abc")).resolves.toEqual({});
  });

  it("sends the language the key sets", async () => {
    lookups.rows = [{ config: { localeOverride: "es", position: "bottom-left" } }];
    await expect(loadWidgetAppearance("wk_live_abc")).resolves.toEqual({ position: "bottom-left", locale: "es" });
  });

  it("sends nothing for an unknown key", async () => {
    lookups.keys = [];
    await expect(loadWidgetAppearance("wk_live_unknown")).resolves.toBeNull();
  });
});
