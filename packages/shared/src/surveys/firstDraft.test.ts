import { describe, expect, it } from "vitest";

import { emptySurveyDefinition, validateSurveyDefinition, SURVEY_MAX_QUESTIONS, SURVEY_OPENING_MAX_LENGTH } from "./definition";
import {
  readSurveyFirstDraftSource,
  surveyDraftHasContent,
  surveyFirstDraftFrom,
  surveyFirstDraftSourceFits,
  SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH,
  SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH,
} from "./firstDraft";

/** What a careful model proposes for a café's visit survey. */
const proposal = () => ({
  purpose: "To hear how your visit went",
  audience: "The café's manager",
  opening: "Thanks for taking our short visit survey.",
  closing: "That's everything. Thank you for your time.",
  minutes: 3,
  questions: [
    { label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, choices: null, min: null, max: null, lowLabel: "Not at all likely", highLabel: "Extremely likely", followUpConsent: false },
    { label: "Main reason", ask: "What is the main reason for your score?", type: "text", required: false, choices: null, min: null, max: null, lowLabel: null, highLabel: null, followUpConsent: false },
    { label: "What you had", ask: "Did you have coffee, food or both?", type: "single_choice", required: false, choices: ["Coffee", "Food", "Both"], min: null, max: null, lowLabel: null, highLabel: null, followUpConsent: false },
    { label: "Wait", ask: "About how many minutes did you wait?", type: "number", required: false, choices: null, min: 0, max: 120, lowLabel: null, highLabel: null, followUpConsent: false },
    { label: "Call back", ask: "May the manager call you about your visit?", type: "yes_no", required: false, choices: null, min: null, max: null, lowLabel: null, highLabel: null, followUpConsent: true },
  ],
});

const question = (values: Record<string, unknown>) => ({ label: "Visit", ask: "How was your visit?", type: "text", required: false, ...values });
const only = (values: Record<string, unknown>) => surveyFirstDraftFrom({ questions: [question(values)] }).draft.questions[0]!;
const codes = (draft: Parameters<typeof validateSurveyDefinition>[0]) => validateSurveyDefinition(draft).map((issue) => `${issue.path}:${issue.code}`);

describe("the words a first draft is written from", () => {
  it("keeps a pasted list a list, with the space around its lines gone", () => {
    expect(readSurveyFirstDraftSource("  1. How was   your visit? \r\n\t2. Would you come back?\r\n\r\n\r\n\r\nThanks!  ")).toBe("1. How was your visit?\n2. Would you come back?\n\nThanks!");
    expect(readSurveyFirstDraftSource("one\rtwo")).toBe("one\ntwo");
  });

  it("reads anything that isn't text as nothing, and drops a character that ends the text for some readers", () => {
    for (const value of [undefined, null, 5, ["How was your visit?"], { source: "x" }]) expect(readSurveyFirstDraftSource(value)).toBe("");
    expect(readSurveyFirstDraftSource("How was\u0000 your visit?")).toBe("How was your visit?");
  });

  it("takes neither a word nor a book", () => {
    expect(surveyFirstDraftSourceFits("x".repeat(SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH - 1))).toBe(false);
    expect(surveyFirstDraftSourceFits("x".repeat(SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH))).toBe(true);
    expect(surveyFirstDraftSourceFits("x".repeat(SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH))).toBe(true);
    expect(surveyFirstDraftSourceFits("x".repeat(SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH + 1))).toBe(false);
    expect([SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH, SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH]).toEqual([10, 6_000]);
  });
});

