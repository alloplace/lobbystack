import { createHash } from "node:crypto";

import { z } from "zod";

import { billingProfileSchema, canonicalBillingProfileJson, resolveBillingPlans, type BillingProfile } from "../billingProfile";
import { MAX_APP_NAME_LENGTH, brandLogoContentType, normalizeAccentColor, normalizeAppName } from "../branding";
import { normalizeEmailAddress, normalizeMakeUrl, normalizePageUrl, normalizeSiteUrl, normalizeZapierUrl } from "../brandLinks";
import type { InterfaceLocale } from "../locales";
import type { BrandAccountLimits, BrandBillingPlan, BrandDefinition, BrandImage, BrandIndex, BrandPlanDisplay, BrandSignInIcon, BrandStarterKnowledge, BrandSurveyTemplates } from "./types";

// The files under brands/ and how `pnpm brands:build` turns them into
// generated.ts. Only the build script and tests import this module, so the
// apps never ship zod's checks for files that can't change at run time.

const BRAND_ID = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
// A lowercase apex such as alloplace.com or realinfobot.co.uk, in punycode.
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const ENVIRONMENT_PATTERN = /^[a-z0-9-]+\*?$/;
const ASSET_NAME = /^[a-z0-9][a-z0-9._-]*\.(?:svg|png|jpg|jpeg|webp)$/;
const PNG_NAME = /^[a-z0-9][a-z0-9._-]*\.png$/;
// An industry's key, as packages/starter-knowledge names its template folders.
const INDUSTRY_KEY = /^[a-z][a-z0-9_]{1,62}$/;
// A survey template's key, as packages/survey-templates names its templates.
const SURVEY_TEMPLATE_KEY = /^[a-z][a-z0-9_]{1,62}$/;

// The icons a point on the sign-in panel can show, as BrandSignInIcon names them.
const SIGN_IN_ICONS = ["clock", "book", "calendar", "globe", "bell"] as const satisfies readonly BrandSignInIcon[];

const checked = (normalize: (value: unknown) => string | null, message: string) => z.string().refine((value) => normalize(value) !== null, message);

// Words in every interface language, as billing.json's plan screens take them.
const brandText = (max: number) => {
  const words = z.string().trim().min(1).max(max);
  return z.strictObject({ en: words, fr: words, es: words, sr: words } satisfies Record<InterfaceLocale, typeof words>).describe(`Words in every interface language: en, fr, es and sr, each at most ${max} characters.`);
};

// A description is the last call on a schema: zod keeps it for that one instance only.
const industryKeys = () => z.array(z.string().regex(INDUSTRY_KEY, "an industry's key, such as real_estate_agent")).max(100)
  .refine((keys) => new Set(keys).size === keys.length, "name each industry once");
const surveyTemplateKeys = () => z.array(z.string().regex(SURVEY_TEMPLATE_KEY, "a survey template's key, such as customer_satisfaction")).max(100)
  .refine((keys) => new Set(keys).size === keys.length, "name each template once");

export const brandIndexSchema = z.strictObject({
  $schema: z.string().optional(),
  default: z.string().regex(BRAND_ID, "a brand id: lowercase letters, digits and dashes"),
  domains: z.record(z.string().regex(DOMAIN, "a lowercase apex domain such as alloplace.com"), z.string().regex(BRAND_ID)),
});

