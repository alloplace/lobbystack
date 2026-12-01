// The shapes of industry starter knowledge (docs/features/starter-knowledge.md).
// The templates are YAML and Markdown under templates/; `pnpm starter:build`
// checks them and writes them into src/generated as these types, so the
// worker's image carries them without reading files at run time.

/** The interface languages the picker names industries in. */
export const STARTER_INTERFACE_LOCALES = ["en", "fr", "es", "sr"] as const;
export type StarterInterfaceLocale = (typeof STARTER_INTERFACE_LOCALES)[number];

/** The languages templates are written in. A business whose calls open in another language gets English. */
export const STARTER_TEMPLATE_LOCALES = ["en", "fr"] as const;
export type StarterTemplateLocale = (typeof STARTER_TEMPLATE_LOCALES)[number];

/** How the picker groups industries, in this order. */
export const STARTER_INDUSTRY_GROUPS = ["property", "real_estate", "home_services", "auto", "personal_services", "other"] as const;
export type StarterIndustryGroup = (typeof STARTER_INDUSTRY_GROUPS)[number];

/**
 * The Lucide icons an industry may name, the ones the picker draws. A new one
 * is added here and in the admin's starter-industry-grid.tsx together.
 */
export const STARTER_INDUSTRY_ICONS = ["building-2", "building", "briefcase-business", "map-pin-house", "droplets", "fan", "zap", "house", "sparkles", "trees", "bug", "key-round", "car", "scissors", "store"] as const;
export type StarterIndustryIcon = (typeof STARTER_INDUSTRY_ICONS)[number];

/** What the picker and the API know about an industry, without its template. */
export type StarterIndustry = {
  /** The key stored in businesses.industry, such as plumbing. */
  key: string;
  /** The template version: a whole number, raised with every change to what it loads. */
  version: number;
  /** Where it sits in the picker: 1 first. */
  order: number;
  group: StarterIndustryGroup;
  /** A Lucide icon name from STARTER_INDUSTRY_ICONS, such as droplets. */
  icon: StarterIndustryIcon;
  /** Its name in each interface language. */
  names: Record<StarterInterfaceLocale, string>;
  /** One line under its name in the picker, in each interface language: what its starter knowledge covers. */
  summaries: Record<StarterInterfaceLocale, string>;
  /** How a sentence names a business of this kind, such as "a plumbing business", in each template language. */
  phrases: Record<StarterTemplateLocale, string>;
  /** Words the picker's search also matches, in any language. */
  keywords: string[];
  /** The template languages it has. */
  locales: StarterTemplateLocale[];
};

/**
 * Which industries a deployment offers. `include` names the ones to show, in
 * the order to show them within each of the picker's groups; without it,
 * every industry is shown in the catalog's order. `exclude` then leaves some
 * out.
 */
export type StarterIndustryOffer = {
  include?: readonly string[] | null | undefined;
  exclude?: readonly string[] | null | undefined;
};

/** A guide, loaded as an uploaded Markdown document. */
export type StarterFile = {
  /** Its key in the template, such as file:guides/03-urgent-problems.md. */
  key: string;
  /** Its path under the language's folder, which is also its file name once uploaded. */
  path: string;
  title: string;
  /** The Markdown, the same for every business: guides hold no placeholders. */
  content: string;
};

/** An FAQ or a text entry, loaded as a knowledge snippet. */
export type StarterEntry = {
  /** faq:<key> or text:<key>. */
  key: string;
  kind: "faq" | "text";
  /** The question, or the entry's title. May hold placeholders when managed. */
  title: string;
  /** The answer or text. May hold placeholders when managed. */
  content: string;
  priority: number;
  /** A managed answer is written from the business's facts and rewritten when they change, while the owner hasn't touched it. */
  managed: boolean;
};

/** A rule every call's instructions hold. */
export type StarterRule = {
  /** rule:<key>. */
  key: string;
  title: string;
  content: string;
};

/** A suggested service, added switched off for the owner to check. */
export type StarterService = {
  /** service:<key>. */
  key: string;
  /** The service's slug once added. */
  slug: string;
  name: string;
  description: string;
  durationMinutes: number;
};

/** One language of an industry's template, or of what every industry shares. */
export type StarterTemplate = {
  files: StarterFile[];
  entries: StarterEntry[];
  rules: StarterRule[];
  services: StarterService[];
};

/** An industry's templates in every language it has. */
export type StarterTemplateSet = {
  industry: string;
  version: number;
  locales: Partial<Record<StarterTemplateLocale, StarterTemplate>>;
};

/** What every industry shares: the managed answers and the safety rule. */
export type StarterCommonSet = {
  locales: Record<StarterTemplateLocale, StarterTemplate>;
};
