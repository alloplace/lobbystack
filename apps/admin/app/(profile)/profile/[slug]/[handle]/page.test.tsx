import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PublicBusinessProfile, PublicProfileAccess, PublicProfileLookup, PublicProfileReceptionist } from "@lobbystack/domain";

import { verifyReceptionistPageToken } from "@/lib/widget-keys";

const mocks = vi.hoisted(() => ({
  requestHeaders: new Headers(),
  getPublicProfilePage: vi.fn(),
  followEntryLink: vi.fn(),
  logEvent: vi.fn(),
  getSession: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));

vi.mock("next/headers", () => ({ headers: async () => mocks.requestHeaders }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@lobbystack/domain", () => ({ getPublicProfilePage: mocks.getPublicProfilePage, followEntryLink: mocks.followEntryLink }));
vi.mock("@lobbystack/telemetry/node", async (importOriginal) => ({ ...(await importOriginal<typeof import("@lobbystack/telemetry/node")>()), logEvent: mocks.logEvent }));
vi.mock("@/lib/auth", () => ({ getSession: mocks.getSession }));
vi.mock("@/lib/domain-context", () => ({ createWorkerDomainContext: () => ({ db: {} }) }));
vi.mock("@/lib/branding", () => ({ loadBranding: async () => ({ appName: "AlloPlace", logoUrl: "/brand/alloplace/logo.svg" }) }));
vi.mock("next/script", async () => {
  const { createElement } = await import("react");
  return { default: ({ strategy, ...props }: Record<string, unknown>) => createElement("script", { ...props, "data-strategy": strategy }) };
});

import ReceptionistProfileRoute, { generateMetadata } from "./page";

const NOW = new Date("2026-10-14T14:00:00Z");
const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";
const WIDGET_KEY_ID = "22222222-2222-4222-8222-222222222222";
const KITSILANO_ID = "44444444-4444-4444-8444-444444444444";

const FRONT_DESK: PublicProfileReceptionist = { name: "Front desk", description: "Bookings and general questions", handle: null, isDefault: true, place: null };
const KITSILANO: PublicProfileReceptionist = { name: "Kitsilano clinic", description: "Our clinic on West 4th", handle: "kitsilano", isDefault: false, place: null };
const BILLING: PublicProfileReceptionist = { name: "Billing", description: "Invoices and insurance claims", handle: "billing", isDefault: false, place: null };
// Kitsilano with a location of its own: the page's address is that location.
const LOCATED = { receptionist: { ...KITSILANO, place: "100 Sample Street, Vancouver" }, address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" }, addressUnit: "1504" };

function profile(overrides: Partial<PublicBusinessProfile> = {}): PublicBusinessProfile {
  return {
    slug: "acme-dental",
    published: true,
    name: "Acme Dental",
    category: "Dentist",
    description: "Family dentistry near the waterfront.",
    timezone: "America/Toronto",
    defaultLocale: "en",
    address: { line1: "123 Main St", line2: null, city: "Toronto", region: "ON", postalCode: "M5V 2T6", countryCode: "CA" },
    addressUnit: null,
    showMap: true,
    listing: null,
    phone: "+16045550188",
    text: null,
    email: null,
    websiteUrl: null,
    hours: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, openMinutes: 540, closeMinutes: 1020 })),
    closures: [],
    services: [{ name: "Check-up", durationMinutes: 30, description: null }],
    bookingMode: "instant",
    personRequests: "never",
    widgetKey: "pk_live_acme",
    widgetMode: "chat",
    nextOpening: null,
    receptionist: KITSILANO,
    receptionists: [FRONT_DESK, KITSILANO],
    ...overrides,
  };
}

function page(overrides: Partial<PublicBusinessProfile> = {}, access: Partial<PublicProfileAccess> = {}): PublicProfileLookup {
  return { kind: "page", profile: profile(overrides), access: { businessId: BUSINESS_ID, widgetKeyId: WIDGET_KEY_ID, receptionistId: KITSILANO_ID, listed: true, ...access } };
}

const params = (handle = "kitsilano", slug = "acme-dental") => ({ params: Promise.resolve({ slug, handle }) });

async function render(handle = "kitsilano"): Promise<string> {
  return renderToStaticMarkup(await ReceptionistProfileRoute(params(handle)) as ReactElement);
}

function pageToken(html: string): string | null {
  return /data-receptionist-token="([^"]+)"/.exec(html)?.[1] ?? null;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.stubEnv("APP_BASE_URL", "https://app.example.com");
  vi.stubEnv("NEXT_PUBLIC_BRAND_BASE_URL", "https://demo.alloplace.com");
  vi.stubEnv("GOOGLE_MAPS_EMBED_API_KEY", "");
  mocks.requestHeaders = new Headers({ "x-lobbystack-locale": "en", "x-lobbystack-locale-source": "header" });
  mocks.getSession.mockResolvedValue(null);
  mocks.getPublicProfilePage.mockImplementation(async (_context, input: { previewUserId?: string }) => (input.previewUserId ? null : page()));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("a receptionist's page", () => {
  it("is the business page answered by the receptionist", async () => {
    const html = await render();
    expect(mocks.getPublicProfilePage).toHaveBeenCalledWith(expect.anything(), { slug: "acme-dental", handle: "kitsilano", now: NOW });
    expect(html).toContain(">Acme Dental</h1>");
    expect(html).toContain('<section id="profile-chat" aria-label="Chat with Kitsilano clinic"');
    expect(html).toContain("(604) 555-0188");
  });

  it("signs its chat's token for the receptionist and the page's widget", async () => {
    const token = pageToken(await render());
    expect(verifyReceptionistPageToken(token!)).toMatchObject({ businessId: BUSINESS_ID, widgetKeyId: WIDGET_KEY_ID, receptionistId: KITSILANO_ID });
  });

  it("says who answers in the dropdown and links back to the business page", async () => {
    const html = await render();
    expect(html).toContain("You&#x27;re talking to");
    expect(html).toContain('<a href="/profile/acme-dental/kitsilano" aria-current="page"');
    expect(html).toContain('<a href="/profile/acme-dental"');
    expect(html).toContain('aria-label="Talking now"');
  });

  it("names the receptionist on the call card when the page shows no chat", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page({ widgetKey: null }, { widgetKeyId: null }));
    const html = await render();
    expect(html).toContain("Call Kitsilano clinic");
    expect(html).not.toContain("/embed.js");
  });

  it("shows the receptionist's own address, its unit in the page's language, with search data for it", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page(LOCATED));
    const html = await render();
    expect(html).toContain('<span class="block">100 Sample Street</span><span class="block">Unit 1504</span><span class="block">Vancouver, BC V6C 0A1</span>');
    const data = JSON.parse(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/.exec(html)![1]!);
    expect(data).toMatchObject({ "@type": "LocalBusiness", name: "Acme Dental", url: "https://app.example.com/profile/acme-dental/kitsilano", address: { streetAddress: "100 Sample Street, Unit 1504", addressLocality: "Vancouver", postalCode: "V6C 0A1" } });

    mocks.requestHeaders = new Headers({ "x-lobbystack-locale": "fr", "x-lobbystack-locale-source": "header" });
    expect(await render()).toContain('<span class="block">Unité 1504</span>');
  });

  it("shows a listing's details in a card first, and describes the listing for search engines", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page({ ...LOCATED, listing: { standardStatus: "closed", listPrice: 1250000, listPriceCurrency: "CAD", bedroomsTotal: 2, livingArea: 812.5, livingAreaUnits: "square_feet", listingId: "R0000001" } }));
    const html = await render();
    expect(html).toContain('<section aria-label="Listing details, hours, services and location"');
    expect(html).toContain('<h2 id="profile-listing"');
    const rows = [...html.matchAll(/<dt[^>]*>([^<]*)<\/dt><dd[^>]*>([^<]*)<\/dd>/g)].map((match) => `${match[1]}: ${match[2]}`);
    // The listing's rows, then the hours' closed days, the only other rows with plain text.
    expect(rows).toEqual(["Status: Sold", "Asking price: CA$1,250,000", "Bedrooms: 2", "Living area: 812.5 sq ft", "MLS® number: R0000001", "Saturday: Closed", "Sunday: Closed"]);
    // The card comes before the hours.
    expect(html.indexOf('id="profile-listing"')).toBeLessThan(html.indexOf('id="profile-hours"'));
    const scripts = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/g)].map((match) => JSON.parse(match[1]!));
    expect(scripts.map((data) => data["@type"])).toEqual(["LocalBusiness", "RealEstateListing"]);
    expect(scripts[1]).toMatchObject({ name: "Kitsilano clinic", url: "https://app.example.com/profile/acme-dental/kitsilano", identifier: "R0000001", offers: { price: 1250000, priceCurrency: "CAD", availability: "https://schema.org/SoldOut" } });

    mocks.requestHeaders = new Headers({ "x-lobbystack-locale": "fr", "x-lobbystack-locale-source": "header" });
    const french = await render();
    expect(french).toContain(">Détails de l&#x27;annonce</h2>");
    expect(french).toContain(">Vendue</dd>");
  });

  it("shows no listing card, and no listing search data, without details", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page(LOCATED));
    const html = await render();
    expect(html).not.toContain("profile-listing");
    expect(html).not.toContain("RealEstateListing");
    expect(html).toContain('<section aria-label="Hours, services and location"');
  });

  it("leaves the search engines' business summary to the business page", async () => {
    expect(await render()).not.toContain("application/ld+json");
  });

  it("lists an unlisted receptionist after the default on its own page, so the visitor sees who answers", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page({ receptionist: BILLING, receptionists: [FRONT_DESK, KITSILANO] }, { listed: false }));
    const html = await render("billing");
    const links = [...html.matchAll(/<a href="(\/profile\/[^"]*)"/g)].map((match) => match[1]);
    expect(links).toEqual(["/profile/acme-dental", "/profile/acme-dental/billing", "/profile/acme-dental/kitsilano"]);
    expect(html).toContain('<a href="/profile/acme-dental/billing" aria-current="page"');
  });
});

