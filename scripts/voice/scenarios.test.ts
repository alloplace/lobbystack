import { describe, expect, it } from "vitest";

import { findScenarios, fromWebsiteChat, SCENARIOS } from "./scenarios";

// docs/features/website-widget.md#type-into-a-call-from-the-chat
describe("calls from the website chat's call button", () => {
  it("are the scenarios that show a download link or whose caller types in the chat window", () => {
    const chat = findScenarios(["package-link", "package-link-email", "package-typed-email", "typed-question"]);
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
