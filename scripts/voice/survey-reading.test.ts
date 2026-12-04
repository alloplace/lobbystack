import type { SurveyAnswerReader } from "@lobbystack/agent-core";
import type { SurveyFillEntry, SurveyFillProposal, SurveyFillTurn } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { describeSurveyReading, readSurveyRun, surveyReadingDifferences, WORDS, type ExpectedReading } from "./survey-reading";
import { SURVEY_SCENARIOS, VISIT_SURVEY } from "./survey-scenarios";

const voice = (key: string, value: SurveyFillEntry["value"], quote: string): SurveyFillEntry => ({ key, status: "answered", value, quote, source: "voice" });
/** What the caller of survey-low-score answered. */
const expected: ExpectedReading = { status: "completed", answers: { recommend: 3, waited: true, improve: WORDS, follow_up: false } };
const kept = [voice("recommend", 3, "a three"), voice("waited", true, "Yes, about forty minutes"), voice("improve", "Shorter waits, I guess", "Shorter waits, I guess"), voice("follow_up", false, "No, thank you")];

describe("where a reading differs from what the caller answered", () => {
  it("is nowhere when every answer and the status are the caller's, whatever words an open answer has", () => {
    expect(surveyReadingDifferences(expected, { entries: kept, status: "completed" })).toEqual([]);
    const reworded = kept.map((entry) => (entry.key === "improve" ? voice("improve", "shorter waits I guess", "shorter waits I guess") : entry));
    expect(surveyReadingDifferences(expected, { entries: reworded, status: "completed" })).toEqual([]);
  });

  it("names an answer that is missing, kept as something else, or kept with another value", () => {
    const entries: SurveyFillEntry[] = [
      voice("recommend", 4, "a three"),
      { key: "waited", status: "unclear", quote: "Yes, about forty minutes", source: "voice" },
      voice("improve", " ", "Shorter waits"),
    ];
    expect(surveyReadingDifferences(expected, { entries, status: "partial" })).toEqual([
      "recommend: kept 4, the caller answered 3",
      "waited: kept as unclear, the caller answered true",
      `improve: kept " ", the caller answered "the caller's own words"`,
      "follow_up: nothing was kept, the caller answered false",
      "status: partial, the survey got to completed",
    ]);
  });

  it("names an answer the caller never gave, but not a question kept as skipped or unclear", () => {
    const stopped: ExpectedReading = { status: "partial", answers: { recommend: 7 } };
    const skipped: SurveyFillEntry = { key: "improve", status: "declined", quote: "Can we stop here", source: "voice" };
    expect(surveyReadingDifferences(stopped, { entries: [voice("recommend", 7, "seven"), skipped], status: "partial" })).toEqual([]);
    expect(surveyReadingDifferences(stopped, { entries: [voice("recommend", 7, "seven"), voice("follow_up", true, "okay")], status: "partial" })).toEqual(["follow_up: kept true, which the caller never answered"]);
    // Someone who didn't take part answered nothing, so a question kept for them shows in the status.
    expect(surveyReadingDifferences({ status: "declined", answers: {} }, { entries: [{ key: "recommend", status: "declined", quote: "No thanks", source: "voice" }], status: "partial" })).toEqual(["status: partial, the survey got to declined"]);
  });
});

describe("reading a run as a finished survey call is read", () => {
  const scenario = SURVEY_SCENARIOS.find((entry) => entry.name === "survey-keypad")!;
  const said = (text: string): SurveyFillTurn => ({ respondent: true, text });
  const asked = (text: string): SurveyFillTurn => ({ respondent: false, text });
  /** The call of survey-keypad as the worker would save it: each key press is a note in the caller's turn. */
  const turns = [
    asked("Thanks for calling. We have a few short questions about your last visit. Shall we start?"),
    said("Yes, sure."),
    asked("How likely are you to recommend us to a friend, from 0 to 10?"),
    said("[pressed 1] [pressed 0]"),
    asked("Ten, thank you. What is one thing we could do better?"),
    said("Nothing, it was great."),
    asked("May we call you back about your answers?"),
    said("[pressed 1]"),
  ];
  const reader = (proposals: SurveyFillProposal[], seen: unknown[] = []): Pick<SurveyAnswerReader, "read"> => ({
    read: async (input) => {
      seen.push(input);
      return { proposals, language: "en", usage: { provider: "openai", model: "scripted", latencyMs: 1 } };
    },
  });
  const run = (proposals: SurveyFillProposal[], seen?: unknown[]) => readSurveyRun(reader(proposals, seen), { definition: VISIT_SURVEY, turns, callDay: "2026-12-01", expected: scenario.reading! });

  it("gives the model the survey, the turns and the day, and finds the caller's answers in what the checks keep", async () => {
    const seen: unknown[] = [];
    const reading = await run([
      // The model misread the score. The keys in the transcript say 10.
      { key: "recommend", status: "answered", value: "1", quote: "[pressed 1] [pressed 0]" },
      { key: "improve", status: "answered", quote: "Nothing, it was great." },
      { key: "follow_up", status: "answered", value: "yes", quote: "[pressed 1]" },
    ], seen);
    expect(seen).toEqual([{ definition: VISIT_SURVEY, turns, callDay: "2026-12-01" }]);
    expect(reading).toMatchObject({ status: "completed", language: "en", differences: [], counts: { answered: 3, unverified: 0 } });
    expect(describeSurveyReading(reading)).toBe("right (completed, 3 answered)");
  });

  it("says what a reading lost to a quote the caller never said", async () => {
    const reading = await run([
      { key: "recommend", status: "answered", value: "10", quote: "[pressed 1] [pressed 0]" },
      { key: "improve", status: "answered", quote: "Nothing, everything was great." },
      { key: "follow_up", status: "answered", value: "yes", quote: "[pressed 1]" },
    ]);
    expect(reading.counts).toMatchObject({ answered: 2, unverified: 1 });
    expect(reading.differences).toEqual([`improve: nothing was kept, the caller answered "the caller's own words"`, "status: partial, the survey got to completed"]);
    expect(describeSurveyReading(reading)).toBe(`differs (partial, 2 answered, 1 thrown away for a quote the caller never said): improve: nothing was kept, the caller answered "the caller's own words"; status: partial, the survey got to completed`);
  });

  it("fails when the model's request does", async () => {
    await expect(readSurveyRun({ read: async () => { throw new Error("no key"); } }, { definition: VISIT_SURVEY, turns, callDay: "2026-12-01", expected: scenario.reading! })).rejects.toThrow("no key");
  });
});