describe("a page opened from a QR sign of a receptionist that runs a survey", () => {
  const SIGN_ID = "55555555-5555-4555-8555-555555555555";
  // What following the sign's code gives, as /q/<code> gets it.
  const sign = { kind: "page" as const, businessId: BUSINESS_ID, entryLinkId: SIGN_ID, code: "a9fp8b", receptionistId: KITSILANO_ID, path: "/profile/acme-dental/kitsilano", survey: true, inactiveReceptionistId: null };

  /** The page as its address with ?via= renders it. */
  async function open(via: string | string[] | undefined): Promise<string> {
    return renderToStaticMarkup(await ReceptionistProfileRoute({ ...params(), searchParams: Promise.resolve({ via }) }) as ReactElement);
  }

  const signed = (html: string) => verifyReceptionistPageToken(pageToken(html)!);
  const languageLinks = (html: string) => [...html.matchAll(/href="(\?lng=[^"]*)"/g)].map((match) => match[1]);

  // In braces: Vitest would call a mock that beforeEach returned as the test's cleanup.
  beforeEach(() => {
    mocks.followEntryLink.mockResolvedValue(sign);
  });

  it("signs the sign's link into its chat's token once the code checks out, and counts no scan", async () => {
    const html = await open(" A9FP8B ");
    expect(mocks.followEntryLink).toHaveBeenCalledExactlyOnceWith(expect.anything(), { code: "a9fp8b", count: false });
    expect(signed(html)).toMatchObject({ businessId: BUSINESS_ID, widgetKeyId: WIDGET_KEY_ID, receptionistId: KITSILANO_ID, entryLinkId: SIGN_ID });
  });

  it("signs the sign's link into the Talk button's token too, for the receptionist's calls", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page({ widgetMode: "talk" }));
    const html = await open("a9fp8b");
    expect(html).toContain('data-inline-target="#profile-talk"');
    expect(signed(html)).toMatchObject({ businessId: BUSINESS_ID, widgetKeyId: WIDGET_KEY_ID, receptionistId: KITSILANO_ID, entryLinkId: SIGN_ID });
  });

  it("keeps the sign in the address when the visitor changes the language", async () => {
    const links = languageLinks(await open("a9fp8b"));
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toMatch(/^\?lng=[a-z]{2}&amp;via=a9fp8b$/);
    // And leaves the other receptionists' pages, which the sign doesn't open, as they were.
    expect(await open("a9fp8b")).toContain('<a href="/profile/acme-dental"');
  });

  it("names no sign for a code that is no link, another business's, one that opens another receptionist by now, or an external link's", async () => {
    // An active external link opens its web address, never this page, so an address that names its code is made up.
    const external = { kind: "external" as const, businessId: BUSINESS_ID, entryLinkId: SIGN_ID, code: "a9fp8b", url: "https://example.com/menu" };
    for (const found of [null, { ...sign, businessId: "99999999-9999-4999-8999-999999999999" }, { ...sign, receptionistId: "66666666-6666-4666-8666-666666666666" }, external]) {
      mocks.followEntryLink.mockResolvedValue(found);
      const html = await open("a9fp8b");
      expect(signed(html)).toMatchObject({ receptionistId: KITSILANO_ID });
      expect(signed(html)).not.toHaveProperty("entryLinkId");
      for (const link of languageLinks(html)) expect(link).toMatch(/^\?lng=[a-z]{2}$/);
    }
  });

  it("never looks up what can't be a code, or an address that names two", async () => {
    for (const via of ["", "abc", "a9fp8b!", "a".repeat(13), "../q/a9fp8b", ["a9fp8b", "b8fp9a"], undefined]) {
      expect(signed(await open(via))).not.toHaveProperty("entryLinkId");
    }
    // Nor on a page whose address says nothing of a sign.
    expect(signed(await render())).not.toHaveProperty("entryLinkId");
    expect(mocks.followEntryLink).not.toHaveBeenCalled();
  });

  it("shows the page and its chat all the same when the sign can't be looked up, and says so in the log", async () => {
    mocks.followEntryLink.mockRejectedValue(new Error("database unavailable"));
    const html = await open("a9fp8b");
    expect(html).toContain(">Acme Dental</h1>");
    expect(signed(html)).toMatchObject({ receptionistId: KITSILANO_ID });
    expect(signed(html)).not.toHaveProperty("entryLinkId");
    expect(mocks.logEvent).toHaveBeenCalledExactlyOnceWith("error", "public_profile.entry_link_failed", { businessId: BUSINESS_ID, error: "database unavailable" });
  });

  it("has no use for a sign on a page without a chat, or on a preview", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page({ widgetKey: null }, { widgetKeyId: null }));
    expect(pageToken(await open("a9fp8b"))).toBeNull();
    mocks.getPublicProfilePage.mockImplementation(async (_context, input: { previewUserId?: string }) => (input.previewUserId === "member" ? page({ published: false }) : null));
    mocks.getSession.mockResolvedValue({ user: { id: "member" }, session: { id: "s", userId: "member", expiresAt: NOW } });
    expect(pageToken(await open("a9fp8b"))).toBeNull();
    expect(mocks.followEntryLink).not.toHaveBeenCalled();
  });
});

