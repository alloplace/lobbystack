// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { emptySurveyDefinition, surveyIssueCodes, validateSurveyDefinition, type SurveyDefinition, type SurveyIssue, type SurveyQuestion } from "@lobbystack/shared";

import en from "../../../public/locales/en/surveys.json";
import { SurveyFieldIssue, SurveyIssuesProvider, SurveyIssuesSummary, surveyIssueLine, surveyIssueMessageKey, surveyIssuePlace, surveyIssueText, useSurveyIssue } from "./survey-issues";
import { visitDraft } from "./survey-testing";

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: "en", defaultNS: "surveys", interpolation: { escapeValue: false }, resources: { en: { surveys: en } } });
});
afterEach(cleanup);

const t = (key: string, options: Record<string, string | number>) => i18n.t(key, options);
const long = (length: number) => "x".repeat(length);
const question = (key: string, values: Partial<SurveyQuestion> = {}): SurveyQuestion => ({ key, label: key, ask: `Ask ${key}?`, type: "text", required: false, ...values });
const choice = (key: string, values: Partial<{ label: string; synonyms: string[] }> = {}) => ({ key, label: key, synonyms: [], ...values });
const withQuestions = (questions: SurveyQuestion[], values: Partial<SurveyDefinition> = {}): SurveyDefinition => ({ ...visitDraft(), closings: [], questions, ...values });

/** Drafts that between them are wrong in every way validateSurveyDefinition reports. */
const brokenDrafts: SurveyDefinition[] = [
  emptySurveyDefinition(),
  { ...visitDraft(), purpose: long(201), opening: long(401), audience: long(121), closing: long(301), maxMinutes: 0 },
  withQuestions(Array.from({ length: 21 }, (_, index) => question(`q${index}`))),
  withQuestions([question("score", { type: "nps" })], { closings: Array.from({ length: 6 }, () => ({ when: { question: "score", operator: "at_most" as const, value: 6 }, say: "Sorry." })) }),
  withQuestions([question("score", { type: "nps" })], { closings: [{ when: { question: "gone", operator: "answered" }, say: "" }, { when: { question: "score", operator: "at_most", value: 6 }, say: long(301) }] }),
  withQuestions([question(""), question("Bad Key"), question("same"), question("same"), question("empty", { label: "", ask: "" }), question("wordy", { label: long(81), ask: long(301) })]),
  withQuestions([
    question("text_with_choices", { choices: [choice("a"), choice("b")], rotateChoices: true }),
    question("one_choice", { type: "single_choice", choices: [choice("only")] }),
    question("many_choices", { type: "single_choice", choices: Array.from({ length: 11 }, (_, index) => choice(`c${index}`)) }),
    question("bad_choices", {
      type: "multiple_choice",
      choices: [choice(""), choice("Bad Key"), choice("twin"), choice("twin", { label: "other" }), choice("unnamed", { label: "" }), choice("wordy", { label: long(61) }), choice("first", { label: "Same" }), choice("second", { label: "same" }), choice("chatty", { synonyms: Array.from({ length: 9 }, (_, index) => `word ${index}`) }), choice("long_word", { synonyms: [long(41), "Chatty"] })],
    }),
  ]),
  withQuestions([
    question("text_with_range", { min: 1 }),
    question("upside_down", { type: "number", min: 5, max: 1 }),
    question("text_with_ends", { lowLabel: "low" }),
    question("long_ends", { type: "rating", lowLabel: long(61), highLabel: long(61) }),
    question("text_with_keypad", { keypad: true }),
    question("text_with_consent", { role: "follow_up_consent" }),
    question("consent", { type: "yes_no", role: "follow_up_consent" }),
    question("consent_again", { type: "yes_no", role: "follow_up_consent" }),
  ]),
  withQuestions([
    question("no_question", { onlyIf: { question: "", operator: "answered" } }),
    question("gone_question", { onlyIf: { question: "gone", operator: "answered" } }),
    question("later_question", { onlyIf: { question: "score", operator: "answered" } }),
    question("score", { type: "nps" }),
    question("words"),
    question("wrong_comparison", { onlyIf: { question: "words", operator: "equals", value: "x" } }),
    question("no_value", { onlyIf: { question: "score", operator: "at_most" } }),
    question("wrong_value", { onlyIf: { question: "score", operator: "at_most", value: 42 } }),
  ]),
];

