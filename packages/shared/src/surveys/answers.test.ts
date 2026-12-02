import { describe, expect, it } from "vitest";

import { SURVEY_KEYPAD_MAX_KEYS, SURVEY_TEXT_ANSWER_MAX_LENGTH, surveyAnswerText, surveyAnswerValue, surveyKeptText, surveyKeypadMayContinue, surveyKeypadValue } from "./answers";
import type { SurveyQuestion } from "./definition";
import { visitSurvey } from "./testing";

const question = (key: string): SurveyQuestion => visitSurvey().questions.find((entry) => entry.key === key)!;

describe("an answer's value", () => {
  it("keeps open text, trimmed and cut at the longest answer kept", () => {
    expect(surveyAnswerValue(question("why_low"), "  The wait was long.  ")).toBe("The wait was long.");
    expect(surveyAnswerValue(question("why_low"), "x".repeat(SURVEY_TEXT_ANSWER_MAX_LENGTH + 50))).toHaveLength(SURVEY_TEXT_ANSWER_MAX_LENGTH);
    for (const raw of ["", "   ", 4, null, undefined, ["a"]]) expect(surveyAnswerValue(question("why_low"), raw)).toBeUndefined();
  });

  it("keeps nothing the database refuses: no NUL character, and no half of an emoji the cut went through", () => {
    expect(surveyAnswerValue(question("why_low"), "Cold\u0000 coffee \u2615")).toBe("Cold coffee \u2615");
    const filler = "x".repeat(SURVEY_TEXT_ANSWER_MAX_LENGTH - 1);
    // The emoji is two code units, and the cut falls between them.
    expect(surveyAnswerValue(question("why_low"), `${filler}\u{1F600} and more`)).toBe(filler);
    expect(surveyAnswerValue(question("why_low"), `${filler.slice(1)}\u{1F600} and more`)).toBe(`${filler.slice(1)}\u{1F600}`);
    expect(surveyAnswerValue(question("why_low"), " \u0000 ")).toBeUndefined();
    expect(surveyKeptText("  a\ud83db\udc00  ", 10)).toBe("ab");
    // A cut that falls after a space leaves none at the end.
    expect(surveyKeptText("caf\u00e9 \u{1F600}", 5)).toBe("caf\u00e9");
    expect(surveyKeptText("caf\u00e9 \u{1F600}", 6)).toBe("caf\u00e9");
    expect(surveyKeptText("caf\u00e9 \u{1F600}", 7)).toBe("caf\u00e9 \u{1F600}");
  });

  it("takes a number inside the question's range, as a number or as digits", () => {
    expect(surveyAnswerValue(question("party"), 4)).toBe(4);
    expect(surveyAnswerValue(question("party"), " 12 ")).toBe(12);
    expect(surveyAnswerValue(question("party"), 2.5)).toBe(2.5);
    for (const raw of [0, 31, "four", "1,200", "", Number.NaN, Number.POSITIVE_INFINITY, true]) expect(surveyAnswerValue(question("party"), raw)).toBeUndefined();
    const anyNumber: SurveyQuestion = { key: "spend", label: "Spend", ask: "How much did you spend?", type: "number", required: false };
    expect(surveyAnswerValue(anyNumber, "-3.75")).toBe(-3.75);
    // Digits that spell more than a number can be: JSON would store it as null.
    expect(surveyAnswerValue(anyNumber, "9".repeat(400))).toBeUndefined();
    expect(surveyAnswerValue(anyNumber, `-${"9".repeat(400)}`)).toBeUndefined();
    expect(surveyAnswerValue(anyNumber, "9".repeat(300))).toBe(Number("9".repeat(300)));
  });

  it("takes a yes or a no and nothing in between", () => {
    expect(surveyAnswerValue(question("first_visit"), true)).toBe(true);
    expect(surveyAnswerValue(question("first_visit"), " Yes ")).toBe(true);
    expect(surveyAnswerValue(question("first_visit"), "false")).toBe(false);
    expect(surveyAnswerValue(question("first_visit"), "NO")).toBe(false);
    for (const raw of ["maybe", "", 1, 0, null]) expect(surveyAnswerValue(question("first_visit"), raw)).toBeUndefined();
  });

  it("names one choice by its key, its label or another word for it", () => {
    expect(surveyAnswerValue(question("order"), "take_away")).toBe("take_away");
    expect(surveyAnswerValue(question("order"), "Eat In")).toBe("eat_in");
    expect(surveyAnswerValue(question("order"), "  to   go ")).toBe("take_away");
    for (const raw of ["drive through", "", 2, ["eat_in"], null]) expect(surveyAnswerValue(question("order"), raw)).toBeUndefined();
  });

  it("takes a choice's own label before another choice's other word or key, whatever their order", () => {
    // "Very good" also goes by "good", and comes before the choice whose label is "Good".
    // "great" is the key the first choice kept from the label it had once.
    const quality: SurveyQuestion = {
      key: "quality", label: "Quality", ask: "How was it?", type: "single_choice", required: false,
      choices: [
        { key: "great", label: "Very good", synonyms: ["good", "excellent"] },
        { key: "good", label: "Good", synonyms: [] },
        { key: "poor", label: "Great", synonyms: ["bad"] },
      ],
    };
    expect(surveyAnswerValue(quality, "Good")).toBe("good");
    expect(surveyAnswerValue(quality, "Very good")).toBe("great");
    expect(surveyAnswerValue(quality, "excellent")).toBe("great");
    // A model writes a choice as its question shows it, by its label: "Great" is the third choice, not the key of the first.
    expect(surveyAnswerValue(quality, "great")).toBe("poor");
    expect(surveyAnswerValue(quality, "poor")).toBe("poor");
    expect(surveyAnswerValue({ ...quality, type: "multiple_choice" }, ["good", "Great"])).toEqual(["good", "poor"]);
  });

  it("keeps several choices in the question's order, once each, and refuses the lot when one is unknown", () => {
    expect(surveyAnswerValue(question("liked"), ["staff", "Coffee", "coffee"])).toEqual(["coffee", "staff"]);
    expect(surveyAnswerValue(question("liked"), "the pastries")).toEqual(["food"]);
    expect(surveyAnswerValue(question("liked"), ["coffee", "the music"])).toBeUndefined();
    expect(surveyAnswerValue(question("liked"), [])).toBeUndefined();
  });

  it("takes whole scores on the scale only", () => {
    expect([1, 3, "5"].map((raw) => surveyAnswerValue(question("service"), raw))).toEqual([1, 3, 5]);
    expect([0, 6, 3.5, "three", null].map((raw) => surveyAnswerValue(question("service"), raw))).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect([0, 10, "7"].map((raw) => surveyAnswerValue(question("recommend"), raw))).toEqual([0, 10, 7]);
    expect([-1, 11, 7.5, "ten"].map((raw) => surveyAnswerValue(question("recommend"), raw))).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("takes a real date as YYYY-MM-DD", () => {
    expect(surveyAnswerValue(question("next_visit"), " 2027-01-15 ")).toBe("2027-01-15");
    for (const raw of ["2027-02-30", "next week", "15/01/2027", 20270115, null]) expect(surveyAnswerValue(question("next_visit"), raw)).toBeUndefined();
  });
});

describe("an answer pressed on the keypad", () => {
  it("reads scores and numbers as typed", () => {
    expect(["0", "7", "10"].map((keys) => surveyKeypadValue(question("recommend"), keys))).toEqual([0, 7, 10]);
    expect(["11", "07", "1#", ""].map((keys) => surveyKeypadValue(question("recommend"), keys))).toEqual([undefined, undefined, undefined, undefined]);
    expect(["3", "0", "6"].map((keys) => surveyKeypadValue(question("service"), keys))).toEqual([3, undefined, undefined]);
    expect(["4", "30", "31", "004"].map((keys) => surveyKeypadValue(question("party"), keys))).toEqual([4, 30, undefined, undefined]);
  });

  it("reads 1 as yes and 2 as no", () => {
    expect(["1", "2", "3", "0", "12"].map((keys) => surveyKeypadValue(question("first_visit"), keys))).toEqual([true, false, undefined, undefined, undefined]);
  });

  it("reads a choice by its place on the list", () => {
    expect(["1", "3", "4", "0", "12"].map((keys) => surveyKeypadValue(question("order"), keys))).toEqual(["eat_in", "delivery", undefined, undefined, undefined]);
  });

  it("reads nothing on a question that doesn't take the keypad", () => {
    expect(surveyKeypadValue({ ...question("service"), keypad: false }, "3")).toBeUndefined();
    expect(surveyKeypadValue(question("liked"), "1")).toBeUndefined();
    expect(surveyKeypadValue({ ...question("next_visit"), keypad: true }, "20270115")).toBeUndefined();
  });
});

describe("whether an answer pressed on the keypad may go on to another key", () => {
  const only = (...keys: string[]) => ({ questions: visitSurvey().questions.filter((entry) => keys.includes(entry.key)) });

  it("doesn't on a survey whose keypad answers are one key each", () => {
    const survey = only("service", "first_visit", "order");
    for (const keys of ["0", "1", "2", "5", "9"]) expect(surveyKeypadMayContinue(survey, keys)).toBe(false);
  });

  it("does after a 1 on a survey with a 0 to 10 score, since 10 starts with it, and after no other key", () => {
    const survey = only("recommend", "service", "order");
    expect(surveyKeypadMayContinue(survey, "1")).toBe(true);
    for (const keys of ["0", "2", "9", "10"]) expect(surveyKeypadMayContinue(survey, keys)).toBe(false);
  });

  it("does while a number can still grow inside its question's range", () => {
    // The group's size, from 1 to 30.
    expect(["1", "3", "4", "12", "30"].map((keys) => surveyKeypadMayContinue(only("party"), keys))).toEqual([true, true, false, false, false]);
  });

  it("does for a number with no upper end, up to the most keys an answer may have", () => {
    const { max: _max, ...open } = question("party");
    const survey = { questions: [open] };
    expect(surveyKeypadMayContinue(survey, "4")).toBe(true);
    expect(surveyKeypadMayContinue(survey, "9".repeat(SURVEY_KEYPAD_MAX_KEYS - 1))).toBe(true);
    expect(surveyKeypadMayContinue(survey, "9".repeat(SURVEY_KEYPAD_MAX_KEYS))).toBe(false);
  });

  it("doesn't after a zero, which no longer answer starts with, or after anything that isn't digits", () => {
    for (const keys of ["0", "01", "", "1#", "*", "1 "]) expect(surveyKeypadMayContinue(only("recommend", "party"), keys)).toBe(false);
  });

  it("leaves out a question that doesn't offer the keypad", () => {
    const spoken = { questions: [{ ...question("recommend"), keypad: false }, { ...question("party"), keypad: false }] };
    expect(surveyKeypadMayContinue(spoken, "1")).toBe(false);
    expect(surveyKeypadMayContinue({ questions: [] }, "1")).toBe(false);
  });
});

describe("an answer as text", () => {
  it("shows labels for choices and plain words for the rest", () => {
    expect(surveyAnswerText(question("order"), "take_away")).toBe("Take away");
    expect(surveyAnswerText(question("liked"), ["coffee", "staff"])).toBe("Coffee, Staff");
    expect(surveyAnswerText(question("order"), "removed_choice")).toBe("removed_choice");
    expect(surveyAnswerText(question("first_visit"), true)).toBe("yes");
    expect(surveyAnswerText(question("first_visit"), false)).toBe("no");
    expect(surveyAnswerText(question("recommend"), 9)).toBe("9");
    expect(surveyAnswerText(question("why_low"), "Slow service")).toBe("Slow service");
  });
});
