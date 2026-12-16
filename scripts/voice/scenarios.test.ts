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
