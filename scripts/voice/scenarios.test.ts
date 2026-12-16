import { buildPhoneSessionConfig, LIVE_MODEL } from "@lobbystack/agent-core";
import { demoSnapshot } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { OTHER_LISTINGS } from "./listing-scenarios";
import { findScenarios, OPENING, withScenarioReceptionist } from "./scenarios";

/** The view a scenario's call opens with, as the eval builds it. */
const viewFor = (name: string) => withScenarioReceptionist(demoSnapshot, findScenarios([name])[0]!);

describe("a scenario's receptionist", () => {
  it("answers by the scenario's own opening hours, open on Saturday where the business is closed", () => {
    const scenario = findScenarios(["receptionist-hours"])[0]!;
    expect(scenario.opening ?? OPENING).toBe(OPENING);
    expect(demoSnapshot.hours.some((window) => window.dayOfWeek === 6)).toBe(false);
    expect(viewFor("receptionist-hours").hours).toEqual(scenario.hours);
    const instructions = String(buildPhoneSessionConfig(viewFor("receptionist-hours"), { greetingRecorded: false, model: LIVE_MODEL }).instructions);
    expect(instructions).toMatch(/Saturday[^\n]*10:00 AM[^\n]*2:00 PM/);
  });

  // Every business has the managed starter FAQ about its hours, which disagrees with a store's own.
  it("gives the hours scenario the business's hours FAQ, and the rule that its own hours win", () => {
    const view = viewFor("receptionist-hours");
    expect(view.ownHours).toBe(true);
    expect(view.knowledgeSnippets?.map((snippet) => snippet.title)).toContain("When is Maple Family Clinic open?");
    const instructions = String(buildPhoneSessionConfig(view, { greetingRecorded: false, model: LIVE_MODEL }).instructions);
    expect(instructions).toContain("Maple Family Clinic's hours are: Monday to Thursday 9 AM to 5 PM, Friday 9 AM to 4 PM.");
    expect(instructions).toContain("Your opening hours: the Opening hours in the business facts below are your own weekly hours, not the business's.");
  });

  it("runs the hours scenario only by name", () => {
    expect(findScenarios([]).some((scenario) => scenario.hours)).toBe(false);
  });

  it("has more listings to find, as a listing among them", () => {
    const view = viewFor("listing-search");
    expect(view.moreReceptionists).toBe(OTHER_LISTINGS.length);
    expect(view.receptionist).toMatchObject({ isDefault: true });
    expect(view.listing).toBe(true);
  });

  it("leaves a scenario without a location, hours or listings as the business has it", () => {
    expect(viewFor("thanks-bye")).toBe(demoSnapshot);
  });
});
