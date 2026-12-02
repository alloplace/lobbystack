import { afterEach, describe, expect, it, vi } from "vitest";
import { brandStarterKnowledge } from "@lobbystack/shared";
import { STARTER_INDUSTRIES } from "@lobbystack/starter-knowledge";

import { listStarterIndustriesForApi } from "./publicApi/starterKnowledgeApi";
import { isStarterIndustryOffered, listOfferedStarterIndustries, offeredStarterIndustryKeys, starterIndustryOffer } from "./starterKnowledgeOffer";

const everyKey = STARTER_INDUSTRIES.map((industry) => industry.key);
const realEstate = ["real_estate_agent", "real_estate_brokerage"];

afterEach(() => { vi.unstubAllEnvs(); });

describe("the industries a deployment offers", () => {
  it("are all of them, in the catalog's order, where neither the brand nor a variable names any", () => {
    expect(offeredStarterIndustryKeys({}, null)).toEqual(everyKey);
    expect(starterIndustryOffer({}, null)).toMatchObject({ unknown: [], ignored: false });
    // This build's own brand names none, so nothing changes for it.
    expect(offeredStarterIndustryKeys()).toEqual(everyKey);
  });

  it("are the two real estate ones on RealInfoBot, the agent first, as its brand file names them", () => {
    const brand = brandStarterKnowledge("realinfobot");
    expect(brand).toEqual({ include: realEstate, exclude: [] });
    expect(offeredStarterIndustryKeys({}, brand)).toEqual(realEstate);
    expect(isStarterIndustryOffered("real_estate_brokerage", {}, brand)).toBe(true);
    expect(isStarterIndustryOffered("strata_management", {}, brand)).toBe(false);
    expect(isStarterIndustryOffered("no_such_industry", {}, brand)).toBe(false);
  });

  it("follow the admin's variables in place of the brand's lists", () => {
    const brand = brandStarterKnowledge("realinfobot");
    expect(offeredStarterIndustryKeys({ STARTER_KNOWLEDGE_INCLUDE: "all" }, brand)).toEqual(everyKey);
    expect(offeredStarterIndustryKeys({ STARTER_KNOWLEDGE_EXCLUDE: "real_estate_brokerage" }, brand)).toEqual(["real_estate_agent"]);
    expect(offeredStarterIndustryKeys({ STARTER_KNOWLEDGE_INCLUDE: "plumbing, hvac", STARTER_KNOWLEDGE_EXCLUDE: "hvac" }, null)).toEqual(["plumbing"]);
    expect(listOfferedStarterIndustries({ STARTER_KNOWLEDGE_EXCLUDE: "auto_repair" }, null).map((industry) => industry.key)).toEqual(everyKey.filter((key) => key !== "auto_repair"));
  });

  it("report a key no industry has, and offer everything when the settings would leave nothing", () => {
    expect(starterIndustryOffer({ STARTER_KNOWLEDGE_INCLUDE: "plumbing,plumbers" }, null)).toMatchObject({ unknown: ["plumbers"], ignored: false });
    const nothing = starterIndustryOffer({ STARTER_KNOWLEDGE_INCLUDE: "plumbers" }, null);
    expect(nothing).toMatchObject({ unknown: ["plumbers"], ignored: true });
    expect(nothing.industries.map((industry) => industry.key)).toEqual(everyKey);
  });

  it("are what the API lists, each with the line on what it covers", () => {
    vi.stubEnv("STARTER_KNOWLEDGE_INCLUDE", "real_estate_brokerage,strata_management");
    const listed = listStarterIndustriesForApi();
    expect(listed.map((industry) => industry.key)).toEqual(["strata_management", "real_estate_brokerage"]);
    const strata = STARTER_INDUSTRIES.find((industry) => industry.key === "strata_management")!;
    expect(listed[0]).toEqual({ key: "strata_management", name: strata.names.en, names: strata.names, summary: strata.summaries.en, summaries: strata.summaries, group: "property", version: strata.version, languages: strata.locales });
    expect(listed[1]).toMatchObject({ group: "real_estate", languages: ["en", "fr"] });
    vi.stubEnv("STARTER_KNOWLEDGE_INCLUDE", "");
    expect(listStarterIndustriesForApi()).toHaveLength(STARTER_INDUSTRIES.length);
  });
});
