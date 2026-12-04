import { brandSurveyTemplates, currentBrand, envFlag, type BrandSurveyTemplates } from "@lobbystack/shared";
import { resolveSurveyTemplateOffer } from "@lobbystack/survey-templates/catalog";

type Environment = Readonly<Record<string, string | undefined>>;

export type SurveyTemplateOfferProblem = {
  /** nothing_left: the settings offer no template, so the Surveys page shows no library. unknown_key: a key names no template, so it is passed over. */
  reason: "nothing_left" | "unknown_key";
  /** The keys the settings name that no template has. */
  unknown: string[];
  detail: string;
};

/**
 * What a server should say, as it starts, about the survey templates its
 * library offers (docs/features/surveys.md): a key that
 * SURVEY_TEMPLATES_INCLUDE, SURVEY_TEMPLATES_EXCLUDE or the brand's file
 * names and no template has is passed over, and settings that leave no
 * template hide the library. Either way the Surveys page shows something
 * other than what was typed, and no page says why. Null when the settings
 * read as written, where the library is off, and in a build, which loads the
 * same startup file but serves no one.
 */
export function surveyTemplateOfferProblem(env: Environment = process.env, brand: BrandSurveyTemplates | null = brandSurveyTemplates(currentBrand().id)): SurveyTemplateOfferProblem | null {
  if (!envFlag(env, "SURVEY_TEMPLATES_ENABLED") || env.NEXT_PHASE === "phase-production-build") return null;
  const { keys, unknown } = resolveSurveyTemplateOffer({ include: env.SURVEY_TEMPLATES_INCLUDE, exclude: env.SURVEY_TEMPLATES_EXCLUDE, brand });
  const named = unknown.length === 1 ? `the key ${unknown[0]}` : `the keys ${unknown.join(", ")}`;
  if (!keys.length) {
    return {
      reason: "nothing_left",
      unknown,
      detail: `SURVEY_TEMPLATES_INCLUDE, SURVEY_TEMPLATES_EXCLUDE and the brand's surveyTemplates lists leave no template to offer${unknown.length ? `, and no template has ${named}` : ""}, so the Surveys page shows no template library. packages/survey-templates/README.md lists the keys.`,
    };
  }
  if (!unknown.length) return null;
  return {
    reason: "unknown_key",
    unknown,
    detail: `No survey template has ${named}, which SURVEY_TEMPLATES_INCLUDE, SURVEY_TEMPLATES_EXCLUDE or the brand's surveyTemplates lists name, so ${unknown.length === 1 ? "it is" : "they are"} passed over. packages/survey-templates/README.md lists the keys.`,
  };
}