export const brandFileSchema = z.strictObject({
  $schema: z.string().optional(),
  appName: checked(normalizeAppName, `1 to ${MAX_APP_NAME_LENGTH} visible characters`),
  logo: z.string().regex(ASSET_NAME, "a file in the brand's folder: .svg, .png, .jpg or .webp").optional(),
  emailLogo: z.string().regex(PNG_NAME, "a .png file in the brand's folder").optional(),
  ogImage: z.string().regex(PNG_NAME, "a .png file in the brand's folder").optional(),
  accentColor: checked(normalizeAccentColor, "a #rgb or #rrggbb colour").optional(),
  links: z.strictObject({
    site: checked(normalizeSiteUrl, "an http or https URL with no query or fragment").optional(),
    terms: checked(normalizePageUrl, "an http or https URL").optional(),
    privacy: checked(normalizePageUrl, "an http or https URL").optional(),
    docs: checked(normalizeSiteUrl, "an http or https URL with no query or fragment").optional(),
    zapier: checked(normalizeZapierUrl, "an https link on zapier.com: the brand's Zapier invite link, or its page in Zapier's app directory").optional(),
    make: checked(normalizeMakeUrl, "an https link on make.com: the invite link of the brand's app on Make").optional(),
  }).optional(),
  contactEmail: checked(normalizeEmailAddress, "a plain email address").optional(),
  environments: z.record(
    z.string().regex(ENVIRONMENT_PATTERN, "a host label such as staging, or a prefix such as dev*"),
    z.strictObject({
      appNameSuffix: z.string().optional(),
      indexing: z.boolean().optional(),
    }),
  ).optional(),
  // The panel beside the sign-in and sign-up forms. Each part is optional:
  // the pages show the shared words for any the file leaves out, and no
  // tagline, which the shared words don't have.
  signInPage: z.strictObject({
    panel: z.enum(["accent", "dark"]).describe("accent (the default) fills the panel with the accent colour; dark makes it near-black with touches of the accent.").optional(),
    headline: brandText(80).optional(),
    tagline: brandText(80).describe("A short line under the headline, in every interface language. Left out, there is none.").optional(),
    description: brandText(200).describe("The sentence under the headline, in every interface language.").optional(),
    points: z.array(z.strictObject({
      icon: z.enum(SIGN_IN_ICONS).describe("The icon beside the point. Left out, the first point gets clock, the second book and the third calendar.").optional(),
      title: brandText(50).describe("A few words in bold that open the point, in every interface language.").optional(),
      text: brandText(120).describe("The point's words, after its title if it has one, in every interface language."),
    })).length(3, "exactly three points").describe("Three short points, listed under the sentence.").optional(),
  }).describe("The panel beside the sign-in and sign-up forms. The pages show the shared words for any part left out.").optional(),
  // Which industries the brand's deployments offer (docs/features/starter-knowledge.md).
  // The build checks each key against the industries there are.
  starterKnowledge: z.strictObject({
    include: industryKeys().min(1, "name at least one industry, or leave include out to offer them all").describe("The only industries to offer, by key, in the order to show them. Left out, every industry is offered.").optional(),
    exclude: industryKeys().describe("Industries to leave out, by key, from the ones included or from them all.").optional(),
  }).describe("Which industries onboarding's industry step, the Knowledge page and the API offer, where industry starter knowledge is on. Left out, every industry is offered. A deployment's STARTER_KNOWLEDGE_INCLUDE and STARTER_KNOWLEDGE_EXCLUDE variables replace these lists.").optional(),
  // Which survey templates the brand's deployments offer (docs/features/surveys.md).
  // The build checks each key against the templates there are.
  surveyTemplates: z.strictObject({
    include: surveyTemplateKeys().min(1, "name at least one template, or leave include out to offer them all").describe("The only survey templates to offer, by key. The library shows them in its own order. Left out, every template is offered.").optional(),
    exclude: surveyTemplateKeys().describe("Survey templates to leave out, by key, from the ones included or from them all.").optional(),
  }).describe("Which templates the Surveys page's template library offers, where the library is on. Left out, every template is offered. A deployment's SURVEY_TEMPLATES_INCLUDE and SURVEY_TEMPLATES_EXCLUDE variables replace these lists.").optional(),
  // Each receptionist is one property's listing (docs/features/receptionists.md#make-each-receptionist-a-listing).
  receptionistsAreListings: z.boolean().describe("true makes each receptionist one property's listing: its Location section reads Listing address and About this listing, a listing needs its address, none gives the business's address, and chats and calls keep to that one property. Left out, false.").optional(),
});

export type BrandFile = z.infer<typeof brandFileSchema>;

/** What the build read: index.json, and each folder's brand.json, billing.json if it has one, and image files. */
export type BrandSources = {
  index: unknown;
  brands: Record<string, { file: unknown; billing?: unknown; assets: Record<string, Uint8Array> }>;
};

export type CompiledBrands = {
  index: BrandIndex;
  brands: Record<string, BrandDefinition>;
  /** The SHA-256 of each brand's normalized billing.json, for the brands that have one. */
  billingHashes: Record<string, string>;
  /** The four standard plans of each brand's billing.json, for the brands that have one. */
  billingPlans: Record<string, BrandBillingPlan[]>;
  /** The display section of each brand's billing.json, for the brands whose file has one. */
  planDisplays: Record<string, BrandPlanDisplay>;
  /** The accounts section of each brand's billing.json, for the brands whose file has one. */
  accountLimits: Record<string, BrandAccountLimits>;
  /** The starterKnowledge section of each brand's brand.json, for the brands whose file has one. */
  starterKnowledge: Record<string, BrandStarterKnowledge>;
  /** The surveyTemplates section of each brand's brand.json, for the brands whose file has one. */
  surveyTemplates: Record<string, BrandSurveyTemplates>;
  /** The files the admin serves, by their path under its public folder. */
  publicAssets: Record<string, Uint8Array>;
};

