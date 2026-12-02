"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { SURVEY_NPS_MAX, SURVEY_NPS_MIN, SURVEY_RATING_MAX, SURVEY_RATING_MIN, type SurveyDefinition, type SurveyQuestion } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveLocale } from "@/lib/locale";
import { surveyConditionWords, type SurveyCohortWords } from "./survey-cohort-format";
import { surveyErrorCode, surveyErrorMessage } from "./survey-errors";
import { surveyLanguageName } from "./survey-results-format";
import { fetchSurveyTemplate, surveyTemplateQueryKey, surveyTemplatesQueryKey, type SurveyTemplateSummary } from "./survey-template-queries";

// A template's whole survey, read-only, in the order a person hears it
// (docs/features/surveys.md#start-from-a-template): the opening, each
// question with its kind of answer, its choices or the ends of its scale and
// when it is asked, then the closings. It reads the template's questions as
// it opens, in the language the business's calls open in, and in another of
// the template's languages when one is chosen. A survey is changed in the
// editor only, once it is installed.

type Props = {
  businessId: string;
  /** The template it shows, kept while the dialog closes. */
  template: SurveyTemplateSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Installs the template in the language the preview shows. Only owners and admins are given it. */
  onInstall?: ((template: SurveyTemplateSummary, locale: string | undefined) => void) | undefined;
  /** Whether an install is under way, this template's or another's. */
  installing: boolean;
};

export function SurveyTemplatePreview({ businessId, template, open, onOpenChange, onInstall, installing }: Props) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        {template ? <PreviewContent businessId={businessId} installing={installing} key={template.key} onClose={() => onOpenChange(false)} onInstall={onInstall} open={open} template={template} /> : null}
      </DialogContent>
    </Dialog>
  );
}

type ContentProps = Omit<Props, "template" | "onOpenChange"> & { template: SurveyTemplateSummary; onClose: () => void };

function PreviewContent({ businessId, template, open, onClose, onInstall, installing }: ContentProps) {
  const { i18n, t } = useTranslation("surveys");
  const queryClient = useQueryClient();
  const languageId = useId();
  const uiLocale = resolveLocale(i18n.resolvedLanguage, i18n.language);
  // None until a language is chosen: the server then shows the one the business's calls open in.
  const [locale, setLocale] = useState<string | undefined>(undefined);
  const preview = useQuery({
    queryKey: surveyTemplateQueryKey(businessId, template.key, locale),
    queryFn: () => fetchSurveyTemplate(businessId, template.key, locale),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const gone = surveyErrorCode(preview.error) === "survey_template_not_found";
  // A template withdrawn since the list was read leaves the list as well.
  useEffect(() => { if (gone) void queryClient.invalidateQueries({ queryKey: surveyTemplatesQueryKey(businessId) }); }, [businessId, gone, queryClient]);

  const shown = preview.data?.template;
  const name = template.names[uiLocale];
  const length = t("templates.length", { questions: t("table.questions", { count: template.questionCount }), minutes: t("templates.minutes", { count: template.maxMinutes }) });
  return (
    <>
      <DialogHeader>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>{template.summaries[uiLocale]}</DialogDescription>
        <p className="text-sm text-muted-foreground">{t(`templates.groups.${template.group}`)} · {length}</p>
      </DialogHeader>
      {template.locales.length > 1 ? (
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium" htmlFor={languageId}>{t("templates.dialog.language")}</label>
          <NativeSelect aria-describedby={`${languageId}-hint`} className="w-56" id={languageId} onChange={(event) => setLocale(event.target.value)} value={locale ?? shown?.locale ?? ""}>
            {shown || locale ? null : <NativeSelectOption disabled value="">{t("templates.dialog.loading")}</NativeSelectOption>}
            {template.locales.map((code) => <NativeSelectOption key={code} value={code}>{surveyLanguageName(code, uiLocale)}</NativeSelectOption>)}
          </NativeSelect>
          <p className="text-xs text-muted-foreground" id={`${languageId}-hint`}>{t("templates.dialog.languageHint")}</p>
        </div>
      ) : null}
      {preview.isError ? <p className="text-sm text-destructive" role="alert">{surveyErrorMessage(preview.error, t, "templates.dialog.unavailable")}</p> : null}
      {!preview.isError && !shown ? <PreviewSkeleton label={t("templates.dialog.loading")} /> : null}
      {!preview.isError && shown ? <TemplateScript busy={preview.isPlaceholderData} definition={shown.definition} /> : null}
      <DialogFooter>
        <Button onClick={onClose} type="button" variant="outline">{t("templates.dialog.close")}</Button>
        {onInstall && !gone ? (
          <Button disabled={installing || preview.isPlaceholderData} loading={installing} loadingLabel={t("templates.installing")} onClick={() => onInstall(template, shown?.locale)} type="button">{t("templates.install")}</Button>
        ) : null}
      </DialogFooter>
    </>
  );
}

function PreviewSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-3" role="status">
      <Skeleton className="h-4 w-2/3 rounded-md" />
      <Skeleton className="h-16 w-full rounded-lg" />
      <Skeleton className="h-16 w-full rounded-lg" />
    </div>
  );
}

