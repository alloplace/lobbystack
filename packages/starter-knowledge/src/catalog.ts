import { STARTER_INDUSTRIES } from "./generated/catalog";
import { STARTER_TEMPLATE_LOCALES, type StarterIndustry, type StarterInterfaceLocale, type StarterTemplateLocale } from "./types";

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
 * The industries a brand offers, in its order: all of them when the brand
 * names none, else the ones it names that exist, in the order it names them.
 */
export function offeredStarterIndustries(keys?: readonly string[] | null): StarterIndustry[] {
  if (!keys?.length) return [...STARTER_INDUSTRIES];
  return keys.flatMap((key) => findStarterIndustry(key) ?? []);
}
