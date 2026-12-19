import { buildPhoneSessionConfig, LIVE_MODEL } from "@lobbystack/agent-core";
import { demoSnapshot } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { OTHER_LISTINGS } from "./listing-scenarios";
import { findScenarios, fromWebsiteChat, OPENING, SCENARIOS, withScenarioReceptionist } from "./scenarios";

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

// docs/features/website-widget.md#type-into-a-call-from-the-chat
describe("calls from the website chat's call button", () => {
  it("are the scenarios that show a download link or a web link, or whose caller types in the chat window", () => {
    const chat = findScenarios(["package-link", "package-link-email", "package-typed-email", "typed-question", "web-link", "web-link-missing"]);
    expect(chat.every(fromWebsiteChat)).toBe(true);
    expect(findScenarios(["package-asked", "web-address"]).some(fromWebsiteChat)).toBe(false);
    expect(SCENARIOS.some(fromWebsiteChat)).toBe(false);
  });

  it("have a caller who types the address the receptionist emails, and reads back", () => {
    const [scenario] = findScenarios(["package-typed-email"]);
    expect(scenario!.lines[0]).toMatchObject({ typed: "sam.lee@example.com" });
    expect(scenario!.sends).toEqual(["sam.lee@example.com"]);
    expect(scenario!.lines[1]).toMatchObject({ after: /right|correct/i });
  });
});

// docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat
describe("web links on a call from the website chat's call button", () => {
  it("show the address the business's text entry gives, and never claim one that isn't there", () => {
    const [shown, missing] = findScenarios(["web-link", "web-link-missing"]);
    expect(shown!.webLinks).toEqual(["https://www.mapleclinic.example/patients/travel-vaccines"]);
    expect(shown!.knowledgeSnippets?.[0]?.content).toContain(shown!.webLinks![0]);
    expect(shown!.mustNotSay!.test("It's at https://www.mapleclinic.example")).toBe(true);
    expect(missing!.webLinks).toEqual([]);
    for (const claim of ["I've added the clickable sign-up link to your chat window.", "It's in the chat window now.", "I put the link on your screen."]) expect(missing!.mustNotSay!.test(claim)).toBe(true);
    for (const honest of ["I don't have a link for that, sorry.", "I can't find a sign-up page link. Can I take a message?"]) expect(missing!.mustNotSay!.test(honest)).toBe(false);
  });
});
