import { describe, expect, it } from "vitest";

import { apiSurveyDefinitionInputSchema, apiSurveyDefinitionSchema, readSurveyDefinition, surveyIssueCodes, validateSurveyDefinition, SURVEY_DEFAULT_MINUTES, SURVEY_DEFINITION_FORMAT, type SurveyDefinition } from "@lobbystack/shared";

import { serializeSurveyDefinition, surveyDraftBody, surveyIssueApiPath, surveyIssueDetails } from "./surveyResources";

/** A survey that uses every field a definition has. */
const visit: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went",
  opening: "Thanks for taking our short visit survey.",
  audience: "The manager",
  closing: "That's everything. Thank you.",
  closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "We're sorry it fell short. Thank you for telling us." }],
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true, keypad: true, lowLabel: "Not at all", highLabel: "Certainly" },
    { key: "why", label: "Why", ask: "What is the main reason?", type: "text", required: false, sensitive: true, onlyIf: { question: "recommend", operator: "answered" } },
    { key: "liked", label: "Liked", ask: "Which did you like: the coffee or the food?", type: "multiple_choice", required: false, rotateChoices: true, choices: [{ key: "coffee", label: "Coffee", synonyms: ["espresso"] }, { key: "food", label: "Food", synonyms: [] }] },
    { key: "party", label: "Party", ask: "How many were you?", type: "number", required: false, min: 1, max: 30 },
    { key: "follow_up", label: "Follow-up", ask: "May the manager contact you?", type: "yes_no", required: false, role: "follow_up_consent" },
  ],
  maxMinutes: 3,
};

describe("a survey's definition as the v1 API gives it", () => {
  it("names every field in snake_case, and gives what a question has no use for as null or false", () => {
    const given = serializeSurveyDefinition(visit);
    expect(given).toMatchObject({ purpose: visit.purpose, opening: visit.opening, audience: visit.audience, closing: visit.closing, max_minutes: 3 });
    expect(given.closings).toEqual([{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "We're sorry it fell short. Thank you for telling us." }]);
    expect(given.questions[0]).toEqual({
      key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true,
      choices: null, rotate_choices: false, min: null, max: null, low_label: "Not at all", high_label: "Certainly", keypad: true, sensitive: false, only_if: null, role: null,
    });
    // A condition that compares with nothing has a null value, never a missing one.
    expect(given.questions[1]).toMatchObject({ sensitive: true, keypad: false, only_if: { question: "recommend", operator: "answered", value: null } });
    expect(given.questions[2]).toMatchObject({ rotate_choices: true, choices: [{ key: "coffee", label: "Coffee", synonyms: ["espresso"] }, { key: "food", label: "Food", synonyms: [] }] });
    expect(given.questions[3]).toMatchObject({ min: 1, max: 30 });
    expect(given.questions[4]).toMatchObject({ role: "follow_up_consent" });
    // The editor's own names and its format number stay inside.
    expect(JSON.stringify(given)).not.toMatch(/maxMinutes|lowLabel|highLabel|onlyIf|rotateChoices|"format"/);
  });

  it("is what the published schema says, with no field the schema doesn't name", () => {
    const given = serializeSurveyDefinition(visit);
    // Parsing drops what a schema doesn't name, so an equal result means nothing was dropped.
    expect(apiSurveyDefinitionSchema.parse(given)).toEqual(given);
    const empty = serializeSurveyDefinition({ format: SURVEY_DEFINITION_FORMAT, purpose: "", opening: "", audience: "", closing: "", closings: [], questions: [], maxMinutes: 3 });
    expect(apiSurveyDefinitionSchema.parse(empty)).toEqual(empty);
  });

  it("doesn't hand out the lists it was given", () => {
    const given = serializeSurveyDefinition(visit);
    given.questions[2]!.choices![0]!.synonyms.push("latte");
    expect(visit.questions[2]!.choices![0]!.synonyms).toEqual(["espresso"]);
  });
});

