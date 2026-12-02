// What an editor does to a survey's definition, as functions from one
// definition to the next: a new question of a type, a question as another
// type, a question or a choice under another name, and a condition to start
// from. The dashboard's editor uses them; anything else that edits a
// definition can too.
//
// Keys are made here and never typed. A question's key follows its short
// name until the survey's published version asks it; from then on responses,
// exports and rules name its answers by that key, so it stays whatever the
// name becomes. A choice's key works the same way within its question.

import {
  surveyKeyFrom,
  surveyOperatorsFor,
  surveyOperatorTakesValue,
  surveyQuestionTakesKeypad,
  surveyTypeHasChoices,
  surveyTypeIsScale,
  SURVEY_NPS_MAX,
  SURVEY_RATING_MAX,
  type SurveyChoice,
  type SurveyCondition,
  type SurveyConditionOperator,
  type SurveyDefinition,
  type SurveyQuestion,
  type SurveyQuestionType,
} from "./definition";

/** The definition conversations run now, where a function needs to know which keys are in use; none before the first publication. */
type Published = SurveyDefinition | null | undefined;

/** Whether the published version asks a question under this key. */
export function surveyQuestionIsPublished(published: Published, key: string): boolean {
  return key !== "" && Boolean(published?.questions.some((question) => question.key === key));
}

/** Whether the published version offers this choice on the question with this key. */
export function surveyChoiceIsPublished(published: Published, questionKey: string, choiceKey: string): boolean {
  if (questionKey === "" || choiceKey === "") return false;
  return Boolean(published?.questions.find((question) => question.key === questionKey)?.choices?.some((choice) => choice.key === choiceKey));
}

/**
 * A key for a question from its short name, unlike the definition's other
 * questions' and unlike any the published version uses: a question added
 * after one was removed doesn't take over the answers that conversations
 * still give under the removed one's key. Only the version that runs now is
 * looked at. A key an earlier version used and this one no longer has can
 * come back with a question of the same short name, and the results then
 * count both under it for as long as the type is the same (results.ts).
 * `index` is the question's place, whose own key doesn't count; leave it out
 * for a new question.
 */
export function surveyQuestionKeyFor(definition: SurveyDefinition, label: string, index = -1, published?: Published): string {
  const others = definition.questions.filter((_, position) => position !== index).map((question) => question.key);
  return surveyKeyFrom(label, [...others, ...(published?.questions.map((question) => question.key) ?? [])].filter(Boolean), "question");
}

/**
 * A key for a choice from its label, unlike the question's other choices'.
 * The published version isn't looked at: a choice added under the label of
 * one that was removed takes its key again, and the results count it as the
 * same choice. `index` is the choice's place; leave it out for a new one.
 */
export function surveyChoiceKeyFor(question: Pick<SurveyQuestion, "choices">, label: string, index = -1): string {
  return surveyKeyFrom(label, (question.choices ?? []).filter((_, position) => position !== index).map((choice) => choice.key).filter(Boolean), "choice");
}

/** A choice with no label yet, and a key unlike the question's other choices'. */
export function newSurveyChoice(question: Pick<SurveyQuestion, "choices">): SurveyChoice {
  return { key: surveyChoiceKeyFor(question, ""), label: "", synonyms: [] };
}

/** Two choices to start a choice question with. */
function startingChoices(): SurveyChoice[] {
  const first = newSurveyChoice({});
  return [first, newSurveyChoice({ choices: [first] })];
}

/**
 * A question of this type with nothing written yet: a key of its own, and two
 * empty choices when the type offers choices. A score from 0 to 10 or a
 * rating is the one question asked of everybody, so it starts required.
 */
export function newSurveyQuestion(definition: SurveyDefinition, type: SurveyQuestionType, published?: Published): SurveyQuestion {
  return {
    key: surveyQuestionKeyFor(definition, "", -1, published),
    label: "",
    ask: "",
    type,
    required: surveyTypeIsScale(type),
    ...(surveyTypeHasChoices(type) ? { choices: startingChoices() } : {}),
  };
}

/**
 * The question as another type. It keeps its key, short name, wording and
 * condition, and drops what the new type has no use for: choices, a range,
 * the ends of a scale, the keypad and the consent role. Conditions that
 * compare its answer are left as they are, for validateSurveyDefinition to
 * point at the ones that no longer fit.
 */
export function surveyQuestionAs(question: SurveyQuestion, type: SurveyQuestionType): SurveyQuestion {
  if (question.type === type) return question;
  const next: SurveyQuestion = { key: question.key, label: question.label, ask: question.ask, type, required: question.required };
  if (surveyTypeHasChoices(type)) {
    next.choices = question.choices?.length ? question.choices : startingChoices();
    if (question.rotateChoices) next.rotateChoices = true;
  }
  if (surveyTypeIsScale(type)) {
    if (question.lowLabel) next.lowLabel = question.lowLabel;
    if (question.highLabel) next.highLabel = question.highLabel;
  }
  if (question.keypad && surveyQuestionTakesKeypad(next)) next.keypad = true;
  if (question.sensitive) next.sensitive = true;
  if (question.onlyIf) next.onlyIf = question.onlyIf;
  if (question.role === "follow_up_consent" && type === "yes_no") next.role = question.role;
  return next;
}

