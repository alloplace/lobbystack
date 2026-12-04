import { describe, expect, it } from "vitest";

import {
  SURVEY_CHOICE_MAX_SYNONYMS,
  SURVEY_DEFAULT_MINUTES,
  SURVEY_KEY_PATTERN,
  SURVEY_MAX_CHOICES,
  SURVEY_MAX_CLOSINGS,
  SURVEY_MAX_MINUTES,
  SURVEY_MAX_QUESTIONS,
  SURVEY_OPENING_MAX_LENGTH,
  emptySurveyDefinition,
  isSurveyDate,
  isSurveyKey,
  readSurveyDefinition,
  sameSurveyDefinition,
  surveyKeyFrom,
  surveyOperatorsFor,
  surveyQuestionTakesKeypad,
  surveyQuestionTypes,
  validateSurveyDefinition,
  type SurveyDefinition,
  type SurveyIssue,
  type SurveyQuestion,
} from "./definition";
import { visitSurvey } from "./testing";

const issuesOf = (change: (definition: SurveyDefinition) => void): SurveyIssue[] => {
  const definition = visitSurvey();
  change(definition);
  return validateSurveyDefinition(definition);
};

const question = (definition: SurveyDefinition, key: string): SurveyQuestion => definition.questions.find((entry) => entry.key === key)!;

describe("reading a definition", () => {
  it("returns a stored definition unchanged, so a version reads back as it was saved", () => {
    expect(readSurveyDefinition(JSON.parse(JSON.stringify(visitSurvey())))).toEqual(visitSurvey());
  });

  it("gives an empty definition for anything that isn't one", () => {
    for (const input of [null, undefined, "text", 7, [], { questions: "none" }]) {
      expect(readSurveyDefinition(input)).toEqual(emptySurveyDefinition());
    }
    expect(emptySurveyDefinition().maxMinutes).toBe(SURVEY_DEFAULT_MINUTES);
  });

  it("trims text, joins runs of white space and drops what it doesn't know", () => {
    const read = readSurveyDefinition({
      purpose: "  Why  you\ncame ",
      opening: 12,
      maxMinutes: 4.4,
      secret: "x",
      questions: [{ key: " visit ", label: " Visit ", ask: "How was\n your visit? ", type: "essay", required: "yes", keypad: 1, extra: true, choices: [{ key: "a", label: " A ", synonyms: [" one ", "", 3] }] }],
      closings: [{ when: { question: "visit", operator: "sounds_like", value: " bad " }, say: " Sorry. " }, { say: "No condition" }, "nonsense"],
    });
    expect(read).toEqual({
      ...emptySurveyDefinition(),
      purpose: "Why you came",
      maxMinutes: 4,
      questions: [{ key: "visit", label: "Visit", ask: "How was your visit?", type: "text", required: false, choices: [{ key: "a", label: "A", synonyms: ["one"] }] }],
      // An unknown comparison reads as "answered", which takes no value.
      closings: [{ when: { question: "visit", operator: "answered" }, say: "Sorry." }],
    });
  });

  it("splits a choice's other words at their commas, as the editor's field writes them", () => {
    const read = readSurveyDefinition({ questions: [{ key: "order", type: "single_choice", choices: [{ key: "yes", label: "Yes", synonyms: ["yes, please", " sure ,, of  course ", ","] }] }] });
    expect(read.questions[0]!.choices).toEqual([{ key: "yes", label: "Yes", synonyms: ["yes", "please", "sure", "of course"] }]);
    // Read again, it is the same: what was saved is what the editor shows.
    expect(readSurveyDefinition(read)).toEqual(read);
  });

  it("keeps a condition's value in its own type", () => {
    const read = readSurveyDefinition({ questions: [{ key: "q", onlyIf: { question: "a", operator: "equals", value: true } }, { key: "r", onlyIf: { question: "a", operator: "at_most", value: 6 } }, { key: "s", onlyIf: { question: "a", operator: "equals", value: " eat_in " } }, { key: "t", onlyIf: { question: "a", operator: "equals", value: { no: 1 } } }] });
    expect(read.questions.map((entry) => entry.onlyIf)).toEqual([
      { question: "a", operator: "equals", value: true },
      { question: "a", operator: "at_most", value: 6 },
      { question: "a", operator: "equals", value: "eat_in" },
      { question: "a", operator: "equals" },
    ]);
  });
});

