"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { resolveLocale } from "@/lib/locale";
import { surveyErrorCode, surveyErrorMessage } from "./survey-errors";
import { surveyEditorPath, surveyListsQueryKey } from "./survey-queries";
import { SurveyTemplatePreview } from "./survey-template-preview";
import { installSurveyTemplate, surveyTemplatesQueryKey, type SurveyTemplateSummary } from "./survey-template-queries";

// The Surveys page's template library (docs/features/surveys.md#start-from-a-template),
// under the business's own surveys: the templates the deployment offers,
// those for the business's own kind first. Everyone on the team reads the
// list and previews a template. Owners and admins install one with a click:
// the server adds a copy as a new draft of the business, and the editor
// opens on it.

/** Where the page's Browse templates button jumps to. */
export const SURVEY_TEMPLATES_SECTION_ID = "survey-templates";

const ALL_GROUPS = "all";

type Props = {
  businessId: string;
  canManage: boolean;
  /** Null while the list is read, or when it couldn't be. */
  templates: SurveyTemplateSummary[] | null;
  failed: boolean;
};

export function SurveyTemplateLibrary({ businessId, canManage, templates, failed }: Props) {
  const { i18n, t } = useTranslation("surveys");
  const filterId = useId();
  const headingId = useId();
  const uiLocale = resolveLocale(i18n.resolvedLanguage, i18n.language);
  const [group, setGroup] = useState(ALL_GROUPS);
  // The preview keeps the template it showed while it closes.
  const [previewing, setPreviewing] = useState<{ template: SurveyTemplateSummary; open: boolean } | null>(null);
  const closePreview = () => setPreviewing((current) => (current ? { ...current, open: false } : null));
  const install = useInstallSurveyTemplate(businessId);
  const installingKey = install.isPending ? install.variables?.template.key ?? null : null;

  const groups = [...new Set((templates ?? []).map((template) => template.group))];
  // A group the list no longer has shows them all again.
  const chosen = groups.includes(group as SurveyTemplateSummary["group"]) ? group : ALL_GROUPS;
  const shown = (templates ?? []).filter((template) => chosen === ALL_GROUPS || template.group === chosen);
  const preview = (template: SurveyTemplateSummary) => setPreviewing({ template, open: true });
  const installTemplate = (template: SurveyTemplateSummary, locale?: string) => {
    if (install.isPending) return;
    install.mutate({ template, locale }, { onSuccess: closePreview, onError: (error) => { if (surveyErrorCode(error) === "survey_template_not_found") closePreview(); } });
  };

  return (
    <section aria-labelledby={headingId} className="flex scroll-mt-6 flex-col gap-4" id={SURVEY_TEMPLATES_SECTION_ID}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="type-section-title" id={headingId}>{t("templates.title")}</h2>
          <p className="type-section-description">{t("templates.description")}</p>
        </div>
        {groups.length > 1 ? (
          <div className="flex items-center gap-2">
            <label className="text-sm text-muted-foreground" htmlFor={filterId}>{t("templates.filter")}</label>
            <NativeSelect className="w-56" id={filterId} onChange={(event) => setGroup(event.target.value)} value={chosen}>
              <NativeSelectOption value={ALL_GROUPS}>{t("templates.all")}</NativeSelectOption>
              {groups.map((entry) => <NativeSelectOption key={entry} value={entry}>{t(`templates.groups.${entry}`)}</NativeSelectOption>)}
            </NativeSelect>
          </div>
        ) : null}
      </div>
      {failed ? <p className="text-sm text-destructive">{t("templates.unavailable")}</p> : null}
      {templates ? (
        <TableCard>
          <Table className="w-full min-w-[48rem] table-fixed">
            <colgroup>
              <col className="w-[46%]" />
              <col className="w-[19%]" />
              <col className="w-[17%]" />
              <col className={canManage ? "w-[12.5rem]" : "w-[7rem]"} />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>{t("templates.columns.template")}</TableHead>
                <TableHead>{t("templates.columns.for")}</TableHead>
                <TableHead>{t("templates.columns.length")}</TableHead>
                <TableHead><span className="sr-only">{t("templates.columns.actions")}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((template) => {
                const name = template.names[uiLocale];
                return (
                  <TableRow data-template={template.key} key={template.key}>
                    <TableCell className="max-w-0 whitespace-normal">
                      <div className="flex min-w-0 flex-col items-start gap-0.5">
                        <button className="max-w-full truncate text-left font-medium underline-offset-4 hover:underline" onClick={() => preview(template)} title={name} type="button">{name}</button>
                        <p className="text-sm text-muted-foreground">{template.summaries[uiLocale]}</p>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-0 whitespace-normal text-sm">{t(`templates.groups.${template.group}`)}</TableCell>
                    <TableCell className="max-w-0 whitespace-normal text-sm">
                      {t("templates.length", { questions: t("table.questions", { count: template.questionCount }), minutes: t("templates.minutes", { count: template.maxMinutes }) })}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <Button aria-label={t("templates.previewNamed", { name })} onClick={() => preview(template)} size="sm" type="button" variant="outline">{t("templates.preview")}</Button>
                        {canManage ? (
                          <Button aria-label={t("templates.installNamed", { name })} disabled={installingKey !== null} loading={installingKey === template.key} loadingLabel={t("templates.installing")} onClick={() => installTemplate(template)} size="sm" type="button">{t("templates.install")}</Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableCard>
      ) : null}
      <SurveyTemplatePreview
        businessId={businessId}
        installing={installingKey !== null}
        onInstall={canManage ? installTemplate : undefined}
        onOpenChange={(open) => { if (!open) closePreview(); }}
        open={previewing?.open ?? false}
        template={previewing?.template ?? null}
      />
    </section>
  );
}

/** Installs a template, then opens the editor on the new draft. A template withdrawn since the list was read leaves the list. */
function useInstallSurveyTemplate(businessId: string) {
  const { t } = useTranslation("surveys");
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: async ({ template, locale }: { template: SurveyTemplateSummary; locale?: string | undefined }) => await installSurveyTemplate(businessId, template.key, locale),
    onSuccess: (survey) => {
      toast.success(t("templates.installed"));
      void queryClient.invalidateQueries({ queryKey: surveyListsQueryKey(businessId) });
      router.push(surveyEditorPath(survey.id));
    },
    onError: (error) => {
      if (surveyErrorCode(error) === "survey_template_not_found") void queryClient.invalidateQueries({ queryKey: surveyTemplatesQueryKey(businessId) });
      toast.error(surveyErrorMessage(error, t, "templates.errors.install"));
    },
  });
}
