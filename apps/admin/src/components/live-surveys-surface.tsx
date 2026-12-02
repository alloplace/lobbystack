"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, LayoutTemplate, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { formatDateTime } from "@/lib/locale";
import { requestJson } from "@/lib/request-json";
import { TableCardSkeleton } from "./loading-skeletons";
import { PageSurface } from "./page-surface";
import { useReceptionistChoices, type ReceptionistOption } from "./receptionists/receptionist-choices";
import { ReceptionistNames } from "./receptionists/receptionist-names";
import { NewSurveyDialog } from "./surveys/new-survey-dialog";
import { surveyErrorMessage } from "./surveys/survey-errors";
import { fetchSurveys, surveyEditorPath, surveyListQueryKey, surveyListsQueryKey, surveyState, surveyUrl, type SurveyAction, type SurveyDetail, type SurveyListView, type SurveyRow, type SurveyState } from "./surveys/survey-queries";
import { surveyResultsPath } from "./surveys/survey-results-queries";
import { SURVEY_TEMPLATES_SECTION_ID, SurveyTemplateLibrary } from "./surveys/survey-template-library";
import { fetchSurveyTemplates, surveyTemplatesQueryKey } from "./surveys/survey-template-queries";
import { Badge } from "./ui/badge";
import { Button, buttonVariants } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

// The Surveys page, /agent/surveys: the business's surveys in use, or its
// archived ones, each with what it is doing, who runs it and what was last
// published. A survey that was ever published links to its results. Everyone
// on the team reads the list and the results; owners and admins add a
// survey, open one to edit it, pause, resume, archive and restore it, and
// delete one that was never published. Where the deployment has the template
// library on, it stands under the surveys in use, with a button beside New
// survey that jumps to it (docs/features/surveys.md#start-from-a-template).

type RowAction = Exclude<SurveyAction, "publish"> | "delete";

const badgeVariants: Record<SurveyState, "default" | "secondary" | "outline"> = { draft: "outline", running: "default", unassigned: "secondary", paused: "outline", archived: "outline" };