const everyIssue = (): SurveyIssue[] => brokenDrafts.flatMap((draft) => validateSurveyDefinition(draft));

function sentence(key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => (typeof node === "object" && node !== null ? (node as Record<string, unknown>)[part] : undefined), en);
}

describe("the sentences for what a draft still needs", () => {
  it("has one for everything the checks report, with the limit it names", () => {
    const issues = everyIssue();
    // The drafts above are wrong in every way there is a code for.
    expect([...new Set(issues.map((issue) => issue.code))].sort()).toEqual([...surveyIssueCodes].sort());
    for (const issue of issues) {
      const where = `${issue.path}:${issue.code}`;
      const key = surveyIssueMessageKey(issue);
      expect(key, where).not.toBe("issues.other");
      expect(typeof sentence(key), `${where} names ${key}`).toBe("string");
      const text = surveyIssueText(issue, t);
      expect(text, where).not.toMatch(/\{\{|\}\}/);
      if (issue.limit !== undefined && String(sentence(key)).includes("{{limit}}")) expect(text, where).toContain(String(issue.limit));
    }
  });

  it("says that another word names another choice too", () => {
    const issue = everyIssue().find((entry) => entry.path.endsWith(".synonyms.1") && entry.code === "duplicate");
    expect(issue).toBeDefined();
    expect(surveyIssueText(issue!, t)).toBe(en.issues.synonymDuplicate);
  });

  it("falls back to a general sentence for a check it doesn't know", () => {
    const unknown = { path: "questions.0.somethingNew", code: "invalid" } as SurveyIssue;
    expect(surveyIssueMessageKey(unknown)).toBe("issues.other");
    expect(surveyIssueText(unknown, t)).toBe(en.issues.other);
  });

  it("finds the part of the survey a path points at, counted from 1", () => {
    expect(surveyIssuePlace("purpose")).toEqual({ place: { kind: "survey" }, field: "purpose" });
    expect(surveyIssuePlace("questions")).toEqual({ place: { kind: "survey" }, field: "questions" });
    expect(surveyIssuePlace("questions.2.ask")).toEqual({ place: { kind: "question", question: 3 }, field: "question.ask" });
    expect(surveyIssuePlace("questions.2.choices")).toEqual({ place: { kind: "question", question: 3 }, field: "question.choices" });
    expect(surveyIssuePlace("questions.2.choices.0.label")).toEqual({ place: { kind: "choice", question: 3, choice: 1 }, field: "choice.label" });
    expect(surveyIssuePlace("questions.2.choices.4.synonyms")).toEqual({ place: { kind: "choice", question: 3, choice: 5 }, field: "choice.synonyms" });
    expect(surveyIssuePlace("questions.2.choices.4.synonyms.1")).toEqual({ place: { kind: "choice", question: 3, choice: 5 }, field: "choice.synonym" });
    expect(surveyIssuePlace("questions.1.onlyIf.value")).toEqual({ place: { kind: "onlyIf", question: 2 }, field: "condition.value" });
    expect(surveyIssuePlace("closings.0.say")).toEqual({ place: { kind: "closing", closing: 1 }, field: "closing.say" });
    expect(surveyIssuePlace("closings.3.when.question")).toEqual({ place: { kind: "closing", closing: 4 }, field: "condition.question" });
    // A cohort's rule is a list of conditions of its own.
    expect(surveyIssuePlace("conditions.0.question")).toEqual({ place: { kind: "condition", condition: 1 }, field: "condition.question" });
    expect(surveyIssuePlace("conditions.4.value")).toEqual({ place: { kind: "condition", condition: 5 }, field: "condition.value" });
    expect(surveyIssuePlace("conditions")).toEqual({ place: { kind: "survey" }, field: "conditions" });
  });

  it("says where each one is, for the list above the form", () => {
    expect(surveyIssueLine({ path: "purpose", code: "required" }, t)).toBe("Say what the survey is for.");
    expect(surveyIssueLine({ path: "questions.1.ask", code: "required" }, t)).toBe("Question 2: Write the question as the receptionist asks it.");
    expect(surveyIssueLine({ path: "questions.0.choices", code: "too_few", limit: 2 }, t)).toBe("Question 1: Add at least 2 choices.");
    expect(surveyIssueLine({ path: "questions.0.choices.2.label", code: "duplicate" }, t)).toBe("Question 1, choice 3: Another choice has this name.");
    expect(surveyIssueLine({ path: "questions.3.onlyIf.question", code: "not_earlier" }, t)).toBe("Question 4, only ask if: This depends on a question that is asked later. Move this question below it.");
    expect(surveyIssueLine({ path: "closings.0.say", code: "too_long", limit: 300 }, t)).toBe("Closing 1: Keep this closing to 300 characters.");
    expect(surveyIssueLine({ path: "conditions.1.value", code: "required" }, t)).toBe("Condition 2: Choose what the answer is compared with.");
    expect(surveyIssueLine({ path: "questions.0.keypad", code: "keypad_not_allowed" }, t)).toBe("Question 1: The keypad takes a number, a yes or no, a score, or one of up to 9 choices. Turn it off for this question.");
  });
});

