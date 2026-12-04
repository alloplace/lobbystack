import { describe, expect, it } from "vitest";

import { csvCell, csvDocument } from "./csv";

describe("a cell of a CSV file", () => {
  it("is written as it stands when nothing in it needs care", () => {
    expect(csvCell("Take away")).toBe("Take away");
    expect(csvCell("café 😀")).toBe("café 😀");
    expect(csvCell(7)).toBe("7");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(4.5)).toBe("4.5");
    expect(csvCell(true)).toBe("true");
    expect(csvCell(false)).toBe("false");
  });

  it("is empty for nothing, and for a number that isn't one", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell("")).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
    expect(csvCell(Number.POSITIVE_INFINITY)).toBe("");
  });

  it("is quoted when it holds a comma, a quote, a line break or a space at either end", () => {
    expect(csvCell("Shorter waits, I guess")).toBe('"Shorter waits, I guess"');
    expect(csvCell('She said "fine"')).toBe('"She said ""fine"""');
    expect(csvCell("one\ntwo")).toBe('"one\ntwo"');
    expect(csvCell("one\r\ntwo")).toBe('"one\r\ntwo"');
    expect(csvCell(" padded ")).toBe('" padded "');
  });

  it("never starts a formula: a text that would gets an apostrophe in front", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+15551234567")).toBe("'+15551234567");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell("@SUM(A1:A9)")).toBe("'@SUM(A1:A9)");
    // Also behind spaces, and behind a tab or a carriage return, which some spreadsheets skip.
    expect(csvCell("  =cmd|' /C calc'!A0")).toBe("'  =cmd|' /C calc'!A0");
    // A reader that starts a cell at the tab finds an apostrophe there as well.
    expect(csvCell("\t=1+1")).toBe("'\t'=1+1");
    expect(csvCell("\rtext")).toBe(`"'\rtext"`);
    expect(csvCell('=HYPERLINK("http://example.com","x")')).toBe(`"'=HYPERLINK(""http://example.com"",""x"")"`);
    // A sign in the middle starts nothing.
    expect(csvCell("5 - 3 = 2")).toBe("5 - 3 = 2");
    expect(csvCell("name@example.com")).toBe("name@example.com");
  });

  it("never starts a formula where another reader would start a cell: after a semicolon, a tab or a line break", () => {
    // A spreadsheet that splits at semicolons would put "=cmd..." in a cell of its own.
    expect(csvCell("thanks;=cmd|' /C calc'!A0")).toBe("thanks;'=cmd|' /C calc'!A0");
    expect(csvCell("wait; -5 minutes")).toBe("wait; '-5 minutes");
    expect(csvCell("a\t+1")).toBe("a\t'+1");
    expect(csvCell(";@SUM(A1)")).toBe(";'@SUM(A1)");
    // One that doesn't see the quotes starts a new row at the line break.
    expect(csvCell("one\n=two")).toBe(`"one\n'=two"`);
    expect(csvCell("one\r\n -two")).toBe(`"one\r\n '-two"`);
    // Each place in a text, and its start as before.
    expect(csvCell("=1;=2;\t=3")).toBe("'=1;'=2;\t'=3");
    // A semicolon, a tab or a line break before anything else changes nothing.
    expect(csvCell("first; second")).toBe("first; second");
    expect(csvCell("a;b@example.com")).toBe("a;b@example.com");
    expect(csvCell("one\ntwo - three")).toBe('"one\ntwo - three"');
  });

  it("takes time in step with its length, however many tabs come in a row", () => {
    // A pattern that looked for a break before a formula went back over the whole run at each tab: 40,000 took seconds.
    const tabs = "\t".repeat(100_000);
    expect(csvCell(`${tabs}x`)).toBe(`'${tabs}x`);
    expect(csvCell(`a${tabs}=1`)).toBe(`a${tabs}'=1`);
  });

  it("drops a NUL character", () => {
    expect(csvCell("a\u0000b")).toBe("ab");
    expect(csvCell("\u0000=1")).toBe("'=1");
  });
});

describe("a CSV file", () => {
  it("starts with a byte order mark and ends every row with a carriage return and a line feed", () => {
    expect(csvDocument([["Recommend", "Why"], [9, "Friendly staff, quick"], [3, null]])).toBe('\uFEFFRecommend,Why\r\n9,"Friendly staff, quick"\r\n3,\r\n');
  });

  it("is only the mark without rows", () => {
    expect(csvDocument([])).toBe("\uFEFF");
  });
});
