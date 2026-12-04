import {
  readSurveyDefinition,
  sameSurveyDefinition,
  validateSurveyDefinition,
  SURVEY_REPEAT_DAYS_MAX,
  type SurveyChoice,
  type SurveyDefinition,
  type SurveyIssue,
  type SurveyQuestion,
} from "@lobbystack/shared";

import type { SurveyDetail } from "./survey-queries";

// What the survey editor holds while someone edits, and the small changes it
// makes to a draft. The rules about keys, types and conditions are the shared
// package's (packages/shared/src/surveys/editing.ts); this is the plumbing.

/** A survey as the editor's fields hold it. The repeat window stays as typed until it is saved. */
export type SurveyEditorValues = { name: string; repeatDays: string; draft: SurveyDefinition; receptionistIds: string[] };

export function surveyEditorValues(survey: SurveyDetail): SurveyEditorValues {
  return { name: survey.name, repeatDays: String(survey.repeatDays), draft: survey.draft, receptionistIds: survey.receptionistIds };
}

/** A name as it is saved: trimmed, with runs of white space joined. */
export function readSurveyName(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The repeat window as typed, as a whole number of days from 0 to the most allowed, or null for anything else. */
export function readRepeatDays(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const days = Number(trimmed);
  return days <= SURVEY_REPEAT_DAYS_MAX ? days : null;
}

function sameMembers(one: string[], other: string[]): boolean {
  return one.length === other.length && one.every((entry) => other.includes(entry));
}

/**
 * The body of PATCH /api/surveys/<id> that saves the values: only what
 * differs from the survey as the server has it, or null when nothing does.
 * A draft goes with the revision the editor read, so an edit someone else
 * saved meanwhile is refused instead of overwritten.
 */
export function surveyPatch(survey: SurveyDetail, values: SurveyEditorValues): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  const name = readSurveyName(values.name);
  if (name && name !== survey.name) patch.name = name;
  const repeatDays = readRepeatDays(values.repeatDays);
  if (repeatDays !== null && repeatDays !== survey.repeatDays) patch.repeatDays = repeatDays;
  if (!sameSurveyDefinition(values.draft, survey.draft)) {
    patch.draft = readSurveyDefinition(values.draft);
    patch.draftRevision = survey.draftRevision;
  }
  if (!sameMembers(values.receptionistIds, survey.receptionistIds)) patch.receptionistIds = values.receptionistIds;
  return Object.keys(patch).length ? patch : null;
}

/** What keeps a draft from being published, as the server finds it once the draft is saved: text is trimmed first. */
export function surveyDraftIssues(draft: SurveyDefinition): SurveyIssue[] {
  return validateSurveyDefinition(readSurveyDefinition(draft));
}

/** The draft with one question changed. */
export function withQuestion(draft: SurveyDefinition, index: number, change: (question: SurveyQuestion) => SurveyQuestion): SurveyDefinition {
  return { ...draft, questions: draft.questions.map((question, position) => (position === index ? change(question) : question)) };
}

export function withoutQuestion(draft: SurveyDefinition, index: number): SurveyDefinition {
  return { ...draft, questions: draft.questions.filter((_, position) => position !== index) };
}

/** The draft with one question a place earlier (-1) or later (1); unchanged at either end. */
export function movedQuestion(draft: SurveyDefinition, index: number, direction: -1 | 1): SurveyDefinition {
  const to = index + direction;
  if (index < 0 || to < 0 || index >= draft.questions.length || to >= draft.questions.length) return draft;
  const questions = [...draft.questions];
  [questions[index], questions[to]] = [questions[to]!, questions[index]!];
  return { ...draft, questions };
}

/** The draft with one of a question's choices changed. */
export function withChoice(draft: SurveyDefinition, questionIndex: number, choiceIndex: number, change: (choice: SurveyChoice) => SurveyChoice): SurveyDefinition {
  return withQuestion(draft, questionIndex, (question) => ({ ...question, choices: (question.choices ?? []).map((choice, position) => (position === choiceIndex ? change(choice) : choice)) }));
}

/** The settings a question may go without. */
export type SurveySetting = "rotateChoices" | "min" | "max" | "lowLabel" | "highLabel" | "keypad" | "sensitive" | "onlyIf" | "role";

/** The question with a setting given, or without it when the value is off, empty or missing: a definition never holds an empty setting. */
export function withSetting<Key extends SurveySetting>(question: SurveyQuestion, key: Key, value: SurveyQuestion[Key] | false | "" | undefined): SurveyQuestion {
  const next: Record<string, unknown> = { ...question };
  if (value === undefined || value === false || value === "") delete next[key];
  else next[key] = value;
  return next as SurveyQuestion;
}

/** A choice's other words as typed, separated by commas. */
export function readSynonyms(text: string): string[] {
  return text.split(",").map((word) => word.replace(/\s+/g, " ").trim()).filter(Boolean);
}
