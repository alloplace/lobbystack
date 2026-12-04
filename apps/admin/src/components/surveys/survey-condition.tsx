"use client";

import { useId } from "react";
import { useTranslation } from "react-i18next";

import {
  surveyConditionOn,
  surveyConditionWithOperator,
  surveyOperatorsFor,
  surveyOperatorTakesValue,
  SURVEY_CONDITION_MAX_DAYS,
  SURVEY_NPS_MAX,
  SURVEY_NPS_MIN,
  SURVEY_RATING_MAX,
  SURVEY_RATING_MIN,
  type SurveyCondition,
  type SurveyConditionOperator,
  type SurveyQuestion,
} from "@lobbystack/shared";

import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useSurveyEditorContext } from "./survey-editor-context";
import { SurveyFieldIssue, useSurveyIssue } from "./survey-issues";

// One test on an earlier answer, as three fields in a row: the question, how
// its answer is compared, and what with. A question's "only ask if" and a
// closing by answer both use it. What the second and third fields offer
// follows the type of the question chosen in the first.

type Props = {
  /** What the three fields are, for a screen reader: "Only ask if" or "When". */
  legend: string;
  /** The questions the condition may name: the ones asked before it for "only ask if", every question for a closing. */
  questions: SurveyQuestion[];
  /** Every question of the survey in the order asked: a question's place names it until it has a short name, as "Question 3". */
  all: SurveyQuestion[];
  condition: SurveyCondition;
  onChange: (condition: SurveyCondition) => void;
  /** The condition's path in the definition, such as "questions.2.onlyIf", which its issues are reported under. */
  path: string;
};

