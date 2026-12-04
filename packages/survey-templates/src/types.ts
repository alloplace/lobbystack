import type { InterfaceLocale, SurveyDefinition } from "@lobbystack/shared";

// The shapes of the survey template library (docs/features/surveys.md). A
// template is a whole survey, written out once for each language it comes in.
// Installing one copies that survey into a new draft of the business, which
// keeps no link to the template: a later change here never reaches the copy.

/** The languages a template's survey is written in. A business whose calls open in another one installs English. */
export const SURVEY_TEMPLATE_LOCALES = ["en", "fr"] as const;
export type SurveyTemplateLocale = (typeof SURVEY_TEMPLATE_LOCALES)[number];

/**
 * How the library groups templates, in this order after the business's own
 * group. general is for any business. The next five are industry starter
 * knowledge's groups, by the same keys, so the library knows which templates
 * fit a business whose industry is plumbing.
 */
export const SURVEY_TEMPLATE_GROUPS = ["general", "property", "real_estate", "home_services", "auto", "personal_services", "hospitality"] as const;
export type SurveyTemplateGroup = (typeof SURVEY_TEMPLATE_GROUPS)[number];

export type SurveyTemplate = {
  /** Its key, such as customer_satisfaction, which the audit row of every survey installed from it keeps. */
  key: string;
  /** A whole number, raised with every change to what it installs: its names or its surveys (versions.lock.json). */
  version: number;
  group: SurveyTemplateGroup;
  /** Its name in each interface language. The name in the language installed becomes the new survey's name. */
  names: Record<InterfaceLocale, string>;
  /** One line under its name in the library, in each interface language: what it finds out. */
  summaries: Record<InterfaceLocale, string>;
  /** The whole survey, once for each language it is written in, English always. */
  definitions: { en: SurveyDefinition } & Partial<Record<SurveyTemplateLocale, SurveyDefinition>>;
};

/**
 * Which templates a deployment offers. `include` names the only ones to
 * offer; without it, every template is offered. `exclude` then leaves some
 * out.
 */
export type SurveyTemplateOffer = {
  include?: readonly string[] | null | undefined;
  exclude?: readonly string[] | null | undefined;
};