/** `templates`: whether the deployment has the template library on, as the page reads it on the server. */
export function LiveSurveysSurface({ templates: templatesOn = false }: { templates?: boolean }) {
  const { t } = useTranslation(["surveys", "agent"]);
  const queryClient = useQueryClient();
  const viewId = useId();
  const { businesses, business } = useActiveBusiness();
  const businessId = business?.businessId;
  const canManage = business ? ["business_owner", "business_admin"].includes(business.role) : false;
  const [view, setView] = useState<SurveyListView>("current");
  const [adding, setAdding] = useState(false);
  // The dialog keeps the survey it asked about while it closes.
  const [confirming, setConfirming] = useState<{ survey: SurveyRow; what: "archive" | "delete"; open: boolean } | null>(null);

  const list = useQuery({ queryKey: surveyListQueryKey(businessId, view), queryFn: () => fetchSurveys(businessId!, view), enabled: Boolean(businessId) });
  const choices = useReceptionistChoices(businessId);
  const templates = useQuery({ queryKey: surveyTemplatesQueryKey(businessId), queryFn: () => fetchSurveyTemplates(businessId!), enabled: Boolean(businessId) && templatesOn });
  // Drawn while the page shows the surveys in use, once the deployment offers a template, or to say the list failed.
  const library = templatesOn && view === "current" && (templates.isError || Boolean(templates.data?.templates.length));

  const act = useMutation({
    mutationFn: async ({ survey, action }: { survey: SurveyRow; action: RowAction }) => {
      const url = surveyUrl(businessId!, survey.id);
      if (action === "delete") {
        await requestJson<{ ok: true }>(url, { method: "DELETE" });
        return null;
      }
      return (await requestJson<{ survey: SurveyDetail }>(url, { method: "POST", body: JSON.stringify({ action }) })).survey;
    },
    onSuccess: async (changed, { survey, action }) => {
      const key = action === "restore" ? (changed?.status === "paused" ? "toast.restored" : "toast.restoredDraft") : { pause: "toast.paused", resume: "toast.resumed", archive: "toast.archived", delete: "toast.deleted" }[action];
      toast.success(t(key, { name: survey.name }));
      await queryClient.invalidateQueries({ queryKey: surveyListsQueryKey(businessId) });
    },
    onError: (error) => { toast.error(surveyErrorMessage(error, t)); },
  });

  const title = t("agent:sections.surveys.title");
  if (businesses.isLoading) return <TableCardSkeleton columns={5} />;
  if (!business) return <PageSurface title={title}><p className="text-sm text-muted-foreground">{t("agent:empty.description")}</p></PageSurface>;
  if (list.isError) return <PageSurface title={title}><p className="text-sm text-destructive">{t("page.unavailable")}</p></PageSurface>;

  return (
    <PageSurface title={title}>
      <div className="flex w-full flex-col gap-6">
        <p className="max-w-3xl text-sm text-muted-foreground">{t("page.intro")}</p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <label className="text-sm text-muted-foreground" htmlFor={viewId}>{t("page.view")}</label>
            <NativeSelect className="w-44" id={viewId} onChange={(event) => setView(event.target.value as SurveyListView)} value={view}>
              <NativeSelectOption value="current">{t("page.views.current")}</NativeSelectOption>
              <NativeSelectOption value="archived">{t("page.views.archived")}</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {library ? <a className={buttonVariants({ variant: "outline" })} href={`#${SURVEY_TEMPLATES_SECTION_ID}`}><LayoutTemplate data-icon="inline-start" />{t("templates.browse")}</a> : null}
            {canManage ? <Button onClick={() => setAdding(true)}><Plus data-icon="inline-start" />{t("page.new")}</Button> : null}
          </div>
        </div>

        {list.isPending ? <TableCardSkeleton columns={5} /> : (
          <SurveysTable
            busyId={act.isPending ? act.variables?.survey.id ?? null : null}
            canManage={canManage}
            onAction={(survey, action) => {
              if (action === "archive" || action === "delete") setConfirming({ survey, what: action, open: true });
              else act.mutate({ survey, action });
            }}
            receptionists={choices.receptionists}
            surveys={list.data.surveys}
            templatesBelow={library && !templates.isError}
            view={view}
          />
        )}
        {library ? <SurveyTemplateLibrary businessId={business.businessId} canManage={canManage} failed={templates.isError} templates={templates.data?.templates ?? null} /> : null}

        <NewSurveyDialog businessId={business.businessId} onOpenChange={setAdding} open={adding} />
        <ConfirmActionDialog
          cancelLabel={t("actions.cancel")}
          confirmLabel={t(`${confirming?.what ?? "archive"}.confirm`)}
          confirmVariant="destructive"
          description={t(`${confirming?.what ?? "archive"}.description`)}
          onConfirm={async () => { if (confirming) await act.mutateAsync({ survey: confirming.survey, action: confirming.what }); }}
          onOpenChange={(open) => { if (!open) setConfirming((current) => (current ? { ...current, open: false } : null)); }}
          open={confirming?.open ?? false}
          pending={act.isPending}
          title={t(`${confirming?.what ?? "archive"}.title`, { name: confirming?.survey.name ?? "" })}
        />
      </div>
    </PageSurface>
  );
}

type TableProps = {
  surveys: SurveyRow[];
  receptionists: ReceptionistOption[];
  view: SurveyListView;
  canManage: boolean;
  /** Whether the template library stands under the table, which an empty list then points to. */
  templatesBelow: boolean;
  /** The survey a change is under way for. */
  busyId: string | null;
  onAction: (survey: SurveyRow, action: RowAction) => void;
};

