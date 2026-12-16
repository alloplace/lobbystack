import { buildPhoneSessionConfig, LIVE_MODEL } from "@lobbystack/agent-core";
import { demoSnapshot } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { CONDO_LISTING, LISTING_SCENARIOS, SOLD_LISTING } from "./listing-scenarios";
import { withScenarioLocation } from "./location-scenarios";
import { findScenarios } from "./scenarios";

/** The instructions GPT-Live gets for a scenario's call, as the eval builds them. */
const instructionsFor = (name: string) => {
  const scenario = findScenarios([name])[0]!;
  return String(buildPhoneSessionConfig(withScenarioLocation(demoSnapshot, scenario), { greetingRecorded: false, model: LIVE_MODEL }).instructions);
};

describe("the listing scenarios", () => {
  it("run by name, or all three as listings, never by default", () => {
    expect(findScenarios(["listings"]).map((scenario) => scenario.name)).toEqual(["listing-price", "listing-status", "listing-inactive"]);
    expect(findScenarios(["listing-status"])).toEqual([LISTING_SCENARIOS[1]]);
    expect(findScenarios([]).some((scenario) => scenario.listing)).toBe(false);
  });

  it("give the call a listing's view: its address, About this listing and the listing rules", () => {
    const instructions = instructionsFor("listing-price");
    expect(instructions).toContain("Location: Unit 1504, 100 Sample Street, Vancouver, BC V6C 0A1, Canada.");
    expect(instructions).toContain("About this listing");
    expect(instructions).toContain(CONDO_LISTING.summary);
    expect(instructions).toContain("You answer for one property: this listing.");
    expect(instructions).toContain("Give a price only as the asking price");
    expect(instructions).toContain("Offers and negotiation are for the agent");
    // No word about another listing a caller came from.
    expect(instructions).not.toContain("another listing");
  });

  it("name the archived listing a caller came from, said right after the greeting", () => {
    const instructions = instructionsFor("listing-inactive");
    expect(instructions).toContain(`This person came here from the sign, page, link or phone number of another listing, ${SOLD_LISTING.name}, at ${SOLD_LISTING.place}, which isn't taking questions now.`);
    expect(instructions).toContain("Right after the greeting, tell the caller that listing isn't taking questions at the moment");
  });

  it("leave a scenario that isn't a listing's as the business has it", () => {
    expect(withScenarioLocation(demoSnapshot, findScenarios(["location-address"])[0]!).listing).toBeUndefined();
  });
});
