// Surveys a receptionist runs on a call or in a chat (docs/features/surveys.md).
// A survey's definition is what a version freezes: what the receptionist says
// first and last, and the questions, each with a type the answers are checked
// against. This module holds its shape, its limits and its checks, and reads
// nothing: the database, the dashboard, the agent and the API share it.

import { trimEndWhere } from "../text";

/** The definition's own format number, so a later shape can still read this one. */
export const SURVEY_DEFINITION_FORMAT = 1;

/** What the engine runs: a survey asks for opinions; a form, built later on the same engine, collects details. */
export const surveyKinds = ["survey", "form"] as const;
export type SurveyKind = (typeof surveyKinds)[number];

/** A survey runs for its receptionists only while it is active; an archived one is kept for its responses. */
export const surveyStatuses = ["draft", "active", "paused", "archived"] as const;
export type SurveyStatus = (typeof surveyStatuses)[number];

export const surveyQuestionTypes = ["text", "number", "yes_no", "single_choice", "multiple_choice", "rating", "nps", "date"] as const;
export type SurveyQuestionType = (typeof surveyQuestionTypes)[number];

/** How a condition compares an answer; which ones a question takes depends on its type (surveyOperatorsFor). */
export const surveyConditionOperators = ["equals", "not_equals", "at_least", "at_most", "includes", "excludes", "within_days", "answered", "not_answered"] as const;
export type SurveyConditionOperator = (typeof surveyConditionOperators)[number];

/** What an answer is used for besides the charts. follow_up_consent: a yes lets the team tie the response to the person and follow up. */
export const surveyQuestionRoles = ["follow_up_consent"] as const;
export type SurveyQuestionRole = (typeof surveyQuestionRoles)[number];

/** Surveys a business may keep, not counting archived ones. */
export const MAX_SURVEYS_PER_BUSINESS = 50;
export const SURVEY_NAME_MAX_LENGTH = 80;
/** Days before the same phone or browser counts as a new respondent again: what a new survey starts with, and the most one may set. 0 counts every response. */
export const SURVEY_REPEAT_DAYS_DEFAULT = 30;
export const SURVEY_REPEAT_DAYS_MAX = 365;
export const SURVEY_PURPOSE_MAX_LENGTH = 200;
export const SURVEY_OPENING_MAX_LENGTH = 400;
export const SURVEY_AUDIENCE_MAX_LENGTH = 120;
export const SURVEY_CLOSING_MAX_LENGTH = 300;
/** Closings that depend on an answer, besides the one every respondent gets otherwise. */
export const SURVEY_MAX_CLOSINGS = 5;
/** A call that asks more than this many questions loses most callers before the end. */
export const SURVEY_MAX_QUESTIONS = 20;
export const SURVEY_QUESTION_LABEL_MAX_LENGTH = 80;
export const SURVEY_QUESTION_ASK_MAX_LENGTH = 300;
export const SURVEY_MIN_CHOICES = 2;
export const SURVEY_MAX_CHOICES = 10;
export const SURVEY_CHOICE_LABEL_MAX_LENGTH = 60;
export const SURVEY_CHOICE_MAX_SYNONYMS = 8;
export const SURVEY_CHOICE_SYNONYM_MAX_LENGTH = 40;
/** A phone keypad has nine keys to choose with; zero and the signs stay free. */
export const SURVEY_KEYPAD_MAX_CHOICES = 9;
export const SURVEY_SCALE_LABEL_MAX_LENGTH = 60;
/** How long a survey may ask its respondent to stay, in minutes. */
export const SURVEY_MAX_MINUTES = 15;
export const SURVEY_DEFAULT_MINUTES = 3;
/** Most days ahead a "within days" condition may look. */
export const SURVEY_CONDITION_MAX_DAYS = 3650;
/** The stored JSON of one definition, in characters: far above any definition these limits allow. */
export const SURVEY_DEFINITION_MAX_CHARS = 60_000;

