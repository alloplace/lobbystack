"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { MAX_COHORTS_PER_SURVEY } from "@lobbystack/shared";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { SurveyCohortDialog } from "./survey-cohort-dialog";
import { surveyRuleWords } from "./survey-cohort-format";
import { removeSurveyCohort, type SurveyCohortData, type SurveyCohortListData } from "./survey-cohort-queries";
import { surveyErrorCode, surveyErrorMessage } from "./survey-errors";
import { formatSurveyNumber } from "./survey-results-format";
import { surveyResultsQueryKey, type SurveyResultsData } from "./survey-results-queries";

// A survey's cohorts on its results page: each with its rule in words, how
// many of the responses in view are in it, and a mark when the team is
// alerted to each new response that joins. A cohort's name narrows the view
// to its responses, and back. Everyone on the team reads the cohorts; owners
// and admins add, change and remove them.
//
// The results name the cohorts and count them, so the card has its rows as
// soon as the results do. The rules come from the cohorts' own route, and
// with them whether a rule is still being applied to earlier responses and
// whether it still fits the survey's questions.

type Props = {
  businessId: string;
  surveyId: string;
  /** The results on the page, which name the cohorts and count the responses in view that are in each. */
  results: SurveyResultsData;
  /** The cohorts with their rules, and the questions a rule may name, once they are read. */
  cohorts: SurveyCohortListData | undefined;
  /** Whether the rules couldn't be read. */
  unavailable: boolean;
  /** Whether the person may add, change and remove cohorts: owners and admins. */
  canManage: boolean;
  /** The cohort the view is narrowed to. */
  chosen: string | null;
  onChoose: (cohortId: string | null) => void;
  /** Hears that a change started the sorting of the survey's earlier responses. */
  onSorting: () => void;
};

type Row = { id: string; name: string; count: number; cohort: SurveyCohortData | undefined };

