import { describe, expect, it } from "vitest";
import { z } from "zod";

import { MAX_RECEPTIONISTS_PER_REQUEST } from "../receptionists";
import { SURVEY_NAME_MAX_LENGTH, SURVEY_REPEAT_DAYS_MAX } from "../surveys/definition";
import { SURVEY_RESPONSE_RETENTION_MONTHS } from "../surveys/retention";
import { apiOperations } from "./operations";
import { parseApiInput } from "./schemas";
import { apiSurveyCreateSchema, apiSurveyDefinitionInputSchema, apiSurveyDefinitionSchema, apiSurveyPublishSchema, apiSurveyUpdateSchema } from "./surveySchemas";

/** A draft as GET /surveys/{survey_id} gives one: every field present, and what a question has no use for null or false. */
const given = {
  purpose: "How your visit went",
  opening: "Thanks for taking our short visit survey.",
  audience: "The manager",
  closing: "That's everything. Thank you.",
  closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "We're sorry it fell short." }],
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true, choices: null, rotate_choices: false, min: null, max: null, low_label: "Not at all", high_label: "Certainly", keypad: true, sensitive: false, only_if: null, role: null },
    { key: "liked", label: "Liked", ask: "Which did you like: the coffee or the food?", type: "multiple_choice", required: false, choices: [{ key: "coffee", label: "Coffee", synonyms: ["espresso"] }, { key: "food", label: "Food", synonyms: [] }], rotate_choices: true, min: null, max: null, low_label: null, high_label: null, keypad: false, sensitive: false, only_if: { question: "recommend", operator: "answered", value: null }, role: null },
    { key: "follow_up", label: "Follow-up", ask: "May the manager contact you?", type: "yes_no", required: false, choices: null, rotate_choices: false, min: null, max: null, low_label: null, high_label: null, keypad: false, sensitive: false, only_if: null, role: "follow_up_consent" },
  ],
  max_minutes: 3,
};

/** The least a draft can say: the words around the questions, and for each question its key, its names and its type. */
const least = {
  purpose: "",
  opening: "",
  audience: "",
  closing: "",
  closings: [{ when: { question: "pick", operator: "answered" }, say: "" }],
  questions: [{ key: "pick", label: "Pick", ask: "Which one?", type: "single_choice", choices: [{ key: "one", label: "One" }, { key: "two", label: "Two" }] }],
  max_minutes: 3,
};

const surveyId = "3f0f6f2e-7c1a-4b8e-9a5d-2c3b4a5d6e7f";

/** A schema's fields by name, and under each the fields of the object, or the list of objects, it holds. */
function fieldTree(schema: unknown): unknown {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return fieldTree(schema.unwrap());
  if (schema instanceof z.ZodArray) return fieldTree(schema.element);
  if (!(schema instanceof z.ZodObject)) return null;
  const shape = schema.shape as Record<string, unknown>;
  return Object.fromEntries(Object.keys(shape).sort().map((field) => [field, fieldTree(shape[field])]));
}

const paths = (result: ReturnType<typeof parseApiInput>) => (result.ok ? [] : result.details.map((detail) => detail.path));

