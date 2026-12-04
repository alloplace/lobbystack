import { describe, expect, it } from "vitest";

import { surveyTemplateOfferProblem } from "./survey-template-offer";

const on = { SURVEY_TEMPLATES_ENABLED: "true" };
const realEstate = { include: ["showing_feedback", "open_house_visitors", "after_the_sale"], exclude: [] };

describe("surveyTemplateOfferProblem", () => {
  it("says nothing when the settings read as written", () => {
    expect(surveyTemplateOfferProblem(on, null)).toBeNull();
    expect(surveyTemplateOfferProblem(on, realEstate)).toBeNull();
    expect(surveyTemplateOfferProblem({ ...on, SURVEY_TEMPLATES_INCLUDE: "quick_rating, how_easy", SURVEY_TEMPLATES_EXCLUDE: "how_easy" }, realEstate)).toBeNull();
    expect(surveyTemplateOfferProblem({ ...on, SURVEY_TEMPLATES_INCLUDE: "all", SURVEY_TEMPLATES_EXCLUDE: "none" }, realEstate)).toBeNull();
  });

  it("names a key no template has, which is passed over", () => {
    expect(surveyTemplateOfferProblem({ ...on, SURVEY_TEMPLATES_INCLUDE: "quick_rating,quick_ratings" }, null)).toEqual({
      reason: "unknown_key",
      unknown: ["quick_ratings"],
      detail: "No survey template has the key quick_ratings, which SURVEY_TEMPLATES_INCLUDE, SURVEY_TEMPLATES_EXCLUDE or the brand's surveyTemplates lists name, so it is passed over. packages/survey-templates/README.md lists the keys.",
    });
    const two = surveyTemplateOfferProblem({ ...on, SURVEY_TEMPLATES_EXCLUDE: "dinner lunch" }, null);
    expect(two).toMatchObject({ reason: "unknown_key", unknown: ["dinner", "lunch"] });
    expect(two?.detail).toContain("No survey template has the keys dinner, lunch,");
    expect(two?.detail).toContain("so they are passed over");
  });

  it("says that settings which leave no template hide the library", () => {
    const typo = surveyTemplateOfferProblem({ ...on, SURVEY_TEMPLATES_INCLUDE: "quick_ratings" }, null);
    expect(typo).toMatchObject({ reason: "nothing_left", unknown: ["quick_ratings"] });
    expect(typo?.detail).toContain("leave no template to offer, and no template has the key quick_ratings, so the Surveys page shows no template library.");
    const excluded = surveyTemplateOfferProblem({ ...on, SURVEY_TEMPLATES_EXCLUDE: "showing_feedback,open_house_visitors,after_the_sale" }, realEstate);
    expect(excluded).toMatchObject({ reason: "nothing_left", unknown: [] });
  });

  it("stays quiet where the library is off, and in a build", () => {
    expect(surveyTemplateOfferProblem({ SURVEY_TEMPLATES_INCLUDE: "dinner" }, null)).toBeNull();
    expect(surveyTemplateOfferProblem({ SURVEY_TEMPLATES_ENABLED: "false", SURVEY_TEMPLATES_INCLUDE: "dinner" }, null)).toBeNull();
    expect(surveyTemplateOfferProblem({ ...on, NEXT_PHASE: "phase-production-build", SURVEY_TEMPLATES_INCLUDE: "dinner" }, null)).toBeNull();
  });

  it("reads this build's brand and the process's variables when given neither", () => {
    expect(surveyTemplateOfferProblem()).toBeNull();
  });
});