describe("a first draft from a model's proposal", () => {
  it("is a survey that can be published as it is, with keys made from the short names", () => {
    const { draft, omitted } = surveyFirstDraftFrom(proposal());
    expect(omitted).toBe(0);
    expect(validateSurveyDefinition(draft)).toEqual([]);
    expect(draft).toEqual({
      format: 1,
      purpose: "To hear how your visit went",
      opening: "Thanks for taking our short visit survey.",
      audience: "The café's manager",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      maxMinutes: 3,
      questions: [
        { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, lowLabel: "Not at all likely", highLabel: "Extremely likely" },
        { key: "main_reason", label: "Main reason", ask: "What is the main reason for your score?", type: "text", required: false },
        {
          key: "what_you_had",
          label: "What you had",
          ask: "Did you have coffee, food or both?",
          type: "single_choice",
          required: false,
          choices: [{ key: "coffee", label: "Coffee", synonyms: [] }, { key: "food", label: "Food", synonyms: [] }, { key: "both", label: "Both", synonyms: [] }],
        },
        { key: "wait", label: "Wait", ask: "About how many minutes did you wait?", type: "number", required: false, min: 0, max: 120 },
        { key: "call_back", label: "Call back", ask: "May the manager call you about your visit?", type: "yes_no", required: false, role: "follow_up_consent" },
      ],
    });
  });

  it("gives every question a key of its own, whatever the proposal calls them", () => {
    const { draft } = surveyFirstDraftFrom({ questions: [question({}), question({}), question({ label: "" }), question({ label: "", ask: "And the food?" }), question({ label: "2024 visit", key: "recommend" })] });
    expect(draft.questions.map((entry) => entry.key)).toEqual(["visit", "visit_2", "question", "question_2", "question_2024_visit"]);
  });

  it("tidies the text and takes an unknown type for an open answer", () => {
    const { draft } = surveyFirstDraftFrom({ purpose: "  To hear \n how it went ", opening: 5, questions: [question({ label: " Visit  today ", ask: "How was\tyour visit? ", type: "essay", required: "yes" })] });
    expect(draft.purpose).toBe("To hear how it went");
    expect(draft.opening).toBe("");
    expect(draft.questions).toEqual([{ key: "visit_today", label: "Visit today", ask: "How was your visit?", type: "text", required: false }]);
  });

  it("names each choice once, by its name or by an object's label, and makes its key", () => {
    expect(only({ type: "multiple_choice", choices: [" Price ", "price", "", null, { label: "The wait" }, { name: "Food" }, 7, "Something else"] }).choices).toEqual([
      { key: "price", label: "Price", synonyms: [] },
      { key: "the_wait", label: "The wait", synonyms: [] },
      { key: "something_else", label: "Something else", synonyms: [] },
    ]);
    // Names that give the same key still get keys of their own.
    expect(only({ type: "single_choice", choices: ["A+", "A-", "5", "5 stars"] }).choices?.map((choice) => choice.key)).toEqual(["a", "a_2", "choice_5", "choice_5_stars"]);
  });

  it("drops what a question's type has no use for", () => {
    expect(only({ type: "text", choices: ["Yes", "No"], min: 1, max: 5, lowLabel: "Bad", highLabel: "Good" })).toEqual({ key: "visit", label: "Visit", ask: "How was your visit?", type: "text", required: false });
    expect(only({ type: "rating", choices: ["Yes", "No"], min: 1, max: 5, lowLabel: " Bad ", highLabel: "" })).toEqual({ key: "visit", label: "Visit", ask: "How was your visit?", type: "rating", required: false, lowLabel: "Bad" });
    expect(only({ type: "number", choices: ["Yes"], min: 0, max: Number.NaN, lowLabel: "Bad" })).toEqual({ key: "visit", label: "Visit", ask: "How was your visit?", type: "number", required: false, min: 0 });
    // A setting the proposal can't give is never taken from it.
    expect(only({ type: "single_choice", choices: ["Yes", "No"], keypad: true, sensitive: true, rotateChoices: true, onlyIf: { question: "x", operator: "answered" }, role: "follow_up_consent" })).toEqual({
      key: "visit", label: "Visit", ask: "How was your visit?", type: "single_choice", required: false, choices: [{ key: "yes", label: "Yes", synonyms: [] }, { key: "no", label: "No", synonyms: [] }],
    });
  });

  it("lets one yes or no question ask whether the team may follow up: the first the proposal marks", () => {
    const { draft } = surveyFirstDraftFrom({ questions: [
      question({ label: "Score", type: "nps", followUpConsent: true }),
      question({ label: "Came before", type: "yes_no", followUpConsent: false }),
      question({ label: "Call back", type: "yes_no", followUpConsent: true }),
      question({ label: "Email", type: "yes_no", followUpConsent: true }),
    ] });
    expect(draft.questions.map((entry) => entry.role)).toEqual([undefined, undefined, "follow_up_consent", undefined]);
    expect(validateSurveyDefinition({ ...draft, purpose: "p", opening: "o", audience: "a", closing: "c" })).toEqual([]);
  });

  it("leaves out an entry that is no question", () => {
    const { draft, omitted } = surveyFirstDraftFrom({ questions: [null, "How was your visit?", {}, { type: "nps" }, question({ label: "", ask: "" }), question({ label: "Score", ask: "" }), question({ label: "", ask: "Anything else?" })] });
    expect(draft.questions.map((entry) => [entry.label, entry.ask])).toEqual([["Score", ""], ["", "Anything else?"]]);
    expect(omitted).toBe(0);
  });

  it("keeps as many questions as a survey takes, in their order, and counts the rest", () => {
    const many = Array.from({ length: SURVEY_MAX_QUESTIONS + 3 }, (_, index) => question({ label: `Topic ${index + 1}` }));
    // An empty entry is no question, so it neither takes a place nor counts as left out.
    const { draft, omitted } = surveyFirstDraftFrom({ questions: [...many.slice(0, 2), {}, ...many.slice(2), {}] });
    expect(draft.questions).toHaveLength(SURVEY_MAX_QUESTIONS);
    expect(draft.questions.at(-1)?.label).toBe(`Topic ${SURVEY_MAX_QUESTIONS}`);
    expect(omitted).toBe(3);
    // A follow-up question past the last place isn't the one that asks.
    const late = surveyFirstDraftFrom({ questions: [...many.slice(0, SURVEY_MAX_QUESTIONS), question({ label: "Call back", type: "yes_no", followUpConsent: true })] });
    expect(late.draft.questions.some((entry) => entry.role)).toBe(false);
    expect(late.omitted).toBe(1);
  });

  it("keeps the minutes within what a survey may take, and works them out when the proposal gives none", () => {
    const minutes = (given: unknown, questions = 1) => surveyFirstDraftFrom({ minutes: given, questions: Array.from({ length: questions }, (_, index) => question({ label: `Topic ${index + 1}` })) }).draft.maxMinutes;
    expect([minutes(4), minutes(2.4), minutes(2.5), minutes(0), minutes(-3), minutes(40)]).toEqual([4, 2, 3, 1, 1, 15]);
    // Half a minute a question, a minute at least.
    expect([minutes(undefined, 0), minutes("3", 1), minutes(null, 5), minutes(Number.NaN, 8), minutes(Number.POSITIVE_INFINITY, 20)]).toEqual([1, 1, 3, 4, 10]);
  });

  it("leaves what is wrong for the editor to mark, and cuts nothing short", () => {
    const long = "x".repeat(SURVEY_OPENING_MAX_LENGTH + 1);
    const { draft } = surveyFirstDraftFrom({ ...proposal(), opening: long, questions: [question({ type: "single_choice", choices: ["Only one"] }), question({ label: "Guests", type: "number", min: 9, max: 2 }), question({ label: "", ask: "Anything else?" })] });
    expect(draft.opening).toBe(long);
    expect(codes(draft)).toEqual(["opening:too_long", "questions.0.choices:too_few", "questions.1.min:range_invalid", "questions.2.label:required"]);
  });

  it("has no closing by answer and no question that depends on another, whatever the proposal holds", () => {
    const { draft } = surveyFirstDraftFrom({ ...proposal(), closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "Sorry." }], questions: [question({ onlyIf: { question: "recommend", operator: "at_most", value: 6 } })] });
    expect(draft.closings).toEqual([]);
    expect(draft.questions[0]).not.toHaveProperty("onlyIf");
  });

  it("makes an empty draft of anything that is no proposal, and never throws", () => {
    for (const value of [undefined, null, "a survey", 7, [], [proposal()], { questions: "none" }, { questions: [[], [[]], 3] }]) {
      expect(surveyFirstDraftFrom(value)).toEqual({ draft: { ...emptySurveyDefinition(), maxMinutes: 1 }, omitted: 0 });
    }
  });
});

describe("whether a draft holds anything a first draft would replace", () => {
  it("is so for wording, a question or a closing by answer, and not for an empty draft", () => {
    const empty = emptySurveyDefinition();
    expect(surveyDraftHasContent(empty)).toBe(false);
    expect(surveyDraftHasContent({ ...empty, maxMinutes: 9, opening: "   " })).toBe(false);
    for (const field of ["purpose", "opening", "audience", "closing"] as const) expect(surveyDraftHasContent({ ...empty, [field]: "Thanks." })).toBe(true);
    expect(surveyDraftHasContent(surveyFirstDraftFrom({ questions: [question({})] }).draft)).toBe(true);
    expect(surveyDraftHasContent({ ...empty, closings: [{ when: { question: "recommend", operator: "answered" }, say: "" }] })).toBe(true);
  });
});
