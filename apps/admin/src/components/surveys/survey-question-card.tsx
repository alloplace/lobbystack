"use client";

import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import {
  relabelSurveyQuestion,
  surveyConditionOn,
  surveyQuestionAs,
  surveyQuestionTakesKeypad,
  surveyQuestionTypes,
  surveyTypeHasChoices,
  surveyTypeIsScale,
  SURVEY_NPS_MAX,
  SURVEY_NPS_MIN,
  SURVEY_QUESTION_ASK_MAX_LENGTH,
  SURVEY_QUESTION_LABEL_MAX_LENGTH,
  SURVEY_RATING_MAX,
  SURVEY_RATING_MIN,
  SURVEY_SCALE_LABEL_MAX_LENGTH,
  type SurveyDefinition,
  type SurveyQuestion,
  type SurveyQuestionType,
} from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SurveyChoicesField } from "./survey-choices";
import { SurveyConditionEditor } from "./survey-condition";
import { movedQuestion, withoutQuestion, withQuestion, withSetting, type SurveySetting } from "./survey-draft";
import { useSurveyEditorContext } from "./survey-editor-context";
import { SurveyFieldIssue, useSurveyIssue } from "./survey-issues";

// One question of a survey in the editor: its wording, its short name, the
// type its answers are checked against and what that type needs, and whether
// it is asked only after a certain earlier answer.

type Props = { draft: SurveyDefinition; index: number; onChange: (draft: SurveyDefinition) => void };

export function SurveyQuestionCard({ draft, index, onChange }: Props) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const question = draft.questions[index]!;
  const number = index + 1;
  const settingsIssue = useSurveyIssue([`questions.${index}.rotateChoices`, `questions.${index}.keypad`, `questions.${index}.role`]);
  return (
    <li aria-labelledby={`${id}-title`} className="flex flex-col gap-5 rounded-xl border border-border p-4" data-question={question.key}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-heading text-base font-medium" id={`${id}-title`}>{t("questions.numbered", { number })}</h3>
        <div className="flex items-center gap-1">
          <Button aria-label={t("questions.moveUp", { number })} disabled={readOnly || index === 0} onClick={() => onChange(movedQuestion(draft, index, -1))} size="icon-sm" type="button" variant="ghost"><ArrowUp /></Button>
          <Button aria-label={t("questions.moveDown", { number })} disabled={readOnly || index >= draft.questions.length - 1} onClick={() => onChange(movedQuestion(draft, index, 1))} size="icon-sm" type="button" variant="ghost"><ArrowDown /></Button>
          <Button aria-label={t("questions.remove", { number })} disabled={readOnly} onClick={() => onChange(withoutQuestion(draft, index))} size="icon-sm" type="button" variant="ghost"><Trash2 /></Button>
        </div>
      </div>
      <FieldGroup>
        <QuestionWording draft={draft} index={index} onChange={onChange} />
        {surveyTypeHasChoices(question.type) ? <SurveyChoicesField draft={draft} index={index} onChange={onChange} /> : null}
        <QuestionTypeFields draft={draft} index={index} onChange={onChange} />
        <QuestionSwitches draft={draft} index={index} onChange={onChange} />
        <SurveyFieldIssue message={settingsIssue} />
        <QuestionOnlyIf draft={draft} index={index} onChange={onChange} />
      </FieldGroup>
    </li>
  );
}

