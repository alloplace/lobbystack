import { describe, expect, it } from "vitest";
import { emptySurveyDefinition, MAX_RECEPTIONISTS_PER_REQUEST, SURVEY_DEFINITION_MAX_CHARS, SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH, SURVEY_NAME_MAX_LENGTH } from "@lobbystack/shared";

import { readSurveyCreateInput, readSurveyFirstDraftInput, readSurveyPatch, readSurveyPublishInput } from "./surveyInput";

const receptionist = "0b0f6f3e-3c0a-4a53-9f0e-2a1f1d6f7a11";
const other = "7C9E6679-7425-40DE-944B-E07FC1F90AE7";

/** The error a reader throws for this body. */
function refusal(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}

describe("the body that adds a survey", () => {
  it("takes a name, tidied, and starts empty", () => {
    expect(readSurveyCreateInput({ name: "  Visit   feedback " })).toEqual({ name: "Visit feedback" });
  });

  it("takes a first draft in the shape the editor saves, whatever else the body carries", () => {
    const input = readSurveyCreateInput({ name: "Visit feedback", draft: { opening: "  Hello  there ", questions: [{ label: "Recommend", type: "nps", extra: true }], unknown: 1 } });
    expect(input.draft).toEqual({ ...emptySurveyDefinition(), opening: "Hello there", questions: [{ key: "", label: "Recommend", ask: "", type: "nps", required: false }] });
  });

  it("refuses a missing, blank or long name, and a body that isn't an object", () => {
    expect(refusal(() => readSurveyCreateInput(null))).toMatchObject({ status: 400, code: "invalid_body" });
    expect(refusal(() => readSurveyCreateInput([]))).toMatchObject({ status: 400, code: "invalid_body" });
    expect(refusal(() => readSurveyCreateInput({}))).toMatchObject({ status: 400, code: "invalid_name" });
    expect(refusal(() => readSurveyCreateInput({ name: "   " }))).toMatchObject({ status: 400, code: "invalid_name" });
    expect(refusal(() => readSurveyCreateInput({ name: "x".repeat(SURVEY_NAME_MAX_LENGTH + 1) }))).toMatchObject({ status: 400, code: "invalid_name" });
    expect(readSurveyCreateInput({ name: "x".repeat(SURVEY_NAME_MAX_LENGTH) }).name).toHaveLength(SURVEY_NAME_MAX_LENGTH);
  });

  it("refuses a draft that isn't an object, and one too long to save", () => {
    expect(refusal(() => readSurveyCreateInput({ name: "Visit", draft: "questions" }))).toMatchObject({ status: 400, code: "invalid_draft" });
    const long = { questions: Array.from({ length: 40 }, () => ({ ask: "y".repeat(SURVEY_DEFINITION_MAX_CHARS / 40) })) };
    expect(refusal(() => readSurveyCreateInput({ name: "Visit", draft: long }))).toMatchObject({ status: 400, code: "survey_too_large" });
  });
});

describe("the body that changes a survey", () => {
  it("takes any of the name, the repeat window, the draft with its revision, and the receptionists", () => {
    expect(readSurveyPatch({ name: " Winter visits " })).toEqual({ name: "Winter visits" });
    expect(readSurveyPatch({ repeatDays: 0 })).toEqual({ repeatDays: 0 });
    expect(readSurveyPatch({ draft: { purpose: "Visits" }, draftRevision: 3 })).toEqual({ draft: { definition: { ...emptySurveyDefinition(), purpose: "Visits" }, revision: 3 } });
    expect(readSurveyPatch({ receptionistIds: [] })).toEqual({ receptionistIds: [] });
  });

  it("names each receptionist once, in lower case", () => {
    expect(readSurveyPatch({ receptionistIds: [other, receptionist, other.toLowerCase()] })).toEqual({ receptionistIds: [other.toLowerCase(), receptionist] });
  });

  it("refuses a draft without the revision it was read at", () => {
    expect(refusal(() => readSurveyPatch({ draft: {} }))).toMatchObject({ status: 400, code: "invalid_draft_revision" });
    expect(refusal(() => readSurveyPatch({ draft: {}, draftRevision: 0 }))).toMatchObject({ status: 400, code: "invalid_draft_revision" });
    expect(refusal(() => readSurveyPatch({ draft: {}, draftRevision: "2" }))).toMatchObject({ status: 400, code: "invalid_draft_revision" });
    expect(refusal(() => readSurveyPatch({ draft: {}, draftRevision: 1.5 }))).toMatchObject({ status: 400, code: "invalid_draft_revision" });
  });

  it("refuses a repeat window that isn't a whole number of days from 0 to 365", () => {
    for (const repeatDays of [-1, 366, 1.5, "30", null]) expect(refusal(() => readSurveyPatch({ repeatDays }))).toMatchObject({ status: 400, code: "invalid_repeat_days" });
    expect(readSurveyPatch({ repeatDays: 365 })).toEqual({ repeatDays: 365 });
  });

  it("refuses receptionists that aren't a list of ids, and more than one request may name", () => {
    expect(refusal(() => readSurveyPatch({ receptionistIds: receptionist }))).toMatchObject({ status: 400, code: "invalid_receptionists" });
    expect(refusal(() => readSurveyPatch({ receptionistIds: ["front-desk"] }))).toMatchObject({ status: 400, code: "invalid_receptionists" });
    expect(refusal(() => readSurveyPatch({ receptionistIds: Array.from({ length: MAX_RECEPTIONISTS_PER_REQUEST + 1 }, () => receptionist) }))).toMatchObject({ status: 400, code: "invalid_receptionists" });
  });

  it("refuses a body that changes nothing", () => {
    expect(refusal(() => readSurveyPatch({}))).toMatchObject({ status: 400, code: "invalid_body" });
    expect(refusal(() => readSurveyPatch({ status: "active", draftRevision: 2 }))).toMatchObject({ status: 400, code: "invalid_body" });
  });
});

