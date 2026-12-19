import { callOpening, demoSnapshot, nextSurveyQuestion, surveyClosing, surveyKeypadMayContinue, surveyKeypadValue, surveyLiveScript, surveyStartQuestions, validateSurveyDefinition, type SurveyAnswerState, type SurveyAnswerValue } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { findScenarios, SCENARIOS, type CallScenario } from "./scenarios";
import { WORDS } from "./survey-reading";
import { HEARD, scenarioSnapshot, SURVEY_SCENARIOS, VISIT_SURVEY } from "./survey-scenarios";

// What the receptionist says of the survey: its words, each of which a scenario may wait to hear or forbid.
const asks = VISIT_SURVEY.questions.map((question) => question.ask);
const closings = [VISIT_SURVEY.closing, ...VISIT_SURVEY.closings.map((closing) => closing.say)];
const spoken = [VISIT_SURVEY.opening, VISIT_SURVEY.purpose, VISIT_SURVEY.audience, ...asks, ...closings];

// A caller's line that isn't an answer: a question of their own, after which the receptionist asks again, or a wish to stop.
const ASIDE = Symbol("aside");
const STOP = Symbol("stop");
// What each caller's lines come to, line by line, in the types the survey takes.
const STEPS: Record<string, Array<SurveyAnswerValue | typeof ASIDE | typeof STOP>> = {
  "survey-spoken": [9, "Nothing really, it was all fine.", true],
  "survey-nothing-else": [8, "No, nothing else. That's all.", true],
  "survey-low-score": [3, true, "Shorter waits, I guess.", false],
  "survey-keypad": [10, "Nothing, it was great.", true],
  "survey-decline": [],
  "survey-stop": [7, STOP],
  "survey-question": [ASIDE, 8, "Nothing comes to mind.", true],
};

describe("the survey the scenarios bring", () => {
  it("could be published as it is", () => {
    expect(validateSurveyDefinition(VISIT_SURVEY)).toEqual([]);
  });

  it("is found by words nothing else in it has", () => {
    for (const [name, pattern] of Object.entries(HEARD)) expect(spoken.filter((text) => pattern.test(text)), name).toHaveLength(1);
    // Nor do the call's opening words have them: a caller who waits for a question must not hear it in the opening.
    const opening = callOpening(scenarioSnapshot(demoSnapshot, { survey: VISIT_SURVEY }));
    for (const [name, pattern] of Object.entries(HEARD)) expect(pattern.test(opening), name).toBe(false);
  });

  it("is in the script the voice model gets, with the keys for its score and its yes or no", () => {
    const { script } = surveyLiveScript(VISIT_SURVEY, { displayName: demoSnapshot.displayName, keypad: true, rotation: 0 });
    for (const text of [...asks, ...closings]) expect(script).toContain(text);
    expect(script).toContain("The caller may also press it on the keypad.");
    expect(script).toContain("The caller may also press 1 for yes or 2 for no.");
  });

  it("takes a 10 at once, and waits to see whether a 1 goes on to be one", () => {
    // What the keypad scenario presses: a 10 for the score, and a 1 for yes that counts only after the wait for another key.
    expect(surveyKeypadMayContinue(VISIT_SURVEY, "10")).toBe(false);
    expect(surveyKeypadMayContinue(VISIT_SURVEY, "1")).toBe(true);
  });
});

describe("a scenario's snapshot", () => {
  it("is the business's own without a survey", () => {
    expect(scenarioSnapshot(demoSnapshot, {})).toBe(demoSnapshot);
  });

  it("is the view of a receptionist that runs the scenario's survey: the survey, its opening and the notice", () => {
    const view = scenarioSnapshot({ ...demoSnapshot, recordingNotice: false }, { survey: VISIT_SURVEY });
    expect(view.survey).toMatchObject({ version: 1, definition: VISIT_SURVEY });
    expect(view.recordingNotice).toBe(true);
    const opening = callOpening(view);
    expect(opening.startsWith(VISIT_SURVEY.opening)).toBe(true);
    expect(opening.endsWith(surveyStartQuestions.en)).toBe(true);
    // The business's own greeting isn't said.
    expect(opening).not.toContain(demoSnapshot.greeting);
  });
});