/** The question as asked, its short name and its answer type. */
function QuestionWording({ draft, index, onChange }: Props) {
  const { t } = useTranslation("surveys");
  const { readOnly, published } = useSurveyEditorContext();
  const id = useId();
  const question = draft.questions[index]!;
  const askIssue = useSurveyIssue(`questions.${index}.ask`);
  const labelIssue = useSurveyIssue([`questions.${index}.label`, `questions.${index}.key`]);
  // What an earlier type left behind and this one has no field for is reported under the type.
  const typeIssue = useSurveyIssue([
    ...(surveyTypeHasChoices(question.type) ? [] : [`questions.${index}.choices`]),
    ...(question.type === "number" ? [] : [`questions.${index}.min`]),
    ...(surveyTypeIsScale(question.type) ? [] : [`questions.${index}.lowLabel`]),
  ]);
  return (
    <>
      <Field data-invalid={askIssue ? true : undefined}>
        <FieldContent>
          <FieldLabel htmlFor={`${id}-ask`}>{t("questions.ask")}</FieldLabel>
          <FieldDescription>{t("questions.askHint")}</FieldDescription>
        </FieldContent>
        <Textarea aria-describedby={askIssue ? `${id}-ask-issue` : undefined} aria-invalid={askIssue ? true : undefined} disabled={readOnly} id={`${id}-ask`} maxLength={SURVEY_QUESTION_ASK_MAX_LENGTH} onChange={(event) => onChange(withQuestion(draft, index, (entry) => ({ ...entry, ask: event.target.value })))} value={question.ask} />
        <SurveyFieldIssue id={`${id}-ask-issue`} message={askIssue} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field data-invalid={labelIssue ? true : undefined}>
          <FieldContent>
            <FieldLabel htmlFor={`${id}-label`}>{t("questions.label")}</FieldLabel>
            <FieldDescription>{t("questions.labelHint")}</FieldDescription>
          </FieldContent>
          <Input aria-describedby={labelIssue ? `${id}-label-issue` : undefined} aria-invalid={labelIssue ? true : undefined} disabled={readOnly} id={`${id}-label`} maxLength={SURVEY_QUESTION_LABEL_MAX_LENGTH} onChange={(event) => onChange(relabelSurveyQuestion(draft, index, event.target.value, published))} value={question.label} />
          <SurveyFieldIssue id={`${id}-label-issue`} message={labelIssue} />
        </Field>
        <Field>
          <FieldContent>
            <FieldLabel htmlFor={`${id}-type`}>{t("questions.type")}</FieldLabel>
            <FieldDescription>{t("questions.typeHint")}</FieldDescription>
          </FieldContent>
          <NativeSelect className="w-full" disabled={readOnly} id={`${id}-type`} onChange={(event) => onChange(withQuestion(draft, index, (entry) => surveyQuestionAs(entry, event.target.value as SurveyQuestionType)))} value={question.type}>
            {surveyQuestionTypes.map((type) => <NativeSelectOption key={type} value={type}>{t(`types.${type}`)}</NativeSelectOption>)}
          </NativeSelect>
          <SurveyFieldIssue message={typeIssue} />
        </Field>
      </div>
    </>
  );
}

/** What only some types have: a number's range, and what the ends of a scale mean. */
function QuestionTypeFields({ draft, index, onChange }: Props) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const question = draft.questions[index]!;
  const rangeIssue = useSurveyIssue(`questions.${index}.min`);
  const scaleIssue = useSurveyIssue([`questions.${index}.lowLabel`, `questions.${index}.highLabel`]);
  const set = <Key extends SurveySetting>(key: Key, value: SurveyQuestion[Key] | "" | undefined) => onChange(withQuestion(draft, index, (entry) => withSetting(entry, key, value)));
  const bound = (text: string) => (text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : undefined);
  if (question.type === "number") {
    return (
      <div className="flex flex-col gap-2">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${id}-min`}>{t("questions.min")}</FieldLabel>
            <Input aria-invalid={rangeIssue ? true : undefined} disabled={readOnly} id={`${id}-min`} inputMode="decimal" onChange={(event) => set("min", bound(event.target.value))} placeholder={t("questions.noLimit")} step="any" type="number" value={question.min ?? ""} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-max`}>{t("questions.max")}</FieldLabel>
            <Input aria-invalid={rangeIssue ? true : undefined} disabled={readOnly} id={`${id}-max`} inputMode="decimal" onChange={(event) => set("max", bound(event.target.value))} placeholder={t("questions.noLimit")} step="any" type="number" value={question.max ?? ""} />
          </Field>
        </div>
        <SurveyFieldIssue message={rangeIssue} />
      </div>
    );
  }
  if (!surveyTypeIsScale(question.type)) return null;
  const [low, high] = question.type === "nps" ? [SURVEY_NPS_MIN, SURVEY_NPS_MAX] : [SURVEY_RATING_MIN, SURVEY_RATING_MAX];
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-low`}>{t("questions.scaleEnd", { number: low })}</FieldLabel>
          <Input disabled={readOnly} id={`${id}-low`} maxLength={SURVEY_SCALE_LABEL_MAX_LENGTH} onChange={(event) => set("lowLabel", event.target.value)} placeholder={t("questions.lowPlaceholder")} value={question.lowLabel ?? ""} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-high`}>{t("questions.scaleEnd", { number: high })}</FieldLabel>
          <Input disabled={readOnly} id={`${id}-high`} maxLength={SURVEY_SCALE_LABEL_MAX_LENGTH} onChange={(event) => set("highLabel", event.target.value)} placeholder={t("questions.highPlaceholder")} value={question.highLabel ?? ""} />
        </Field>
      </div>
      <SurveyFieldIssue message={scaleIssue} />
    </div>
  );
}

