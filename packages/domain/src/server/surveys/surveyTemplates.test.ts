import { describe, expect, it } from "vitest";

import { SURVEY_NAME_MAX_LENGTH } from "@lobbystack/shared";
import { SURVEY_TEMPLATE_KEYS, SURVEY_TEMPLATES, surveyTemplateLocales } from "@lobbystack/survey-templates";

import { SURVEY_SCRIPT_MAX_TOKENS, surveyFitsCalls, surveyScriptTokens } from "./surveyCallLength";
import { isSurveyTemplatesEnabled, listOfferedSurveyTemplates, nextSurveyTemplateName, readSurveyTemplateInstallInput, surveyTemplateOffer } from "./surveyTemplates";

// The template library's rules that need no database (docs/features/surveys.md).
// What a template must be is packages/survey-templates' own test; the
// measure of what fits in a call's instructions is this package's, so the
// check that every template fits is here. Install itself is tested against
// PostgreSQL in surveyTemplates.integration.test.ts.

/** The error a reader throws for this body. */
function refusal(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}

const keysOf = (templates: Array<{ key: string }>) => templates.map((template) => template.key);

describe("every survey template", () => {
  it("fits in a call's instructions, in every language it is written in", () => {
    for (const template of SURVEY_TEMPLATES) {
      for (const locale of surveyTemplateLocales(template)) {
        const definition = template.definitions[locale]!;
        expect(surveyFitsCalls(definition), `${template.key} (${locale}): ${surveyScriptTokens(definition)} of ${SURVEY_SCRIPT_MAX_TOKENS} tokens`).toBe(true);
      }
    }
  });
});

describe("the library's switch and offer", () => {
  it("is off unless SURVEY_TEMPLATES_ENABLED is set to true", () => {
    expect(isSurveyTemplatesEnabled({})).toBe(false);
    expect(isSurveyTemplatesEnabled({ SURVEY_TEMPLATES_ENABLED: "false" })).toBe(false);
    expect(isSurveyTemplatesEnabled({ SURVEY_TEMPLATES_ENABLED: "true" })).toBe(true);
    expect(isSurveyTemplatesEnabled({ SURVEY_TEMPLATES_ENABLED: "1" })).toBe(true);
  });

  it("offers every template where nothing names any, in the library's order", () => {
    expect(keysOf(listOfferedSurveyTemplates({ source: {}, brand: null }))).toEqual([...SURVEY_TEMPLATE_KEYS]);
  });

  it("offers what a brand's lists leave, and lets the two variables take their place", () => {
    const brand = { include: ["after_the_sale", "showing_feedback", "quick_rating"], exclude: [] };
    expect(keysOf(listOfferedSurveyTemplates({ source: {}, brand }))).toEqual(["quick_rating", "showing_feedback", "after_the_sale"]);
    expect(keysOf(listOfferedSurveyTemplates({ source: { SURVEY_TEMPLATES_EXCLUDE: "showing_feedback" }, brand }))).toEqual(["quick_rating", "after_the_sale"]);
    expect(listOfferedSurveyTemplates({ source: { SURVEY_TEMPLATES_INCLUDE: "all" }, brand })).toHaveLength(SURVEY_TEMPLATE_KEYS.length);
  });

  it("names the keys no template has, and offers nothing where the settings leave nothing", () => {
    expect(surveyTemplateOffer({ SURVEY_TEMPLATES_INCLUDE: "quick_rating, quick_ratings" }, null)).toEqual({ keys: ["quick_rating"], unknown: ["quick_ratings"] });
    expect(listOfferedSurveyTemplates({ source: { SURVEY_TEMPLATES_INCLUDE: "quick_ratings" }, brand: null })).toEqual([]);
  });
});

describe("an installed template's name", () => {
  it("is the template's, numbered when the business already has a survey of that name", () => {
    expect(nextSurveyTemplateName("Quick rating", [])).toBe("Quick rating");
    expect(nextSurveyTemplateName("Quick rating", ["Visit feedback", "Quick rating 2"])).toBe("Quick rating");
    expect(nextSurveyTemplateName("Quick rating", [" quick RATING "])).toBe("Quick rating 2");
    expect(nextSurveyTemplateName("Quick rating", ["Quick rating", "Quick rating 2", "quick rating 3"])).toBe("Quick rating 4");
  });

  it("stays within a survey's name limit", () => {
    const long = "x".repeat(SURVEY_NAME_MAX_LENGTH);
    expect(nextSurveyTemplateName(long, [long])).toBe(`${"x".repeat(SURVEY_NAME_MAX_LENGTH - 2)} 2`);
  });
});

describe("the body that installs a template", () => {
  it("may be empty, or name the language to copy", () => {
    expect(readSurveyTemplateInstallInput(undefined)).toEqual({});
    expect(readSurveyTemplateInstallInput({})).toEqual({});
    expect(readSurveyTemplateInstallInput({ locale: null })).toEqual({});
    expect(readSurveyTemplateInstallInput({ locale: " FR " })).toEqual({ locale: "fr" });
  });

  it("refuses a body that isn't an object, and a language that isn't text", () => {
    expect(refusal(() => readSurveyTemplateInstallInput([]))).toMatchObject({ status: 400, code: "invalid_request" });
    expect(refusal(() => readSurveyTemplateInstallInput("fr"))).toMatchObject({ status: 400, code: "invalid_request" });
    expect(refusal(() => readSurveyTemplateInstallInput({ locale: 3 }))).toMatchObject({ status: 400, code: "invalid_locale" });
    expect(refusal(() => readSurveyTemplateInstallInput({ locale: "  " }))).toMatchObject({ status: 400, code: "invalid_locale" });
  });
});
