import { describe, expect, it } from "vitest";

import { TEXT_REPLIES_PER_DAY_DEFAULT, textRepliesPerDay, textReplyQuietReasons } from "./textReplies";

describe("textRepliesPerDay", () => {
  it("reads a whole number from 1 to 1,000,000 and otherwise keeps 2,000", () => {
    expect(TEXT_REPLIES_PER_DAY_DEFAULT).toBe(2_000);
    expect(textRepliesPerDay({})).toBe(2_000);
    expect(textRepliesPerDay({ AI_TEXT_REPLIES_PER_DAY: " 40 " })).toBe(40);
    expect(textRepliesPerDay({ AI_TEXT_REPLIES_PER_DAY: "1000000" })).toBe(1_000_000);
    for (const value of ["0", "-5", "1.5", "lots", "1000001", "", "1e3"]) expect(textRepliesPerDay({ AI_TEXT_REPLIES_PER_DAY: value })).toBe(2_000);
  });
});

describe("textReplyQuietReasons", () => {
  it("names the deployment's cap after the business's", () => {
    const reasons: readonly string[] = textReplyQuietReasons;
    expect(reasons.indexOf("cap_deployment_day")).toBe(reasons.indexOf("cap_business_day") + 1);
  });
});
