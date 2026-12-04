import { describe, expect, it } from "vitest";

import { isSurveyTemplateKey, resolveSurveyTemplateOffer, SURVEY_TEMPLATE_KEYS } from "./catalog";

// Which templates a deployment offers, from its brand's lists and its two
// variables (docs/features/surveys.md).

const realEstate = { include: ["customer_satisfaction", "showing_feedback", "after_the_sale"] };

describe("the templates a deployment offers", () => {
  it("are every template when nothing names any", () => {
    expect(resolveSurveyTemplateOffer({})).toEqual({ keys: [...SURVEY_TEMPLATE_KEYS], unknown: [] });
    expect(resolveSurveyTemplateOffer({ include: "", exclude: "  ", brand: null })).toEqual({ keys: [...SURVEY_TEMPLATE_KEYS], unknown: [] });
  });

  it("follow the brand's lists, in the library's order", () => {
    expect(resolveSurveyTemplateOffer({ brand: { include: ["after_the_sale", "customer_satisfaction"] } }).keys).toEqual(["customer_satisfaction", "after_the_sale"]);
    expect(resolveSurveyTemplateOffer({ brand: { include: null, exclude: ["dining_feedback"] } }).keys).toEqual(SURVEY_TEMPLATE_KEYS.filter((key) => key !== "dining_feedback"));
    expect(resolveSurveyTemplateOffer({ brand: { include: ["quick_rating", "how_easy"], exclude: ["how_easy"] } }).keys).toEqual(["quick_rating"]);
  });

  it("let each variable take the place of the brand's list of the same name", () => {
    expect(resolveSurveyTemplateOffer({ include: " Quick_Rating, how_easy ,,", brand: realEstate }).keys).toEqual(["how_easy", "quick_rating"]);
    expect(resolveSurveyTemplateOffer({ exclude: "after_the_sale", brand: realEstate }).keys).toEqual(["customer_satisfaction", "showing_feedback"]);
    expect(resolveSurveyTemplateOffer({ include: "quick_rating", brand: { include: null, exclude: ["quick_rating"] } }).keys).toEqual([]);
  });

  it("offer every template for all, and leave none out for none, whatever the brand names", () => {
    expect(resolveSurveyTemplateOffer({ include: "all", brand: realEstate }).keys).toEqual([...SURVEY_TEMPLATE_KEYS]);
    expect(resolveSurveyTemplateOffer({ include: "ALL", exclude: "dining_feedback", brand: realEstate }).keys).toHaveLength(SURVEY_TEMPLATE_KEYS.length - 1);
    expect(resolveSurveyTemplateOffer({ exclude: "none", brand: { include: ["quick_rating", "how_easy"], exclude: ["how_easy"] } }).keys).toEqual(["how_easy", "quick_rating"]);
  });

  it("pass over a key no template has, and say which", () => {
    expect(resolveSurveyTemplateOffer({ include: "quick_rating,quick_ratings", exclude: "dinner" })).toEqual({ keys: ["quick_rating"], unknown: ["quick_ratings", "dinner"] });
    expect(isSurveyTemplateKey("quick_rating")).toBe(true);
    expect(isSurveyTemplateKey("quick_ratings")).toBe(false);
  });

  it("can leave no template, and then the deployment shows no library", () => {
    expect(resolveSurveyTemplateOffer({ include: "quick_ratings" })).toEqual({ keys: [], unknown: ["quick_ratings"] });
    expect(resolveSurveyTemplateOffer({ exclude: SURVEY_TEMPLATE_KEYS.join(",") })).toEqual({ keys: [], unknown: [] });
  });
});
