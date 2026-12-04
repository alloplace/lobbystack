import { describe, expect, it } from "vitest";

import { interfaceLocales, readSurveyDefinition, validateSurveyDefinition, type SurveyDefinition } from "@lobbystack/shared";

import {
  findSurveyTemplate,
  isSurveyTemplateLocale,
  SURVEY_TEMPLATE_GROUPS,
  SURVEY_TEMPLATE_KEYS,
  SURVEY_TEMPLATE_LOCALES,
  SURVEY_TEMPLATES,
  surveyTemplateDefinition,
  surveyTemplateLocale,
  surveyTemplateLocales,
  surveyTemplateName,
  surveyTemplateSummary,
} from "./index";

// What every template must be before a business can install it, in every
// language it is written in (packages/survey-templates/README.md). That a
// template fits in a call's instructions is the domain's test, which owns
// that measure (surveyTemplates.test.ts).

const everySurvey = SURVEY_TEMPLATES.flatMap((template) => surveyTemplateLocales(template).map((locale) => ({ key: template.key, locale, definition: template.definitions[locale]! })));
const named = (entry: { key: string; locale: string }) => `${entry.key} (${entry.locale})`;

/** What may not differ between a template's languages: everything but the words. */
function shape(definition: SurveyDefinition) {
  return {
    format: definition.format,
    maxMinutes: definition.maxMinutes,
    closings: definition.closings.map((closing) => closing.when),
    questions: definition.questions.map(({ label: _label, ask: _ask, lowLabel, highLabel, choices, ...rest }) => ({
      ...rest,
      lowLabel: lowLabel !== undefined,
      highLabel: highLabel !== undefined,
      choices: choices?.map((choice) => choice.key),
    })),
  };
}

/** The fields that hold a key, a kind of answer or an operator rather than words anyone reads or hears. */
const codeFields = new Set(["key", "type", "operator", "question", "value", "role"]);

/** Every piece of text a template holds, in every language. */
function words(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(words);
  if (value && typeof value === "object") return Object.entries(value).flatMap(([field, inner]) => (codeFields.has(field) ? [] : words(inner)));
  return [];
}

describe("the survey templates", () => {
  it("are listed once each, in the catalog's order", () => {
    expect(SURVEY_TEMPLATES.map((template) => template.key)).toEqual([...SURVEY_TEMPLATE_KEYS]);
    expect(new Set(SURVEY_TEMPLATE_KEYS).size).toBe(SURVEY_TEMPLATE_KEYS.length);
    for (const template of SURVEY_TEMPLATES) {
      expect(template.key, template.key).toMatch(/^[a-z][a-z0-9_]{1,62}$/);
      expect(Number.isInteger(template.version) && template.version >= 1, template.key).toBe(true);
      expect(SURVEY_TEMPLATE_GROUPS, template.key).toContain(template.group);
    }
  });

  it("are written in every template language, English and French", () => {
    for (const template of SURVEY_TEMPLATES) expect(surveyTemplateLocales(template), template.key).toEqual([...SURVEY_TEMPLATE_LOCALES]);
  });

  it("can each be published as it is, in every language", () => {
    for (const entry of everySurvey) expect(validateSurveyDefinition(entry.definition), named(entry)).toEqual([]);
  });

  it("are already in the shape every saved draft has", () => {
    for (const entry of everySurvey) expect(readSurveyDefinition(entry.definition), named(entry)).toEqual(entry.definition);
  });

  it("are short enough to be spoken: 2 to 6 questions and 1 to 3 minutes", () => {
    for (const entry of everySurvey) {
      expect(entry.definition.questions.length, named(entry)).toBeGreaterThanOrEqual(2);
      expect(entry.definition.questions.length, named(entry)).toBeLessThanOrEqual(6);
      expect(entry.definition.maxMinutes, named(entry)).toBeGreaterThanOrEqual(1);
      expect(entry.definition.maxMinutes, named(entry)).toBeLessThanOrEqual(3);
    }
  });

  it("ask only their first question again when its answer is unclear", () => {
    for (const entry of everySurvey) expect(entry.definition.questions.map((question) => question.required), named(entry)).toEqual(entry.definition.questions.map((_, index) => index === 0));
  });

  it("say the same in each language: the same keys, kinds of answer, conditions and choices", () => {
    for (const template of SURVEY_TEMPLATES) {
      for (const locale of surveyTemplateLocales(template)) expect(shape(template.definitions[locale]!), `${template.key} (${locale})`).toEqual(shape(template.definitions.en));
    }
  });

  it("have a name and a line about them in every interface language", () => {
    for (const template of SURVEY_TEMPLATES) {
      for (const locale of interfaceLocales) {
        const name = template.names[locale];
        const summary = template.summaries[locale];
        expect(name.trim(), `${template.key} name (${locale})`).toBe(name);
        // Short enough for a number after it when a business installs it again.
        expect(name.length, `${template.key} name (${locale})`).toBeGreaterThan(2);
        expect(name.length, `${template.key} name (${locale})`).toBeLessThanOrEqual(60);
        expect(summary.length, `${template.key} summary (${locale})`).toBeGreaterThanOrEqual(20);
        expect(summary.length, `${template.key} summary (${locale})`).toBeLessThanOrEqual(160);
      }
    }
  });

  it("name no business, brand or trademarked method, and leave nothing to fill in", () => {
    const refused = [/\bnps\b/i, /net promoter/i, /\[|\]|\{|\}|<|>/, /\bxxx\b/i, /lorem/i, /lobbystack|alloplace|realinfobot/i, /\s{2}/];
    for (const template of SURVEY_TEMPLATES) {
      for (const text of words({ names: template.names, summaries: template.summaries, definitions: template.definitions })) {
        for (const pattern of refused) expect(text, `${template.key}: ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});

describe("the library's helpers", () => {
  const template = findSurveyTemplate("customer_satisfaction")!;

  it("find a template by its key", () => {
    expect(template.names.en).toBe("Customer satisfaction");
    expect(findSurveyTemplate("no_such_template")).toBeUndefined();
    expect(findSurveyTemplate(null)).toBeUndefined();
  });

  it("install a template in the language a business's calls open in, else English", () => {
    expect(surveyTemplateLocale(template, "fr")).toBe("fr");
    expect(surveyTemplateLocale(template, "fr-CA")).toBe("fr");
    expect(surveyTemplateLocale(template, "es")).toBe("en");
    expect(surveyTemplateLocale(template, null)).toBe("en");
    expect(isSurveyTemplateLocale("fr")).toBe(true);
    expect(isSurveyTemplateLocale("es")).toBe(false);
    expect(isSurveyTemplateLocale(3)).toBe(false);
  });

  it("give a copy of a survey that can be changed without changing the template", () => {
    const copy = surveyTemplateDefinition(template, "fr");
    expect(copy).toEqual(template.definitions.fr);
    copy.questions[0]!.ask = "Changed";
    copy.closings.length = 0;
    expect(template.definitions.fr!.questions[0]!.ask).not.toBe("Changed");
    expect(template.definitions.fr!.closings).not.toHaveLength(0);
  });

  it("name a template in an interface language, English in any other", () => {
    expect(surveyTemplateName(template, "es")).toBe("Satisfacción del cliente");
    expect(surveyTemplateName(template, "de")).toBe("Customer satisfaction");
    expect(surveyTemplateSummary(template, "sr")).toBe(template.summaries.sr);
    expect(surveyTemplateSummary(template, undefined)).toBe(template.summaries.en);
  });
});