/** The survey as it is heard: what the receptionist says first, the questions in order, and what it says last. */
function TemplateScript({ definition, busy }: { definition: SurveyDefinition; busy: boolean }) {
  const { i18n, t } = useTranslation("surveys");
  const words: SurveyCohortWords = { t, locale: i18n.resolvedLanguage ?? i18n.language, questions: definition.questions };
  return (
    <div aria-busy={busy || undefined} className="flex flex-col gap-5">
      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">{t("fields.opening")}</h3>
        <p className="text-sm">{definition.opening}</p>
        <p className="text-xs text-muted-foreground">{t("templates.dialog.notice")}</p>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t("questions.title")}</h3>
        <ol className="flex flex-col gap-2">
          {definition.questions.map((question, index) => <QuestionCard index={index} key={question.key} question={question} words={words} />)}
        </ol>
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">{t("fields.closing")}</h3>
        <p className="text-sm">{definition.closing}</p>
        {definition.closings.map((closing, index) => (
          <div className="flex flex-col gap-0.5 border-l-2 border-border pl-3" key={index}>
            <p className="text-xs text-muted-foreground">{t("templates.dialog.instead", { condition: surveyConditionWords(closing.when, words) })}</p>
            <p className="text-sm">{closing.say}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

/** One question: its number and kind of answer, its words, what it can be answered with, and when it is asked. */
function QuestionCard({ question, index, words }: { question: SurveyQuestion; index: number; words: SurveyCohortWords }) {
  const { t } = useTranslation("surveys");
  const scale = question.type === "rating" ? [SURVEY_RATING_MIN, SURVEY_RATING_MAX] : question.type === "nps" ? [SURVEY_NPS_MIN, SURVEY_NPS_MAX] : null;
  const notes = [
    question.onlyIf ? t("templates.dialog.onlyIf", { condition: surveyConditionWords(question.onlyIf, words) }) : null,
    question.required ? t("templates.dialog.required") : null,
    question.role === "follow_up_consent" ? t("templates.dialog.consent") : null,
  ].filter((note): note is string => note !== null);
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-border p-3" data-question={question.key}>
      <p className="text-xs text-muted-foreground">{t("questions.numbered", { number: index + 1 })} · {t(`types.${question.type}`)}</p>
      <p className="text-sm font-medium">{question.ask}</p>
      {question.choices?.length ? (
        <ul className="list-disc ps-5 text-sm">
          {question.choices.map((choice) => <li key={choice.key}>{choice.label}</li>)}
        </ul>
      ) : null}
      {scale && question.lowLabel && question.highLabel ? <p className="text-sm text-muted-foreground">{t("templates.dialog.scale", { min: scale[0], low: question.lowLabel, max: scale[1], high: question.highLabel })}</p> : null}
      {notes.map((note) => <p className="text-xs text-muted-foreground" key={note}>{note}</p>)}
    </li>
  );
}
