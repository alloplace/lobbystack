"use client";

import { useMutation } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  surveyCohortMatchModes,
  surveyConditionOn,
  validateSurveyCohortRule,
  SURVEY_COHORT_DESCRIPTION_MAX_LENGTH,
  SURVEY_COHORT_MAX_CONDITIONS,
  SURVEY_COHORT_NAME_MAX_LENGTH,
  type SurveyCohortAlert,
  type SurveyCohortMatch,
  type SurveyCohortRule,
  type SurveyCondition,
  type SurveyQuestion,
} from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { saveSurveyCohort, type SurveyCohortData, type SurveyCohortDraft } from "./survey-cohort-queries";
import { SurveyConditionEditor } from "./survey-condition";
import { surveyErrorCode, surveyErrorMessage } from "./survey-errors";
import { SurveyIssuesProvider } from "./survey-issues";

// Adds a cohort to a survey, or changes one: its name, a line on what it is
// for, its rule, which is up to five conditions on answers that a response
// must meet all of, or any of, and whether the team is alerted to each new
// response that joins. A condition is the survey editor's own three fields
// (survey-condition.tsx), and the rule is checked here as the server checks
// it (validateSurveyCohortRule), so what the dialog lets through is what the
// server saves.
//
// The dialog starts from the cohort it is given, so its parent gives it a
// new key each time it opens.

type Props = {
  businessId: string;
  surveyId: string;
  /** The questions a rule may name: the survey's, as its results list them. */
  questions: SurveyQuestion[];
  /** The cohort to change, or null to add one. */
  cohort: SurveyCohortData | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Hears of the cohort as the server keeps it now. */
  onSaved: (cohort: SurveyCohortData) => void;
  /** Hears that the server refused a change because the page's cohorts or questions are no longer the survey's. */
  onStale: () => void;
};

/** A name or a description as it is saved: one line, without spaces around it. */
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

const staleCodes = new Set(["cohort_rule_invalid", "cohort_not_found", "cohort_limit"]);