describe("the body that publishes a survey", () => {
  it("names the revision of the draft its owner is looking at", () => {
    expect(readSurveyPublishInput({ draftRevision: 4 })).toEqual({ draftRevision: 4 });
    expect(refusal(() => readSurveyPublishInput({}))).toMatchObject({ status: 400, code: "invalid_draft_revision" });
    expect(refusal(() => readSurveyPublishInput("4"))).toMatchObject({ status: 400, code: "invalid_body" });
  });
});

describe("the body that asks for a first draft", () => {
  it("takes the owner's words as they are sent to the model, a pasted list still a list", () => {
    expect(readSurveyFirstDraftInput({ source: "  1. How was   your visit? \r\n2. Would you come back?\r\n\r\n\r\n " })).toEqual({ source: "1. How was your visit?\n2. Would you come back?" });
  });

  it("takes the survey's name as a hint, tidied, and goes without one that is empty", () => {
    expect(readSurveyFirstDraftInput({ source: "How did the visit go?", name: "  Visit   feedback " })).toEqual({ source: "How did the visit go?", name: "Visit feedback" });
    expect(readSurveyFirstDraftInput({ source: "How did the visit go?", name: "   " })).toEqual({ source: "How did the visit go?" });
    // A name being typed can be longer than one that saves: it is cut, since it only tells the model what the survey is about.
    expect(readSurveyFirstDraftInput({ source: "How did the visit go?", name: `${"x".repeat(SURVEY_NAME_MAX_LENGTH - 1)} and more` }).name).toBe("x".repeat(SURVEY_NAME_MAX_LENGTH - 1));
  });

  it("takes as many characters as a description may have, and no more", () => {
    expect(readSurveyFirstDraftInput({ source: "x".repeat(SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH) }).source).toHaveLength(SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH);
    expect(refusal(() => readSurveyFirstDraftInput({ source: "x".repeat(SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH + 1) }))).toMatchObject({ status: 400, code: "invalid_source", message: "A description can be up to 6000 characters." });
    // The space around the words doesn't count.
    expect(readSurveyFirstDraftInput({ source: `${" ".repeat(50)}${"x".repeat(SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH)}\n\n` }).source).toHaveLength(SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH);
  });

  it("refuses words that are missing, too few or no text, and a body that isn't an object", () => {
    for (const body of [null, [], "How did the visit go?"]) expect(refusal(() => readSurveyFirstDraftInput(body))).toMatchObject({ status: 400, code: "invalid_body" });
    for (const source of [undefined, null, 5, ["How did the visit go?"]]) expect(refusal(() => readSurveyFirstDraftInput({ source }))).toMatchObject({ status: 400, code: "invalid_source", message: "source must be text." });
    for (const source of ["", "   \n ", "Visits", "  a   b   c  "]) expect(refusal(() => readSurveyFirstDraftInput({ source }))).toMatchObject({ status: 400, code: "invalid_source", message: "Say what the survey should ask about, in a sentence or more." });
  });

  it("refuses a name that isn't text", () => {
    for (const name of [null, 5, ["Visit"]]) expect(refusal(() => readSurveyFirstDraftInput({ source: "How did the visit go?", name }))).toMatchObject({ status: 400, code: "invalid_name" });
  });
});
