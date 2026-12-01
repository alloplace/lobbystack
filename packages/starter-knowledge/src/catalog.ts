import { STARTER_INDUSTRIES } from "./generated/catalog";
import { STARTER_INDUSTRY_GROUPS, STARTER_TEMPLATE_LOCALES, type StarterIndustry, type StarterIndustryOffer, type StarterInterfaceLocale, type StarterTemplateLocale } from "./types";

// The industries without their templates: what the picker, the API and the
// dashboard need. The admin's browser code imports only this module, so the
// templates' text never reaches a page.

export { STARTER_INDUSTRIES };
export * from "./types";

/** The industry with this key, or undefined. */
export function findStarterIndustry(key: string | null | undefined): StarterIndustry | undefined {
  return key ? STARTER_INDUSTRIES.find((industry) => industry.key === key) : undefined;
}

/** The industry's name in an interface language, English for any other. */
export function starterIndustryName(industry: StarterIndustry, locale: string | null | undefined): string {
  const language = (locale ?? "en").slice(0, 2).toLowerCase() as StarterInterfaceLocale;
  return industry.names[language] ?? industry.names.en;
}

/** The line under the industry's name in the picker, in an interface language, English for any other. */
export function starterIndustrySummary(industry: StarterIndustry, locale: string | null | undefined): string {
  const language = (locale ?? "en").slice(0, 2).toLowerCase() as StarterInterfaceLocale;
  return industry.summaries[language] ?? industry.summaries.en;
}

/**
 * The template language for a business whose calls open in callLocale: its
 * own where the industry has a template in it, else English, which the
 * receptionist answers other languages from.
 */
export function starterTemplateLocale(industry: StarterIndustry, callLocale: string | null | undefined): StarterTemplateLocale {
  const language = (callLocale ?? "en").slice(0, 2).toLowerCase();
  const match = STARTER_TEMPLATE_LOCALES.find((locale) => locale === language);
  return match && industry.locales.includes(match) ? match : "en";
}

/**
 * The industries a deployment offers (docs/features/starter-knowledge.md), in
 * the order the picker shows them: the ones `include` names that exist, or
 * every industry when it names none, then without the ones `exclude` names.
 * The picker keeps its groups in their order, so the list does too; within a
 * group the industries come in the order `include` names them, or in the
 * catalog's. A key that names no industry is passed over.
 */
export function offeredStarterIndustries(offer?: StarterIndustryOffer | null): StarterIndustry[] {
  const named = offer?.include?.length ? [...new Set(offer.include)].flatMap((key) => findStarterIndustry(key) ?? []) : [...STARTER_INDUSTRIES];
  const excluded = new Set(offer?.exclude ?? []);
  const group = (industry: StarterIndustry) => STARTER_INDUSTRY_GROUPS.indexOf(industry.group);
  return named.filter((industry) => !excluded.has(industry.key)).sort((first, second) => group(first) - group(second));
}

/** The value of STARTER_KNOWLEDGE_INCLUDE that offers every industry, whatever the brand's file names. */
export const STARTER_INCLUDE_ALL = "all";
/** The value of STARTER_KNOWLEDGE_EXCLUDE that leaves none out, whatever the brand's file names. */
export const STARTER_EXCLUDE_NONE = "none";

/** What a deployment's settings come to. */
export type StarterIndustryOfferResult = {
  /** The industries on offer, in the order the picker shows them. Never empty. */
  industries: StarterIndustry[];
  /** Keys the settings name that no industry has, which are passed over. */
  unknown: string[];
  /** True when the settings together left no industry, so every industry is offered instead. */
  ignored: boolean;
};

const listedKeys = (value: string | null | undefined): string[] => (value ?? "").split(/[\s,]+/).map((key) => key.toLowerCase()).filter(Boolean);

/**
 * The industries a deployment offers, from its brand's lists and the admin's
 * two variables (docs/features/starter-knowledge.md). Each variable holds
 * industry keys with commas between them and, when it is set, takes the place
 * of the brand's list of the same name: STARTER_KNOWLEDGE_INCLUDE=all offers
 * every industry and STARTER_KNOWLEDGE_EXCLUDE=none leaves none out, whatever
 * the brand names. A key no industry has is passed over and reported, and
 * settings that would leave nothing are ignored, so the picker is never empty.
 */
export function resolveStarterIndustryOffer(settings: { include?: string | null | undefined; exclude?: string | null | undefined; brand?: StarterIndustryOffer | null | undefined }): StarterIndustryOfferResult {
  const includeVariable = listedKeys(settings.include);
  const excludeVariable = listedKeys(settings.exclude);
  const include = includeVariable.length ? (includeVariable.includes(STARTER_INCLUDE_ALL) ? null : includeVariable) : settings.brand?.include ?? null;
  const exclude = excludeVariable.length ? (excludeVariable.includes(STARTER_EXCLUDE_NONE) ? [] : excludeVariable) : settings.brand?.exclude ?? [];
  const unknown = [...new Set([...(include ?? []), ...exclude])].filter((key) => !findStarterIndustry(key));
  // An include that names only keys no industry has offers nothing, like one whose every industry is excluded.
  const offered = offeredStarterIndustries({ include, exclude });
  const ignored = !offered.length;
  return { industries: ignored ? offeredStarterIndustries() : offered, unknown, ignored };
}