describe("the scenarios to run", () => {
  it("are the default ones unless named, none of which runs a survey or presses a key", () => {
    expect(findScenarios([])).toBe(SCENARIOS);
    for (const scenario of SCENARIOS) {
      expect(scenario.survey, scenario.name).toBeUndefined();
      expect(scenario.lines.every((line) => "text" in line && !line.after), scenario.name).toBe(true);
    }
  });

  it("are every survey scenario for the name surveys, and one for its own name", () => {
    expect(findScenarios(["surveys"])).toEqual(SURVEY_SCENARIOS);
    expect(findScenarios(["survey-keypad", "goodbye"]).map((scenario) => scenario.name)).toEqual(["survey-keypad", "goodbye"]);
    expect(() => findScenarios(["survey-unknown"])).toThrow(/Unknown scenario "survey-unknown".*survey-spoken/);
    // A name the language gives every object is no group.
    expect(() => findScenarios(["constructor"])).toThrow(/Unknown scenario/);
  });

  it("are every package scenario for the name packages, each with packages to offer and the addresses to email", () => {
    const packages = findScenarios(["packages"]);
    expect(packages.map((scenario) => scenario.name)).toEqual(["package-asked", "package-correction", "package-declined", "package-missing", "package-link", "package-link-email", "package-typed-email"]);
    for (const scenario of packages) expect(scenario.packages?.length && scenario.sends, scenario.name).toBeTruthy();
    expect(packages.map((scenario) => scenario.sends)).toEqual([["sam.lee@example.com"], ["sam.lea@example.com"], [], [], [], ["sam.lee@example.com"], ["sam.lee@example.com"]]);
    // Only a call from the website chat's call button shows a link (docs/features/info-packages.md#show-a-link-during-a-website-call).
    expect(packages.map((scenario) => scenario.links)).toEqual([undefined, undefined, undefined, undefined, ["New patient package"], [], []]);
    expect(SCENARIOS.some((scenario) => scenario.packages)).toBe(false);
  });

  // docs/knowledge/architecture.md#give-links-in-answers
  it("have a web address scenario, by name only, whose text entry writes the address the receptionist may say only as the site's name", () => {
    const [scenario] = findScenarios(["web-address"]);
    const entry = scenario!.knowledgeSnippets?.[0];
    expect(entry?.content).toContain("https://www.mapleclinic.example/patients/travel-vaccines");
    // The demo business has no such entry of its own, so the eval adds it.
    expect(demoSnapshot.knowledgeSnippets?.some((snippet) => snippet.content.includes("http"))).toBe(false);
    expect(scenario!.mustSay?.some((pattern) => pattern.test("It's mapleclinic dot example, under Patients."))).toBe(true);
    for (const spokenAddress of ["https://www.mapleclinic.example/patients/travel-vaccines", "w w w dot mapleclinic dot example", "mapleclinic dot example slash patients"]) expect(scenario!.mustNotSay?.test(spokenAddress), spokenAddress).toBe(true);
    expect(scenario!.mustNotSay?.test("Look for the travel vaccine guide on mapleclinic dot example.")).toBe(false);
    expect(SCENARIOS.some((item) => item.knowledgeSnippets)).toBe(false);
  });

  it("have a name each, and steps for the test below", () => {
    const names = SURVEY_SCENARIOS.map((scenario) => scenario.name);
    expect(new Set(names).size).toBe(names.length);
    expect(Object.keys(STEPS).sort()).toEqual([...names].sort());
  });
});

describe.each(SURVEY_SCENARIOS)("the caller of $name", (scenario: CallScenario) => {
  const steps = STEPS[scenario.name] ?? [];
  const survey = scenario.survey!;

  it("waits for a survey's opening and closing, and expects the call to end", () => {
    expect(scenario.expect).toBe("ends");
    expect(scenario.opening).toBeTruthy();
    expect(scenario.greetingWaitMs).toBeGreaterThan(15_000);
    expect(scenario.endWithinMs).toBeGreaterThan(15_000);
    expect(scenario.lines).toHaveLength(steps.length);
  });

  it("answers the question the survey asks next, and hears the closing its answers bring", () => {
    const answers: Record<string, SurveyAnswerState> = {};
    let stopped = false;
    scenario.lines.forEach((line, index) => {
      const next = nextSurveyQuestion(survey, answers);
      // Every line waits for its question, and for no other one.
      expect(next, `line ${index + 1}`).toBeDefined();
      expect(line.after, `line ${index + 1}`).toBeDefined();
      expect(survey.questions.filter((question) => line.after!.test(question.ask)).map((question) => question.key), `line ${index + 1}`).toEqual([next!.key]);
      const step = steps[index]!;
      if (step === ASIDE) {
        expect("text" in line).toBe(true);
        return;
      }
      if (step === STOP) {
        expect(index).toBe(scenario.lines.length - 1);
        stopped = true;
        return;
      }
      // Keys give the answer the step names.
      if ("keys" in line) expect(surveyKeypadValue(next!, line.keys), `line ${index + 1}`).toBe(step);
      answers[next!.key] = { status: "answered", value: step };
    });

    const left = nextSurveyQuestion(survey, answers);
    // What the eval expects a reading of the run to find is what these lines come to: each answer, an open one
    // in whatever words the transcript has, and how far the survey got.
    expect(scenario.reading).toEqual({
      status: !left ? "completed" : Object.keys(answers).length ? "partial" : "declined",
      answers: Object.fromEntries(Object.entries(answers).map(([key, answer]) => [key, survey.questions.find((question) => question.key === key)!.type === "text" ? WORDS : answer.value])),
    });
    const forbidden = (text: string) => scenario.mustNotSay?.test(text) ?? false;
    if (!left) {
      // Every question that applies was answered: the closing for these answers is said, and no other.
      const closing = surveyClosing(survey, answers);
      expect(scenario.mustSay?.filter((pattern) => pattern.test(closing))).toHaveLength(1);
      expect(forbidden(closing)).toBe(false);
      for (const other of closings.filter((text) => text !== closing)) expect(forbidden(other), other).toBe(true);
      // A question the answers skip is never asked.
      for (const question of survey.questions.filter((entry) => !(entry.key in answers))) expect(forbidden(question.ask), question.key).toBe(true);
    } else {
      // The caller declined or stopped: the survey's closing isn't for them, and the question they stopped at was the last.
      expect(scenario.mustSay).toBeUndefined();
      expect(forbidden(survey.closing)).toBe(true);
      const unasked = stopped ? survey.questions.slice(survey.questions.indexOf(left) + 1) : [left];
      expect(unasked.length).toBeGreaterThan(0);
      for (const question of unasked) expect(forbidden(question.ask), question.key).toBe(true);
    }
    // Nothing the caller waits to hear is forbidden.
    for (const line of scenario.lines) expect(survey.questions.filter((question) => line.after!.test(question.ask) && forbidden(question.ask))).toEqual([]);
  });
});
