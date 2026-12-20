import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { brandsModuleSource, compileBrands, type BrandSources } from "./schema";

const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');

// The start of a PNG: its signature and the IHDR chunk that holds its size.
function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function sources(overrides: { index?: unknown; brands?: BrandSources["brands"] } = {}): BrandSources {
  return {
    index: overrides.index ?? { default: "lobbystack", domains: { "alloplace.com": "alloplace" } },
    brands: overrides.brands ?? {
      lobbystack: { file: { appName: "LobbyStack" }, assets: {} },
      alloplace: { file: { appName: "AlloPlace", logo: "logo.svg", accentColor: "#FD0", links: { site: "https://alloplace.com/", zapier: "https://zapier.com/developer/public-invite/123456/0a1b2c3d4e5f/", make: "https://www.make.com/en/hq/app-invitation/0a1b2c3d4e5f" }, contactEmail: "support@alloplace.com" }, assets: { "logo.svg": svg } },
    },
  };
}

describe("compileBrands", () => {
  it("normalizes each brand and versions its logo by content", () => {
    const compiled = compileBrands(sources());
    expect(compiled.brands.alloplace).toMatchObject({
      appName: "AlloPlace",
      accentColor: "#ffdd00",
      links: { siteUrl: "https://alloplace.com", termsUrl: null, contactEmail: "support@alloplace.com", zapierUrl: "https://zapier.com/developer/public-invite/123456/0a1b2c3d4e5f/", makeUrl: "https://www.make.com/en/hq/app-invitation/0a1b2c3d4e5f" },
      environments: [],
    });
    expect(compiled.brands.lobbystack!.links.zapierUrl).toBeNull();
    expect(compiled.brands.lobbystack!.links.makeUrl).toBeNull();
    expect(compiled.brands.alloplace!.logoUrl).toMatch(/^\/brand\/alloplace\/logo\.svg\?v=[0-9a-f]{12}$/);
    expect(Object.keys(compiled.publicAssets)).toEqual(["/brand/alloplace/logo.svg"]);
    expect(compiled.brands.lobbystack!.logoUrl).toBeNull();
  });

  it("lists every problem at once", () => {
    const run = () => compileBrands(sources({
      index: { default: "missing", domains: { "Alloplace.com": "alloplace", "dev.alloplace.com": "ghost" } },
      brands: {
        alloplace: { file: { appName: "x".repeat(41), logo: "logo.svg", accentColor: "yellow", links: { site: "ftp://x", zapier: "https://example.com/zapier", make: "https://example.com/make" }, colour: "#fff" }, assets: {} },
      },
    }));
    expect(run).toThrow(/brands\/index\.json domains/);
    expect(run).toThrow(/brands\/alloplace\/brand\.json appName/);
    expect(run).toThrow(/accentColor/);
    expect(run).toThrow(/links\.site/);
    expect(run).toThrow(/links\.zapier: an https link on zapier\.com/);
    expect(run).toThrow(/links\.make: an https link on make\.com/);
  });

  it("refuses a missing or unsafe logo", () => {
    const missing = sources();
    missing.brands.alloplace!.assets = {};
    expect(() => compileBrands(missing)).toThrow("brands/alloplace/logo.svg does not exist");
    const unsafe = sources();
    unsafe.brands.alloplace!.assets = { "logo.svg": new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') };
    expect(() => compileBrands(unsafe)).toThrow("must be a PNG, JPEG, WebP or a plain SVG");
  });

  it("refuses a missing default, a claim with no folder and overlapping claims", () => {
    expect(() => compileBrands(sources({ index: { default: "nobody", domains: {} } }))).toThrow("default: no folder brands/nobody");
    expect(() => compileBrands(sources({ index: { default: "lobbystack", domains: { "realinfobot.com": "realinfobot" } } }))).toThrow("no folder brands/realinfobot");
    expect(() => compileBrands(sources({ index: { default: "lobbystack", domains: { "alloplace.com": "alloplace", "dev.alloplace.com": "lobbystack" } } }))).toThrow("already covered by alloplace.com");
  });

  it("compiles the email logo and share image with their sizes", () => {
    const withImages = sources();
    withImages.brands.alloplace!.file = { appName: "AlloPlace", emailLogo: "logo-email.png", ogImage: "og.png" };
    withImages.brands.alloplace!.assets = { "logo-email.png": png(96, 96), "og.png": png(1200, 630) };
    const compiled = compileBrands(withImages);
    expect(compiled.brands.alloplace!.emailLogo).toMatchObject({ width: 96, height: 96, url: expect.stringMatching(/^\/brand\/alloplace\/logo-email\.png\?v=[0-9a-f]{12}$/) });
    expect(compiled.brands.alloplace!.ogImage).toMatchObject({ width: 1200, height: 630, url: expect.stringMatching(/^\/brand\/alloplace\/og\.png\?v=/) });
    expect(Object.keys(compiled.publicAssets).sort()).toEqual(["/brand/alloplace/logo-email.png", "/brand/alloplace/og.png"]);
    expect(compiled.brands.lobbystack).toMatchObject({ emailLogo: null, ogImage: null });
  });

  it("takes only a PNG for the email logo and share image", () => {
    const run = (assets: Record<string, Uint8Array>, file: object) => () => {
      const broken = sources();
      broken.brands.alloplace!.file = { appName: "AlloPlace", ...file };
      broken.brands.alloplace!.assets = assets;
      return compileBrands(broken);
    };
    expect(run({}, { emailLogo: "logo.svg" })).toThrow('emailLogo: a .png file');
    expect(run({ "logo-email.png": svg }, { emailLogo: "logo-email.png" })).toThrow("logo-email.png must be a PNG of 256 KB or less");
    expect(run({ "og.png": png(1200, 630).subarray(0, 20) }, { ogImage: "og.png" })).toThrow("og.png has no readable size");
    expect(run({}, { ogImage: "og.png" })).toThrow("brands/alloplace/og.png does not exist");
  });

  it("checks and hashes a billing.json, naming its file and path in any problem", () => {
    const billing = JSON.parse(readFileSync(new URL("../../../../brands/alloplace/billing.json", import.meta.url), "utf8"));
    const withBilling = sources();
    withBilling.brands.alloplace!.billing = billing;
    const compiled = compileBrands(withBilling);
    expect(Object.keys(compiled.billingHashes)).toEqual(["alloplace"]);
    expect(compiled.billingHashes.alloplace).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(compiled.billingPlans)).toEqual(["alloplace"]);
    // The hash covers the checked file, not its formatting or its $schema.
    withBilling.brands.alloplace!.billing = { ...billing, $schema: "elsewhere.json" };
    expect(compileBrands(withBilling).billingHashes).toEqual(compiled.billingHashes);
    withBilling.brands.alloplace!.billing = { ...billing, currency: "CAD", plans: { ...billing.plans, starter: { ...billing.plans.starter, prices: { annualCents: 1 } }, Promo: {} } };
    const run = () => compileBrands(withBilling);
    expect(run).toThrow("brands/alloplace/billing.json currency: three lowercase letters");
    expect(run).toThrow("brands/alloplace/billing.json plans.Promo.tier");
    expect(compileBrands(sources()).billingHashes).toEqual({});
    expect(compileBrands(sources()).billingPlans).toEqual({});
  });

  it("carries a billing.json's four standard plans as an apply writes them, without its other plans", () => {
    const billing = JSON.parse(readFileSync(new URL("../../../../brands/alloplace/billing.json", import.meta.url), "utf8"));
    const withBilling = sources();
    withBilling.brands.alloplace!.billing = {
      ...billing,
      plans: {
        ...billing.plans,
        starter: { ...billing.plans.starter, prices: { monthlyCents: 3700, annualCents: 37_000 }, included: { ...billing.plans.starter.included, voiceMinutes: 200 } },
        "salons-plus": { tier: "starter", access: "code", sold: true, names: { en: "Salons Plus", fr: "Salons Plus", es: "Salons Plus", sr: "Salons Plus" }, prices: { monthlyCents: 3000 } },
      },
    };
    const plans = compileBrands(withBilling).billingPlans.alloplace!;
    expect(plans.map((plan) => plan.code)).toEqual(["free_cloud", "starter", "pro", "enterprise"]);
    expect(plans[1]).toEqual({
      code: "starter", sold: true, custom: false, overage: true,
      voice_sec: 12_000, sms_seg: billing.plans.starter.included.alertSmsSegments, calls_out: billing.plans.starter.included.outboundCallAttempts, chat_units: billing.plans.starter.included.chatAiUnits,
      kb_bytes: billing.plans.starter.limits.knowledgeStorageMb * 1_048_576, numbers: billing.plans.starter.limits.businessNumbers, receptionists: 1,
      voice_rate: billing.plans.starter.overageCents.voiceMinute, sms_rate: billing.plans.starter.overageCents.alertSmsSegment, call_rate: billing.plans.starter.overageCents.outboundCallAttempt,
      ai_sms_seg: billing.plans.starter.included.aiSmsSegments, ai_sms_rate: billing.plans.starter.overageCents.aiSmsSegment,
      sort: 20,
      prices: [{ period: "annual", currency: billing.currency, cents: 37_000 }, { period: "monthly", currency: billing.currency, cents: 3700 }],
    });
    expect(plans[3]).toMatchObject({ code: "enterprise", sold: false, custom: true, voice_sec: null, receptionists: null, prices: [] });
  });

  it("carries a billing.json's display section to the plan screens, apart from the hash", () => {
    // The example file of plans and packs, whose section has a card for each of the four plans.
    const billing = JSON.parse(readFileSync(new URL("./testing/plans-and-packs.billing.json", import.meta.url), "utf8"));
    const { display, ...sold } = billing;
    const withBilling = sources();
    withBilling.brands.alloplace!.billing = billing;
    const compiled = compileBrands(withBilling);
    expect(compiled.planDisplays).toEqual({ alloplace: display });
    withBilling.brands.alloplace!.billing = sold;
    const without = compileBrands(withBilling);
    expect(without.planDisplays).toEqual({});
    expect(without.billingHashes).toEqual(compiled.billingHashes);
    expect(without.billingPlans).toEqual(compiled.billingPlans);
    expect(brandsModuleSource(compiled)).toContain(`export const BRAND_PLAN_DISPLAYS: Record<string, BrandPlanDisplay> = ${JSON.stringify({ alloplace: display }, null, 2)};`);
    // A section the screens can't show stops the build, naming the file.
    withBilling.brands.alloplace!.billing = { ...billing, display: { ...display, plans: display.plans.map((card: Record<string, unknown>) => ({ ...card, popular: true })) } };
    expect(() => compileBrands(withBilling)).toThrow("brands/alloplace/billing.json display.plans: only one card can be popular");
  });

  it("carries a billing.json's accounts section to the admin, apart from the hash", () => {
    const billing = JSON.parse(readFileSync(new URL("./testing/plans-and-packs.billing.json", import.meta.url), "utf8"));
    const withBilling = sources();
    withBilling.brands.alloplace!.billing = billing;
    const without = compileBrands(withBilling);
    expect(without.accountLimits).toEqual({});
    withBilling.brands.alloplace!.billing = { ...billing, accounts: { maxBusinesses: 3 } };
    const compiled = compileBrands(withBilling);
    expect(compiled.accountLimits).toEqual({ alloplace: { maxBusinesses: 3 } });
    expect(compiled.billingHashes).toEqual(without.billingHashes);
    expect(compiled.billingPlans).toEqual(without.billingPlans);
    expect(brandsModuleSource(compiled)).toContain(`export const BRAND_ACCOUNT_LIMITS: Record<string, BrandAccountLimits> = ${JSON.stringify({ alloplace: { maxBusinesses: 3 } }, null, 2)};`);
    // A number outside 1 to 500 stops the build, naming the file.
    withBilling.brands.alloplace!.billing = { ...billing, accounts: { maxBusinesses: 501 } };
    expect(() => compileBrands(withBilling)).toThrow("brands/alloplace/billing.json accounts.maxBusinesses");
    // A number for each plan comes along, and a code no plan of the file has stops the build.
    const byPlan = { maxBusinesses: 3, maxBusinessesByPlan: { free_cloud: 1, starter: 5, prepaid: 2 } };
    withBilling.brands.alloplace!.billing = { ...billing, accounts: byPlan };
    const perPlan = compileBrands(withBilling);
    expect(perPlan.accountLimits).toEqual({ alloplace: byPlan });
    expect(perPlan.billingHashes).toEqual(without.billingHashes);
    withBilling.brands.alloplace!.billing = { ...billing, accounts: { maxBusinessesByPlan: { starterr: 5 } } };
    expect(() => compileBrands(withBilling)).toThrow("brands/alloplace/billing.json accounts.maxBusinessesByPlan.starterr");
  });

  describe("starterKnowledge", () => {
    const industries = ["strata_management", "real_estate_brokerage", "real_estate_agent", "plumbing"];
    const withOffer = (starterKnowledge: unknown) => {
      const input = sources();
      input.brands.alloplace!.file = { appName: "AlloPlace", starterKnowledge };
      return input;
    };

    it("leaves a brand without the section out, so it offers every industry", () => {
      const compiled = compileBrands(sources(), { industries });
      expect(compiled.starterKnowledge).toEqual({});
      expect(brandsModuleSource(compiled)).toContain("export const BRAND_STARTER_KNOWLEDGE: Record<string, BrandStarterKnowledge> = {};");
    });

    it("carries the industries a brand includes, in its order, and the ones it excludes", () => {
      const included = compileBrands(withOffer({ include: ["real_estate_agent", "real_estate_brokerage"] }), { industries });
      expect(included.starterKnowledge).toEqual({ alloplace: { include: ["real_estate_agent", "real_estate_brokerage"], exclude: [] } });
      expect(brandsModuleSource(included)).toContain(`export const BRAND_STARTER_KNOWLEDGE: Record<string, BrandStarterKnowledge> = ${JSON.stringify(included.starterKnowledge, null, 2)};`);
      expect(compileBrands(withOffer({ exclude: ["plumbing"] }), { industries }).starterKnowledge).toEqual({ alloplace: { include: null, exclude: ["plumbing"] } });
      expect(compileBrands(withOffer({ include: ["plumbing", "strata_management"], exclude: ["plumbing"] }), { industries }).starterKnowledge.alloplace).toEqual({ include: ["plumbing", "strata_management"], exclude: ["plumbing"] });
      // The brand's other values are as they were without the section.
      expect(included.brands.alloplace).toEqual(compileBrands(withOffer(undefined)).brands.alloplace);
    });

    it("refuses a key no industry has, naming the file and the key", () => {
      expect(() => compileBrands(withOffer({ include: ["real_estate_agnt"] }), { industries })).toThrow("brands/alloplace/brand.json starterKnowledge.include: no industry has the key real_estate_agnt");
      expect(() => compileBrands(withOffer({ exclude: ["plumbers"] }), { industries })).toThrow("brands/alloplace/brand.json starterKnowledge.exclude: no industry has the key plumbers");
      // Without the list of industries, only the shape of a key is checked.
      expect(compileBrands(withOffer({ include: ["real_estate_agnt"] })).starterKnowledge.alloplace!.include).toEqual(["real_estate_agnt"]);
    });

    it("refuses lists that leave nothing to offer, an empty include, a key named twice and anything that isn't a key", () => {
      expect(() => compileBrands(withOffer({ include: ["plumbing"], exclude: ["plumbing"] }), { industries })).toThrow("starterKnowledge: include and exclude together leave no industry to offer");
      expect(() => compileBrands(withOffer({ exclude: industries }), { industries })).toThrow("starterKnowledge: include and exclude together leave no industry to offer");
      expect(() => compileBrands(withOffer({ include: [] }), { industries })).toThrow("starterKnowledge.include: name at least one industry");
      expect(() => compileBrands(withOffer({ include: ["plumbing", "plumbing"] }), { industries })).toThrow("starterKnowledge.include: name each industry once");
      expect(() => compileBrands(withOffer({ include: ["Real Estate"] }), { industries })).toThrow("starterKnowledge.include.0: an industry's key");
      expect(() => compileBrands(withOffer({ only: ["plumbing"] }), { industries })).toThrow("brands/alloplace/brand.json starterKnowledge");
    });
  });

  describe("surveyTemplates", () => {
    const surveyTemplates = ["customer_satisfaction", "quick_rating", "showing_feedback", "dining_feedback"];
    const withOffer = (offer: unknown) => {
      const input = sources();
      input.brands.alloplace!.file = { appName: "AlloPlace", surveyTemplates: offer };
      return input;
    };

    it("leaves a brand without the section out, so it offers every template", () => {
      const compiled = compileBrands(sources(), { surveyTemplates });
      expect(compiled.surveyTemplates).toEqual({});
      expect(brandsModuleSource(compiled)).toContain("export const BRAND_SURVEY_TEMPLATES: Record<string, BrandSurveyTemplates> = {};");
    });

    it("carries the templates a brand includes and the ones it excludes", () => {
      const included = compileBrands(withOffer({ include: ["showing_feedback", "customer_satisfaction"] }), { surveyTemplates });
      expect(included.surveyTemplates).toEqual({ alloplace: { include: ["showing_feedback", "customer_satisfaction"], exclude: [] } });
      expect(brandsModuleSource(included)).toContain(`export const BRAND_SURVEY_TEMPLATES: Record<string, BrandSurveyTemplates> = ${JSON.stringify(included.surveyTemplates, null, 2)};`);
      expect(compileBrands(withOffer({ exclude: ["dining_feedback"] }), { surveyTemplates }).surveyTemplates).toEqual({ alloplace: { include: null, exclude: ["dining_feedback"] } });
      // The brand's other values are as they were without the section.
      expect(included.brands.alloplace).toEqual(compileBrands(withOffer(undefined)).brands.alloplace);
      expect(included.starterKnowledge).toEqual({});
    });

    it("refuses a key no template has, naming the file and the key", () => {
      expect(() => compileBrands(withOffer({ include: ["quick_ratings"] }), { surveyTemplates })).toThrow("brands/alloplace/brand.json surveyTemplates.include: no survey template has the key quick_ratings");
      expect(() => compileBrands(withOffer({ exclude: ["dinner"] }), { surveyTemplates })).toThrow("brands/alloplace/brand.json surveyTemplates.exclude: no survey template has the key dinner");
      // Without the list of templates, only the shape of a key is checked.
      expect(compileBrands(withOffer({ include: ["quick_ratings"] })).surveyTemplates.alloplace!.include).toEqual(["quick_ratings"]);
    });

    it("refuses lists that leave nothing to offer, an empty include, a key named twice and anything that isn't a key", () => {
      expect(() => compileBrands(withOffer({ include: ["quick_rating"], exclude: ["quick_rating"] }), { surveyTemplates })).toThrow("surveyTemplates: include and exclude together leave no template to offer");
      expect(() => compileBrands(withOffer({ exclude: surveyTemplates }), { surveyTemplates })).toThrow("surveyTemplates: include and exclude together leave no template to offer");
      expect(() => compileBrands(withOffer({ include: [] }), { surveyTemplates })).toThrow("surveyTemplates.include: name at least one template");
      expect(() => compileBrands(withOffer({ include: ["quick_rating", "quick_rating"] }), { surveyTemplates })).toThrow("surveyTemplates.include: name each template once");
      expect(() => compileBrands(withOffer({ include: ["Quick rating"] }), { surveyTemplates })).toThrow("surveyTemplates.include.0: a survey template's key");
      expect(() => compileBrands(withOffer({ only: ["quick_rating"] }), { surveyTemplates })).toThrow("brands/alloplace/brand.json surveyTemplates");
    });
  });

  describe("receptionistsAreListings", () => {
    it("marks a brand's receptionists as listings only when its file says so", () => {
      const input = sources();
      input.brands.alloplace!.file = { appName: "AlloPlace", receptionistsAreListings: true };
      const compiled = compileBrands(input);
      expect(compiled.brands.alloplace!.receptionistsAreListings).toBe(true);
      expect(compiled.brands.lobbystack!.receptionistsAreListings).toBe(false);
      expect(brandsModuleSource(compiled)).toContain('"receptionistsAreListings": true');
    });

    it("refuses anything but true or false, naming the file", () => {
      const input = sources();
      input.brands.alloplace!.file = { appName: "AlloPlace", receptionistsAreListings: "yes" };
      expect(() => compileBrands(input)).toThrow(/brands\/alloplace\/brand\.json receptionistsAreListings/);
    });
  });

  it("keeps a name with its environment suffix within the length limit", () => {
    const long = sources();
    long.brands.alloplace!.file = { appName: "x".repeat(38), environments: { "dev*": { appNameSuffix: " (dev)" } } };
    expect(() => compileBrands(long)).toThrow("must stay within 40 visible characters");
  });

  describe("signInPage", () => {
    const words = (en: string) => ({ en, fr: `${en} (fr)`, es: `${en} (es)`, sr: `${en} (sr)` });
    const point = (en: string) => ({ text: words(en) });
    const withPage = (signInPage: unknown) => {
      const input = sources();
      input.brands.alloplace!.file = { appName: "AlloPlace", signInPage };
      return input;
    };

    it("gives a brand without the section the accent panel and the shared words", () => {
      expect(compileBrands(sources()).brands.lobbystack!.signInPage).toEqual({ panel: "accent", headline: null, tagline: null, description: null, points: null });
    });

    it("carries a brand's own words, trimmed, and its panel", () => {
      const page = compileBrands(withPage({
        panel: "dark",
        headline: { ...words("The receptionist for agents."), en: "  The receptionist for agents.  " },
        points: [point("One"), point("Two"), point("Three")],
      })).brands.alloplace!.signInPage;
      expect(page).toEqual({
        panel: "dark",
        headline: words("The receptionist for agents."),
        tagline: null,
        description: null,
        points: [{ icon: null, title: null, text: words("One") }, { icon: null, title: null, text: words("Two") }, { icon: null, title: null, text: words("Three") }],
      });
    });

    it("carries a tagline, and each point's icon and bold title", () => {
      const page = compileBrands(withPage({
        headline: words("Make your sign come to life."),
        tagline: words("One sign. One property. One voice."),
        points: [
          { icon: "clock", title: words("Answer 24/7."), text: words("Never miss the person at your sign.") },
          { icon: "globe", title: words("Speak their language."), text: words("Callers ask in theirs. You get it in yours.") },
          { icon: "bell", text: words("Every inquiry, straight to your phone.") },
        ],
      })).brands.alloplace!.signInPage;
      expect(page.tagline).toEqual(words("One sign. One property. One voice."));
      expect(page.points).toEqual([
        { icon: "clock", title: words("Answer 24/7."), text: words("Never miss the person at your sign.") },
        { icon: "globe", title: words("Speak their language."), text: words("Callers ask in theirs. You get it in yours.") },
        { icon: "bell", title: null, text: words("Every inquiry, straight to your phone.") },
      ]);
    });

    it("refuses words missing a language, the wrong number of points, and unknown parts", () => {
      expect(() => compileBrands(withPage({ headline: { en: "Hello" } }))).toThrow("brands/alloplace/brand.json signInPage.headline.fr");
      expect(() => compileBrands(withPage({ points: [point("One"), point("Two")] }))).toThrow("signInPage.points: exactly three points");
      expect(() => compileBrands(withPage({ panel: "yellow" }))).toThrow("signInPage.panel");
      expect(() => compileBrands(withPage({ headline: words("x".repeat(81)) }))).toThrow("signInPage.headline.en");
      expect(() => compileBrands(withPage({ tagline: words("x".repeat(81)) }))).toThrow("signInPage.tagline.en");
      expect(() => compileBrands(withPage({ subtitle: words("Hello") }))).toThrow("signInPage");
      // The example call left the page on 2026-11-15, so a file that still has one is told.
      expect(() => compileBrands(withPage({ exampleCall: { lines: [words("Hello?"), words("Hi.")] } }))).toThrow("signInPage");
    });

    it("refuses an icon it doesn't have, a long title or text, and a point that is its words alone", () => {
      const points = (first: unknown) => [first, point("Two"), point("Three")];
      expect(() => compileBrands(withPage({ points: points({ icon: "rocket", text: words("One") }) }))).toThrow("signInPage.points.0.icon");
      expect(() => compileBrands(withPage({ points: points({ title: words("x".repeat(51)), text: words("One") }) }))).toThrow("signInPage.points.0.title.en");
      expect(() => compileBrands(withPage({ points: points({ text: words("x".repeat(121)) }) }))).toThrow("signInPage.points.0.text.en");
      // Until 2026-12-06 a point was its words alone, which now go under text.
      expect(() => compileBrands(withPage({ points: points(words("One")) }))).toThrow("signInPage.points.0.text");
    });
  });
});