/** Where the admin serves a brand's files, under apps/admin/public. */
export function brandAssetPath(id: string, name: string): string {
  return `/brand/${id}/${name}`;
}

/** A PNG's width and height from its header, or null when the header is missing. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width && height ? { width, height } : null;
}

/** A file's four standard plans as an apply writes their rows, with their prices. */
function standardBillingPlans(profile: BillingProfile): BrandBillingPlan[] {
  return resolveBillingPlans(profile).flatMap((plan) => plan.code !== plan.tier ? [] : [{
    code: plan.tier,
    sold: plan.sold,
    custom: plan.custom,
    overage: plan.overage,
    voice_sec: plan.voice_sec,
    sms_seg: plan.sms_seg,
    calls_out: plan.calls_out,
    chat_units: plan.chat_units,
    kb_bytes: plan.kb_bytes,
    numbers: plan.numbers,
    receptionists: plan.receptionists,
    voice_rate: plan.voice_rate,
    sms_rate: plan.sms_rate,
    call_rate: plan.call_rate,
    ai_sms_seg: plan.ai_sms_seg,
    ai_sms_rate: plan.ai_sms_rate,
    sort: plan.sort,
    prices: plan.prices,
  }]);
}

function issues(prefix: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => `${prefix}${issue.path.length ? ` ${issue.path.join(".")}` : ""}: ${issue.message}`);
}

/**
 * Checks every brand and compiles them for generated.ts. Throws one error that
 * lists every problem, so a broken brand never reaches a build. `industries`
 * is every industry key there is (packages/starter-knowledge) and
 * `surveyTemplates` every survey template's key (packages/survey-templates),
 * which the build passes so a brand can't name one that doesn't exist;
 * without them, the keys are checked for their shape only.
 */