describe("a page the receptionist doesn't have", () => {
  it("sends a paused, archived or default receptionist's visitors to the business page", async () => {
    mocks.getPublicProfilePage.mockResolvedValue({ kind: "businessPage", slug: "acme-dental" });
    await expect(render("gastown")).rejects.toThrow("NEXT_REDIRECT /profile/acme-dental");
    expect(mocks.redirect).toHaveBeenCalledWith("/profile/acme-dental");
  });

  it("doesn't exist for an unknown handle", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(null);
    await expect(render("nobody")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("never looks up what can't be a handle", async () => {
    for (const handle of ["two words", "-kitsilano", "a".repeat(61), "kits_ilano"]) {
      await expect(render(handle)).rejects.toThrow("NEXT_NOT_FOUND");
    }
    expect(mocks.getPublicProfilePage).not.toHaveBeenCalled();
  });

  it("reads a handle written in capitals as the same page", async () => {
    await render("Kitsilano");
    expect(mocks.getPublicProfilePage).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ handle: "Kitsilano" }));
  });

  it("shows a member the preview of a page that isn't published", async () => {
    mocks.getPublicProfilePage.mockImplementation(async (_context, input: { previewUserId?: string }) => (input.previewUserId === "member" ? page({ published: false }) : null));
    mocks.getSession.mockResolvedValue({ user: { id: "member" }, session: { id: "s", userId: "member", expiresAt: NOW } });
    const html = await render();
    expect(mocks.getPublicProfilePage).toHaveBeenLastCalledWith(expect.anything(), { slug: "acme-dental", handle: "kitsilano", previewUserId: "member", now: NOW });
    expect(html).toContain("This page isn&#x27;t published. Only your team can see it.");
    expect(pageToken(html)).toBeNull();
  });
});

