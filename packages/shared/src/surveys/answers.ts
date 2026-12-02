// What a respondent's answer is once it is checked: a value in its
// question's type, or no value at all. The model that reads a transcript and
// the chat's tools both propose values; only what fits here is saved.

import { isSurveyDate, surveyQuestionOffersKeypad, SURVEY_NPS_MAX, SURVEY_NPS_MIN, SURVEY_RATING_MAX, SURVEY_RATING_MIN, type SurveyDefinition, type SurveyQuestion } from "./definition";

/**
 * What became of a question in one response: answered with a value that fits
 * its type; unclear, when the respondent said something that doesn't; declined,
 * when they chose not to answer; or not asked, because the conversation ended
 * first or its "only ask if" didn't hold.
 */
export const surveyAnswerStatuses = ["answered", "unclear", "declined", "not_asked"] as const;
export type SurveyAnswerStatus = (typeof surveyAnswerStatuses)[number];

/** Where an answer came from: said aloud, pressed on the phone keypad, typed in a chat, or corrected by the team. */
export const surveyAnswerSources = ["voice", "keypad", "chat", "edit"] as const;
export type SurveyAnswerSource = (typeof surveyAnswerSources)[number];

/**
 * An answer's value: text; a number, also for a rating and a 0 to 10 score;
 * true for yes; a choice's key; several choices' keys in the question's
 * order; or a date as YYYY-MM-DD.
 */
export type SurveyAnswerValue = string | number | boolean | string[];

/** One question's place in a response, as conditions and cohort rules read it. */
export type SurveyAnswerState = { status: SurveyAnswerStatus; value?: SurveyAnswerValue | undefined };

/** A response's answers by question key. A question without an entry has not come up. */
export type SurveyAnswerMap = Readonly<Record<string, SurveyAnswerState | undefined>>;

/** Longest open answer kept. */
export const SURVEY_TEXT_ANSWER_MAX_LENGTH = 2_000;
/** Longest quote of the respondent's own words kept beside an answer. */
export const SURVEY_QUOTE_MAX_LENGTH = 500;

// What PostgreSQL won't store in text or in JSON: the NUL character, and half
// of a pair, which is what a cut through the middle of an emoji leaves.
const unstorable = /[\u0000\uD800-\uDFFF]/gu;

/**
 * A respondent's words as they are kept: trimmed, `max` characters at most,
 * and without what the database refuses, so an answer is never lost to one
 * character in it.
 */
export function surveyKeptText(text: string, max: number): string {
  return text.replace(unstorable, "").trim().slice(0, max).replace(unstorable, "").trimEnd();
}

function numberFrom(raw: unknown): number | undefined {
  const value = typeof raw === "number" ? raw : typeof raw === "string" && /^-?\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw.trim()) : undefined;
  // Digits can spell a number too large to be one: hundreds of them read as Infinity, which JSON stores as null.
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

function wholeNumberIn(raw: unknown, min: number, max: number): number | undefined {
  const value = numberFrom(raw);
  return value !== undefined && Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}

const words = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The key of the choice named by its label, one of its other words or its
 * key, whatever the capitals. A label comes first, then another word, then a
 * key: the models that propose a choice write it the way its question shows
 * it, by its label, and never see a key. So a choice's own name is never
 * taken for another choice's other word, or for the key a choice keeps from
 * the label it had before.
 */
function choiceKey(question: SurveyQuestion, raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const named = words(raw);
  const choices = question.choices ?? [];
  const found = choices.find((choice) => words(choice.label) === named)
    ?? choices.find((choice) => choice.synonyms.some((synonym) => words(synonym) === named))
    ?? choices.find((choice) => choice.key === named);
  return found?.key;
}

/**
 * `raw` as an answer to `question`, or undefined when it doesn't fit: text
 * with something in it; a number within the question's range; a yes or no; a
 * choice of the question's, by label, one of its other words or key; a whole
 * score on its scale; a real date. Nothing is rounded or guessed: 7.5 is not a
 * score, and an unknown choice is no choice.
 */
