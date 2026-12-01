"use client";

import { Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  newSurveyQuestion,
  surveyConditionOn,
  surveyQuestionTypes,
  surveyTypeIsScale,
  SURVEY_AUDIENCE_MAX_LENGTH,
  SURVEY_CLOSING_MAX_LENGTH,
  SURVEY_MAX_CLOSINGS,
  SURVEY_MAX_MINUTES,
  SURVEY_MAX_QUESTIONS,
  SURVEY_NAME_MAX_LENGTH,
  SURVEY_OPENING_MAX_LENGTH,
  SURVEY_PURPOSE_MAX_LENGTH,
  type SurveyDefinition,
  type SurveyQuestionType,
} from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { SurveyConditionEditor } from "./survey-condition";
import { useSurveyEditorContext } from "./survey-editor-context";
import { SurveyFieldIssue, useSurveyIssue } from "./survey-issues";
import { SurveyQuestionCard } from "./survey-question-card";

// The cards of the survey editor that hold the draft: what the survey is and
// what the receptionist says around it, its questions, and the closings that
// depend on an answer.

type DraftProps = { draft: SurveyDefinition; onDraft: (draft: SurveyDefinition) => void };

type TextKey = "purpose" | "audience" | "opening" | "closing";

const textLimits: Record<TextKey, number> = { purpose: SURVEY_PURPOSE_MAX_LENGTH, audience: SURVEY_AUDIENCE_MAX_LENGTH, opening: SURVEY_OPENING_MAX_LENGTH, closing: SURVEY_CLOSING_MAX_LENGTH };

/** One of the draft's own lines of text, with its hint and what is wrong with it. */
function DraftText({ field, multiline = false, draft, onDraft }: DraftProps & { field: TextKey; multiline?: boolean }) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const issue = useSurveyIssue(field);
  const shared = {
    id,
    "aria-describedby": issue ? `${id}-issue` : undefined,
    "aria-invalid": issue ? true as const : undefined,
    disabled: readOnly,
    maxLength: textLimits[field],
    value: draft[field],
  };
  return (
    <Field data-invalid={issue ? true : undefined}>
      <FieldContent>
        <FieldLabel htmlFor={id}>{t(`fields.${field}`)}</FieldLabel>
        <FieldDescription>{t(`fields.${field}Hint`)}</FieldDescription>
      </FieldContent>
      {multiline
        ? <Textarea {...shared} onChange={(event) => onDraft({ ...draft, [field]: event.target.value })} />
        : <Input {...shared} onChange={(event) => onDraft({ ...draft, [field]: event.target.value })} />}
      <SurveyFieldIssue id={`${id}-issue`} message={issue} />
    </Field>
  );
}

