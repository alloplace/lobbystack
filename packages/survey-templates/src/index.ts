import type { SurveyDefinition } from "@lobbystack/shared";

import { SURVEY_TEMPLATE_LOCALES, type SurveyTemplate, type SurveyTemplateLocale } from "./catalog";
import { SURVEY_TEMPLATES } from "./templates/index";

// The survey template library (docs/features/surveys.md): ready-made surveys
// that a business installs as a draft of its own and changes like any survey.
// The domain's installSurveyTemplateInTransaction copies one; by the time a
// conversation asks its questions, it is an ordinary survey.

export * from "./catalog";
export { SURVEY_TEMPLATES };

/** The template with this key, or undefined. */
export function findSurveyTemplate(key: string | null | undefined): SurveyTemplate | undefined {
  return key ? SURVEY_TEMPLATES.find((template) => template.key === key) : undefined;
}

/** Whether a value names a language templates are written in. */
export function isSurveyTemplateLocale(value: unknown): value is SurveyTemplateLocale {
  return typeof value === "string" && (SURVEY_TEMPLATE_LOCALES as readonly string[]).includes(value);
}

/** The languages a template's survey is written in, English first. */
export function surveyTemplateLocales(template: SurveyTemplate): SurveyTemplateLocale[] {
  return SURVEY_TEMPLATE_LOCALES.filter((locale) => template.definitions[locale] !== undefined);
}

/**
 * The language to install a template in for a business whose calls open in
 * callLocale: that language where the template is written in it, else
 * English, which the receptionist asks faithfully in any other language.
 */
export function surveyTemplateLocale(template: SurveyTemplate, callLocale: string | null | undefined): SurveyTemplateLocale {
  const language = (callLocale ?? "en").slice(0, 2).toLowerCase();
  return surveyTemplateLocales(template).find((locale) => locale === language) ?? "en";
}

/** A fresh copy of the template's survey in a language, English where it lacks that one. Changing it changes nothing here. */
export function surveyTemplateDefinition(template: SurveyTemplate, locale: SurveyTemplateLocale): SurveyDefinition {
  return structuredClone(template.definitions[locale] ?? template.definitions.en);
}

/** The template's name in a language, English for one it has no name in. */
export function surveyTemplateName(template: SurveyTemplate, locale: string | null | undefined): string {
  const language = (locale ?? "en").slice(0, 2).toLowerCase() as keyof SurveyTemplate["names"];
  return template.names[language] ?? template.names.en;
}

/** The line under the template's name, in a language, English for one it has no line in. */
export function surveyTemplateSummary(template: SurveyTemplate, locale: string | null | undefined): string {
  const language = (locale ?? "en").slice(0, 2).toLowerCase() as keyof SurveyTemplate["summaries"];
  return template.summaries[language] ?? template.summaries.en;
}
