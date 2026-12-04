import type { SurveyTemplateOffer } from "./types";

// What the library needs without the templates' surveys: their keys, and which
// of them a deployment offers. The brand build and the admin's startup check
// import only this module, so neither carries the surveys' text.

export * from "./types";

/** Every template's key, in the library's order. A test holds it to SURVEY_TEMPLATES. */
export const SURVEY_TEMPLATE_KEYS = [
  "customer_satisfaction",
  "recommend_score",
  "how_easy",
  "how_did_you_hear",
  "problem_follow_up",
  "why_customers_leave",
  "event_feedback",
  "quick_rating",
  "resident_satisfaction",
  "after_a_repair",
  "move_in_check_in",
  "move_out_survey",
  "building_priorities",
  "showing_feedback",
  "open_house_visitors",
  "after_the_sale",
  "after_the_job",
  "estimate_follow_up",
  "after_a_vehicle_service",
  "after_an_appointment",
  "dining_feedback",
] as const;

/** The value of SURVEY_TEMPLATES_INCLUDE that offers every template, whatever the brand's file names. */
export const SURVEY_TEMPLATES_INCLUDE_ALL = "all";
/** The value of SURVEY_TEMPLATES_EXCLUDE that leaves none out, whatever the brand's file names. */
export const SURVEY_TEMPLATES_EXCLUDE_NONE = "none";

/** What a deployment's settings come to. */
export type SurveyTemplateOfferResult = {
  /** The keys of the templates on offer, in the library's order. Empty when the settings leave none, and then the library isn't shown. */
  keys: string[];
  /** Keys the settings name that no template has, which are passed over. */
  unknown: string[];
};

const listedKeys = (value: string | null | undefined): string[] => (value ?? "").split(/[\s,]+/).map((key) => key.toLowerCase()).filter(Boolean);

/** Whether a template has this key. */
export function isSurveyTemplateKey(key: string): boolean {
  return (SURVEY_TEMPLATE_KEYS as readonly string[]).includes(key);
}

/**
 * The templates a deployment offers, from its brand's lists and the admin's
 * two variables (docs/features/surveys.md). Each variable holds template keys
 * with commas between them and, when it is set, takes the place of the
 * brand's list of the same name: SURVEY_TEMPLATES_INCLUDE=all offers every
 * template and SURVEY_TEMPLATES_EXCLUDE=none leaves none out, whatever the
 * brand names. A key no template has is passed over and reported. Settings
 * that leave no template offer none, so a deployment can show no library.
 */
export function resolveSurveyTemplateOffer(settings: { include?: string | null | undefined; exclude?: string | null | undefined; brand?: SurveyTemplateOffer | null | undefined }): SurveyTemplateOfferResult {
  const includeVariable = listedKeys(settings.include);
  const excludeVariable = listedKeys(settings.exclude);
  const include = includeVariable.length ? (includeVariable.includes(SURVEY_TEMPLATES_INCLUDE_ALL) ? null : includeVariable) : settings.brand?.include ?? null;
  const exclude = excludeVariable.length ? (excludeVariable.includes(SURVEY_TEMPLATES_EXCLUDE_NONE) ? [] : excludeVariable) : settings.brand?.exclude ?? [];
  const unknown = [...new Set([...(include ?? []), ...exclude])].filter((key) => !isSurveyTemplateKey(key));
  const named = include ? new Set(include) : null;
  const left = new Set(exclude);
  return { keys: SURVEY_TEMPLATE_KEYS.filter((key) => (!named || named.has(key)) && !left.has(key)), unknown };
}
