import { describe, expect, it } from "vitest";

import { brandAccountLimits, brandBillingPlans, brandFileMatched, brandHost, brandImage, brandStarterKnowledge, brandStartupReport, brandSurveyTemplates, claimedDomain, onlyBrand, receptionistsAreListings, resolveBrand, type BrandData } from "./resolve";
import type { BrandDefinition } from "./types";

const links = { siteUrl: null, termsUrl: null, privacyUrl: null, docsUrl: null, contactEmail: null, zapierUrl: null, makeUrl: null };

function brand(id: string, appName: string, environments: BrandDefinition["environments"] = []): BrandDefinition {
  return { id, appName, logoUrl: `/brand/${id}/logo.svg?v=1`, emailLogo: null, ogImage: null, accentColor: null, links, environments, receptionistsAreListings: false, signInPage: { panel: "accent", headline: null, tagline: null, description: null, points: null } };
}

const data: BrandData = {
  index: { default: "lobbystack", domains: { "alloplace.com": "alloplace", "realinfobot.com": "realinfobot", "realinfobot.co.uk": "realinfobot" } },
  brands: {
    lobbystack: brand("lobbystack", "LobbyStack"),
    alloplace: brand("alloplace", "AlloPlace", [
      { pattern: "dev*", appNameSuffix: " (dev)", indexing: false },
      { pattern: "staging", appNameSuffix: null, indexing: false },
    ]),
    realinfobot: brand("realinfobot", "RealInfoBot"),
  },
};

// A copy of the code with one brand of its own besides LobbyStack.
const oneBrand: BrandData = {
  index: { default: "lobbystack", domains: { "alloplace.com": "alloplace" } },
  brands: { lobbystack: data.brands.lobbystack!, alloplace: data.brands.alloplace! },
};

describe("brandHost", () => {
  it("lowercases the host and drops the port, path and trailing dot", () => {
    expect(brandHost("https://Demo.AlloPlace.com:8443/sign-in")).toBe("demo.alloplace.com");
    expect(brandHost("https://demo.alloplace.com./")).toBe("demo.alloplace.com");
    expect(brandHost("https://bücher.example")).toBe("xn--bcher-kva.example");
  });

  it("is null for anything that isn't a URL", () => {
    expect(brandHost(undefined)).toBeNull();
    expect(brandHost(" ")).toBeNull();
    expect(brandHost("demo.alloplace.com")).toBeNull();
  });
});

describe("claimedDomain", () => {
  it("matches whole labels only", () => {
    expect(claimedDomain("dev01.alloplace.com", data.index.domains)).toBe("alloplace.com");
    expect(claimedDomain("alloplace.com", data.index.domains)).toBe("alloplace.com");
    expect(claimedDomain("dev01.realinfobot.co.uk", data.index.domains)).toBe("realinfobot.co.uk");
    expect(claimedDomain("notalloplace.com", data.index.domains)).toBeNull();
    expect(claimedDomain("alloplace.com.evil.example", data.index.domains)).toBeNull();
  });

  it("claims nothing for a bare suffix, an address or a platform host", () => {
    expect(claimedDomain("com", data.index.domains)).toBeNull();
    expect(claimedDomain("localhost", data.index.domains)).toBeNull();
    expect(claimedDomain("127.0.0.1", data.index.domains)).toBeNull();
    expect(claimedDomain("admin-production.up.railway.app", data.index.domains)).toBeNull();
  });
});

