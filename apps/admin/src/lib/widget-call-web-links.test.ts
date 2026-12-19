import { describe, expect, it } from "vitest";

import { readCallWebLinks } from "./widget-call-web-links";

// docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat
describe("the web links a call from the website chat showed", () => {
  it("are read from the call links route's answer, each once, in order", () => {
    expect(readCallWebLinks({ links: [], addresses: [
      { label: "Sign-up page", url: "https://example.com/signup" },
      { label: " Docs\n home ", url: "https://docs.example.com" },
      { label: "Sign up again", url: "https://example.com/signup" },
    ] })).toEqual([
      { label: "Sign-up page", url: "https://example.com/signup" },
      { label: "Docs home", url: "https://docs.example.com/" },
    ]);
  });

  it("keep only http(s) addresses without a user name or password, and label one by its site when it has no label", () => {
    expect(readCallWebLinks({ addresses: [
      { label: "Script", url: "javascript:alert(1)" },
      { label: "Data", url: "data:text/html,hi" },
      { label: "Sign in", url: "https://user:secret@example.com/" },
      { label: "Broken", url: "not an address" },
      { label: 5, url: "https://example.com/hours" },
      { url: `https://example.com/${"a".repeat(2_000)}` },
      null,
      "https://example.com/plain",
    ] })).toEqual([{ label: "example.com", url: "https://example.com/hours" }]);
    expect(readCallWebLinks({ addresses: [{ label: "x".repeat(100), url: "http://example.com/a" }] })).toEqual([{ label: "x".repeat(60), url: "http://example.com/a" }]);
  });

  it("show at most ten", () => {
    const addresses = Array.from({ length: 12 }, (_, index) => ({ label: `Page ${index}`, url: `https://example.com/${index}` }));
    expect(readCallWebLinks({ addresses })).toHaveLength(10);
  });

  it("are none to give when the answer has no list, so the window keeps those it shows", () => {
    expect(readCallWebLinks({ links: [] })).toBeUndefined();
    expect(readCallWebLinks(null)).toBeUndefined();
    expect(readCallWebLinks({ addresses: "https://example.com" })).toBeUndefined();
    expect(readCallWebLinks({ addresses: [] })).toEqual([]);
  });
});
