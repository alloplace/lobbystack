import { brandPlanDisplay } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { offersFree } from "./plan-display";

describe("offersFree", () => {
  it("offers Free on the built-in screens, which show its card", () => {
    expect(offersFree(null)).toBe(true);
    expect(offersFree(undefined)).toBe(true);
    // A section that only words the comparison keeps the built-in cards.
    expect(offersFree({ comparison: [] })).toBe(true);
  });

  it("offers Free where a section's cards include Free's, wherever it stands", () => {
    expect(offersFree({ plans: [{ plan: "pro", popular: true }, { plan: "free_cloud" }] })).toBe(true);
    expect(offersFree({ plans: [{ pack: "listing_1_180" }, { plan: "free_cloud" }] })).toBe(true);
  });

  it("offers no Free where a section's cards leave it out, as RealInfoBot's do", () => {
    expect(offersFree({ plans: [{ plan: "starter" }, { plan: "pro" }] })).toBe(false);
    expect(offersFree({ plans: [{ pack: "listing_1_180" }] })).toBe(false);
    expect(offersFree(brandPlanDisplay("realinfobot"))).toBe(false);
  });
});
