import { findStarterIndustry } from "./catalog";
import { STARTER_COMMON, STARTER_TEMPLATES } from "./generated/index";
import type { StarterIndustry, StarterTemplate, StarterTemplateLocale } from "./types";

// Industry starter knowledge (docs/features/starter-knowledge.md): the
// industries, their templates and the renderer for the managed answers. The
// worker loads a template through the same functions an upload and an FAQ use,
// so from extraction on a starter guide is like any document the owner uploaded.

export * from "./catalog";
export * from "./render";
export { STARTER_COMMON, STARTER_TEMPLATES };

/** One language of an industry's template with what every industry shares: the version applied and every item, shared rules first. */
export type ResolvedStarterTemplate = { industry: StarterIndustry; version: number; locale: StarterTemplateLocale; template: StarterTemplate };

/**
 * The template the loader applies for an industry in a language: the shared
 * safety rule ahead of the industry's own rules, and the managed answers ahead
 * of its FAQs. Undefined for an industry that doesn't exist; a language it
 * lacks falls back to English.
 */
export function resolveStarterTemplate(key: string, locale: StarterTemplateLocale): ResolvedStarterTemplate | undefined {
  const industry = findStarterIndustry(key);
  const set = STARTER_TEMPLATES[key];
  if (!industry || !set) return undefined;
  const language = set.locales[locale] ? locale : "en";
  const own = set.locales[language];
  if (!own) return undefined;
  const common = STARTER_COMMON.locales[language];
  return {
    industry,
    version: set.version,
    locale: language,
    template: {
      files: own.files,
      entries: [...common.entries, ...own.entries],
      rules: [...common.rules, ...own.rules],
      services: own.services,
    },
  };
}