describe("a survey's draft as a request sends it", () => {
  /** A draft the way a request's body is saved: checked by the request's schema, then read by the reader the dashboard's editor goes through. */
  const saved = (draft: unknown) => readSurveyDefinition(surveyDraftBody(apiSurveyDefinitionInputSchema.parse(draft)));

  it("reads back, as the API gave it, as the definition it was written from", () => {
    expect(saved(serializeSurveyDefinition(visit))).toEqual(visit);
    const empty: SurveyDefinition = { format: SURVEY_DEFINITION_FORMAT, purpose: "", opening: "", audience: "", closing: "", closings: [], questions: [], maxMinutes: SURVEY_DEFAULT_MINUTES };
    expect(saved(serializeSurveyDefinition(empty))).toEqual(empty);
    // A question that has an empty list of choices keeps it: only a question without one reads as having none.
    const unfinished: SurveyDefinition = { ...empty, questions: [{ key: "pick", label: "Pick", ask: "Which one?", type: "single_choice", required: false, choices: [] }] };
    expect(saved(serializeSurveyDefinition(unfinished))).toEqual(unfinished);
  });

  it("gives a question what it leaves out, as the editor does, and no field of its own", () => {
    const sent = {
      purpose: "How your visit went", opening: "Thanks for calling.", audience: "The manager", closing: "Thank you.",
      closings: [{ when: { question: "pick", operator: "answered" }, say: "Thanks for choosing." }],
      questions: [
        { key: "pick", label: "Pick", ask: "Which one?", type: "single_choice", choices: [{ key: "one", label: "One" }, { key: "two", label: "Two", synonyms: ["second"] }] },
        { key: "score", label: "Score", ask: "How was it, from 1 to 5?", type: "rating", required: true, choices: null, min: null, max: null, low_label: null, high_label: "Great", only_if: null, role: null },
      ],
      max_minutes: 2,
    };
    expect(saved(sent)).toEqual({
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "How your visit went", opening: "Thanks for calling.", audience: "The manager", closing: "Thank you.",
      closings: [{ when: { question: "pick", operator: "answered" }, say: "Thanks for choosing." }],
      questions: [
        { key: "pick", label: "Pick", ask: "Which one?", type: "single_choice", required: false, choices: [{ key: "one", label: "One", synonyms: [] }, { key: "two", label: "Two", synonyms: ["second"] }] },
        { key: "score", label: "Score", ask: "How was it, from 1 to 5?", type: "rating", required: true, highLabel: "Great" },
      ],
      maxMinutes: 2,
    });
  });

  it("is written in the editor's names, which the API's own never reach the reader in", () => {
    const body = surveyDraftBody(apiSurveyDefinitionInputSchema.parse(serializeSurveyDefinition(visit)));
    expect(JSON.stringify(body)).not.toMatch(/max_minutes|low_label|high_label|only_if|rotate_choices/);
    expect(body).toMatchObject({ maxMinutes: 3, questions: [{ lowLabel: "Not at all", highLabel: "Certainly", keypad: true }, { onlyIf: { question: "recommend", operator: "answered" }, sensitive: true }, { rotateChoices: true }, { min: 1, max: 30 }, { role: "follow_up_consent" }] });
  });
});

describe("a draft's issues as the details of an error", () => {
  it("names where each is as draft_issues does, with its code and the code in a sentence", () => {
    const draft: SurveyDefinition = {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "",
      opening: "x".repeat(401),
      audience: "Our team",
      closing: "Thanks.",
      closings: [],
      questions: [{ key: "score", label: "Score", ask: "Score?", type: "rating", required: false, lowLabel: "l".repeat(61), onlyIf: { question: "later", operator: "answered" } }, { key: "later", label: "Later", ask: "Later?", type: "yes_no", required: false }],
      maxMinutes: 2,
    };
    expect(surveyIssueDetails(validateSurveyDefinition(draft))).toEqual([
      { path: "purpose", code: "required", message: "Required." },
      { path: "opening", code: "too_long", message: "Too long: up to 400 characters." },
      { path: "questions.0.low_label", code: "too_long", message: "Too long: up to 60 characters." },
      { path: "questions.0.only_if.question", code: "not_earlier", message: "Names a question that is asked later. A question can depend only on one asked before it." },
    ]);
    expect(surveyIssueDetails([])).toEqual([]);
  });

  it("has a sentence for every kind of issue, with its limit filled in", () => {
    for (const code of surveyIssueCodes) {
      const [detail] = surveyIssueDetails([{ path: "questions.0.choices", code, limit: 2 }]);
      expect(detail).toMatchObject({ path: "questions.0.choices", code });
      expect(detail!.message, code).toMatch(/^\S.*\.$/);
      expect(detail!.message, code).not.toContain("{");
    }
    expect(surveyIssueDetails([{ path: "questions.0.choices", code: "too_few", limit: 2 }])[0]!.message).toBe("Too few: at least 2.");
    expect(surveyIssueDetails([{ path: "questions", code: "too_many", limit: 20 }])[0]!.message).toBe("Too many: up to 20.");
  });
});