export function SurveyCohortsCard({ businessId, surveyId, results, cohorts, unavailable, canManage, chosen, onChoose, onSorting }: Props) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const queryClient = useQueryClient();
  // The dialog starts from the cohort it opens for, so each opening is a new one.
  const [editing, setEditing] = useState<{ cohort: SurveyCohortData | null; open: boolean; opening: number }>({ cohort: null, open: false, opening: 0 });
  // The dialog keeps the cohort it asked about while it closes.
  const [removing, setRemoving] = useState<{ row: Row; open: boolean } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: surveyResultsQueryKey(businessId, surveyId) });

  const remove = useMutation({
    mutationFn: (row: Row) => removeSurveyCohort(businessId, surveyId, row.id),
    onSuccess: async (_removed, row) => {
      toast.success(t("cohorts.toast.removed", { name: row.name }));
      if (chosen === row.id) onChoose(null);
      await refresh();
    },
    onError: (error) => {
      toast.error(surveyErrorMessage(error, t));
      // A cohort that is already gone leaves nothing to ask about.
      if (surveyErrorCode(error) === "cohort_not_found") setRemoving((current) => (current ? { ...current, open: false } : null));
      void refresh();
    },
  });

  const counts = new Map(results.cohorts.map((cohort) => [cohort.id, cohort.responses]));
  const rows: Row[] = cohorts
    ? cohorts.cohorts.map((cohort) => ({ id: cohort.id, name: cohort.name, count: counts.get(cohort.id) ?? 0, cohort }))
    : results.cohorts.map((cohort) => ({ id: cohort.id, name: cohort.name, count: cohort.responses, cohort: undefined }));
  // Someone who can't add a cohort has nothing to see where there are none.
  if (!rows.length && !canManage) return null;
  const full = rows.length >= MAX_COHORTS_PER_SURVEY;
  const whole = Math.max(1, results.responses.total);
  const words = { t, locale, questions: cohorts?.questions ?? [] };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("cohorts.title")}</CardTitle>
        <CardDescription>{t("cohorts.description")}</CardDescription>
        {canManage ? (
          <CardAction>
            <Button disabled={!cohorts?.questions.length || full} onClick={() => setEditing((current) => ({ cohort: null, open: true, opening: current.opening + 1 }))} size="sm" type="button" variant="outline">
              <Plus data-icon="inline-start" />{t("cohorts.add")}
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rows.length ? (
          <ul className="flex flex-col gap-4">
            {rows.map((row) => (
              <li className="flex flex-col gap-2 border-b pb-4 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:gap-6" data-cohort={row.id} key={row.id}>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      aria-pressed={chosen === row.id}
                      className={cn("min-w-0 truncate rounded-sm text-start text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50", chosen === row.id && "underline")}
                      onClick={() => onChoose(chosen === row.id ? null : row.id)}
                      title={t(chosen === row.id ? "cohorts.showAll" : "cohorts.showOnly")}
                      type="button"
                    >
                      {row.name}
                    </button>
                    {row.cohort?.sorting ? <Badge variant="outline">{t("cohorts.sorting")}</Badge> : null}
                    {row.cohort && !row.cohort.fits ? <Badge variant="outline">{t("cohorts.unfit")}</Badge> : null}
                    {row.cohort?.alert === "team" ? <Badge data-alert variant="outline"><Bell aria-hidden="true" data-icon="inline-start" />{t("cohorts.alerts")}</Badge> : null}
                  </div>
                  {row.cohort ? <p className="text-sm text-muted-foreground" data-rule>{surveyRuleWords(row.cohort.rule, words)}</p> : null}
                  {row.cohort?.description ? <p className="text-sm text-muted-foreground">{row.cohort.description}</p> : null}
                  {row.cohort && !row.cohort.fits && canManage ? <p className="text-sm text-muted-foreground">{t("cohorts.unfitHint")}</p> : null}
                </div>
                <div className="flex items-center gap-3 sm:w-72">
                  <div className="h-2.5 min-w-0 flex-1 rounded-full bg-muted">
                    {/* A count too small for a bar still shows as a dot. */}
                    <div className={cn("h-2.5 rounded-full bg-chart-2", row.count > 0 ? "min-w-2.5" : "")} style={{ width: `${Math.min(100, (row.count / whole) * 100)}%` }} />
                  </div>
                  <span className="type-meta min-w-10 text-end text-foreground tabular-nums" data-count>{formatSurveyNumber(row.count, locale)}</span>
                  {canManage && row.cohort ? <CohortMenu name={row.name} onEdit={() => setEditing((current) => ({ cohort: row.cohort ?? null, open: true, opening: current.opening + 1 }))} onRemove={() => setRemoving({ row, open: true })} /> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t("cohorts.empty")}</p>}
        {unavailable ? <p className="text-sm text-destructive">{t("cohorts.unavailable")}</p> : null}
        {full && canManage ? <p className="text-sm text-muted-foreground">{t("cohorts.full", { limit: MAX_COHORTS_PER_SURVEY })}</p> : null}
      </CardContent>
      {canManage && cohorts ? (
        <SurveyCohortDialog
          businessId={businessId}
          cohort={editing.cohort}
          key={editing.opening}
          onOpenChange={(open) => setEditing((current) => ({ ...current, open }))}
          onSaved={(saved) => {
            // Said before the cohorts are read again, so that reading knows a sorting has started.
            if (saved.sorting) onSorting();
            void refresh();
          }}
          onStale={() => void refresh()}
          open={editing.open}
          questions={cohorts.questions}
          surveyId={surveyId}
        />
      ) : null}
      <ConfirmActionDialog
        cancelLabel={t("actions.cancel")}
        confirmLabel={t("cohorts.removal.confirm")}
        confirmVariant="destructive"
        description={t("cohorts.removal.description")}
        onConfirm={async () => { if (removing) await remove.mutateAsync(removing.row); }}
        onOpenChange={(open) => { if (!open) setRemoving((current) => (current ? { ...current, open: false } : null)); }}
        open={removing?.open ?? false}
        pending={remove.isPending}
        title={t("cohorts.removal.title", { name: removing?.row.name ?? "" })}
      />
    </Card>
  );
}

/** What an owner or admin can do with a cohort. */
function CohortMenu({ name, onEdit, onRemove }: { name: string; onEdit: () => void; onRemove: () => void }) {
  const { t } = useTranslation("surveys");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button aria-label={t("cohorts.moreOptions", { name })} size="icon-sm" variant="ghost"><MoreHorizontal /></Button>} />
      <DropdownMenuContent align="end" className="w-fit min-w-36 p-1">
        <DropdownMenuItem onClick={onEdit}><Pencil />{t("cohorts.edit")}</DropdownMenuItem>
        <DropdownMenuItem onClick={onRemove} variant="destructive"><Trash2 />{t("cohorts.remove")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