describe("resolveBrand", () => {
  it("picks the brand that claims the apex of APP_BASE_URL", () => {
    expect(resolveBrand({ appBaseUrl: "https://demo.alloplace.com" }, data)).toMatchObject({ id: "alloplace", source: "apex", domain: "alloplace.com", appName: "AlloPlace", indexing: true });
    expect(resolveBrand({ appBaseUrl: "https://test01.realinfobot.com" }, data)).toMatchObject({ id: "realinfobot", source: "apex" });
    expect(brandFileMatched(resolveBrand({ appBaseUrl: "https://alloplace.com" }, data))).toBe(true);
  });

  it("lets the domain win over BRAND_PRESET, and says the preset was ignored", () => {
    expect(resolveBrand({ appBaseUrl: "https://dev01.realinfobot.com", preset: "alloplace" }, data)).toMatchObject({ id: "realinfobot", source: "apex", ignoredPreset: "alloplace", unknownPreset: null });
  });

  it("uses BRAND_PRESET where no brand claims the domain", () => {
    expect(resolveBrand({ appBaseUrl: "http://localhost:3000", preset: " alloplace " }, data)).toMatchObject({ id: "alloplace", source: "preset", ignoredPreset: null });
    expect(resolveBrand({ appBaseUrl: "https://admin-production.up.railway.app", preset: "realinfobot" }, data)).toMatchObject({ id: "realinfobot", source: "preset" });
  });

  it("falls back to the default brand and reports a preset that names no brand", () => {
    const fallback = resolveBrand({ appBaseUrl: "http://localhost", preset: "nope" }, data);
    expect(fallback).toMatchObject({ id: "lobbystack", source: "default", appName: "LobbyStack", unknownPreset: "nope" });
    expect(brandFileMatched(fallback)).toBe(false);
    expect(resolveBrand({}, data)).toMatchObject({ id: "lobbystack", source: "default", host: null });
  });

  it("uses the only brand besides the default where neither the domain nor BRAND_PRESET picks one", () => {
    const only = resolveBrand({ appBaseUrl: "http://localhost:13000" }, oneBrand);
    expect(only).toMatchObject({ id: "alloplace", source: "only", appName: "AlloPlace", domain: null, indexing: true, origin: "http://localhost:13000" });
    expect(brandFileMatched(only)).toBe(true);
    expect(resolveBrand({ appBaseUrl: "https://admin-production.up.railway.app" }, oneBrand)).toMatchObject({ id: "alloplace", source: "only" });
    expect(resolveBrand({}, oneBrand)).toMatchObject({ id: "alloplace", source: "only", host: null });
    expect(resolveBrand({ appBaseUrl: "http://localhost", preset: "nope" }, oneBrand)).toMatchObject({ id: "alloplace", source: "only", unknownPreset: "nope" });
  });

  it("lets the domain and BRAND_PRESET win over the only brand, so BRAND_PRESET can keep the default", () => {
    expect(resolveBrand({ appBaseUrl: "https://dev01.alloplace.com" }, oneBrand)).toMatchObject({ id: "alloplace", source: "apex", appName: "AlloPlace (dev)" });
    const kept = resolveBrand({ appBaseUrl: "http://localhost", preset: "lobbystack" }, oneBrand);
    expect(kept).toMatchObject({ id: "lobbystack", source: "preset", appName: "LobbyStack" });
    expect(brandFileMatched(kept)).toBe(true);
  });

  it("keeps the default when there's no brand besides it, or several and none is picked", () => {
    expect(resolveBrand({ appBaseUrl: "http://localhost" }, { index: { default: "lobbystack", domains: {} }, brands: { lobbystack: data.brands.lobbystack! } })).toMatchObject({ id: "lobbystack", source: "default" });
    expect(resolveBrand({ appBaseUrl: "http://localhost" }, data)).toMatchObject({ id: "lobbystack", source: "default" });
  });

  it("applies the environment settings of a matching first label", () => {
    expect(resolveBrand({ appBaseUrl: "https://dev01.alloplace.com" }, data)).toMatchObject({ appName: "AlloPlace (dev)", indexing: false });
    expect(resolveBrand({ appBaseUrl: "https://staging.alloplace.com" }, data)).toMatchObject({ appName: "AlloPlace", indexing: false });
    expect(resolveBrand({ appBaseUrl: "https://stagingx.alloplace.com" }, data)).toMatchObject({ appName: "AlloPlace", indexing: true });
    // The apex itself has no first label to match.
    expect(resolveBrand({ appBaseUrl: "https://alloplace.com" }, data)).toMatchObject({ appName: "AlloPlace", indexing: true });
  });

  it("keeps the address's origin for absolute links", () => {
    expect(resolveBrand({ appBaseUrl: "https://demo.alloplace.com/sign-in" }, data).origin).toBe("https://demo.alloplace.com");
    expect(resolveBrand({ appBaseUrl: "http://localhost:3000" }, data).origin).toBe("http://localhost:3000");
    expect(resolveBrand({ appBaseUrl: "mailto:support@alloplace.com" }, data).origin).toBeNull();
    expect(resolveBrand({}, data).origin).toBeNull();
  });

  it("resolves the committed brands", () => {
    expect(resolveBrand({ appBaseUrl: "https://demo.alloplace.com" })).toMatchObject({ id: "alloplace", appName: "AlloPlace", accentColor: "#ffd100", links: { siteUrl: "https://alloplace.com", contactEmail: "support@alloplace.com" } });
    expect(resolveBrand({ appBaseUrl: "https://app.realinfobot.com" })).toMatchObject({ id: "realinfobot", source: "apex", appName: "RealInfoBot", accentColor: "#f07423", links: { siteUrl: "https://realinfobot.com", contactEmail: "support@realinfobot.com" } });
    expect(resolveBrand({ appBaseUrl: "https://dev01.realinfobot.com" })).toMatchObject({ appName: "RealInfoBot (dev)", indexing: false });
    // AlloPlace and RealInfoBot are both brands besides LobbyStack, so localhost needs BRAND_PRESET to show either.
    expect(resolveBrand({ appBaseUrl: "http://localhost:3000" })).toMatchObject({ id: "lobbystack", source: "default", appName: "LobbyStack" });
    expect(resolveBrand({ appBaseUrl: "http://localhost:3000", preset: "alloplace" })).toMatchObject({ id: "alloplace", source: "preset", appName: "AlloPlace" });
    expect(resolveBrand({ appBaseUrl: "http://localhost:3000", preset: "lobbystack" })).toMatchObject({ id: "lobbystack", appName: "LobbyStack", logoUrl: null, emailLogo: null, ogImage: null });
  });
});