export function SurveyCohortDialog({ businessId, surveyId, questions, cohort, open, onOpenChange, onSaved, onStale }: Props) {
  const { t } = useTranslation("surveys");
  const id = useId();
  const first = questions[0];
  const [name, setName] = useState(cohort?.name ?? "");
  const [description, setDescription] = useState(cohort?.description ?? "");
  // A new cohort starts with one condition, on the survey's first question.
  const [rule, setRule] = useState<SurveyCohortRule>(() => cohort?.rule ?? { match: "all", conditions: first ? [surveyConditionOn(first)] : [] });
  // A new cohort tells nobody until its owner asks for the alert.
  const [alert, setAlert] = useState<SurveyCohortAlert>(cohort?.alert ?? "none");
  // Whether its owner has asked to save, from when a field says what it still lacks.
  const [attempted, setAttempted] = useState(false);
  // The name the server said another cohort of the survey has.
  const [taken, setTaken] = useState<string | null>(null);
  const issues = useMemo(() => validateSurveyCohortRule(rule, { questions }), [rule, questions]);
  const cleanName = tidy(name);
  const nameIssue = attempted && !cleanName ? t("cohorts.dialog.nameRequired") : taken !== null && taken.toLowerCase() === cleanName.toLowerCase() ? t("cohorts.errors.nameTaken") : null;
  const full = rule.conditions.length >= SURVEY_COHORT_MAX_CONDITIONS;

  const save = useMutation({
    mutationFn: (draft: SurveyCohortDraft) => saveSurveyCohort(businessId, surveyId, cohort?.id ?? null, draft),
    onSuccess: (saved) => {
      toast.success(t(cohort ? (saved.sorting ? "cohorts.toast.savedSorting" : "cohorts.toast.saved") : "cohorts.toast.added", { name: saved.name }));
      onSaved(saved);
      onOpenChange(false);
    },
    onError: (error, draft) => {
      const code = surveyErrorCode(error);
      // Said under the name, where it can be changed.
      if (code === "cohort_name_taken") { setTaken(draft.name); return; }
      // A field the server refuses is one the dialog's own checks let through. It gets the general
      // sentence: the one a survey has for the same code, such as its name's, would name the wrong thing.
      toast.error(code?.startsWith("invalid_") ? t("errors.generic") : surveyErrorMessage(error, t));
      if (code && staleCodes.has(code)) onStale();
      // A cohort that is already gone can take no change, so there is nothing left to edit.
      if (code === "cohort_not_found") onOpenChange(false);
    },
  });

  const setConditions = (conditions: SurveyCondition[]) => setRule((current) => ({ ...current, conditions }));

  return (
    <Dialog onOpenChange={(next) => { if (!save.isPending) onOpenChange(next); }} open={open}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <form
          className="grid gap-6"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            if (!cleanName || issues.length || save.isPending) return;
            save.mutate({ name: cleanName, description: tidy(description), rule, alert });
          }}
        >
          <DialogHeader>
            <DialogTitle>{t(cohort ? "cohorts.dialog.editTitle" : "cohorts.dialog.addTitle")}</DialogTitle>
            <DialogDescription>{t("cohorts.dialog.description")}</DialogDescription>
          </DialogHeader>
          <Field data-invalid={nameIssue ? true : undefined}>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-name`}>{t("cohorts.dialog.name")}</FieldLabel>
              <FieldDescription>{t("cohorts.dialog.nameHint")}</FieldDescription>
            </FieldContent>
            <Input aria-describedby={nameIssue ? `${id}-name-issue` : undefined} aria-invalid={nameIssue ? true : undefined} id={`${id}-name`} maxLength={SURVEY_COHORT_NAME_MAX_LENGTH} onChange={(event) => setName(event.target.value)} value={name} />
            {nameIssue ? <FieldError id={`${id}-name-issue`}>{nameIssue}</FieldError> : null}
          </Field>
          <Field>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-about`}>{t("cohorts.dialog.about")}</FieldLabel>
              <FieldDescription>{t("cohorts.dialog.aboutHint")}</FieldDescription>
            </FieldContent>
            <Input id={`${id}-about`} maxLength={SURVEY_COHORT_DESCRIPTION_MAX_LENGTH} onChange={(event) => setDescription(event.target.value)} value={description} />
          </Field>
          <fieldset className="flex min-w-0 flex-col gap-3">
            <legend className="mb-3 text-sm font-medium">{t("cohorts.dialog.conditions")}</legend>
            {rule.conditions.length > 1 ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm text-muted-foreground" htmlFor={`${id}-match`}>{t("cohorts.dialog.match")}</label>
                <NativeSelect id={`${id}-match`} onChange={(event) => setRule((current) => ({ ...current, match: event.target.value as SurveyCohortMatch }))} value={rule.match}>
                  {surveyCohortMatchModes.map((match) => <NativeSelectOption key={match} value={match}>{t(`cohorts.dialog.matches.${match}`)}</NativeSelectOption>)}
                </NativeSelect>
              </div>
            ) : null}
            <SurveyIssuesProvider issues={issues} showAll={attempted}>
              <ol className="flex flex-col gap-3">
                {rule.conditions.map((condition, index) => (
                  <li className="flex items-start gap-2" key={index}>
                    <div className="min-w-0 flex-1">
                      <SurveyConditionEditor
                        all={questions}
                        condition={condition}
                        legend={t("cohorts.dialog.condition", { number: index + 1 })}
                        onChange={(next) => setConditions(rule.conditions.map((entry, position) => (position === index ? next : entry)))}
                        path={`conditions.${index}`}
                        questions={questions}
                      />
                    </div>
                    {/* A rule keeps at least one condition. */}
                    <Button aria-label={t("cohorts.dialog.removeCondition", { number: index + 1 })} disabled={rule.conditions.length < 2} onClick={() => setConditions(rule.conditions.filter((_, position) => position !== index))} size="icon-sm" type="button" variant="ghost"><Trash2 /></Button>
                  </li>
                ))}
              </ol>
            </SurveyIssuesProvider>
            <div>
              <Button disabled={full || !first} onClick={() => { if (first) setConditions([...rule.conditions, surveyConditionOn(first)]); }} size="sm" type="button" variant="outline">
                <Plus data-icon="inline-start" />{t("cohorts.dialog.addCondition")}
              </Button>
            </div>
            {full ? <p className="text-sm text-muted-foreground">{t("cohorts.dialog.full", { limit: SURVEY_COHORT_MAX_CONDITIONS })}</p> : null}
          </fieldset>
          <Field orientation="horizontal">
            <Switch checked={alert === "team"} id={`${id}-alert`} onCheckedChange={(on) => setAlert(on ? "team" : "none")} />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-alert`}>{t("cohorts.dialog.alert")}</FieldLabel>
              <FieldDescription>{t("cohorts.dialog.alertHint")}</FieldDescription>
            </FieldContent>
          </Field>
          <DialogFooter>
            <Button disabled={save.isPending} onClick={() => onOpenChange(false)} type="button" variant="outline">{t("actions.cancel")}</Button>
            <Button loading={save.isPending} loadingLabel={t(cohort ? "cohorts.dialog.saving" : "cohorts.dialog.adding")} type="submit">{t(cohort ? "cohorts.dialog.save" : "cohorts.dialog.add")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