/** A question's or choice's key: what exports, conditions and cohort rules name it by, so it never changes once published. */
export const SURVEY_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
export const SURVEY_KEY_MAX_LENGTH = 40;
// Answers and counts are kept by key in plain objects, and every object
// already has a `constructor`: the one name of that kind the pattern lets
// through. A question or a choice under it would read as answered before
// anyone answered, so it is no key.
const RESERVED_KEYS: ReadonlySet<string> = new Set(["constructor"]);

/** Whether text can be the key of a question or a choice: the pattern's, and not a name every object already has. */
export function isSurveyKey(key: string): boolean {
  return SURVEY_KEY_PATTERN.test(key) && !RESERVED_KEYS.has(key);
}

export const SURVEY_RATING_MIN = 1;
export const SURVEY_RATING_MAX = 5;
export const SURVEY_NPS_MIN = 0;
export const SURVEY_NPS_MAX = 10;

export type SurveyChoice = {
  key: string;
  label: string;
  /** Other words people use for this choice, which the answer check also accepts. */
  synonyms: string[];
};

/**
 * A test on one question's answer. Every operator but not_answered holds only
 * for a question that was answered; `value` is a number, a yes or no, a
 * choice's key, a date as YYYY-MM-DD, or a number of days for within_days.
 */
export type SurveyCondition = {
  question: string;
  operator: SurveyConditionOperator;
  value?: string | number | boolean;
};

export type SurveyQuestion = {
  key: string;
  /** The short name charts and exports show. */
  label: string;
  /** The question as the receptionist asks it. Closed questions keep this wording. */
  ask: string;
  type: SurveyQuestionType;
  /** A required question is asked again once when the answer is unclear; no question forces an answer. */
  required: boolean;
  /** For one choice and several choices. */
  choices?: SurveyChoice[];
  /** Read the choices in a different order in each conversation, for choices with no natural order: on the phone people favour the last one they hear. */
  rotateChoices?: boolean;
  /** For a number: the lowest and highest answer taken. */
  min?: number;
  max?: number;
  /** For a rating or a 0 to 10 score: what the lowest and highest numbers mean. */
  lowLabel?: string;
  highLabel?: string;
  /** A phone caller may press the answer on the keypad. */
  keypad?: boolean;
  /** The receptionist never reads this answer back. */
  sensitive?: boolean;
  /** Asked only when this holds for an earlier question. */
  onlyIf?: SurveyCondition;
  role?: SurveyQuestionRole;
};

/** A closing for respondents whose answers match `when`, such as an apology after a low score. */
export type SurveyClosing = { when: SurveyCondition; say: string };

export type SurveyDefinition = {
  format: typeof SURVEY_DEFINITION_FORMAT;
  /** One line on what the survey is for, which the receptionist and the survey card can say. */
  purpose: string;
  /** What the receptionist says first. The notice that it is an AI and that the conversation is recorded follows it on every survey. */
  opening: string;
  /** Who reads the answers, as the card and the receptionist tell the respondent. */
  audience: string;
  /** What the receptionist says last, unless one of `closings` fits the answers. */
  closing: string;
  /** The first one whose condition holds replaces `closing`. */
  closings: SurveyClosing[];
  questions: SurveyQuestion[];
  /** About how long the survey takes, which the card tells the respondent and the receptionist keeps to. */
  maxMinutes: number;
};

/** One thing wrong with a definition: where, as a path such as "questions.2.choices.0.label", and what. */
export type SurveyIssue = { path: string; code: SurveyIssueCode; limit?: number };

export const surveyIssueCodes = [
  "required",
  "too_long",
  "too_few",
  "too_many",
  "invalid",
  "duplicate",
  "unknown_question",
  "not_earlier",
  "operator_not_allowed",
  "value_invalid",
  "choices_not_allowed",
  "range_not_allowed",
  "range_invalid",
  "scale_labels_not_allowed",
  "keypad_not_allowed",
  "role_not_allowed",
] as const;
export type SurveyIssueCode = (typeof surveyIssueCodes)[number];

const choiceTypes: ReadonlySet<SurveyQuestionType> = new Set(["single_choice", "multiple_choice"]);
const scaleTypes: ReadonlySet<SurveyQuestionType> = new Set(["rating", "nps"]);
const keypadTypes: ReadonlySet<SurveyQuestionType> = new Set(["number", "yes_no", "single_choice", "rating", "nps"]);