export function compileBrands(sources: BrandSources, options: { industries?: readonly string[]; surveyTemplates?: readonly string[] } = {}): CompiledBrands {
  const errors: string[] = [];
  const index = brandIndexSchema.safeParse(sources.index);
  if (!index.success) errors.push(...issues("brands/index.json", index.error));
  const brands: Record<string, BrandDefinition> = {};
  const billingHashes: Record<string, string> = {};
  const billingPlans: Record<string, BrandBillingPlan[]> = {};
  const planDisplays: Record<string, BrandPlanDisplay> = {};
  const accountLimits: Record<string, BrandAccountLimits> = {};
  const starterKnowledge: Record<string, BrandStarterKnowledge> = {};
  const surveyTemplates: Record<string, BrandSurveyTemplates> = {};
  const publicAssets: Record<string, Uint8Array> = {};
  for (const id of Object.keys(sources.brands).sort()) {
    const where = `brands/${id}/brand.json`;
    if (!BRAND_ID.test(id)) {
      errors.push(`brands/${id}: a folder name must be lowercase letters, digits and dashes`);
      continue;
    }
    // The plans the brand sells. Its hash reaches the apps, and so do its four
    // standard plans, which a deployment uses until an operator applies the file.
    if (sources.brands[id]!.billing !== undefined) {
      const billing = billingProfileSchema.safeParse(sources.brands[id]!.billing);
      if (billing.success) {
        billingHashes[id] = createHash("sha256").update(canonicalBillingProfileJson(billing.data)).digest("hex");
        billingPlans[id] = standardBillingPlans(billing.data);
        // The plan screens' words, which the hash leaves out: they reach the screens through this build alone.
        if (billing.data.display) planDisplays[id] = billing.data.display;
        // Rules for each account, which the hash leaves out too: the admin enforces them from this build.
        if (billing.data.accounts) accountLimits[id] = billing.data.accounts;
      } else errors.push(...issues(`brands/${id}/billing.json`, billing.error));
    }
    const parsed = brandFileSchema.safeParse(sources.brands[id]!.file);
    if (!parsed.success) {
      errors.push(...issues(where, parsed.error));
      continue;
    }
    const file = parsed.data;
    // An image the brand file names: it must exist and pass the checks an
    // uploaded logo gets. The admin serves it at a URL versioned by its content.
    const image = (field: string, name: string, png: boolean): { url: string; bytes: Uint8Array } | null => {
      const bytes = sources.brands[id]!.assets[name];
      if (!bytes) {
        errors.push(`${where} ${field}: brands/${id}/${name} does not exist`);
        return null;
      }
      const type = brandLogoContentType(bytes);
      if (png ? type !== "image/png" : !type) {
        errors.push(`${where} ${field}: brands/${id}/${name} must be ${png ? "a PNG" : "a PNG, JPEG, WebP or a plain SVG"} of 256 KB or less`);
        return null;
      }
      const path = brandAssetPath(id, name);
      publicAssets[path] = bytes;
      return { url: `${path}?v=${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}`, bytes };
    };
    const pngImage = (field: string, name: string | undefined): BrandImage | null => {
      const found = name ? image(field, name, true) : null;
      const size = found ? pngSize(found.bytes) : null;
      if (found && !size) errors.push(`${where} ${field}: brands/${id}/${name} has no readable size`);
      return found && size ? { url: found.url, ...size } : null;
    };
    const logoUrl = file.logo ? image("logo", file.logo, false)?.url ?? null : null;
    const emailLogo = pngImage("emailLogo", file.emailLogo);
    const ogImage = pngImage("ogImage", file.ogImage);
    const environments = Object.entries(file.environments ?? {}).map(([pattern, settings]) => ({
      pattern,
      appNameSuffix: settings.appNameSuffix ?? null,
      indexing: settings.indexing ?? true,
    }));
    for (const environment of environments) {
      if (environment.appNameSuffix !== null && normalizeAppName(`${file.appName}${environment.appNameSuffix}`) === null) {
        errors.push(`${where} environments.${environment.pattern}.appNameSuffix: the name with it must stay within ${MAX_APP_NAME_LENGTH} visible characters`);
      }
    }
    // The industries the brand offers: each key must be an industry there is,
    // and the two lists together must leave at least one to offer.
    if (file.starterKnowledge) {
      const offer: BrandStarterKnowledge = { include: file.starterKnowledge.include ?? null, exclude: file.starterKnowledge.exclude ?? [] };
      const known = options.industries;
      if (known) {
        for (const [list, keys] of [["include", offer.include ?? []], ["exclude", offer.exclude]] as const) {
          for (const key of keys) if (!known.includes(key)) errors.push(`${where} starterKnowledge.${list}: no industry has the key ${key}`);
        }
      }
      const offered = (offer.include ?? known ?? []).filter((key) => !offer.exclude.includes(key));
      if ((offer.include || known) && !offered.length) errors.push(`${where} starterKnowledge: include and exclude together leave no industry to offer`);
      starterKnowledge[id] = offer;
    }
    // The survey templates the brand offers, checked the same way.
    if (file.surveyTemplates) {
      const offer: BrandSurveyTemplates = { include: file.surveyTemplates.include ?? null, exclude: file.surveyTemplates.exclude ?? [] };
      const known = options.surveyTemplates;
      if (known) {
        for (const [list, keys] of [["include", offer.include ?? []], ["exclude", offer.exclude]] as const) {
          for (const key of keys) if (!known.includes(key)) errors.push(`${where} surveyTemplates.${list}: no survey template has the key ${key}`);
        }
      }
      const offered = (offer.include ?? known ?? []).filter((key) => !offer.exclude.includes(key));
      if ((offer.include || known) && !offered.length) errors.push(`${where} surveyTemplates: include and exclude together leave no template to offer`);
      surveyTemplates[id] = offer;
    }
    brands[id] = {
      id,
      appName: normalizeAppName(file.appName)!,
      logoUrl,
      emailLogo,
      ogImage,
      accentColor: file.accentColor ? normalizeAccentColor(file.accentColor) : null,
      links: {
        siteUrl: file.links?.site ? normalizeSiteUrl(file.links.site) : null,
        termsUrl: file.links?.terms ? normalizePageUrl(file.links.terms) : null,
        privacyUrl: file.links?.privacy ? normalizePageUrl(file.links.privacy) : null,
        docsUrl: file.links?.docs ? normalizeSiteUrl(file.links.docs) : null,
        contactEmail: file.contactEmail ? normalizeEmailAddress(file.contactEmail) : null,
        zapierUrl: file.links?.zapier ? normalizeZapierUrl(file.links.zapier) : null,
        makeUrl: file.links?.make ? normalizeMakeUrl(file.links.make) : null,
      },
      environments,
      receptionistsAreListings: file.receptionistsAreListings ?? false,
      signInPage: {
        panel: file.signInPage?.panel ?? "accent",
        headline: file.signInPage?.headline ?? null,
        tagline: file.signInPage?.tagline ?? null,
        description: file.signInPage?.description ?? null,
        points: file.signInPage?.points?.map((point) => ({ icon: point.icon ?? null, title: point.title ?? null, text: point.text })) ?? null,
      },
    };
  }
  if (index.success) {
    if (!sources.brands[index.data.default]) errors.push(`brands/index.json default: no folder brands/${index.data.default}`);
    for (const [domain, id] of Object.entries(index.data.domains)) {
      if (!sources.brands[id]) errors.push(`brands/index.json domains.${domain}: no folder brands/${id}`);
      // A claim on a subdomain of another claim would split one apex between brands.
      for (const other of Object.keys(index.data.domains)) {
        if (other !== domain && domain.endsWith(`.${other}`)) errors.push(`brands/index.json domains.${domain}: already covered by ${other}`);
      }
    }
  }
  if (errors.length) throw new Error(`Brand files have problems:\n- ${errors.join("\n- ")}`);
  const { default: defaultId, domains } = index.data!;
  return { index: { default: defaultId, domains: Object.fromEntries(Object.entries(domains).sort(([a], [b]) => a.localeCompare(b))) }, brands, billingHashes, billingPlans, planDisplays, accountLimits, starterKnowledge, surveyTemplates, publicAssets };
}