describe("comparing two definitions", () => {
  /** A JSON value with its objects' keys in the opposite order, as a database may return them. */
  const reordered = (value: unknown): unknown => Array.isArray(value)
    ? value.map(reordered)
    : typeof value === "object" && value !== null
      ? Object.fromEntries(Object.entries(value).reverse().map(([key, entry]) => [key, reordered(entry)]))
      : value;

  it("takes them for the same whatever order their keys come in", () => {
    const stored = reordered(visitSurvey());
    expect(JSON.stringify(stored)).not.toBe(JSON.stringify(visitSurvey()));
    expect(sameSurveyDefinition(stored, visitSurvey())).toBe(true);
    expect(sameSurveyDefinition({}, emptySurveyDefinition())).toBe(true);
  });

  it("tells a changed word, a moved question and a moved choice apart", () => {
    const survey = visitSurvey();
    expect(sameSurveyDefinition(survey, { ...survey, closing: "Thanks." })).toBe(false);
    expect(sameSurveyDefinition(survey, { ...survey, questions: [...survey.questions].reverse() })).toBe(false);
    const order = survey.questions.find((question) => question.key === "order")!;
    const moved = { ...survey, questions: survey.questions.map((question) => question === order ? { ...order, choices: [...order.choices!].reverse() } : question) };
    expect(sameSurveyDefinition(survey, moved)).toBe(false);
  });
});

