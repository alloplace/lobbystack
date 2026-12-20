import { describe, expect, it } from "vitest";

import { TEXT_REPLIES_PER_DAY_DEFAULT, textRepliesPerDay, textRepliesReadPictures, textReplyQuietReasons } from "./textReplies";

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

// Whether the receptionist reads the pictures customers text
// (docs/features/sms.md#let-the-receptionist-read-pictures): the worker's
// AI_TEXT_REPLIES_PICTURES, off unless an operator sets it, since a picture
// costs the model more than words and the deployment's text model must read
// pictures.
describe("textRepliesReadPictures", () => {
  it("is off unless AI_TEXT_REPLIES_PICTURES is on", () => {
    expect(textRepliesReadPictures({})).toBe(false);
    expect(textRepliesReadPictures({ AI_TEXT_REPLIES_PICTURES: "" })).toBe(false);
    expect(textRepliesReadPictures({ AI_TEXT_REPLIES_PICTURES: "false" })).toBe(false);
    for (const value of ["true", "1", "yes", "ON"]) expect(textRepliesReadPictures({ AI_TEXT_REPLIES_PICTURES: value })).toBe(true);
  });

  it("names a value that is neither true nor false", () => {
    expect(() => textRepliesReadPictures({ AI_TEXT_REPLIES_PICTURES: "maybe" })).toThrow("AI_TEXT_REPLIES_PICTURES");
  });
});