/** generated.ts for compiled brands. */
export function brandsModuleSource(compiled: Pick<CompiledBrands, "index" | "brands" | "billingHashes" | "billingPlans" | "planDisplays" | "accountLimits" | "starterKnowledge" | "surveyTemplates">): string {
  return [
    "// Generated by `pnpm brands:build` from the files under brands/. Do not edit.",
    "",
    'import type { BrandAccountLimits, BrandBillingPlan, BrandDefinition, BrandIndex, BrandPlanDisplay, BrandStarterKnowledge, BrandSurveyTemplates } from "./types";',
    "",
    `export const BRAND_INDEX: BrandIndex = ${JSON.stringify(compiled.index, null, 2)};`,
    "",
    `export const BRANDS: Record<string, BrandDefinition> = ${JSON.stringify(compiled.brands, null, 2)};`,
    "",
    "/** The SHA-256 of each brand's normalized billing.json, which a catalog apply compares with the file it is sent. */",
    `export const BILLING_PROFILE_HASHES: Record<string, string> = ${JSON.stringify(compiled.billingHashes, null, 2)};`,
    "",
    "/** The four standard plans of each brand's billing.json, which a deployment shows and enforces until its first catalog apply. */",
    `export const BRAND_BILLING_PLANS: Record<string, BrandBillingPlan[]> = ${JSON.stringify(compiled.billingPlans, null, 2)};`,
    "",
    "/** The display section of each brand's billing.json: the plan screens' words and layout, which the hash leaves out. */",
    `export const BRAND_PLAN_DISPLAYS: Record<string, BrandPlanDisplay> = ${JSON.stringify(compiled.planDisplays, null, 2)};`,
    "",
    "/** The accounts section of each brand's billing.json: rules for each account, such as how many businesses one may own, which the hash leaves out. */",
    `export const BRAND_ACCOUNT_LIMITS: Record<string, BrandAccountLimits> = ${JSON.stringify(compiled.accountLimits, null, 2)};`,
    "",
    "/** The starterKnowledge section of each brand's brand.json: the industries its deployments offer, for the brands that name them. */",
    `export const BRAND_STARTER_KNOWLEDGE: Record<string, BrandStarterKnowledge> = ${JSON.stringify(compiled.starterKnowledge, null, 2)};`,
    "",
    "/** The surveyTemplates section of each brand's brand.json: the survey templates its deployments offer, for the brands that name them. */",
    `export const BRAND_SURVEY_TEMPLATES: Record<string, BrandSurveyTemplates> = ${JSON.stringify(compiled.surveyTemplates, null, 2)};`,
    "",
  ].join("\n");
}

/** JSON Schemas for editors, from the same checks. */
export function brandJsonSchemas(): { brand: unknown; index: unknown; billing: unknown } {
  return {
    brand: z.toJSONSchema(brandFileSchema, { io: "input" }),
    index: z.toJSONSchema(brandIndexSchema, { io: "input" }),
    billing: z.toJSONSchema(billingProfileSchema, { io: "input" }),
  };
}
