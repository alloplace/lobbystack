"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  newSurveyChoice,
  relabelSurveyChoice,
  SURVEY_CHOICE_LABEL_MAX_LENGTH,
  SURVEY_MAX_CHOICES,
  SURVEY_MIN_CHOICES,
  type SurveyDefinition,
} from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { readSynonyms, withChoice, withQuestion, withSetting } from "./survey-draft";
import { useSurveyEditorContext } from "./survey-editor-context";
import { SurveyFieldIssue, useSurveyIssue } from "./survey-issues";

// The choices of a "one choice" or "several choices" question: each with the
// name the receptionist reads and the other words people say for it, which
// count as that choice too.

type Props = { draft: SurveyDefinition; index: number; onChange: (draft: SurveyDefinition) => void };

export function SurveyChoicesField({ draft, index, onChange }: Props) {
  const { t } = useTranslation("surveys");
  const { readOnly, published } = useSurveyEditorContext();
  const id = useId();
  const question = draft.questions[index]!;
  const choices = question.choices ?? [];
  const path = `questions.${index}`;
  const listIssue = useSurveyIssue(`${path}.choices`);
  const number = index + 1;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium" id={`${id}-title`}>{t("choices.title")}</span>
        <p className="text-sm text-muted-foreground">{t("choices.hint")}</p>
      </div>
      <ul aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
        {choices.map((choice, at) => (
          // The place is the key: a choice's own key changes as its name is typed.
          <ChoiceRow
            canRemove={!readOnly && choices.length > SURVEY_MIN_CHOICES}
            choiceNumber={at + 1}
            key={at}
            label={choice.label}
            onLabel={(label) => onChange(relabelSurveyChoice(draft, index, at, label, published))}
            onRemove={() => onChange(withQuestion(draft, index, (entry) => ({ ...entry, choices: choices.filter((_, position) => position !== at) })))}
            onSynonyms={(synonyms) => onChange(withChoice(draft, index, at, (entry) => ({ ...entry, synonyms })))}
            path={`${path}.choices.${at}`}
            questionNumber={number}
            synonyms={choice.synonyms}
          />
        ))}
      </ul>
      <SurveyFieldIssue message={listIssue} />
      <div>
        <Button disabled={readOnly || choices.length >= SURVEY_MAX_CHOICES} onClick={() => onChange(withQuestion(draft, index, (entry) => ({ ...entry, choices: [...choices, newSurveyChoice(entry)] })))} size="sm" type="button" variant="outline">
          <Plus data-icon="inline-start" />{t("choices.add")}
        </Button>
      </div>
      <Field orientation="horizontal">
        <Switch checked={question.rotateChoices === true} disabled={readOnly} id={`${id}-rotate`} onCheckedChange={(on) => onChange(withQuestion(draft, index, (entry) => withSetting(entry, "rotateChoices", on)))} />
        <FieldContent>
          <FieldLabel htmlFor={`${id}-rotate`}>{t("choices.rotate")}</FieldLabel>
          <FieldDescription>{t("choices.rotateHint")}</FieldDescription>
        </FieldContent>
      </Field>
    </div>
  );
}

type RowProps = {
  questionNumber: number;
  choiceNumber: number;
  label: string;
  synonyms: string[];
  path: string;
  canRemove: boolean;
  onLabel: (label: string) => void;
  onSynonyms: (synonyms: string[]) => void;
  onRemove: () => void;
};

function ChoiceRow({ questionNumber, choiceNumber, label, synonyms, path, canRemove, onLabel, onSynonyms, onRemove }: RowProps) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const labelIssue = useSurveyIssue([`${path}.label`, `${path}.key`]);
  const synonymsIssue = useSurveyIssue(`${path}.synonyms`, true);
  const names = { question: questionNumber, choice: choiceNumber };
  return (
    <li className="flex flex-col gap-1">
      {/* Side by side on a wide screen. On a phone the two fields stack, with the remove button beside them. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
        <Input aria-describedby={labelIssue ? `${id}-label-issue` : undefined} aria-invalid={labelIssue ? true : undefined} aria-label={t("choices.label", names)} className="col-start-1" disabled={readOnly} maxLength={SURVEY_CHOICE_LABEL_MAX_LENGTH} onChange={(event) => onLabel(event.target.value)} placeholder={t("choices.labelPlaceholder", { number: choiceNumber })} value={label} />
        <SynonymsInput aria-describedby={synonymsIssue ? `${id}-synonyms-issue` : undefined} aria-invalid={synonymsIssue ? true : undefined} aria-label={t("choices.synonyms", names)} className="col-start-1 sm:col-start-2" disabled={readOnly} onChange={onSynonyms} placeholder={t("choices.synonymsPlaceholder")} value={synonyms} />
        <Button aria-label={t("choices.remove", names)} className="col-start-2 row-span-2 row-start-1 self-center sm:col-start-3 sm:row-span-1 sm:self-auto" disabled={!canRemove} onClick={onRemove} size="icon-sm" type="button" variant="ghost"><Trash2 /></Button>
      </div>
      <SurveyFieldIssue id={`${id}-label-issue`} message={labelIssue} />
      <SurveyFieldIssue id={`${id}-synonyms-issue`} message={synonymsIssue} />
    </li>
  );
}

type SynonymsProps = Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & { value: string[]; onChange: (synonyms: string[]) => void };

/**
 * A choice's other words, typed with commas between them. The field keeps
 * what was typed, comma and space included, and follows the draft only when
 * the words change from outside, as after a reload.
 */
function SynonymsInput({ value, onChange, ...props }: SynonymsProps) {
  const [text, setText] = useState(() => value.join(", "));
  useEffect(() => {
    if (readSynonyms(text).join("\n") !== value.join("\n")) setText(value.join(", "));
  }, [text, value]);
  return <Input {...props} onChange={(event) => { setText(event.target.value); onChange(readSynonyms(event.target.value)); }} value={text} />;
}
