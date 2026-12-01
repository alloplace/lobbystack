import { emptySurveyDefinition, validateSurveyDefinition, type SurveyDefinition, type SurveyQuestion } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { SURVEY_SCRIPT_MAX_TOKENS, surveyFitsCalls, surveyScriptTokens } from "./surveyCallLength";

const words = (length: number, seed: string) => `${seed}${" word".repeat(Math.ceil(length / 5))}`.slice(0, length).trim();
const choices = (count: number, label: (index: number) => string) => Array.from({ length: count }, (_, index) => ({ key: `c${index}`, label: label(index), synonyms: [] }));

/** A survey with every list at its longest: 20 questions, 9 or 10 choices each, 5 closings. `text` writes each text at a length. */
function fullSurvey(text: (length: number, seed: string) => string): SurveyDefinition {
  const questions: SurveyQuestion[] = Array.from({ length: 20 }, (_, index) => ({
    key: `q${index}`, label: `Q${index}`, ask: text(300, `Question ${index}`), required: true,
    ...(index === 0 ? { type: "nps" as const, keypad: true, lowLabel: text(60, "low"), highLabel: text(60, "high") }
      : index % 2 ? { type: "single_choice" as const, choices: choices(9, (choice) => text(60, `Choice ${choice}`)), keypad: true, rotateChoices: true, onlyIf: { question: "q0", operator: "at_most" as const, value: 6 } }
        : { type: "multiple_choice" as const, choices: choices(10, (choice) => text(60, `Choice ${choice}`)), rotateChoices: true, onlyIf: { question: `q${index - 1}`, operator: "not_equals" as const, value: "c3" } }),
  }));
  return {
    ...emptySurveyDefinition(), purpose: text(200, "purpose"), opening: text(400, "opening"), audience: text(120, "audience"), closing: text(300, "closing"), maxMinutes: 15, questions,
    closings: Array.from({ length: 5 }, (_, index) => ({ when: { question: `q${index * 2 + 1}`, operator: "equals" as const, value: "c2" }, say: text(300, `closing ${index}`) })),
  };
}

describe("how much of a call's instructions a survey takes", () => {
  it("is a small part for a survey of ordinary length", () => {
    const visit: SurveyDefinition = {
      ...emptySurveyDefinition(), purpose: "How your visit went", opening: "Thanks for taking our short visit survey.", audience: "the manager", closing: "Thank you for your time.", maxMinutes: 2,
      questions: [
        { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true },
        { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
      ],
    };
    expect(validateSurveyDefinition(visit)).toEqual([]);
    expect(surveyScriptTokens(visit)).toBeLessThan(1_000);
    expect(surveyFitsCalls(visit)).toBe(true);
  });

  // So no survey written in English, French or Spanish is ever refused for its length on a call.
  it("fits the longest survey the field limits allow in English", () => {
    const longest = fullSurvey(words);
    expect(validateSurveyDefinition(longest)).toEqual([]);
    expect(surveyScriptTokens(longest)).toBeGreaterThan(6_000);
    expect(surveyFitsCalls(longest)).toBe(true);
  });

  // Japanese costs a token a character and Russian two bytes a letter, where English costs a token for four letters.
  it("doesn't fit the same survey written in Japanese or in Russian, though every field is inside its limit", () => {
    for (const letter of ["あ", "д"]) {
      // Words of five letters, and the number in the seed, which keeps one question's choices apart.
      const text = (length: number, seed: string) => `${Array.from({ length: Math.floor((length - 4) / 6) }, () => letter.repeat(5)).join(" ")} ${seed.replace(/\D+/g, "")}`.trim();
      const survey = fullSurvey(text);
      expect(validateSurveyDefinition(survey)).toEqual([]);
      expect(surveyScriptTokens(survey)).toBeGreaterThan(SURVEY_SCRIPT_MAX_TOKENS);
      expect(surveyFitsCalls(survey)).toBe(false);
    }
  });

  it("counts the script at its longest, with keypad answers, whatever the order choices are read in", () => {
    const survey = fullSurvey(words);
    const spoken = { ...survey, questions: survey.questions.map(({ keypad: _keypad, ...question }) => question) };
    expect(surveyScriptTokens(survey)).toBeGreaterThan(surveyScriptTokens(spoken));
    const unrotated = { ...survey, questions: survey.questions.map(({ rotateChoices: _rotate, ...question }) => question) };
    expect(surveyScriptTokens(unrotated)).toBe(surveyScriptTokens(survey));
  });
});