/** Whether a question of this type offers choices. */
export function surveyTypeHasChoices(type: SurveyQuestionType): boolean {
  return choiceTypes.has(type);
}

/** Whether a question of this type is a scale whose ends can be named. */
export function surveyTypeIsScale(type: SurveyQuestionType): boolean {
  return scaleTypes.has(type);
}

/** Whether a phone caller could press this question's answer: a number, a yes or no, a score, or one of up to nine choices. */
export function surveyQuestionTakesKeypad(question: Pick<SurveyQuestion, "type" | "choices">): boolean {
  if (!keypadTypes.has(question.type)) return false;
  return question.type !== "single_choice" || (question.choices?.length ?? 0) <= SURVEY_KEYPAD_MAX_CHOICES;
}

/** Whether this question lets a phone caller press its answer: it asks for the keypad, and its answer can be pressed. */
export function surveyQuestionOffersKeypad(question: Pick<SurveyQuestion, "type" | "choices" | "keypad">): boolean {
  return question.keypad === true && surveyQuestionTakesKeypad(question);
}

/** Whether any of a survey's questions lets a phone caller press its answer. */
export function surveyOffersKeypad(definition: Pick<SurveyDefinition, "questions">): boolean {
  return definition.questions.some(surveyQuestionOffersKeypad);
}

const answeredOperators: SurveyConditionOperator[] = ["answered", "not_answered"];
const operatorsByType: Record<SurveyQuestionType, SurveyConditionOperator[]> = {
  text: answeredOperators,
  number: ["equals", "not_equals", "at_least", "at_most", ...answeredOperators],
  rating: ["equals", "not_equals", "at_least", "at_most", ...answeredOperators],
  nps: ["equals", "not_equals", "at_least", "at_most", ...answeredOperators],
  yes_no: ["equals", "not_equals", ...answeredOperators],
  single_choice: ["equals", "not_equals", ...answeredOperators],
  multiple_choice: ["includes", "excludes", ...answeredOperators],
  date: ["at_least", "at_most", "within_days", ...answeredOperators],
};

/** The comparisons a condition on a question of this type may use. */
export function surveyOperatorsFor(type: SurveyQuestionType): readonly SurveyConditionOperator[] {
  return operatorsByType[type];
}

/** Whether a condition with this operator compares against a value. */
export function surveyOperatorTakesValue(operator: SurveyConditionOperator): boolean {
  return operator !== "answered" && operator !== "not_answered";
}

