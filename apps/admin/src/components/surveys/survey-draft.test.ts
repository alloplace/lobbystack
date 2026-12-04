import { describe, expect, it } from "vitest";

import { emptySurveyDefinition, SURVEY_REPEAT_DAYS_MAX, type SurveyQuestion } from "@lobbystack/shared";

import { movedQuestion, readRepeatDays, readSurveyName, readSynonyms, surveyDraftIssues, surveyEditorValues, surveyPatch, withChoice, withQuestion, withoutQuestion, withSetting } from "./survey-draft";
import { receptionist, surveyDetail, visitDraft } from "./survey-testing";

const FRONT = receptionist("Front desk");
const SURVEYS = receptionist("Survey line");

describe("what the survey editor holds", () => {
  it("starts from the survey as the server has it, the repeat window as text", () => {
    const survey = surveyDetail("a1", "Visit survey", { draft: visitDraft(), repeatDays: 14, receptionistIds: [FRONT.id] });
    expect(surveyEditorValues(survey)).toEqual({ name: "Visit survey", repeatDays: "14", draft: survey.draft, receptionistIds: [FRONT.id] });
  });

  it("reads a name as it is saved", () => {
    expect(readSurveyName("  Visit \n survey  ")).toBe("Visit survey");
    expect(readSurveyName(" \t ")).toBe("");
  });

  it("reads the repeat window as whole days from 0 to the most allowed", () => {
    expect(readRepeatDays("0")).toBe(0);
    expect(readRepeatDays(" 30 ")).toBe(30);
    expect(readRepeatDays(String(SURVEY_REPEAT_DAYS_MAX))).toBe(SURVEY_REPEAT_DAYS_MAX);
    for (const text of ["", " ", "-1", "1.5", "1e2", "abc", String(SURVEY_REPEAT_DAYS_MAX + 1), "99999"]) expect(readRepeatDays(text), text).toBeNull();
  });
});

describe("what a save sends", () => {
  const survey = surveyDetail("a1", "Visit survey", { draft: visitDraft(), draftRevision: 7, repeatDays: 30, receptionistIds: [FRONT.id] });
  const values = surveyEditorValues(survey);

  it("sends nothing when nothing changed, whatever white space was typed around the name", () => {
    expect(surveyPatch(survey, values)).toBeNull();
    expect(surveyPatch(survey, { ...values, name: "  Visit   survey " })).toBeNull();
    expect(surveyPatch(survey, { ...values, repeatDays: " 30 " })).toBeNull();
    expect(surveyPatch(survey, { ...values, receptionistIds: [...values.receptionistIds] })).toBeNull();
  });

  it("sends only what changed", () => {
    expect(surveyPatch(survey, { ...values, name: "Clinic visit" })).toEqual({ name: "Clinic visit" });
    expect(surveyPatch(survey, { ...values, repeatDays: "0" })).toEqual({ repeatDays: 0 });
    expect(surveyPatch(survey, { ...values, receptionistIds: [FRONT.id, SURVEYS.id] })).toEqual({ receptionistIds: [FRONT.id, SURVEYS.id] });
    expect(surveyPatch(survey, { ...values, receptionistIds: [] })).toEqual({ receptionistIds: [] });
  });

  it("sends a changed draft with the revision it was read at", () => {
    const draft = { ...values.draft, purpose: "To hear how your appointment went" };
    expect(surveyPatch(survey, { ...values, draft })).toEqual({ draft, draftRevision: 7 });
  });

  it("sends the draft as it is saved, and none for white space alone", () => {
    expect(surveyPatch(survey, { ...values, draft: { ...values.draft, purpose: `${values.draft.purpose}  ` } })).toBeNull();
    const patch = surveyPatch(survey, { ...values, draft: { ...values.draft, purpose: "  A new purpose  " } });
    expect((patch?.draft as { purpose: string }).purpose).toBe("A new purpose");
  });

  it("leaves out a name or a repeat window that can't be saved", () => {
    expect(surveyPatch(survey, { ...values, name: "  ", repeatDays: "many" })).toBeNull();
    expect(surveyPatch(survey, { ...values, name: "", receptionistIds: [] })).toEqual({ receptionistIds: [] });
  });
});

describe("what a draft still needs", () => {
  it("is nothing for a finished survey and a list for an empty one", () => {
    expect(surveyDraftIssues(visitDraft())).toEqual([]);
    expect(surveyDraftIssues(emptySurveyDefinition()).map((issue) => `${issue.path}:${issue.code}`)).toEqual(["purpose:required", "opening:required", "audience:required", "closing:required", "questions:too_few"]);
  });

  it("checks the draft as the server will save it, so white space alone counts as empty", () => {
    expect(surveyDraftIssues({ ...visitDraft(), purpose: "   " }).map((issue) => issue.path)).toEqual(["purpose"]);
  });
});

describe("changes to a draft", () => {
  const draft = visitDraft();
  const keys = (questions: SurveyQuestion[]) => questions.map((question) => question.key);

  it("changes one question and leaves the others as they were", () => {
    const next = withQuestion(draft, 1, (question) => ({ ...question, ask: "What went wrong?" }));
    expect(next.questions[1]!.ask).toBe("What went wrong?");
    expect(next.questions[0]).toBe(draft.questions[0]);
    expect(draft.questions[1]!.ask).toBe("What could we have done better?");
  });

  it("removes a question", () => {
    expect(keys(withoutQuestion(draft, 1).questions)).toEqual(["recommend", "visit_type"]);
  });

  it("moves a question one place, and not past either end", () => {
    expect(keys(movedQuestion(draft, 0, 1).questions)).toEqual(["what_went_wrong", "recommend", "visit_type"]);
    expect(keys(movedQuestion(draft, 2, -1).questions)).toEqual(["recommend", "visit_type", "what_went_wrong"]);
    expect(movedQuestion(draft, 0, -1)).toBe(draft);
    expect(movedQuestion(draft, 2, 1)).toBe(draft);
    expect(movedQuestion(draft, 9, -1)).toBe(draft);
  });

  it("changes one choice of one question", () => {
    const next = withChoice(draft, 2, 0, (choice) => ({ ...choice, synonyms: ["exam", "check"] }));
    expect(next.questions[2]!.choices!.map((choice) => choice.synonyms)).toEqual([["exam", "check"], [], []]);
    expect(draft.questions[2]!.choices![0]!.synonyms).toEqual(["exam"]);
  });

  it("gives a question a setting, and takes it away when it is off or empty", () => {
    const question = draft.questions[0]!;
    expect(withSetting(question, "keypad", true).keypad).toBe(true);
    expect("keypad" in withSetting(withSetting(question, "keypad", true), "keypad", false)).toBe(false);
    expect(withSetting(question, "lowLabel", "not at all likely").lowLabel).toBe("not at all likely");
    expect("lowLabel" in withSetting(withSetting(question, "lowLabel", "low"), "lowLabel", "")).toBe(false);
    expect(withSetting(question, "min", 0).min).toBe(0);
    expect("min" in withSetting(withSetting(question, "min", 1), "min", undefined)).toBe(false);
    expect(withSetting(question, "role", "follow_up_consent").role).toBe("follow_up_consent");
    expect("onlyIf" in withSetting(draft.questions[1]!, "onlyIf", undefined)).toBe(false);
  });

  it("reads a choice's other words between commas", () => {
    expect(readSynonyms("exam,  check  up , ,")).toEqual(["exam", "check up"]);
    expect(readSynonyms("  ")).toEqual([]);
  });
});