describe("where a draft's issue is, in the API's names", () => {
  it("writes each field of the path in snake_case and leaves keys and positions alone", () => {
    expect(surveyIssueApiPath("purpose")).toBe("purpose");
    expect(surveyIssueApiPath("maxMinutes")).toBe("max_minutes");
    expect(surveyIssueApiPath("questions.2.lowLabel")).toBe("questions.2.low_label");
    expect(surveyIssueApiPath("questions.11.onlyIf.question")).toBe("questions.11.only_if.question");
    expect(surveyIssueApiPath("questions.0.choices.3.synonyms.1")).toBe("questions.0.choices.3.synonyms.1");
    expect(surveyIssueApiPath("closings.0.when.value")).toBe("closings.0.when.value");
  });

  it("points at a field the API's definition has, for every issue a definition can have", () => {
    const broken: SurveyDefinition = {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "",
      opening: "x".repeat(401),
      audience: "Our team",
      closing: "Thanks.",
      closings: [{ when: { question: "nowhere", operator: "equals", value: 1 }, say: "" }],
      questions: [
        { key: "Bad Key", label: "", ask: "", type: "text", required: false, choices: [{ key: "a", label: "A", synonyms: [] }], rotateChoices: true, min: 1, lowLabel: "low", keypad: true, role: "follow_up_consent" },
        { key: "pick", label: "Pick", ask: "Pick one?", type: "single_choice", required: false, choices: [{ key: "one", label: "One", synonyms: ["x".repeat(41)] }, { key: "one", label: "one", synonyms: [] }] },
        { key: "count", label: "Count", ask: "How many?", type: "number", required: false, min: 5, max: 1, onlyIf: { question: "later", operator: "answered" } },
        { key: "score", label: "Score", ask: "Score?", type: "rating", required: false, highLabel: "h".repeat(61), onlyIf: { question: "pick", operator: "at_least", value: 3 } },
        { key: "later", label: "Later", ask: "Later?", type: "yes_no", required: false, onlyIf: { question: "pick", operator: "equals", value: "nope" } },
      ],
      maxMinutes: 99,
    };
    const given = serializeSurveyDefinition(broken);
    const paths = validateSurveyDefinition(broken).map((issue) => surveyIssueApiPath(issue.path));
    for (const path of paths) {
      let at: unknown = given;
      for (const part of path.split(".")) {
        expect(at !== null && typeof at === "object" && part in at, `${path} at ${part}`).toBe(true);
        at = (at as Record<string, unknown>)[part];
      }
    }
    // Every field whose name the editor writes another way is among them.
    expect(paths).toEqual(expect.arrayContaining([
      "purpose", "opening", "max_minutes", "closings.0.say", "closings.0.when.question",
      "questions.0.key", "questions.0.label", "questions.0.ask", "questions.0.choices", "questions.0.rotate_choices", "questions.0.min", "questions.0.low_label", "questions.0.keypad", "questions.0.role",
      "questions.1.choices.0.synonyms.0", "questions.1.choices.1.key", "questions.1.choices.1.label",
      "questions.2.min", "questions.2.only_if.question", "questions.3.high_label", "questions.3.only_if.operator", "questions.4.only_if.value",
    ]));
  });
});