describe("a survey's draft as a request sends it", () => {
  it("takes every field a definition gives, under the same name, at every depth", () => {
    expect(fieldTree(apiSurveyDefinitionInputSchema)).toEqual(fieldTree(apiSurveyDefinitionSchema));
    // The comparison reaches the questions, their choices and both kinds of condition.
    expect(fieldTree(apiSurveyDefinitionSchema)).toMatchObject({
      closings: { say: null, when: { question: null, operator: null, value: null } },
      questions: { choices: { key: null, label: null, synonyms: null }, only_if: { question: null, operator: null, value: null }, rotate_choices: null, max: null, role: null },
      max_minutes: null,
    });
  });

  it("takes a draft as it was given, and one that says the least", () => {
    expect(apiSurveyDefinitionInputSchema.parse(given)).toEqual(given);
    expect(apiSurveyDefinitionSchema.parse(given)).toEqual(given);
    expect(apiSurveyDefinitionInputSchema.parse(least)).toEqual(least);
    const empty = { purpose: "", opening: "", audience: "", closing: "", closings: [], questions: [], max_minutes: 3 };
    expect(apiSurveyDefinitionInputSchema.parse(empty)).toEqual(empty);
  });

  it("doesn't check a draft's limits, which the survey's draft_issues report once it is saved", () => {
    const unfinished = { ...least, purpose: "x".repeat(5000), max_minutes: 99, questions: [{ key: "Not A Key", label: "", ask: "", type: "rating", choices: [], min: 9, max: 1, role: "follow_up_consent", only_if: { question: "nowhere", operator: "includes", value: true } }] };
    expect(parseApiInput(apiSurveyDefinitionInputSchema, unfinished)).toMatchObject({ ok: true });
  });

  it("refuses a field it doesn't know, at every depth, the editor's own names among them", () => {
    const question = given.questions[1]!;
    expect(parseApiInput(apiSurveyDefinitionInputSchema, { ...given, maxMinutes: 3, format: 1 })).toEqual({ ok: false, details: [{ path: "(body)", message: "Unrecognized keys: \"maxMinutes\", \"format\"" }] });
    expect(parseApiInput(apiSurveyDefinitionInputSchema, { ...given, questions: [{ ...question, rotateChoices: true }] })).toEqual({ ok: false, details: [{ path: "questions.0", message: "Unrecognized key: \"rotateChoices\"" }] });
    expect(paths(parseApiInput(apiSurveyDefinitionInputSchema, { ...given, questions: [{ ...question, choices: [{ key: "coffee", label: "Coffee", note: "x" }] }] }))).toEqual(["questions.0.choices.0"]);
    expect(paths(parseApiInput(apiSurveyDefinitionInputSchema, { ...given, questions: [{ ...question, only_if: { question: "recommend", operator: "answered", values: [] } }] }))).toEqual(["questions.0.only_if"]);
    expect(paths(parseApiInput(apiSurveyDefinitionInputSchema, { ...given, closings: [{ when: { question: "recommend", operator: "answered" }, say: "Thanks.", then: "end" }] }))).toEqual(["closings.0"]);
  });

  it("refuses a value of the wrong type, and names where it is", () => {
    const question = given.questions[0]!;
    const one = (change: Record<string, unknown>) => paths(parseApiInput(apiSurveyDefinitionInputSchema, { ...given, questions: [{ ...question, ...change }] }));
    expect(one({ type: "essay" })).toEqual(["questions.0.type"]);
    expect(one({ required: "yes" })).toEqual(["questions.0.required"]);
    expect(one({ min: "1" })).toEqual(["questions.0.min"]);
    expect(one({ role: "consent" })).toEqual(["questions.0.role"]);
    expect(one({ choices: [{ key: "a", label: "A", synonyms: "a, b" }] })).toEqual(["questions.0.choices.0.synonyms"]);
    expect(one({ only_if: { question: "recommend", operator: "more_than", value: 1 } })).toEqual(["questions.0.only_if.operator"]);
    expect(one({ only_if: { question: "recommend", operator: "equals", value: ["coffee"] } })).toEqual(["questions.0.only_if.value"]);
    expect(one({ key: undefined })).toEqual(["questions.0.key"]);
    expect(paths(parseApiInput(apiSurveyDefinitionInputSchema, { ...given, max_minutes: 2.5 }))).toEqual(["max_minutes"]);
    expect(paths(parseApiInput(apiSurveyDefinitionInputSchema, { ...given, questions: undefined, closings: null }))).toEqual(["closings", "questions"]);
  });
});

describe("the request that adds a survey", () => {
  it("takes a name, trimmed, and with it a whole draft or none", () => {
    expect(apiSurveyCreateSchema.parse({ name: "  Visit feedback " })).toEqual({ name: "Visit feedback" });
    expect(apiSurveyCreateSchema.parse({ name: "Visit feedback", draft: least })).toEqual({ name: "Visit feedback", draft: least });
    expect(parseApiInput(apiSurveyCreateSchema, { name: "n".repeat(SURVEY_NAME_MAX_LENGTH) })).toMatchObject({ ok: true });
  });

  it("refuses a missing, empty or long name, a field it doesn't know and half a draft", () => {
    expect(parseApiInput(apiSurveyCreateSchema, {})).toEqual({ ok: false, details: [{ path: "name", message: "Invalid input: expected string, received undefined" }] });
    expect(parseApiInput(apiSurveyCreateSchema, { name: "   " })).toEqual({ ok: false, details: [{ path: "name", message: "Too small: expected string to have >=1 characters" }] });
    expect(parseApiInput(apiSurveyCreateSchema, { name: "n".repeat(SURVEY_NAME_MAX_LENGTH + 1) })).toEqual({ ok: false, details: [{ path: "name", message: `Too big: expected string to have <=${SURVEY_NAME_MAX_LENGTH} characters` }] });
    expect(parseApiInput(apiSurveyCreateSchema, { name: "Visit feedback", repeat_days: 7 })).toEqual({ ok: false, details: [{ path: "(body)", message: "Unrecognized key: \"repeat_days\"" }] });
    expect(paths(parseApiInput(apiSurveyCreateSchema, { name: "Visit feedback", draft: { questions: [] } }))).toEqual(["draft.purpose", "draft.opening", "draft.audience", "draft.closing", "draft.closings", "draft.max_minutes"]);
  });
});

