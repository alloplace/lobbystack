import { buildPhoneSessionConfig, LIVE_MODEL } from "@lobbystack/agent-core";
import { demoSnapshot } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { CITY_ONLY_LOCATION, HARBOUR_LOCATION, LOCATION_SCENARIOS, withScenarioLocation } from "./location-scenarios";
import { findScenarios } from "./scenarios";

/** The instructions GPT-Live gets for a scenario's call, as the eval builds them. */
const instructionsFor = (name: string) => {
  const scenario = findScenarios([name])[0]!;
  return String(buildPhoneSessionConfig(withScenarioLocation(demoSnapshot, scenario), { greetingRecorded: false, model: LIVE_MODEL }).instructions);
};

describe("the location scenarios", () => {
  it("run by name, or all three as locations, never by default", () => {
    expect(findScenarios(["locations"]).map((scenario) => scenario.name)).toEqual(["location-address", "location-summary", "location-no-street"]);
    expect(findScenarios(["location-summary"])).toEqual([LOCATION_SCENARIOS[1]]);
    expect(findScenarios([]).some((scenario) => scenario.location)).toBe(false);
  });

  it("give the call's receptionist the scenario's location, first in its facts, with the unit before the street", () => {
    const instructions = instructionsFor("location-address");
    expect(instructions).toContain("Location: Unit 1504, 100 Sample Street, Vancouver, BC V6C 0A1, Canada.");
    expect(instructions).toContain(HARBOUR_LOCATION.summary);
    // The rule that the location wins over the business's own words about parking, which the summary contradicts.
    expect(instructions).toContain("go by the location");
    expect(demoSnapshot.knowledgeSnippets?.[0]?.content).toMatch(/behind the building/);
    expect(instructions).toContain("say a postal code one letter or digit at a time");
  });

  it("say no street is set for a location without one, so the receptionist doesn't make one up", () => {
    expect(CITY_ONLY_LOCATION.address.line1).toBeNull();
    expect(instructionsFor("location-no-street")).toContain("Location: Vancouver, BC V6C 0A1, Canada. No street address is set, so never give one.");
  });

  it("leave a scenario without a location as the business has it", () => {
    expect(withScenarioLocation(demoSnapshot, findScenarios(["thanks-bye"])[0]!)).toBe(demoSnapshot);
  });
});