function SurveysTable({ surveys, receptionists, view, canManage, templatesBelow, busyId, onAction }: TableProps) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const date = (value: string) => formatDateTime(value, locale, { dateStyle: "medium" });
  return (
    <TableCard>
      <Table className="w-full min-w-[48rem] table-fixed">
        <colgroup>
          <col className="w-[34%]" />
          <col className="w-[18%]" />
          <col className="w-[24%]" />
          <col className="w-[24%]" />
          {canManage ? <col className="w-14" /> : null}
        </colgroup>
        <TableHeader>
          <TableRow>
            <TableHead>{t("table.survey")}</TableHead>
            <TableHead>{t("table.status")}</TableHead>
            <TableHead>{t("table.receptionists")}</TableHead>
            <TableHead>{t("table.published")}</TableHead>
            {canManage ? <TableHead><span className="sr-only">{t("table.actions")}</span></TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {surveys.length ? surveys.map((survey) => {
            const state = surveyState(survey);
            return (
              <TableRow className="h-14" data-survey={survey.id} key={survey.id}>
                <TableCell className="max-w-0">
                  <div className="flex min-w-0 flex-col">
                    <Link className="truncate font-medium underline-offset-4 hover:underline" href={surveyEditorPath(survey.id)} title={survey.name}>{survey.name}</Link>
                    <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                      <span className="truncate">{t("table.questions", { count: survey.questionCount })}</span>
                      {survey.currentVersion ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <Link aria-label={t("results.heading", { name: survey.name })} className="shrink-0 font-medium text-foreground underline-offset-4 hover:underline" href={surveyResultsPath(survey.id)}>{t("results.open")}</Link>
                        </>
                      ) : null}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-1">
                    <Badge variant={badgeVariants[state]}>{t(`status.${state}`)}</Badge>
                    {survey.archivedAt ? <span className="text-xs text-muted-foreground">{t("table.archivedOn", { date: date(survey.archivedAt) })}</span> : null}
                  </div>
                </TableCell>
                <TableCell className="max-w-0"><SurveyReceptionists archived={state === "archived"} receptionistIds={survey.receptionistIds} receptionists={receptionists} /></TableCell>
                <TableCell className="max-w-0">
                  <div className="flex min-w-0 flex-col">
                    <span className={survey.currentVersion ? "truncate text-sm" : "truncate text-sm text-muted-foreground"}>
                      {survey.currentVersion ? t("table.version", { version: survey.currentVersion.version, date: date(survey.currentVersion.publishedAt) }) : t("table.notPublished")}
                    </span>
                    {survey.currentVersion && survey.unpublishedChanges ? <span className="truncate text-xs text-muted-foreground">{t("table.unpublishedChanges")}</span> : null}
                  </div>
                </TableCell>
                {canManage ? <TableCell className="text-right"><SurveyRowMenu busy={busyId === survey.id} onAction={(action) => onAction(survey, action)} survey={survey} /></TableCell> : null}
              </TableRow>
            );
          }) : (
            <TableRow>
              <TableCell className="h-24 text-center text-muted-foreground" colSpan={canManage ? 5 : 4}>{t(view === "archived" ? "table.emptyArchived" : !canManage ? "table.emptyViewer" : templatesBelow ? "table.emptyTemplates" : "table.empty")}</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableCard>
  );
}

/**
 * Who runs a survey, in its row: their names, or how many there are until
 * the names are read. A survey never runs for the default receptionist, so
 * one with nobody chosen says so.
 */
function SurveyReceptionists({ receptionistIds, receptionists, archived }: { receptionistIds: string[]; receptionists: ReceptionistOption[]; archived: boolean }) {
  const { t } = useTranslation("surveys");
  if (!receptionistIds.length) return <span className="text-sm text-muted-foreground">{t(archived ? "table.none" : "table.noReceptionists")}</span>;
  if (!receptionists.some((receptionist) => receptionistIds.includes(receptionist.id))) return <span className="block truncate text-sm">{t("table.receptionistCount", { count: receptionistIds.length })}</span>;
  return <ReceptionistNames className="block truncate text-sm" everyone={false} receptionistIds={receptionistIds} receptionists={receptionists} />;
}

/** What an owner or admin can do with a survey from the list. A published survey is archived, never deleted, so its responses are kept. */
function SurveyRowMenu({ survey, busy, onAction }: { survey: SurveyRow; busy: boolean; onAction: (action: RowAction) => void }) {
  const { t } = useTranslation("surveys");
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button aria-label={t("table.moreOptions", { name: survey.name })} disabled={busy} size="icon-sm" variant="ghost"><MoreHorizontal /></Button>} />
      <DropdownMenuContent align="end" className="w-fit min-w-44 p-1">
        {survey.status === "archived" ? (
          <DropdownMenuItem onClick={() => onAction("restore")}><ArchiveRestore />{t("actions.restore")}</DropdownMenuItem>
        ) : (
          <>
            <DropdownMenuItem onClick={() => router.push(surveyEditorPath(survey.id))}><Pencil />{t("actions.edit")}</DropdownMenuItem>
            {survey.status === "active" ? <DropdownMenuItem onClick={() => onAction("pause")}><Pause />{t("actions.pause")}</DropdownMenuItem> : null}
            {survey.status === "paused" ? <DropdownMenuItem onClick={() => onAction("resume")}><Play />{t("actions.resume")}</DropdownMenuItem> : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onAction("archive")} variant="destructive"><Archive />{t("actions.archive")}</DropdownMenuItem>
          </>
        )}
        {survey.currentVersion ? null : <DropdownMenuItem onClick={() => onAction("delete")} variant="destructive"><Trash2 />{t("actions.delete")}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