/** Whether text is a calendar date written as YYYY-MM-DD. The year 0000 is none: PostgreSQL has no such year, so a query that compared with it would fail. */
export function isSurveyDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A definition with nothing in it yet, as a new survey starts. */
export function emptySurveyDefinition(): SurveyDefinition {
  return { format: SURVEY_DEFINITION_FORMAT, purpose: "", opening: "", audience: "", closing: "", closings: [], questions: [], maxMinutes: SURVEY_DEFAULT_MINUTES };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const oneOf = <T extends string>(values: readonly T[], value: unknown): T | undefined => values.find((entry) => entry === value);

/** A condition from stored or posted JSON; undefined for anything that isn't an object. An unknown comparison reads as "answered". */
export function readSurveyCondition(input: unknown): SurveyCondition | undefined {
  if (!isRecord(input)) return undefined;
  const operator = oneOf(surveyConditionOperators, input.operator) ?? "answered";
  const value = typeof input.value === "string" ? input.value.trim() : typeof input.value === "number" || typeof input.value === "boolean" ? input.value : undefined;
  return { question: text(input.question), operator, ...(surveyOperatorTakesValue(operator) && value !== undefined ? { value } : {}) };
}

function readChoice(input: unknown): SurveyChoice {
  const record = isRecord(input) ? input : {};
  // The editor writes a choice's other words in one field with commas between them, so a comma ends a word wherever a choice is read.
  const synonyms = list(record.synonyms).flatMap((entry) => text(entry).split(",")).map((word) => word.trim()).filter(Boolean);
  return { key: text(record.key), label: text(record.label), synonyms };
}

function readQuestion(input: unknown): SurveyQuestion {
  const record = isRecord(input) ? input : {};
  const type = oneOf(surveyQuestionTypes, record.type) ?? "text";
  const onlyIf = readSurveyCondition(record.onlyIf);
  const role = oneOf(surveyQuestionRoles, record.role);
  return {
    key: text(record.key),
    label: text(record.label),
    ask: text(record.ask),
    type,
    required: record.required === true,
    ...(Array.isArray(record.choices) ? { choices: record.choices.map(readChoice) } : {}),
    ...(record.rotateChoices === true ? { rotateChoices: true } : {}),
    ...(typeof record.min === "number" ? { min: record.min } : {}),
    ...(typeof record.max === "number" ? { max: record.max } : {}),
    ...(text(record.lowLabel) ? { lowLabel: text(record.lowLabel) } : {}),
    ...(text(record.highLabel) ? { highLabel: text(record.highLabel) } : {}),
    ...(record.keypad === true ? { keypad: true } : {}),
    ...(record.sensitive === true ? { sensitive: true } : {}),
    ...(onlyIf ? { onlyIf } : {}),
    ...(role ? { role } : {}),
  };
}

/**
 * A definition from stored or posted JSON, in this module's shape: text
 * trimmed with its runs of white space joined, a choice's other words split
 * at their commas, anything unknown dropped, and whatever is missing empty.
 * It never throws, and it checks nothing:
 * validateSurveyDefinition says what is wrong with what it returns.
 */
export function readSurveyDefinition(input: unknown): SurveyDefinition {
  const record = isRecord(input) ? input : {};
  const minutes = typeof record.maxMinutes === "number" && Number.isFinite(record.maxMinutes) ? Math.round(record.maxMinutes) : SURVEY_DEFAULT_MINUTES;
  return {
    format: SURVEY_DEFINITION_FORMAT,
    purpose: text(record.purpose),
    opening: text(record.opening),
    audience: text(record.audience),
    closing: text(record.closing),
    closings: list(record.closings).flatMap((entry) => {
      const when = isRecord(entry) ? readSurveyCondition(entry.when) : undefined;
      return when && isRecord(entry) ? [{ when, say: text(entry.say) }] : [];
    }),
    questions: list(record.questions).map(readQuestion),
    maxMinutes: minutes,
  };
}

/**
 * Whether two definitions, as stored or posted JSON, say the same thing.
 * PostgreSQL returns a JSON object's keys in its own order, so both are read
 * into this module's shape first.
 */
export function sameSurveyDefinition(one: unknown, other: unknown): boolean {
  return JSON.stringify(readSurveyDefinition(one)) === JSON.stringify(readSurveyDefinition(other));
}

type Report = (path: string, code: SurveyIssueCode, limit?: number) => void;

function checkText(report: Report, path: string, value: string, max: number, required = true): void {
  if (!value) {
    if (required) report(path, "required");
  } else if (value.length > max) report(path, "too_long", max);
}

/** Whether `value` is one a condition with this operator may compare this question's answer against. */
function conditionValueFits(question: SurveyQuestion, operator: SurveyConditionOperator, value: SurveyCondition["value"]): boolean {
  if (operator === "within_days") return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= SURVEY_CONDITION_MAX_DAYS;
  switch (question.type) {
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "rating": return typeof value === "number" && Number.isInteger(value) && value >= SURVEY_RATING_MIN && value <= SURVEY_RATING_MAX;
    case "nps": return typeof value === "number" && Number.isInteger(value) && value >= SURVEY_NPS_MIN && value <= SURVEY_NPS_MAX;
    case "yes_no": return typeof value === "boolean";
    case "single_choice":
    case "multiple_choice": return typeof value === "string" && (question.choices ?? []).some((choice) => choice.key === value);
    case "date": return isSurveyDate(value);
    default: return false;
  }
}

/**
 * What is wrong with a condition, reported under `path`. `known` holds the
 * questions it may name: for "only ask if", the ones asked before it.
 */
export function checkSurveyCondition(condition: SurveyCondition, known: ReadonlyMap<string, SurveyQuestion>, options: { path: string; later?: ReadonlySet<string> }): SurveyIssue[] {
  const issues: SurveyIssue[] = [];
  const question = known.get(condition.question);
  if (!question) {
    issues.push({ path: `${options.path}.question`, code: !condition.question ? "required" : options.later?.has(condition.question) ? "not_earlier" : "unknown_question" });
    return issues;
  }
  if (!surveyOperatorsFor(question.type).includes(condition.operator)) {
    issues.push({ path: `${options.path}.operator`, code: "operator_not_allowed" });
    return issues;
  }
  if (surveyOperatorTakesValue(condition.operator) && !conditionValueFits(question, condition.operator, condition.value)) {
    issues.push({ path: `${options.path}.value`, code: condition.value === undefined || condition.value === "" ? "required" : "value_invalid" });
  }
  return issues;
}

function checkChoices(report: Report, path: string, question: SurveyQuestion): void {
  const choices = question.choices ?? [];
  if (!surveyTypeHasChoices(question.type)) {
    if (choices.length) report(`${path}.choices`, "choices_not_allowed");
    if (question.rotateChoices) report(`${path}.rotateChoices`, "choices_not_allowed");
    return;
  }
  if (choices.length < SURVEY_MIN_CHOICES) report(`${path}.choices`, "too_few", SURVEY_MIN_CHOICES);
  if (choices.length > SURVEY_MAX_CHOICES) report(`${path}.choices`, "too_many", SURVEY_MAX_CHOICES);
  const keys = new Set<string>();
  const labels = new Set<string>();
  // What each choice goes by when an answer names it (answers.ts): its label and its other words, whatever the capitals.
  const named = (value: string) => text(value).toLowerCase();
  const names = choices.map((choice) => new Set([choice.label, ...choice.synonyms].map(named).filter(Boolean)));
  choices.forEach((choice, index) => {
    const at = `${path}.choices.${index}`;
    if (!choice.key) report(`${at}.key`, "required");
    else if (!isSurveyKey(choice.key)) report(`${at}.key`, "invalid");
    else if (keys.has(choice.key)) report(`${at}.key`, "duplicate");
    keys.add(choice.key);
    checkText(report, `${at}.label`, choice.label, SURVEY_CHOICE_LABEL_MAX_LENGTH);
    const label = named(choice.label);
    if (label && labels.has(label)) report(`${at}.label`, "duplicate");
    labels.add(label);
    if (choice.synonyms.length > SURVEY_CHOICE_MAX_SYNONYMS) report(`${at}.synonyms`, "too_many", SURVEY_CHOICE_MAX_SYNONYMS);
    choice.synonyms.forEach((synonym, position) => {
      if (synonym.length > SURVEY_CHOICE_SYNONYM_MAX_LENGTH) report(`${at}.synonyms.${position}`, "too_long", SURVEY_CHOICE_SYNONYM_MAX_LENGTH);
      // Another word that is also another choice's name or other word would name whichever of the two comes first.
      else if (names.some((others, other) => other !== index && others.has(named(synonym)))) report(`${at}.synonyms.${position}`, "duplicate");
    });
  });
}

function checkQuestion(report: Report, path: string, question: SurveyQuestion): void {
  if (!question.key) report(`${path}.key`, "required");
  else if (!isSurveyKey(question.key)) report(`${path}.key`, "invalid");
  checkText(report, `${path}.label`, question.label, SURVEY_QUESTION_LABEL_MAX_LENGTH);
  checkText(report, `${path}.ask`, question.ask, SURVEY_QUESTION_ASK_MAX_LENGTH);
  checkChoices(report, path, question);
  if (question.type !== "number") {
    if (question.min !== undefined || question.max !== undefined) report(`${path}.min`, "range_not_allowed");
  } else if ([question.min, question.max].some((bound) => bound !== undefined && !Number.isFinite(bound)) || (question.min !== undefined && question.max !== undefined && question.min > question.max)) {
    report(`${path}.min`, "range_invalid");
  }
  if (!surveyTypeIsScale(question.type) && (question.lowLabel || question.highLabel)) report(`${path}.lowLabel`, "scale_labels_not_allowed");
  if (question.lowLabel && question.lowLabel.length > SURVEY_SCALE_LABEL_MAX_LENGTH) report(`${path}.lowLabel`, "too_long", SURVEY_SCALE_LABEL_MAX_LENGTH);
  if (question.highLabel && question.highLabel.length > SURVEY_SCALE_LABEL_MAX_LENGTH) report(`${path}.highLabel`, "too_long", SURVEY_SCALE_LABEL_MAX_LENGTH);
  if (question.keypad && !surveyQuestionTakesKeypad(question)) report(`${path}.keypad`, "keypad_not_allowed");
  if (question.role === "follow_up_consent" && question.type !== "yes_no") report(`${path}.role`, "role_not_allowed");
}

/**
 * Everything that keeps a definition from being published, in the order the
 * editor shows it. An empty list means every conversation can run it: each
 * question has a key no other has, wording, and what its type needs, and each
 * condition names an earlier question with a comparison its type takes.
 */
export function validateSurveyDefinition(definition: SurveyDefinition): SurveyIssue[] {
  const issues: SurveyIssue[] = [];
  const report: Report = (path, code, limit) => void issues.push({ path, code, ...(limit !== undefined ? { limit } : {}) });
  checkText(report, "purpose", definition.purpose, SURVEY_PURPOSE_MAX_LENGTH);
  checkText(report, "opening", definition.opening, SURVEY_OPENING_MAX_LENGTH);
  checkText(report, "audience", definition.audience, SURVEY_AUDIENCE_MAX_LENGTH);
  checkText(report, "closing", definition.closing, SURVEY_CLOSING_MAX_LENGTH);
  if (!Number.isInteger(definition.maxMinutes) || definition.maxMinutes < 1 || definition.maxMinutes > SURVEY_MAX_MINUTES) report("maxMinutes", "invalid", SURVEY_MAX_MINUTES);
  if (!definition.questions.length) report("questions", "too_few", 1);
  if (definition.questions.length > SURVEY_MAX_QUESTIONS) report("questions", "too_many", SURVEY_MAX_QUESTIONS);

  const every = new Set(definition.questions.map((question) => question.key));
  const earlier = new Map<string, SurveyQuestion>();
  let consent = false;
  definition.questions.forEach((question, index) => {
    const path = `questions.${index}`;
    checkQuestion(report, path, question);
    if (question.key && earlier.has(question.key)) report(`${path}.key`, "duplicate");
    if (question.role === "follow_up_consent") {
      if (consent) report(`${path}.role`, "duplicate");
      consent = true;
    }
    if (question.onlyIf) issues.push(...checkSurveyCondition(question.onlyIf, earlier, { path: `${path}.onlyIf`, later: every }));
    if (question.key && !earlier.has(question.key)) earlier.set(question.key, question);
  });

  if (definition.closings.length > SURVEY_MAX_CLOSINGS) report("closings", "too_many", SURVEY_MAX_CLOSINGS);
  definition.closings.forEach((closing, index) => {
    checkText(report, `closings.${index}.say`, closing.say, SURVEY_CLOSING_MAX_LENGTH);
    issues.push(...checkSurveyCondition(closing.when, earlier, { path: `closings.${index}.when` }));
  });
  return issues;
}

/**
 * A key for a new question or choice, from its label: lower-case letters and
 * digits joined by underscores, starting with a letter, with a number added
 * when `taken` already has it or it is no key (isSurveyKey). A label with no
 * letters gives `fallback`.
 */
export function surveyKeyFrom(label: string, taken: Iterable<string> = [], fallback = "question"): string {
  const words = label.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  let base = words.join("_");
  if (!/^[a-z]/.test(base)) base = base ? `${fallback}_${base}` : fallback;
  base = trimEndWhere(base.slice(0, SURVEY_KEY_MAX_LENGTH - 3), (character) => character === "_");
  const used = new Set([...taken, ...RESERVED_KEYS]);
  if (!used.has(base)) return base;
  for (let number = 2; ; number += 1) {
    const candidate = `${base}_${number}`;
    if (!used.has(candidate)) return candidate;
  }
}
