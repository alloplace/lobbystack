import { describe, expect, it } from "vitest";

import { textCodeWords } from "./textCodes";

describe("the words of a text that may name a receptionist", () => {
  it("finds a sign's code in any letter case, alone or among other words", () => {
    expect(textCodeWords("K7M3QX")).toEqual([{ word: "k7m3qx", sign: true, listing: true }]);
    expect(textCodeWords("Hi! Is k7m3qx still for sale?")).toEqual([{ word: "k7m3qx", sign: true, listing: true }]);
    expect(textCodeWords("Ｋ７Ｍ３ＱＸ please")).toEqual([{ word: "k7m3qx", sign: true, listing: true }]);
  });

  it("takes a code without a digit only as the text's first word, where nothing else would put such a word", () => {
    expect(textCodeWords("kstpwz")).toEqual([{ word: "kstpwz", sign: true, listing: false }]);
    expect(textCodeWords("Kstpwz, what's the price?")).toEqual([{ word: "kstpwz", sign: true, listing: false }]);
    expect(textCodeWords("Thanks for the street map")).toEqual([{ word: "thanks", sign: true, listing: false }]);
    expect(textCodeWords("Hello kstpwz")).toEqual([]);
  });

  it("never takes a word with a letter or digit the codes leave out, or of another length, as a sign's code", () => {
    // Codes have no i, l, o, 0 or 1, and are 6 long.
    expect(textCodeWords("k1m3qx").map((word) => word.sign)).toEqual([false]);
    expect(textCodeWords("abcdo2")).toEqual([{ word: "abcdo2", sign: false, listing: true }]);
    expect(textCodeWords("k7m3q")).toEqual([]);
    expect(textCodeWords("k7m3qxz")).toEqual([{ word: "k7m3qxz", sign: false, listing: true }]);
  });

  it("takes a word of 6 to 40 letters and digits with a digit in it as an MLS® number", () => {
    expect(textCodeWords("Is R2891234 still available?")).toEqual([{ word: "r2891234", sign: false, listing: true }]);
    expect(textCodeWords("MLS# 25123456")).toEqual([{ word: "25123456", sign: false, listing: true }]);
    expect(textCodeWords("Call me at 12345")).toEqual([]);
    expect(textCodeWords(`x${"9".repeat(40)}`)).toEqual([]);
  });

  it("leaves out words with other letters, such as French ones, and reads at most the text's first 40 words", () => {
    expect(textCodeWords("Réservé pour élèves")).toEqual([]);
    expect(textCodeWords(`${"word ".repeat(40)}k7m3qx`)).toEqual([]);
    expect(textCodeWords(`${"word ".repeat(39)}k7m3qx`)).toEqual([{ word: "k7m3qx", sign: true, listing: true }]);
  });

  it("keeps the order of the words that may be codes", () => {
    expect(textCodeWords("R2891234 or k7m3qx?").map((word) => word.word)).toEqual(["r2891234", "k7m3qx"]);
  });
});