export function surveyAnswerValue(question: SurveyQuestion, raw: unknown): SurveyAnswerValue | undefined {
  switch (question.type) {
    case "text": {
      const value = typeof raw === "string" ? surveyKeptText(raw, SURVEY_TEXT_ANSWER_MAX_LENGTH) : "";
      return value || undefined;
    }
    case "number": {
      const value = numberFrom(raw);
      if (value === undefined || (question.min !== undefined && value < question.min) || (question.max !== undefined && value > question.max)) return undefined;
      return value;
    }
    case "yes_no": {
      if (typeof raw === "boolean") return raw;
      const value = typeof raw === "string" ? words(raw) : "";
      return value === "yes" || value === "true" ? true : value === "no" || value === "false" ? false : undefined;
    }
    case "single_choice":
      return choiceKey(question, raw);
    case "multiple_choice": {
      const named = new Set((Array.isArray(raw) ? raw : [raw]).map((entry) => choiceKey(question, entry)));
      // One unknown choice spoils the answer: saving the rest would hide what the respondent said.
      if (named.has(undefined)) return undefined;
      const keys = (question.choices ?? []).map((choice) => choice.key).filter((key) => named.has(key));
      return keys.length ? keys : undefined;
    }
    case "rating":
      return wholeNumberIn(raw, SURVEY_RATING_MIN, SURVEY_RATING_MAX);
    case "nps":
      return wholeNumberIn(raw, SURVEY_NPS_MIN, SURVEY_NPS_MAX);
    case "date":
      return typeof raw === "string" && isSurveyDate(raw.trim()) ? raw.trim() : undefined;
  }
}

/** The most keys one answer pressed on the keypad may have. */
export const SURVEY_KEYPAD_MAX_KEYS = 12;
const keypadKeys = new RegExp(`^[0-9]{1,${SURVEY_KEYPAD_MAX_KEYS}}$`);

/**
 * The answer a caller gave by pressing `keys`, the digits in the order
 * pressed, on a question that takes the keypad: the score or number typed, 1
 * for yes and 2 for no, or the choice in that place on the list. Undefined
 * for anything else, such as a key no choice has.
 */
export function surveyKeypadValue(question: SurveyQuestion, keys: string): SurveyAnswerValue | undefined {
  if (!question.keypad || !keypadKeys.test(keys)) return undefined;
  switch (question.type) {
    case "rating":
    case "nps":
    case "number":
      // A number typed with a leading zero, such as 07, was not meant as 7.
      return keys.length > 1 && keys.startsWith("0") ? undefined : surveyAnswerValue(question, keys);
    case "yes_no":
      return keys === "1" ? true : keys === "2" ? false : undefined;
    case "single_choice":
      return keys.length === 1 && keys !== "0" ? question.choices?.[Number(keys) - 1]?.key : undefined;
    default:
      return undefined;
  }
}

/**
 * Whether another key could still belong to the answer that `keys` starts, on
 * some question of the survey that offers the keypad: 1 may be the start of
 * 10 on a 0 to 10 score, and a number goes on while it stays inside its
 * question's range. A call can't tell which question a caller is answering,
 * so it asks this of the whole survey, and waits a moment for the next key
 * when the answer is yes.
 */
export function surveyKeypadMayContinue(definition: Pick<SurveyDefinition, "questions">, keys: string): boolean {
  // A number typed with a leading zero is no answer, so nothing follows a 0.
  if (!keypadKeys.test(keys) || keys.length >= SURVEY_KEYPAD_MAX_KEYS || keys.startsWith("0")) return false;
  const longer = Number(`${keys}0`);
  return definition.questions.some((question) => {
    if (!surveyQuestionOffersKeypad(question)) return false;
    if (question.type === "nps") return longer <= SURVEY_NPS_MAX;
    return question.type === "number" && (question.max === undefined || longer <= question.max);
  });
}

/**
 * An answer as plain text for a table or an export: a choice's label, several
 * joined by commas, "yes" or "no", or the number or date as written. The
 * dashboard words yes and no in its own language.
 */
export function surveyAnswerText(question: Pick<SurveyQuestion, "choices">, value: SurveyAnswerValue): string {
  const label = (key: string) => question.choices?.find((choice) => choice.key === key)?.label ?? key;
  if (Array.isArray(value)) return value.map(label).join(", ");
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  return question.choices ? label(value) : value;
}
