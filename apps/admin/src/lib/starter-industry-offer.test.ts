import { describe, expect, it } from "vitest";

import { starterIndustryOfferProblem } from "./starter-industry-offer";

const on = { STARTER_KNOWLEDGE_ENABLED: "true" };
const realEstate = { include: ["real_estate_agent", "real_estate_brokerage"], exclude: [] };

describe("starterIndustryOfferProblem", () => {
  it("says nothing when the settings read as written", () => {
    expect(starterIndustryOfferProblem(on, null)).toBeNull();
    expect(starterIndustryOfferProblem(on, realEstate)).toBeNull();
    expect(starterIndustryOfferProblem({ ...on, STARTER_KNOWLEDGE_INCLUDE: "plumbing, hvac", STARTER_KNOWLEDGE_EXCLUDE: "hvac" }, realEstate)).toBeNull();
    expect(starterIndustryOfferProblem({ ...on, STARTER_KNOWLEDGE_INCLUDE: "all", STARTER_KNOWLEDGE_EXCLUDE: "none" }, realEstate)).toBeNull();
  });

  it("names a key no industry has, which is passed over", () => {
    expect(starterIndustryOfferProblem({ ...on, STARTER_KNOWLEDGE_INCLUDE: "real_estate_agent,real_estate_agnt" }, null)).toEqual({
      reason: "unknown_key",
      unknown: ["real_estate_agnt"],
      detail: "No industry has the key real_estate_agnt, which STARTER_KNOWLEDGE_INCLUDE, STARTER_KNOWLEDGE_EXCLUDE or the brand's starterKnowledge lists name, so it is passed over. GET /api/v1/starter-knowledge/industries lists the keys.",
    });
    const two = starterIndustryOfferProblem({ ...on, STARTER_KNOWLEDGE_EXCLUDE: "plumbers roofers" }, null);
    expect(two).toMatchObject({ reason: "unknown_key", unknown: ["plumbers", "roofers"] });
    expect(two?.detail).toContain("No industry has the keys plumbers, roofers,");
    expect(two?.detail).toContain("so they are passed over");
  });

  it("says that settings which leave no industry are ignored", () => {
    const typo = starterIndustryOfferProblem({ ...on, STARTER_KNOWLEDGE_INCLUDE: "real_estate_agnt" }, null);
    expect(typo).toMatchObject({ reason: "nothing_left", unknown: ["real_estate_agnt"] });
    expect(typo?.detail).toContain("leave no industry to offer, and no industry has the key real_estate_agnt.");
    expect(typo?.detail).toContain("offer every industry");
    const excluded = starterIndustryOfferProblem({ ...on, STARTER_KNOWLEDGE_EXCLUDE: "real_estate_agent,real_estate_brokerage" }, realEstate);
    expect(excluded).toMatchObject({ reason: "nothing_left", unknown: [] });
    expect(excluded?.detail).toContain("leave no industry to offer. They are ignored");
  });

  it("stays quiet where starter knowledge is off, and in a build", () => {
    expect(starterIndustryOfferProblem({ STARTER_KNOWLEDGE_INCLUDE: "plumbers" }, null)).toBeNull();
    expect(starterIndustryOfferProblem({ STARTER_KNOWLEDGE_ENABLED: "false", STARTER_KNOWLEDGE_INCLUDE: "plumbers" }, null)).toBeNull();
    expect(starterIndustryOfferProblem({ ...on, NEXT_PHASE: "phase-production-build", STARTER_KNOWLEDGE_INCLUDE: "plumbers" }, null)).toBeNull();
  });

  it("reads this build's brand and the process's variables when given neither", () => {
    expect(starterIndustryOfferProblem()).toBeNull();
  });
});