/** The first value a comparison on this question could take: a low or a high score, yes, the first choice, a week, or nothing to start from. */
function startingValue(question: SurveyQuestion, operator: SurveyConditionOperator): SurveyCondition["value"] {
  if (operator === "within_days") return 7;
  switch (question.type) {
    case "nps": return operator === "at_least" ? SURVEY_NPS_MAX - 1 : 6;
    case "rating": return operator === "at_least" ? SURVEY_RATING_MAX - 1 : 2;
    case "yes_no": return true;
    case "single_choice":
    case "multiple_choice": return question.choices?.find((choice) => choice.key)?.key;
    default: return undefined;
  }
}

/**
 * A condition on this question with the comparison given, or the first one
 * its type takes, and a value to start from where there is an obvious one:
 * 6 or less on a 0 to 10 score, 2 or less on a rating, the first choice, yes.
 */
export function surveyConditionOn(question: SurveyQuestion, operator?: SurveyConditionOperator): SurveyCondition {
  const allowed = surveyOperatorsFor(question.type);
  const preferred: SurveyConditionOperator | undefined = surveyTypeIsScale(question.type) ? "at_most" : undefined;
  const chosen = operator && allowed.includes(operator) ? operator : preferred ?? allowed[0] ?? "answered";
  const value = surveyOperatorTakesValue(chosen) ? startingValue(question, chosen) : undefined;
  return { question: question.key, operator: chosen, ...(value !== undefined ? { value } : {}) };
}

/**
 * The condition with another comparison on the same question. It keeps the
 * value it compared with where the new comparison can still use it, and
 * starts from an obvious one otherwise: a number of days and a date are not
 * each other's values.
 */
export function surveyConditionWithOperator(question: SurveyQuestion, condition: SurveyCondition, operator: SurveyConditionOperator): SurveyCondition {
  const next = surveyConditionOn(question, operator);
  const value = condition.value;
  if (value === undefined || condition.question !== question.key || !surveyOperatorTakesValue(next.operator)) return next;
  if ((next.operator === "within_days") !== (condition.operator === "within_days")) return next;
  return { ...next, value };
}

function withConditions(definition: SurveyDefinition, questions: SurveyQuestion[], repoint: (condition: SurveyCondition) => SurveyCondition): SurveyDefinition {
  return {
    ...definition,
    questions: questions.map((question) => (question.onlyIf ? { ...question, onlyIf: repoint(question.onlyIf) } : question)),
    closings: definition.closings.map((closing) => ({ ...closing, when: repoint(closing.when) })),
  };
}

/**
 * The definition with the question at `index` under another key, and every
 * "only ask if" and closing that compared its answer following it. They
 * follow only a key that was this question's alone: where two questions
 * share one, a condition may mean the other.
 */
export function rekeySurveyQuestion(definition: SurveyDefinition, index: number, key: string): SurveyDefinition {
  const from = definition.questions[index]?.key;
  if (from === undefined || from === key) return definition;
  const follows = from !== "" && !definition.questions.some((question, position) => position !== index && question.key === from);
  const questions = definition.questions.map((question, position) => (position === index ? { ...question, key } : question));
  return withConditions(definition, questions, (condition) => (follows && condition.question === from ? { ...condition, question: key } : condition));
}

/**
 * The definition with one of a question's choices under another key, and
 * every condition that compared that question's answer to it following.
 */
export function rekeySurveyChoice(definition: SurveyDefinition, questionIndex: number, choiceIndex: number, key: string): SurveyDefinition {
  const owner = definition.questions[questionIndex];
  const choices = owner?.choices ?? [];
  const from = choices[choiceIndex]?.key;
  if (!owner || from === undefined || from === key) return definition;
  const follows = from !== "" && owner.key !== "" && !choices.some((choice, position) => position !== choiceIndex && choice.key === from);
  const rekeyed = choices.map((choice, position) => (position === choiceIndex ? { ...choice, key } : choice));
  const questions = definition.questions.map((question, position) => (position === questionIndex ? { ...question, choices: rekeyed } : question));
  return withConditions(definition, questions, (condition) => (follows && condition.question === owner.key && condition.value === from ? { ...condition, value: key } : condition));
}

/**
 * The definition with the question at `index` under another short name.
 * Until the published version asks the question, its key follows the name.
 */
export function relabelSurveyQuestion(definition: SurveyDefinition, index: number, label: string, published?: Published): SurveyDefinition {
  const question = definition.questions[index];
  if (!question) return definition;
  const key = surveyQuestionIsPublished(published, question.key) ? question.key : surveyQuestionKeyFor(definition, label, index, published);
  const rekeyed = rekeySurveyQuestion(definition, index, key);
  return { ...rekeyed, questions: rekeyed.questions.map((entry, position) => (position === index ? { ...entry, label } : entry)) };
}

/**
 * The definition with one of a question's choices under another label.
 * Until the published version offers the choice, its key follows the label.
 */
export function relabelSurveyChoice(definition: SurveyDefinition, questionIndex: number, choiceIndex: number, label: string, published?: Published): SurveyDefinition {
  const owner = definition.questions[questionIndex];
  const choice = owner?.choices?.[choiceIndex];
  if (!owner || !choice) return definition;
  const key = surveyChoiceIsPublished(published, owner.key, choice.key) ? choice.key : surveyChoiceKeyFor(owner, label, choiceIndex);
  const rekeyed = rekeySurveyChoice(definition, questionIndex, choiceIndex, key);
  return {
    ...rekeyed,
    questions: rekeyed.questions.map((question, position) => (position === questionIndex ? { ...question, choices: (question.choices ?? []).map((entry, at) => (at === choiceIndex ? { ...entry, label } : entry)) } : question)),
  };
}