describe("onlyBrand", () => {
  it("names the one brand besides the default, and nothing when there are none or several", () => {
    expect(onlyBrand(oneBrand)).toBe("alloplace");
    expect(onlyBrand(data)).toBeNull();
    expect(onlyBrand({ index: { default: "lobbystack", domains: {} }, brands: { lobbystack: data.brands.lobbystack! } })).toBeNull();
    expect(onlyBrand()).toBeNull();
  });
});

describe("brandBillingPlans", () => {
  it("gives the four standard plans of a brand's billing.json, and nothing for a brand without one", () => {
    expect(brandBillingPlans("alloplace")!.map((plan) => plan.code)).toEqual(["free_cloud", "starter", "pro", "enterprise"]);
    expect(brandBillingPlans("realinfobot")!.map((plan) => plan.code)).toEqual(["free_cloud", "starter", "pro", "enterprise"]);
    expect(brandBillingPlans("lobbystack")).toBeNull();
    expect(brandBillingPlans("nobody")).toBeNull();
    expect(brandBillingPlans("toString", {})).toBeNull();
  });
});

describe("brandAccountLimits", () => {
  it("is the brand's billing.json accounts section, or empty when the file leaves it out or there's no file", () => {
    const limits = { alloplace: { maxBusinesses: 3, maxBusinessesByPlan: { free_cloud: 1 } } };
    expect(brandAccountLimits("alloplace", limits)).toEqual({ maxBusinesses: 3, maxBusinessesByPlan: { free_cloud: 1 } });
    expect(brandAccountLimits("realinfobot", limits)).toEqual({});
    expect(brandAccountLimits("lobbystack")).toEqual({});
    expect(brandAccountLimits("toString", {})).toEqual({});
  });
});

describe("brandStarterKnowledge", () => {
  it("gives a brand's industry lists, and null for a brand that names none or has no file", () => {
    const lists = { realinfobot: { include: ["real_estate_agent", "real_estate_brokerage"], exclude: [] } };
    expect(brandStarterKnowledge("realinfobot", lists)).toEqual({ include: ["real_estate_agent", "real_estate_brokerage"], exclude: [] });
    expect(brandStarterKnowledge("alloplace", lists)).toBeNull();
    expect(brandStarterKnowledge("toString", {})).toBeNull();
  });

  it("has RealInfoBot offer the real estate agent first, then the brokerage, and the other brands every industry", () => {
    expect(brandStarterKnowledge("realinfobot")).toEqual({ include: ["real_estate_agent", "real_estate_brokerage"], exclude: [] });
    expect(brandStarterKnowledge("alloplace")).toBeNull();
    expect(brandStarterKnowledge("lobbystack")).toBeNull();
  });
});

describe("brandSurveyTemplates", () => {
  it("gives a brand's template lists, and null for a brand that names none or has no file", () => {
    const lists = { realinfobot: { include: ["quick_rating"], exclude: [] } };
    expect(brandSurveyTemplates("realinfobot", lists)).toEqual({ include: ["quick_rating"], exclude: [] });
    expect(brandSurveyTemplates("alloplace", lists)).toBeNull();
    expect(brandSurveyTemplates("toString", {})).toBeNull();
  });

  it("has RealInfoBot offer the eight templates for any business and the three for real estate, and the other brands every template", () => {
    expect(brandSurveyTemplates("realinfobot")?.include).toEqual([
      "customer_satisfaction", "recommend_score", "how_easy", "how_did_you_hear", "problem_follow_up", "why_customers_leave", "event_feedback", "quick_rating",
      "showing_feedback", "open_house_visitors", "after_the_sale",
    ]);
    expect(brandSurveyTemplates("realinfobot")?.exclude).toEqual([]);
    expect(brandSurveyTemplates("alloplace")).toBeNull();
    expect(brandSurveyTemplates("lobbystack")).toBeNull();
  });
});

