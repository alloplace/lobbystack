// A survey's first draft, written by a text model from its owner's own words
// (docs/features/surveys.md). The owner describes what they want to learn, or
// pastes the questions they already ask, and a model proposes the survey:
// what the receptionist says around it, and the questions with their types
// and choices.
//
// Nothing here is taken on the model's word. A proposal is read into a
// definition by the rules a hand-written draft follows. Keys are made from
// the short names and never proposed. What a question's type has no use for
// is dropped, as the editor drops it when a type changes. What is wrong or
// missing stays as proposed, for validateSurveyDefinition to say, as it does
// of any draft: nothing is cut short or made up to get a draft through. The
// owner reads and changes the result in the editor, and no conversation runs
// it before they publish.

import {
  readSurveyDefinition,
  surveyKeyFrom,
  surveyQuestionTypes,
  surveyTypeHasChoices,
  surveyTypeIsScale,
  SURVEY_DEFINITION_FORMAT,
  SURVEY_MAX_MINUTES,
  SURVEY_MAX_QUESTIONS,
  type SurveyChoice,
  type SurveyDefinition,
  type SurveyQuestion,
} from "./definition";

/** The fewest and the most characters of the words a first draft is written from: a word gives nothing to ask about, and a survey takes 20 questions at most. */
export const SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH = 10;
export const SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH = 6_000;

/** A first draft, and how many of the proposed questions it has no room for. */
export type SurveyFirstDraft = { draft: SurveyDefinition; omitted: number };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const finite = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

/**
 * The owner's words as a first draft is written from them: line ends made
 * alike, the space at the ends of each line and around the whole removed,
 * and empty lines kept to one, so a pasted list stays a list. Anything that
 * isn't text reads as nothing.
 */
export function readSurveyFirstDraftSource(value: unknown): string {
  if (typeof value !== "string") return "";
  // A NUL character ends the text for some readers, so it goes.
  return value.replace(/\u0000/g, "").replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[^\S\n]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Whether a first draft can be written from these words, read as readSurveyFirstDraftSource reads them: neither too few nor too many. */
export function surveyFirstDraftSourceFits(source: string): boolean {
  return source.length >= SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH && source.length <= SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH;
}

/** The choices of a proposed question, each named once, with keys made from their names. A choice may come as its name or as an object with a `label`. */
function readChoices(value: unknown): SurveyChoice[] {
  const choices: SurveyChoice[] = [];
  const named = new Set<string>();
  for (const entry of list(value)) {
    const label = text(isRecord(entry) ? entry.label : entry);
    if (!label || named.has(label.toLowerCase())) continue;
    named.add(label.toLowerCase());
    choices.push({ key: surveyKeyFrom(label, choices.map((choice) => choice.key), "choice"), label, synonyms: [] });
  }
  return choices;
}

/** A proposed question with the key given, or undefined for one with neither a short name nor wording. */
function readQuestion(value: unknown, taken: readonly string[]): SurveyQuestion | undefined {
  const record = isRecord(value) ? value : {};
  const label = text(record.label);
  const ask = text(record.ask);
  if (!label && !ask) return undefined;
  const type = surveyQuestionTypes.find((entry) => entry === record.type) ?? "text";
  const question: SurveyQuestion = { key: surveyKeyFrom(label, taken, "question"), label, ask, type, required: record.required === true };
  if (surveyTypeHasChoices(type)) question.choices = readChoices(record.choices);
  if (type === "number") {
    const min = finite(record.min);
    const max = finite(record.max);
    if (min !== undefined) question.min = min;
    if (max !== undefined) question.max = max;
  }
  if (surveyTypeIsScale(type)) {
    if (text(record.lowLabel)) question.lowLabel = text(record.lowLabel);
    if (text(record.highLabel)) question.highLabel = text(record.highLabel);
  }
  return question;
}

/** About how long a survey of this many questions takes when its model didn't say: half a minute a question. */
function minutesFor(questions: number): number {
  return Math.min(SURVEY_MAX_MINUTES, Math.max(1, Math.ceil(questions / 2)));
}

/**
 * A model's proposal as a draft the editor can hold. It never throws, and it
 * checks nothing: validateSurveyDefinition says what the draft still lacks.
 *
 * - A question with neither a short name nor wording is no question.
 * - A survey takes SURVEY_MAX_QUESTIONS questions, so the ones after that are
 *   left out and counted in `omitted`, for the owner to be told.
 * - One yes or no question may ask whether the team may follow up: the first
 *   the proposal marks with `followUpConsent`.
 * - The minutes are kept within what a survey may take, and worked out from
 *   the number of questions when the proposal gives none.
 * - The draft has no closings by answer and no question that depends on an
 *   earlier answer: those are the owner's to add.
 */
export function surveyFirstDraftFrom(proposal: unknown): SurveyFirstDraft {
  const record = isRecord(proposal) ? proposal : {};
  const questions: SurveyQuestion[] = [];
  let omitted = 0;
  let consent = false;
  for (const entry of list(record.questions)) {
    const question = readQuestion(entry, questions.map((earlier) => earlier.key));
    if (!question) continue;
    if (questions.length >= SURVEY_MAX_QUESTIONS) {
      omitted += 1;
      continue;
    }
    if (!consent && question.type === "yes_no" && isRecord(entry) && entry.followUpConsent === true) {
      question.role = "follow_up_consent";
      consent = true;
    }
    questions.push(question);
  }
  const minutes = finite(record.minutes);
  const draft = readSurveyDefinition({
    format: SURVEY_DEFINITION_FORMAT,
    purpose: record.purpose,
    opening: record.opening,
    audience: record.audience,
    closing: record.closing,
    closings: [],
    questions,
    maxMinutes: minutes === undefined ? minutesFor(questions.length) : Math.min(SURVEY_MAX_MINUTES, Math.max(1, Math.round(minutes))),
  });
  return { draft, omitted };
}

/** Whether a draft holds anything a first draft would replace: wording, a question or a closing by answer. */
export function surveyDraftHasContent(draft: SurveyDefinition): boolean {
  return [draft.purpose, draft.opening, draft.audience, draft.closing].some((line) => line.trim() !== "") || draft.questions.length > 0 || draft.closings.length > 0;
}