describe("metadata", () => {
  it("titles the page with the receptionist, describes what it helps with and points to its own address", async () => {
    expect(await generateMetadata(params())).toMatchObject({
      title: "Kitsilano clinic · Acme Dental · Dentist in Toronto",
      description: "Our clinic on West 4th",
      alternates: { canonical: "https://app.example.com/profile/acme-dental/kitsilano?lng=en" },
      robots: { index: true, follow: true },
      openGraph: { url: "https://app.example.com/profile/acme-dental/kitsilano" },
    });
  });

  it("puts the street of the receptionist's own location in the title", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page(LOCATED));
    expect(await generateMetadata(params())).toMatchObject({ title: "Kitsilano clinic, 100 Sample Street · Acme Dental · Dentist in Vancouver" });
  });

  it("keeps the receptionist's stored handle in its address", async () => {
    expect(await generateMetadata(params("KITSILANO"))).toMatchObject({ alternates: { canonical: "https://app.example.com/profile/acme-dental/kitsilano?lng=en" } });
  });

  it("describes the business when the receptionist says nothing about what it helps with", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page({ receptionist: { ...KITSILANO, description: "  " } }));
    expect(await generateMetadata(params())).toMatchObject({ description: "Family dentistry near the waterfront." });
  });

  it("keeps an unlisted receptionist's page out of search results", async () => {
    mocks.getPublicProfilePage.mockResolvedValue(page({ receptionist: BILLING }, { listed: false }));
    expect(await generateMetadata(params("billing"))).toMatchObject({ title: "Billing · Acme Dental · Dentist in Toronto", robots: { index: false, follow: false } });
  });

  it("keeps a page that sends visitors elsewhere, or doesn't exist, out of search results", async () => {
    mocks.getPublicProfilePage.mockResolvedValue({ kind: "businessPage", slug: "acme-dental" });
    expect(await generateMetadata(params("gastown"))).toMatchObject({ robots: { index: false } });
    mocks.getPublicProfilePage.mockResolvedValue(null);
    expect(await generateMetadata(params("nobody"))).toMatchObject({ title: "This page doesn't exist", robots: { index: false } });
  });
});
