import { envFlag } from "../env";

import { BILLING_PROFILE_HASHES, BRAND_ACCOUNT_LIMITS, BRAND_BILLING_PLANS, BRAND_INDEX, BRAND_PLAN_DISPLAYS, BRAND_STARTER_KNOWLEDGE, BRAND_SURVEY_TEMPLATES, BRANDS } from "./generated";
import type { BrandAccountLimits, BrandBillingPlan, BrandDefinition, BrandImage, BrandIndex, BrandPlanDisplay, BrandStarterKnowledge, BrandSurveyTemplates } from "./types";

// Which brand a deployment shows. A deployment knows its own address
// (APP_BASE_URL), and the domain it sits under picks the brand from
// brands/index.json, so dev01.alloplace.com and demo.alloplace.com are both
// AlloPlace. BRAND_PRESET names a brand only where no brand claims the domain,
// such as localhost or a *.up.railway.app address. Where neither picks one,
// the only brand folder besides the default is used, so a copy of the code
// with one brand of its own shows it on every address. Anything else gets the
// default brand, LobbyStack.

/** How the brand was chosen: the domain, BRAND_PRESET, being the only brand besides the default, or none of these. */
export type BrandSource = "apex" | "preset" | "only" | "default";

export type ResolvedBrand = Omit<BrandDefinition, "environments"> & {
  source: BrandSource;
  /** The host of APP_BASE_URL, or null when it isn't a URL. */
  host: string | null;
  /** The scheme, host and port of APP_BASE_URL, for absolute links such as an email's logo. */
  origin: string | null;
  /** The claimed domain the host sits under, when a brand claims it. */
  domain: string | null;
  /** False on a host whose environment settings keep search engines away. */
  indexing: boolean;
  /** A BRAND_PRESET set on a claimed domain, which the domain overrides. */
  ignoredPreset: string | null;
  /** A BRAND_PRESET that names no brand. */
  unknownPreset: string | null;
};

export type BrandData = { index: BrandIndex; brands: Record<string, BrandDefinition> };

const GENERATED: BrandData = { index: BRAND_INDEX, brands: BRANDS };

function parseBaseUrl(appBaseUrl: string | null | undefined): URL | null {
  if (!appBaseUrl?.trim()) return null;
  try {
    return new URL(appBaseUrl.trim());
  } catch {
    return null;
  }
}

/** The lowercase host of a URL, without a trailing dot, or null when the value isn't a URL. */
export function brandHost(appBaseUrl: string | null | undefined): string | null {
  return parseBaseUrl(appBaseUrl)?.hostname.toLowerCase().replace(/\.$/, "") || null;
}

function brandOrigin(appBaseUrl: string | null | undefined): string | null {
  const url = parseBaseUrl(appBaseUrl);
  return url && (url.protocol === "https:" || url.protocol === "http:") ? url.origin : null;
}

/**
 * The claimed domain a host sits under, matched whole label by label, so
 * dev01.alloplace.com matches alloplace.com and notalloplace.com does not.
 */
export function claimedDomain(host: string, domains: Record<string, string>): string | null {
  const labels = host.split(".");
  for (let start = 0; start < labels.length - 1; start += 1) {
    const candidate = labels.slice(start).join(".");
    if (Object.hasOwn(domains, candidate)) return candidate;
  }
  return null;
}

function matchesLabel(pattern: string, label: string): boolean {
  return pattern.endsWith("*") ? label.startsWith(pattern.slice(0, -1)) : label === pattern;
}

/**
 * The one brand folder besides the default, or null when there's none, or
 * more than one and nothing says which a deployment means.
 */
export function onlyBrand(data: BrandData = GENERATED): string | null {
  const others = Object.keys(data.brands).filter((id) => id !== data.index.default);
  return others.length === 1 ? others[0]! : null;
}