describe("the request that changes a survey", () => {
  it("takes any of the name, the repeat window, the draft with its revision and the receptionists", () => {
    expect(apiSurveyUpdateSchema.parse({ name: " Visits " })).toEqual({ name: "Visits" });
    expect(apiSurveyUpdateSchema.parse({ repeat_days: 0 })).toEqual({ repeat_days: 0 });
    expect(apiSurveyUpdateSchema.parse({ repeat_days: SURVEY_REPEAT_DAYS_MAX })).toEqual({ repeat_days: SURVEY_REPEAT_DAYS_MAX });
    expect(apiSurveyUpdateSchema.parse({ draft: least, draft_revision: 4 })).toEqual({ draft: least, draft_revision: 4 });
    expect(apiSurveyUpdateSchema.parse({ receptionist_ids: [] })).toEqual({ receptionist_ids: [] });
    expect(apiSurveyUpdateSchema.parse({ receptionist_ids: [surveyId] })).toEqual({ receptionist_ids: [surveyId] });
    // Nothing to change parses: the operation refuses it, in the words every v1 update uses.
    expect(apiSurveyUpdateSchema.parse({})).toEqual({});
  });

  it("wants draft and draft_revision together", () => {
    expect(parseApiInput(apiSurveyUpdateSchema, { draft: least })).toEqual({ ok: false, details: [{ path: "draft_revision", message: "Send the survey's draft_revision with draft." }] });
    expect(parseApiInput(apiSurveyUpdateSchema, { name: "Visits", draft_revision: 4 })).toEqual({ ok: false, details: [{ path: "draft_revision", message: "draft_revision goes with draft." }] });
  });

  it("refuses a repeat window, a revision or receptionists that can't be", () => {
    expect(parseApiInput(apiSurveyUpdateSchema, { repeat_days: -1 })).toEqual({ ok: false, details: [{ path: "repeat_days", message: "Too small: expected number to be >=0" }] });
    expect(parseApiInput(apiSurveyUpdateSchema, { repeat_days: SURVEY_REPEAT_DAYS_MAX + 1 })).toEqual({ ok: false, details: [{ path: "repeat_days", message: `Too big: expected number to be <=${SURVEY_REPEAT_DAYS_MAX}` }] });
    expect(paths(parseApiInput(apiSurveyUpdateSchema, { repeat_days: 1.5 }))).toEqual(["repeat_days"]);
    expect(paths(parseApiInput(apiSurveyUpdateSchema, { draft: least, draft_revision: 0 }))).toEqual(["draft_revision"]);
    expect(paths(parseApiInput(apiSurveyUpdateSchema, { draft: least, draft_revision: "4" }))).toEqual(["draft_revision"]);
    expect(parseApiInput(apiSurveyUpdateSchema, { receptionist_ids: ["visits"] })).toEqual({ ok: false, details: [{ path: "receptionist_ids.0", message: "Invalid UUID" }] });
    expect(paths(parseApiInput(apiSurveyUpdateSchema, { receptionist_ids: Array.from({ length: MAX_RECEPTIONISTS_PER_REQUEST + 1 }, () => surveyId) }))).toEqual(["receptionist_ids"]);
    expect(paths(parseApiInput(apiSurveyUpdateSchema, { receptionist_ids: surveyId }))).toEqual(["receptionist_ids"]);
  });

  it("refuses the editor's own names and anything else it doesn't know", () => {
    expect(parseApiInput(apiSurveyUpdateSchema, { repeatDays: 7 })).toEqual({ ok: false, details: [{ path: "(body)", message: "Unrecognized key: \"repeatDays\"" }] });
    expect(parseApiInput(apiSurveyUpdateSchema, { name: "Visits", status: "paused" })).toEqual({ ok: false, details: [{ path: "(body)", message: "Unrecognized key: \"status\"" }] });
    expect(paths(parseApiInput(apiSurveyUpdateSchema, { draft: { ...least, maxMinutes: 3 }, draft_revision: 1 }))).toEqual(["draft"]);
  });
});

describe("the request that publishes a survey", () => {
  it("takes the revision of the draft to publish, and nothing else", () => {
    expect(apiSurveyPublishSchema.parse({ draft_revision: 3 })).toEqual({ draft_revision: 3 });
    expect(parseApiInput(apiSurveyPublishSchema, {})).toEqual({ ok: false, details: [{ path: "draft_revision", message: "Invalid input: expected number, received undefined" }] });
    expect(paths(parseApiInput(apiSurveyPublishSchema, { draft_revision: 0 }))).toEqual(["draft_revision"]);
    expect(paths(parseApiInput(apiSurveyPublishSchema, { draft_revision: 1.5 }))).toEqual(["draft_revision"]);
    expect(parseApiInput(apiSurveyPublishSchema, { draft_revision: 3, draft: least })).toEqual({ ok: false, details: [{ path: "(body)", message: "Unrecognized key: \"draft\"" }] });
  });
});

describe("what the API reference says of how long a response is kept", () => {
  // The sentence is written out in the operation's description, so a change to the months has to change it too.
  it("names the months after which the code deletes a response", () => {
    expect(apiOperations.listSurveyResponses.description).toContain(`deleted ${SURVEY_RESPONSE_RETENTION_MONTHS} months after it started`);
  });
});