function Probe({ paths, within: inside = false }: { paths: string | string[]; within?: boolean }) {
  return <SurveyFieldIssue id="probe" message={useSurveyIssue(paths, inside)} />;
}

function renderIssues(issues: SurveyIssue[], showAll: boolean, probe: React.ReactNode) {
  return render(<I18nextProvider i18n={i18n}><SurveyIssuesProvider issues={issues} showAll={showAll}>{probe}</SurveyIssuesProvider></I18nextProvider>);
}

describe("what a field says is wrong with it", () => {
  const issues: SurveyIssue[] = [
    { path: "purpose", code: "required" },
    { path: "opening", code: "too_long", limit: 400 },
    { path: "questions.0.choices", code: "too_few", limit: 2 },
    { path: "questions.0.choices.1.synonyms.0", code: "too_long", limit: 40 },
  ];

  it("keeps quiet about what is still to write until its owner asks to publish", () => {
    renderIssues(issues, false, <><Probe paths="purpose" /><Probe paths="questions.0.choices" /></>);
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    renderIssues(issues, true, <Probe paths="purpose" />);
    expect(screen.getByRole("alert").textContent).toBe("Say what the survey is for.");
  });

  it("says at once what is wrong with what was typed", () => {
    renderIssues(issues, false, <Probe paths="opening" />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Keep the opening to 400 characters.");
    expect(alert.id).toBe("probe");
  });

  it("takes the first issue at any of its paths, and under them only when asked", () => {
    renderIssues(issues, true, <Probe paths={["audience", "opening", "purpose"]} />);
    expect(screen.getByRole("alert").textContent).toBe("Say what the survey is for.");
    cleanup();
    renderIssues(issues, true, <Probe paths="questions.0.choices.1.synonyms" />);
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    renderIssues(issues, true, <Probe paths="questions.0.choices.1.synonyms" within />);
    expect(screen.getByRole("alert").textContent).toBe("Keep each other word to 40 characters.");
    cleanup();
    // "questions.0.choices.1" is under "questions.0.choices", but "questions.0.choicesExtra" would not be.
    renderIssues([{ path: "questions.0.choicesExtra", code: "invalid" }], true, <Probe paths="questions.0.choices" within />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the list above the form", () => {
  const show = (issues: SurveyIssue[]) => render(<I18nextProvider i18n={i18n}><SurveyIssuesSummary issues={issues} /></I18nextProvider>);

  it("shows nothing for a draft that is ready", () => {
    const { container } = show([]);
    expect(container.textContent).toBe("");
  });

  it("counts what is left and names each thing", () => {
    show([{ path: "purpose", code: "required" }]);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("1 thing to finish before publishing");
    expect(within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Say what the survey is for."]);
  });

  it("shows the first eight and says how many more there are", () => {
    const issues = Array.from({ length: 11 }, (_, index): SurveyIssue => ({ path: `questions.${index}.ask`, code: "required" }));
    show(issues);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("11 things to finish before publishing");
    const lines = within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent);
    expect(lines).toHaveLength(8);
    expect(lines[7]).toBe("Question 8: Write the question as the receptionist asks it.");
    expect(screen.getByText("And 3 more.")).toBeTruthy();
  });
});