/** The brand for a deployment's address and BRAND_PRESET. */
export function resolveBrand(input: { appBaseUrl?: string | null | undefined; preset?: string | null | undefined }, data: BrandData = GENERATED): ResolvedBrand {
  const host = brandHost(input.appBaseUrl);
  const domain = host ? claimedDomain(host, data.index.domains) : null;
  const preset = input.preset?.trim() || null;
  const only = onlyBrand(data);
  let id = data.index.default;
  let source: BrandSource = "default";
  if (domain) {
    id = data.index.domains[domain]!;
    source = "apex";
  } else if (preset && Object.hasOwn(data.brands, preset)) {
    id = preset;
    source = "preset";
  } else if (only) {
    id = only;
    source = "only";
  }
  const { environments, ...brand } = data.brands[id]!;
  // Only a subdomain of the claimed domain has a first label to match: dev01 in dev01.alloplace.com.
  const label = domain && host !== domain ? host!.split(".")[0]! : null;
  const environment = label === null ? undefined : environments.find((candidate) => matchesLabel(candidate.pattern, label));
  return {
    ...brand,
    appName: environment?.appNameSuffix ? `${brand.appName}${environment.appNameSuffix}` : brand.appName,
    source,
    host,
    origin: brandOrigin(input.appBaseUrl),
    domain,
    indexing: environment?.indexing ?? true,
    ignoredPreset: domain && preset ? preset : null,
    unknownPreset: !domain && preset && source !== "preset" ? preset : null,
  };
}

/**
 * One of the brand's images with an absolute URL under the deployment's
 * address, as emails and link previews need, or null when either is missing.
 */
export function brandImage(brand: Pick<ResolvedBrand, "origin">, image: BrandImage | null): BrandImage | null {
  return image && brand.origin ? { ...image, url: new URL(image.url, brand.origin).toString() } : null;
}

/**
 * The SHA-256 of the brand's normalized billing.json as this build carries it,
 * or null when the brand has none. A catalog apply refuses a file whose hash
 * differs, so the tables only ever hold a file the running code was built with.
 */
export function billingProfileHash(brandId: string, hashes: Record<string, string> = BILLING_PROFILE_HASHES): string | null {
  return Object.hasOwn(hashes, brandId) ? hashes[brandId]! : null;
}

/**
 * The four standard plans of the brand's billing.json as this build carries
 * it, or null when the brand has none, as LobbyStack. A deployment shows and
 * enforces them until its first catalog apply, after which the tables decide.
 */
export function brandBillingPlans(brandId: string, plans: Record<string, BrandBillingPlan[]> = BRAND_BILLING_PLANS): BrandBillingPlan[] | null {
  return Object.hasOwn(plans, brandId) ? plans[brandId]! : null;
}

/** The plan screens' words and layout from a brand's billing.json, as this build carries them; null for a brand whose file has no display section, or no file. */
export function brandPlanDisplay(brandId: string, displays: Record<string, BrandPlanDisplay> = BRAND_PLAN_DISPLAYS): BrandPlanDisplay | null {
  return Object.hasOwn(displays, brandId) ? displays[brandId]! : null;
}

/**
 * The accounts section of the brand's billing.json as this build carries it:
 * how many businesses one account may own (maxBusinesses), and on each plan
 * (maxBusinessesByPlan). Empty for a brand whose file leaves it out, or that
 * has no file, so every account may own 10 (planBusinessCap).
 */
export function brandAccountLimits(brandId: string, limits: Record<string, BrandAccountLimits> = BRAND_ACCOUNT_LIMITS): BrandAccountLimits {
  return Object.hasOwn(limits, brandId) ? limits[brandId]! : {};
}

/**
 * The starterKnowledge section of the brand's brand.json as this build carries
 * it: the industries its deployments offer where industry starter knowledge
 * is on (docs/features/starter-knowledge.md). Null for a brand whose file
 * names none, which offers them all.
 */
export function brandStarterKnowledge(brandId: string, lists: Record<string, BrandStarterKnowledge> = BRAND_STARTER_KNOWLEDGE): BrandStarterKnowledge | null {
  return Object.hasOwn(lists, brandId) ? lists[brandId]! : null;
}