/** The whole numbers a scale's answer can be, lowest first. */
function scale(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

export function SurveyConditionEditor({ legend, questions, all, condition, onChange, path }: Props) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const named = (question: SurveyQuestion) => question.key !== "" && question.key === condition.question;
  const offered = questions.find(named);
  // A question the condition can't depend on from here, one that is asked later, stays listed: the fields show what is saved.
  const target = offered ?? all.find(named);
  const questionIssue = useSurveyIssue(`${path}.question`);
  const operatorIssue = useSurveyIssue(`${path}.operator`);
  const valueIssue = useSurveyIssue(`${path}.value`);
  const operators = target ? surveyOperatorsFor(target.type) : [];
  // So does a comparison the question's type doesn't take.
  const listed = target && !operators.includes(condition.operator) ? [...operators, condition.operator] : operators;
  const operatorLabel = (operator: SurveyConditionOperator) => t(target?.type === "date" && (operator === "at_least" || operator === "at_most") ? `condition.dateOperators.${operator}` : `condition.operators.${operator}`);
  const questionName = (question: SurveyQuestion) => question.label.trim() || t("questions.numbered", { number: all.indexOf(question) + 1 });

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="sr-only">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label className="sr-only" htmlFor={`${id}-question`}>{t("condition.question")}</label>
          <NativeSelect
            aria-describedby={questionIssue ? `${id}-question-issue` : undefined}
            aria-invalid={questionIssue ? true : undefined}
            className="w-full"
            disabled={readOnly}
            id={`${id}-question`}
            onChange={(event) => {
              const next = questions.find((question) => question.key === event.target.value);
              if (next) onChange(surveyConditionOn(next, condition.operator));
            }}
            value={target ? target.key : ""}
          >
            {target ? null : <NativeSelectOption disabled value="">{condition.question ? t("condition.questionGone") : t("condition.chooseQuestion")}</NativeSelectOption>}
            {target && !offered ? <NativeSelectOption disabled value={target.key}>{questionName(target)}</NativeSelectOption> : null}
            {questions.filter((question) => question.key).map((question) => <NativeSelectOption key={question.key} value={question.key}>{questionName(question)}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        {target ? (
          <div className="flex min-w-0 flex-col gap-1">
            <label className="sr-only" htmlFor={`${id}-operator`}>{t("condition.operator")}</label>
            <NativeSelect
              aria-describedby={operatorIssue ? `${id}-operator-issue` : undefined}
              aria-invalid={operatorIssue ? true : undefined}
              className="w-full"
              disabled={readOnly}
              id={`${id}-operator`}
              onChange={(event) => onChange(surveyConditionWithOperator(target, condition, event.target.value as SurveyConditionOperator))}
              value={condition.operator}
            >
              {listed.map((operator) => <NativeSelectOption key={operator} value={operator}>{operatorLabel(operator)}</NativeSelectOption>)}
            </NativeSelect>
          </div>
        ) : null}
        {target && surveyOperatorTakesValue(condition.operator) ? (
          <div className="flex min-w-0 flex-col gap-1">
            <label className="sr-only" htmlFor={`${id}-value`}>{t(condition.operator === "within_days" ? "condition.days" : "condition.value")}</label>
            <ConditionValue condition={condition} describedBy={valueIssue ? `${id}-value-issue` : undefined} id={`${id}-value`} invalid={Boolean(valueIssue)} onChange={onChange} question={target} />
          </div>
        ) : null}
      </div>
      <SurveyFieldIssue id={`${id}-question-issue`} message={questionIssue} />
      <SurveyFieldIssue id={`${id}-operator-issue`} message={operatorIssue} />
      <SurveyFieldIssue id={`${id}-value-issue`} message={valueIssue} />
    </fieldset>
  );
}

type ValueProps = { id: string; question: SurveyQuestion; condition: SurveyCondition; onChange: (condition: SurveyCondition) => void; invalid: boolean; describedBy: string | undefined };

/** What the answer is compared with: a number, a score, yes or no, one of the question's choices, a date or a number of days. */
function ConditionValue({ id, question, condition, onChange, invalid, describedBy }: ValueProps) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const shared = { id, "aria-invalid": invalid ? true : undefined, "aria-describedby": describedBy, className: "w-full", disabled: readOnly } as const;
  const set = (value: SurveyCondition["value"]) => {
    const { value: _previous, ...rest } = condition;
    onChange(value === undefined ? rest : { ...rest, value });
  };
  const number = (text: string) => (text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : undefined);
  const numberValue = typeof condition.value === "number" ? String(condition.value) : "";

  if (condition.operator === "within_days") {
    return <Input {...shared} inputMode="numeric" max={SURVEY_CONDITION_MAX_DAYS} min={0} onChange={(event) => set(number(event.target.value))} step={1} type="number" value={numberValue} />;
  }
  if (question.type === "number") {
    return <Input {...shared} inputMode="decimal" onChange={(event) => set(number(event.target.value))} step="any" type="number" value={numberValue} />;
  }
  if (question.type === "date") {
    return <Input {...shared} onChange={(event) => set(event.target.value || undefined)} type="date" value={typeof condition.value === "string" ? condition.value : ""} />;
  }
  const options: Array<{ value: string; label: string }> =
    question.type === "rating" ? scale(SURVEY_RATING_MIN, SURVEY_RATING_MAX).map((value) => ({ value: String(value), label: String(value) }))
      : question.type === "nps" ? scale(SURVEY_NPS_MIN, SURVEY_NPS_MAX).map((value) => ({ value: String(value), label: String(value) }))
        : question.type === "yes_no" ? [{ value: "true", label: t("condition.yes") }, { value: "false", label: t("condition.no") }]
          : (question.choices ?? []).flatMap((choice, index) => (choice.key ? [{ value: choice.key, label: choice.label.trim() || t("choices.numbered", { number: index + 1 }) }] : []));
  const current = condition.value === undefined ? "" : String(condition.value);
  const read = (text: string): SurveyCondition["value"] => (question.type === "rating" || question.type === "nps" ? Number(text) : question.type === "yes_no" ? text === "true" : text);
  const known = options.some((option) => option.value === current);
  return (
    <NativeSelect {...shared} onChange={(event) => set(read(event.target.value))} value={known ? current : ""}>
      {known ? null : <NativeSelectOption disabled value="">{t("condition.chooseValue")}</NativeSelectOption>}
      {options.map((option) => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}
    </NativeSelect>
  );
}