/** The survey's name, what it is for, who reads the answers and how long it takes. */
export function SurveyAboutCard({ name, onName, draft, onDraft }: DraftProps & { name: string; onName: (name: string) => void }) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const nameMissing = !name.trim();
  const minutesIssue = useSurveyIssue("maxMinutes");
  const minutes = Array.from({ length: SURVEY_MAX_MINUTES }, (_, index) => index + 1);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("about.title")}</CardTitle>
        <CardDescription>{t("about.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field data-invalid={nameMissing || undefined}>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-name`}>{t("fields.name")}</FieldLabel>
              <FieldDescription>{t("fields.nameHint")}</FieldDescription>
            </FieldContent>
            <Input aria-describedby={nameMissing ? `${id}-name-issue` : undefined} aria-invalid={nameMissing || undefined} disabled={readOnly} id={`${id}-name`} maxLength={SURVEY_NAME_MAX_LENGTH} onChange={(event) => onName(event.target.value)} value={name} />
            {nameMissing ? <FieldError id={`${id}-name-issue`}>{t("fields.nameRequired")}</FieldError> : null}
          </Field>
          <DraftText draft={draft} field="purpose" onDraft={onDraft} />
          <DraftText draft={draft} field="audience" onDraft={onDraft} />
          <Field data-invalid={minutesIssue ? true : undefined}>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-minutes`}>{t("fields.minutes")}</FieldLabel>
              <FieldDescription>{t("fields.minutesHint")}</FieldDescription>
            </FieldContent>
            <NativeSelect aria-invalid={minutesIssue ? true : undefined} className="w-full sm:w-56" disabled={readOnly} id={`${id}-minutes`} onChange={(event) => onDraft({ ...draft, maxMinutes: Number(event.target.value) })} value={minutes.includes(draft.maxMinutes) ? draft.maxMinutes : ""}>
              {minutes.includes(draft.maxMinutes) ? null : <NativeSelectOption disabled value="">{t("fields.minutesChoose")}</NativeSelectOption>}
              {minutes.map((minute) => <NativeSelectOption key={minute} value={minute}>{t("fields.minutesOption", { count: minute })}</NativeSelectOption>)}
            </NativeSelect>
            <SurveyFieldIssue message={minutesIssue} />
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}

/** What the receptionist says before the first question and after the last. */
export function SurveyWordsCard({ draft, onDraft }: DraftProps) {
  const { t } = useTranslation("surveys");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("words.title")}</CardTitle>
        <CardDescription>{t("words.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <DraftText draft={draft} field="opening" multiline onDraft={onDraft} />
          <DraftText draft={draft} field="closing" multiline onDraft={onDraft} />
        </FieldGroup>
      </CardContent>
    </Card>
  );
}

/** The questions in the order they are asked, and the row that adds one of a chosen type. */
export function SurveyQuestionsCard({ draft, onDraft }: DraftProps) {
  const { t } = useTranslation("surveys");
  const { readOnly, published } = useSurveyEditorContext();
  const id = useId();
  const [type, setType] = useState<SurveyQuestionType>("text");
  const listIssue = useSurveyIssue("questions");
  const full = draft.questions.length >= SURVEY_MAX_QUESTIONS;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("questions.title")}</CardTitle>
        <CardDescription>{t("questions.description", { limit: SURVEY_MAX_QUESTIONS })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {draft.questions.length ? (
          <ol className="flex flex-col gap-4">
            {/* The place is the key: a question's own key changes as its short name is typed. */}
            {draft.questions.map((_, index) => <SurveyQuestionCard draft={draft} index={index} key={index} onChange={onDraft} />)}
          </ol>
        ) : <p className="text-sm text-muted-foreground">{t("questions.empty")}</p>}
        <SurveyFieldIssue message={listIssue} />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium" htmlFor={`${id}-type`}>{t("questions.addType")}</label>
            <NativeSelect className="w-full sm:w-56" disabled={readOnly || full} id={`${id}-type`} onChange={(event) => setType(event.target.value as SurveyQuestionType)} value={type}>
              {surveyQuestionTypes.map((entry) => <NativeSelectOption key={entry} value={entry}>{t(`types.${entry}`)}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <Button disabled={readOnly || full} onClick={() => onDraft({ ...draft, questions: [...draft.questions, newSurveyQuestion(draft, type, published)] })} type="button" variant="outline">
            <Plus data-icon="inline-start" />{t("questions.add")}
          </Button>
        </div>
        {full ? <p className="text-sm text-muted-foreground">{t("questions.full", { limit: SURVEY_MAX_QUESTIONS })}</p> : null}
      </CardContent>
    </Card>
  );
}

/** What the receptionist says last to people whose answers match, in place of the usual closing. */
export function SurveyClosingsCard({ draft, onDraft }: DraftProps) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const listIssue = useSurveyIssue("closings");
  const named = draft.questions.filter((question) => question.key);
  // An apology after a low score is the usual one, so a new closing starts on the first score.
  const first = named.find((question) => surveyTypeIsScale(question.type)) ?? named[0];
  const full = draft.closings.length >= SURVEY_MAX_CLOSINGS;
  const change = (index: number, closing: SurveyDefinition["closings"][number]) => onDraft({ ...draft, closings: draft.closings.map((entry, position) => (position === index ? closing : entry)) });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("closings.title")}</CardTitle>
        <CardDescription>{t("closings.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {draft.closings.length ? (
          <ol className="flex flex-col gap-4">
            {draft.closings.map((closing, index) => (
              <ClosingRow
                all={draft.questions}
                closing={closing}
                key={index}
                number={index + 1}
                onChange={(next) => change(index, next)}
                onRemove={() => onDraft({ ...draft, closings: draft.closings.filter((_, position) => position !== index) })}
                questions={named}
              />
            ))}
          </ol>
        ) : null}
        <SurveyFieldIssue message={listIssue} />
        <div>
          <Button disabled={readOnly || full || !first} onClick={() => { if (first) onDraft({ ...draft, closings: [...draft.closings, { when: surveyConditionOn(first), say: "" }] }); }} type="button" variant="outline">
            <Plus data-icon="inline-start" />{t("closings.add")}
          </Button>
        </div>
        {!first ? <p className="text-sm text-muted-foreground">{t("closings.needsQuestion")}</p> : null}
      </CardContent>
    </Card>
  );
}

type ClosingRowProps = {
  number: number;
  closing: SurveyDefinition["closings"][number];
  questions: SurveyDefinition["questions"];
  /** Every question of the survey in the order asked, for the names of the ones without a short name. */
  all: SurveyDefinition["questions"];
  onChange: (closing: SurveyDefinition["closings"][number]) => void;
  onRemove: () => void;
};

function ClosingRow({ number, closing, questions, all, onChange, onRemove }: ClosingRowProps) {
  const { t } = useTranslation("surveys");
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const path = `closings.${number - 1}`;
  const sayIssue = useSurveyIssue(`${path}.say`);
  return (
    <li aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-heading text-base font-medium" id={`${id}-title`}>{t("closings.numbered", { number })}</h3>
        <Button aria-label={t("closings.remove", { number })} disabled={readOnly} onClick={onRemove} size="icon-sm" type="button" variant="ghost"><Trash2 /></Button>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t("closings.when")}</span>
        <SurveyConditionEditor all={all} condition={closing.when} legend={t("closings.when")} onChange={(when) => onChange({ ...closing, when })} path={`${path}.when`} questions={questions} />
      </div>
      <Field data-invalid={sayIssue ? true : undefined}>
        <FieldLabel htmlFor={`${id}-say`}>{t("closings.say")}</FieldLabel>
        <Textarea aria-describedby={sayIssue ? `${id}-say-issue` : undefined} aria-invalid={sayIssue ? true : undefined} disabled={readOnly} id={`${id}-say`} maxLength={SURVEY_CLOSING_MAX_LENGTH} onChange={(event) => onChange({ ...closing, say: event.target.value })} value={closing.say} />
        <SurveyFieldIssue id={`${id}-say-issue`} message={sayIssue} />
      </Field>
    </li>
  );
}