describe("receptionistsAreListings", () => {
  it("is on for RealInfoBot's committed brand file and off for the others", () => {
    expect(receptionistsAreListings(resolveBrand({ appBaseUrl: "https://demo.realinfobot.com", preset: undefined }))).toBe(true);
    expect(receptionistsAreListings(resolveBrand({ appBaseUrl: "https://app.alloplace.com", preset: undefined }))).toBe(false);
    expect(receptionistsAreListings(resolveBrand({ appBaseUrl: undefined, preset: "lobbystack" }))).toBe(false);
  });
});

describe("brandImage", () => {
  const logo = { url: "/brand/alloplace/logo-email.png?v=1", width: 96, height: 96 };

  it("puts an image under the deployment's address", () => {
    expect(brandImage(resolveBrand({ appBaseUrl: "https://demo.alloplace.com/" }, data), logo)).toEqual({ ...logo, url: "https://demo.alloplace.com/brand/alloplace/logo-email.png?v=1" });
  });

  it("is null without an image or an address", () => {
    expect(brandImage(resolveBrand({ appBaseUrl: "https://demo.alloplace.com" }, data), null)).toBeNull();
    expect(brandImage(resolveBrand({}, data), logo)).toBeNull();
  });
});

describe("brandStartupReport", () => {
  it("warns about ignored and unknown presets", () => {
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "https://demo.alloplace.com", preset: "realinfobot" }, data), {}).warnings).toEqual([
      "[brand] brand.preset_ignored: BRAND_PRESET=realinfobot has no effect, because alloplace.com belongs to the alloplace brand.",
    ]);
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "http://localhost", preset: "nope" }, data), {}).warnings[0]).toContain("brand.preset_unknown");
  });

  it("warns in production when no brand claims the address", () => {
    const unmatched = resolveBrand({ appBaseUrl: "https://app.example.com" }, data);
    expect(brandStartupReport(unmatched, { NODE_ENV: "production" }).warnings).toEqual(["[brand] brand.unmatched: no brand in brands/index.json claims app.example.com, so the default lobbystack brand stands in."]);
    expect(brandStartupReport(unmatched, { NODE_ENV: "development" }).warnings).toEqual([]);
  });

  it("warns in production when APP_BASE_URL is missing or isn't a URL and no preset names a brand", () => {
    for (const appBaseUrl of [undefined, " ", "app.example.com"]) {
      expect(brandStartupReport(resolveBrand({ appBaseUrl }, data), { NODE_ENV: "production" }).warnings, String(appBaseUrl)).toEqual(["[brand] brand.base_url_missing: APP_BASE_URL is missing or isn't a URL, so the default lobbystack brand stands in. Set it to the dashboard's address, such as https://app.example.com."]);
    }
    expect(brandStartupReport(resolveBrand({ appBaseUrl: undefined }, data), { NODE_ENV: "development" }).warnings).toEqual([]);
    expect(brandStartupReport(resolveBrand({ appBaseUrl: undefined, preset: "alloplace" }, data), { NODE_ENV: "production" }).warnings).toEqual([]);
  });

  it("refuses to start under BRAND_REQUIRED=true only when no brand file matched", () => {
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "https://app.example.com" }, data), { BRAND_REQUIRED: "true" }).error).toContain("BRAND_REQUIRED=true");
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "https://demo.alloplace.com" }, data), { BRAND_REQUIRED: "true" }).error).toBeNull();
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "http://localhost", preset: "alloplace" }, data), { BRAND_REQUIRED: "true" }).error).toBeNull();
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "http://localhost" }, oneBrand), { BRAND_REQUIRED: "true" }).error).toBeNull();
  });

  it("names the brand and how it was chosen", () => {
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "https://dev01.alloplace.com" }, data), {}).info).toBe("[brand] alloplace (apex alloplace.com), shown as AlloPlace (dev)");
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "http://localhost", preset: "realinfobot" }, data), {}).info).toBe("[brand] realinfobot (preset), shown as RealInfoBot");
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "http://localhost" }, oneBrand), {}).info).toBe("[brand] alloplace (only brand), shown as AlloPlace");
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "http://localhost" }, data), {}).info).toBe("[brand] lobbystack (default), shown as LobbyStack");
  });

  it("doesn't warn in production when the only brand stands in for an unclaimed address", () => {
    expect(brandStartupReport(resolveBrand({ appBaseUrl: "https://admin-production.up.railway.app" }, oneBrand), { NODE_ENV: "production" }).warnings).toEqual([]);
  });
});