describe("checking a definition", () => {
  it("finds nothing wrong with a complete survey", () => {
    expect(validateSurveyDefinition(visitSurvey())).toEqual([]);
  });

  it("asks for everything a new survey still lacks", () => {
    expect(validateSurveyDefinition(emptySurveyDefinition())).toEqual([
      { path: "purpose", code: "required" },
      { path: "opening", code: "required" },
      { path: "audience", code: "required" },
      { path: "closing", code: "required" },
      { path: "questions", code: "too_few", limit: 1 },
    ]);
  });

  it("limits the texts, the minutes and the number of questions and closings", () => {
    expect(issuesOf((definition) => { definition.opening = "a".repeat(SURVEY_OPENING_MAX_LENGTH + 1); })).toEqual([{ path: "opening", code: "too_long", limit: SURVEY_OPENING_MAX_LENGTH }]);
    for (const minutes of [0, SURVEY_MAX_MINUTES + 1, 2.5, Number.NaN]) {
      expect(issuesOf((definition) => { definition.maxMinutes = minutes; })).toEqual([{ path: "maxMinutes", code: "invalid", limit: SURVEY_MAX_MINUTES }]);
    }
    expect(issuesOf((definition) => {
      definition.questions = Array.from({ length: SURVEY_MAX_QUESTIONS + 1 }, (_, index) => ({ key: `q${index}`, label: `Question ${index}`, ask: "Anything to add?", type: "text" as const, required: false }));
      definition.closings = [];
    })).toEqual([{ path: "questions", code: "too_many", limit: SURVEY_MAX_QUESTIONS }]);
    expect(issuesOf((definition) => {
      definition.closings = Array.from({ length: SURVEY_MAX_CLOSINGS + 1 }, () => ({ when: { question: "recommend", operator: "answered" as const }, say: "Thanks." }));
    })).toEqual([{ path: "closings", code: "too_many", limit: SURVEY_MAX_CLOSINGS }]);
  });

  it("wants a key, a label and wording on every question, and no key twice", () => {
    expect(issuesOf((definition) => { Object.assign(definition.questions[2]!, { key: "", label: "", ask: "" }); })).toEqual([
      { path: "questions.2.key", code: "required" },
      { path: "questions.2.label", code: "required" },
      { path: "questions.2.ask", code: "required" },
    ]);
    for (const key of ["Service", "1st", "has space", "a".repeat(41), "tiret-ici"]) {
      expect(issuesOf((definition) => { definition.questions[2]!.key = key; })).toEqual([{ path: "questions.2.key", code: "invalid" }]);
    }
    expect(issuesOf((definition) => { definition.questions[3]!.key = "service"; })).toEqual([{ path: "questions.3.key", code: "duplicate" }]);
  });

  it("takes no key that every object already has a property of", () => {
    // Answers are kept by key in plain objects, where `constructor` is there before anyone answered.
    expect(issuesOf((definition) => { definition.questions[7]!.key = "constructor"; })).toEqual([{ path: "questions.7.key", code: "invalid" }]);
    expect(issuesOf((definition) => { question(definition, "order").choices![2]!.key = "constructor"; })).toEqual([{ path: "questions.4.choices.2.key", code: "invalid" }]);
    expect(isSurveyKey("constructor")).toBe(false);
    expect(["constructor_2", "construct", "to_string", "value_of"].every(isSurveyKey)).toBe(true);
  });

  it("wants two to ten choices on a choice question, each with its own key and label", () => {
    expect(issuesOf((definition) => { question(definition, "order").choices = [{ key: "eat_in", label: "Eat in", synonyms: [] }]; })).toEqual([{ path: "questions.4.choices", code: "too_few", limit: 2 }]);
    expect(issuesOf((definition) => { delete question(definition, "liked").choices; })).toEqual([{ path: "questions.5.choices", code: "too_few", limit: 2 }]);
    expect(issuesOf((definition) => {
      question(definition, "liked").choices = Array.from({ length: SURVEY_MAX_CHOICES + 1 }, (_, index) => ({ key: `c${index}`, label: `Choice ${index}`, synonyms: [] }));
    })).toEqual([{ path: "questions.5.choices", code: "too_many", limit: SURVEY_MAX_CHOICES }]);
    expect(issuesOf((definition) => {
      question(definition, "order").choices = [{ key: "eat_in", label: "Eat in", synonyms: [] }, { key: "eat_in", label: "eat IN", synonyms: [] }, { key: "", label: "", synonyms: [] }, { key: "Bad Key", label: "Fine", synonyms: Array.from({ length: SURVEY_CHOICE_MAX_SYNONYMS + 1 }, () => "x".repeat(41)) }];
    }).map(({ path, code }) => `${path}: ${code}`)).toEqual([
      "questions.4.choices.1.key: duplicate",
      "questions.4.choices.1.label: duplicate",
      "questions.4.choices.2.key: required",
      "questions.4.choices.2.label: required",
      "questions.4.choices.3.key: invalid",
      "questions.4.choices.3.synonyms: too_many",
      ...Array.from({ length: SURVEY_CHOICE_MAX_SYNONYMS + 1 }, (_, index) => `questions.4.choices.3.synonyms.${index}: too_long`),
    ]);
  });

  it("refuses another word that names another choice too, by its label or one of its other words", () => {
    const paths = (change: (definition: SurveyDefinition) => void) => issuesOf(change).map(({ path, code }) => `${path}: ${code}`);
    // "take away" is the second choice's label, whatever the capitals and the spacing.
    expect(paths((definition) => { question(definition, "order").choices![0]!.synonyms = ["dine in", "TAKE  away"]; })).toEqual(["questions.4.choices.0.synonyms.1: duplicate"]);
    // The same word on two choices is marked on both: neither is the one to keep.
    expect(paths((definition) => { question(definition, "order").choices![2]!.synonyms = ["To Go"]; })).toEqual(["questions.4.choices.1.synonyms.0: duplicate", "questions.4.choices.2.synonyms.0: duplicate"]);
    // A choice may repeat its own label or word, and a word may be another choice's key, which no answer is read by first.
    expect(paths((definition) => { question(definition, "order").choices![0]!.synonyms = ["eat in", "stayed", "stayed", "delivery_2"]; })).toEqual([]);
    expect(paths((definition) => { question(definition, "order").choices![0]!.synonyms = ["take_away"]; })).toEqual([]);
  });

  it("refuses choices, a range, scale labels, the keypad and the consent role where the type has no use for them", () => {
    expect(issuesOf((definition) => { Object.assign(question(definition, "service"), { choices: [{ key: "a", label: "A", synonyms: [] }], rotateChoices: true, min: 1, lowLabel: "bad" }); }).filter((issue) => issue.path.startsWith("questions.2"))).toEqual([
      { path: "questions.2.choices", code: "choices_not_allowed" },
      { path: "questions.2.rotateChoices", code: "choices_not_allowed" },
      { path: "questions.2.min", code: "range_not_allowed" },
    ]);
    expect(issuesOf((definition) => { Object.assign(question(definition, "party"), { min: 10, max: 2, highLabel: "many" }); })).toEqual([
      { path: "questions.6.min", code: "range_invalid" },
      { path: "questions.6.lowLabel", code: "scale_labels_not_allowed" },
    ]);
    expect(issuesOf((definition) => { question(definition, "next_visit").keypad = true; })).toEqual([{ path: "questions.7.keypad", code: "keypad_not_allowed" }]);
    expect(issuesOf((definition) => { question(definition, "liked").keypad = true; })).toEqual([{ path: "questions.5.keypad", code: "keypad_not_allowed" }]);
    expect(issuesOf((definition) => { question(definition, "service").role = "follow_up_consent"; })).toEqual([
      { path: "questions.2.role", code: "role_not_allowed" },
      { path: "questions.8.role", code: "duplicate" },
    ]);
  });

  it("lets nine choices take the keypad and not ten", () => {
    const choices = (count: number) => Array.from({ length: count }, (_, index) => ({ key: `c${index}`, label: `Choice ${index}`, synonyms: [] }));
    expect(surveyQuestionTakesKeypad({ type: "single_choice", choices: choices(9) })).toBe(true);
    expect(surveyQuestionTakesKeypad({ type: "single_choice", choices: choices(10) })).toBe(false);
    expect(surveyQuestionTypes.filter((type) => surveyQuestionTakesKeypad({ type }))).toEqual(["number", "yes_no", "single_choice", "rating", "nps"]);
  });

  it("lets a question depend only on an earlier one, compared the way its type takes", () => {
    const onlyIf = (condition: NonNullable<SurveyQuestion["onlyIf"]>) => issuesOf((definition) => { question(definition, "first_visit").onlyIf = condition; });
    expect(onlyIf({ question: "service", operator: "at_least", value: 4 })).toEqual([]);
    expect(onlyIf({ question: "", operator: "answered" })).toEqual([{ path: "questions.3.onlyIf.question", code: "required" }]);
    expect(onlyIf({ question: "order", operator: "equals", value: "delivery" })).toEqual([{ path: "questions.3.onlyIf.question", code: "not_earlier" }]);
    expect(onlyIf({ question: "first_visit", operator: "equals", value: true })).toEqual([{ path: "questions.3.onlyIf.question", code: "not_earlier" }]);
    expect(onlyIf({ question: "nothing", operator: "answered" })).toEqual([{ path: "questions.3.onlyIf.question", code: "unknown_question" }]);
    expect(onlyIf({ question: "service", operator: "includes", value: "x" })).toEqual([{ path: "questions.3.onlyIf.operator", code: "operator_not_allowed" }]);
    expect(onlyIf({ question: "service", operator: "at_least" })).toEqual([{ path: "questions.3.onlyIf.value", code: "required" }]);
    expect(onlyIf({ question: "service", operator: "at_least", value: 6 })).toEqual([{ path: "questions.3.onlyIf.value", code: "value_invalid" }]);
    expect(onlyIf({ question: "recommend", operator: "equals", value: 10.5 })).toEqual([{ path: "questions.3.onlyIf.value", code: "value_invalid" }]);
    expect(onlyIf({ question: "why_low", operator: "equals", value: "slow" })).toEqual([{ path: "questions.3.onlyIf.operator", code: "operator_not_allowed" }]);
  });

  it("checks a closing's condition against every question, and its words", () => {
    const closing = (when: SurveyDefinition["closings"][number]["when"], say = "Sorry.") => issuesOf((definition) => { definition.closings = [{ when, say }]; });
    expect(closing({ question: "follow_up", operator: "equals", value: true })).toEqual([]);
    expect(closing({ question: "order", operator: "equals", value: "eat_in" })).toEqual([]);
    expect(closing({ question: "order", operator: "equals", value: "drive_through" })).toEqual([{ path: "closings.0.when.value", code: "value_invalid" }]);
    expect(closing({ question: "liked", operator: "excludes", value: "coffee" })).toEqual([]);
    expect(closing({ question: "next_visit", operator: "within_days", value: 30 })).toEqual([]);
    expect(closing({ question: "next_visit", operator: "within_days", value: -1 })).toEqual([{ path: "closings.0.when.value", code: "value_invalid" }]);
    expect(closing({ question: "next_visit", operator: "at_least", value: "2027-02-30" })).toEqual([{ path: "closings.0.when.value", code: "value_invalid" }]);
    expect(closing({ question: "gone", operator: "answered" }, "")).toEqual([{ path: "closings.0.say", code: "required" }, { path: "closings.0.when.question", code: "unknown_question" }]);
  });

  it("offers each type the comparisons that make sense for it", () => {
    expect(surveyOperatorsFor("text")).toEqual(["answered", "not_answered"]);
    expect(surveyOperatorsFor("multiple_choice")).toEqual(["includes", "excludes", "answered", "not_answered"]);
    expect(surveyOperatorsFor("date")).toEqual(["at_least", "at_most", "within_days", "answered", "not_answered"]);
    for (const type of surveyQuestionTypes) expect(surveyOperatorsFor(type)).toEqual(expect.arrayContaining(["answered", "not_answered"]));
  });
});