/**
 * The surveyTemplates section of the brand's brand.json as this build carries
 * it: the templates the Surveys page's library offers on its deployments
 * (docs/features/surveys.md). Null for a brand whose file names none, which
 * offers them all.
 */
export function brandSurveyTemplates(brandId: string, lists: Record<string, BrandSurveyTemplates> = BRAND_SURVEY_TEMPLATES): BrandSurveyTemplates | null {
  return Object.hasOwn(lists, brandId) ? lists[brandId]! : null;
}

/**
 * Whether this deployment's receptionists are listings, one property each, as
 * its brand file says (receptionistsAreListings). The admin and the worker
 * resolve the same brand, so chats, calls, pages and the dashboard agree.
 */
export function receptionistsAreListings(brand: Pick<BrandDefinition, "receptionistsAreListings"> = currentBrand()): boolean {
  return brand.receptionistsAreListings;
}

/** Whether a brand file decides the name and logo, rather than onboarding's saved choice. */
export function brandFileMatched(brand: Pick<ResolvedBrand, "source">): boolean {
  return brand.source !== "default";
}

/**
 * The address and preset this process resolves its brand from. The admin's
 * build writes its own into every bundle as NEXT_PUBLIC_BRAND_BASE_URL and
 * NEXT_PUBLIC_BRAND_PRESET, so the browser, the prerendered pages and the
 * server all show the same brand. Everywhere else, such as the worker, reads
 * APP_BASE_URL and BRAND_PRESET at start.
 */
export function brandInput(): { appBaseUrl: string | undefined; preset: string | undefined } {
  // Named in full so Next.js can write the build's values in place.
  const builtBaseUrl = process.env.NEXT_PUBLIC_BRAND_BASE_URL;
  const builtPreset = process.env.NEXT_PUBLIC_BRAND_PRESET;
  if (builtBaseUrl !== undefined || builtPreset !== undefined) return { appBaseUrl: builtBaseUrl, preset: builtPreset };
  return { appBaseUrl: process.env.APP_BASE_URL, preset: process.env.BRAND_PRESET };
}

let current: ResolvedBrand | undefined;

/** This deployment's brand, resolved once per process. */
export function currentBrand(): ResolvedBrand {
  current ??= Object.freeze(resolveBrand(brandInput()));
  return current;
}

/**
 * What a deployment should hear about its brand at start: a preset the
 * domain overrides, a preset that names no brand, an address no brand
 * claims, or no address to read a brand from. `error` is set when
 * BRAND_REQUIRED=true and no brand file matched, and the process should
 * refuse to start.
 */
export function brandStartupReport(brand: ResolvedBrand, environment: Record<string, string | undefined> = process.env): { info: string; warnings: string[]; error: string | null } {
  const warnings: string[] = [];
  if (brand.ignoredPreset) warnings.push(`[brand] brand.preset_ignored: BRAND_PRESET=${brand.ignoredPreset} has no effect, because ${brand.domain} belongs to the ${brand.id} brand.`);
  if (brand.unknownPreset) warnings.push(`[brand] brand.preset_unknown: BRAND_PRESET=${brand.unknownPreset} names no folder under brands/, so the ${brand.id} brand stands in.`);
  if (brand.source === "default" && environment.NODE_ENV === "production") {
    warnings.push(brand.host
      ? `[brand] brand.unmatched: no brand in brands/index.json claims ${brand.host}, so the default ${brand.id} brand stands in.`
      : `[brand] brand.base_url_missing: APP_BASE_URL is missing or isn't a URL, so the default ${brand.id} brand stands in. Set it to the dashboard's address, such as https://app.example.com.`);
  }
  const required = envFlag(environment, "BRAND_REQUIRED") && !brandFileMatched(brand);
  const how = brand.source === "only" ? "only brand" : `${brand.source}${brand.domain ? ` ${brand.domain}` : ""}`;
  return {
    info: `[brand] ${brand.id} (${how}), shown as ${brand.appName}`,
    warnings,
    error: required ? `[brand] BRAND_REQUIRED=true, but no brand file matches ${brand.host ?? "APP_BASE_URL"} or BRAND_PRESET.` : null,
  };
}
