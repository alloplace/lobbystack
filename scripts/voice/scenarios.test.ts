import { describe, expect, it } from "vitest";

import { findScenarios, fromWebsiteChat, SCENARIOS } from "./scenarios";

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