describe("dates and keys", () => {
  it("takes only real calendar dates written as YYYY-MM-DD", () => {
    expect(["2026-12-01", "2028-02-29"].every(isSurveyDate)).toBe(true);
    expect(["2026-02-30", "2027-02-29", "2026-13-01", "26-12-01", "2026-12-1", "tomorrow", "", 20261201, null].some(isSurveyDate)).toBe(false);
    // JavaScript has a year 0000 and PostgreSQL has none, so a date there would fail the query that compares with it.
    expect(isSurveyDate("0000-01-01")).toBe(false);
    expect(isSurveyDate("0000-12-31")).toBe(false);
    expect(isSurveyDate("0001-01-01")).toBe(true);
  });

  it("makes a key from a label, numbered when it's taken", () => {
    expect(surveyKeyFrom("How likely to recommend?")).toBe("how_likely_to_recommend");
    expect(surveyKeyFrom("Qualité du café")).toBe("qualite_du_cafe");
    expect(surveyKeyFrom("5 stars", [], "choice")).toBe("choice_5_stars");
    expect(surveyKeyFrom("???")).toBe("question");
    expect(surveyKeyFrom("Service", ["service", "service_2"])).toBe("service_3");
    // A label that would give a key no question may have gets the next one.
    expect(surveyKeyFrom("Constructor")).toBe("constructor_2");
    expect(surveyKeyFrom("Constructor", ["constructor_2"], "choice")).toBe("constructor_3");
    const long = surveyKeyFrom("a very long label that goes on and on well past forty characters in all");
    expect(long).toMatch(SURVEY_KEY_PATTERN);
    expect(surveyKeyFrom("a very long label that goes on and on well past forty characters in all", [long])).toMatch(SURVEY_KEY_PATTERN);
  });
});