/** The switches a question has: asked again when unclear, the keypad, a private answer, and the yes that allows a follow-up. */
function QuestionSwitches({ draft, index, onChange }: Props) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const question = draft.questions[index]!;
  const consentIssue = useSurveyIssue(`questions.${index}.role`);
  const change = (next: (entry: SurveyQuestion) => SurveyQuestion) => onChange(withQuestion(draft, index, next));
  const switches = [
    { key: "required", checked: question.required, show: true, set: (on: boolean) => change((entry) => ({ ...entry, required: on })) },
    { key: "keypad", checked: question.keypad === true, show: surveyQuestionTakesKeypad(question) || question.keypad === true, set: (on: boolean) => change((entry) => withSetting(entry, "keypad", on)) },
    { key: "sensitive", checked: question.sensitive === true, show: true, set: (on: boolean) => change((entry) => withSetting(entry, "sensitive", on)) },
    { key: "consent", checked: question.role === "follow_up_consent", show: question.type === "yes_no" || question.role !== undefined, set: (on: boolean) => change((entry) => withSetting(entry, "role", on ? "follow_up_consent" : undefined)) },
  ];
  return (
    <div className="flex flex-col gap-4">
      {switches.filter((entry) => entry.show).map((entry) => (
        <Field key={entry.key} orientation="horizontal">
          <Switch aria-invalid={entry.key === "consent" && consentIssue ? true : undefined} checked={entry.checked} disabled={readOnly} id={`${id}-${entry.key}`} onCheckedChange={entry.set} />
          <FieldContent>
            <FieldLabel htmlFor={`${id}-${entry.key}`}>{t(`questions.${entry.key}`)}</FieldLabel>
            <FieldDescription>{t(`questions.${entry.key}Hint`)}</FieldDescription>
          </FieldContent>
        </Field>
      ))}
    </div>
  );
}

/** Asks the question only of people who gave a certain answer to an earlier one. */
function QuestionOnlyIf({ draft, index, onChange }: Props) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const question = draft.questions[index]!;
  const earlier = draft.questions.slice(0, index).filter((entry) => entry.key);
  const previous = earlier.at(-1);
  return (
    <div className="flex flex-col gap-3">
      <Field orientation="horizontal">
        <Switch
          checked={question.onlyIf !== undefined}
          disabled={readOnly || (!previous && !question.onlyIf)}
          id={`${id}-only-if`}
          onCheckedChange={(on) => onChange(withQuestion(draft, index, (entry) => withSetting(entry, "onlyIf", on && previous ? surveyConditionOn(previous) : undefined)))}
        />
        <FieldContent>
          <FieldLabel htmlFor={`${id}-only-if`}>{t("questions.onlyIf")}</FieldLabel>
          <FieldDescription>{t(previous || question.onlyIf ? "questions.onlyIfHint" : "questions.onlyIfFirst")}</FieldDescription>
        </FieldContent>
      </Field>
      {question.onlyIf ? (
        <SurveyConditionEditor
          all={draft.questions}
          condition={question.onlyIf}
          legend={t("questions.onlyIf")}
          onChange={(condition) => onChange(withQuestion(draft, index, (entry) => withSetting(entry, "onlyIf", condition)))}
          path={`questions.${index}.onlyIf`}
          questions={earlier}
        />
      ) : null}
    </div>
  );
}
