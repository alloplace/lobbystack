"use client";

import { Archive, MoreHorizontal, Pause, Play, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDateTime } from "@/lib/locale";
import type { SurveyLeaveGuard } from "./survey-leave-guard";
import { surveyState, type SurveyAction, type SurveyDetail, type SurveyState } from "./survey-queries";
import { surveyResultsPath } from "./survey-results-queries";

// The top of the survey editor: the survey's name, what it is doing now, and
// what its owner can do with it. Save keeps what was typed: the draft, which
// no conversation sees, and the name, who asks and the days before a person
// counts again, which apply at once. Publish makes the draft the questions
// that new conversations get. A survey that was ever published links to its
// results, which everyone on the team reads.

type Props = {
  survey: SurveyDetail;
  canManage: boolean;
  /** Whether the questions in the editor differ from the ones conversations run, saved or not. */
  unpublished: boolean;
  canSave: boolean;
  saving: boolean;
  busy: boolean;
  onPublish: () => void;
  /** Whether the survey changed: a refusal has been explained by the time this says no. */
  onAction: (action: Exclude<SurveyAction, "publish">) => Promise<boolean>;
  /** Rejects when the survey couldn't be deleted. */
  onDelete: () => Promise<void>;
  /** Asks before a link leaves unsaved changes. */
  guard: SurveyLeaveGuard["guard"];
};

const badgeVariants: Record<SurveyState, "default" | "secondary" | "outline"> = { draft: "outline", running: "default", unassigned: "secondary", paused: "outline", archived: "outline" };

export function SurveyEditorHeader({ survey, canManage, unpublished, canSave, saving, busy, onPublish, onAction, onDelete, guard }: Props) {
  const { i18n, t } = useTranslation("surveys");
  // The dialog keeps what it asked about while it closes, so its words don't change on the way out.
  const [confirming, setConfirming] = useState<{ what: "archive" | "delete"; open: boolean }>({ what: "archive", open: false });
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const state = surveyState(survey);
  const version = survey.currentVersion;
  const date = (value: string | null) => (value ? formatDateTime(value, locale, { dateStyle: "medium" }) : "");
  const stateLine = state === "archived"
    ? t("editor.state.archived", { date: date(survey.archivedAt) })
    : version ? t(`editor.state.${state}`, { version: version.version, date: date(version.publishedAt) }) : t("editor.state.draft");
  const changed = Boolean(version) && unpublished;
  const resultsPath = surveyResultsPath(survey.id);
  const leaving = guard(resultsPath);

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="min-w-0 truncate font-heading text-lg font-medium" title={survey.name}>{survey.name}</h2>
          <Badge variant={badgeVariants[state]}>{t(`status.${state}`)}</Badge>
          {changed ? <Badge variant="outline">{t("table.unpublishedChanges")}</Badge> : null}
        </div>
        <p className="text-sm text-muted-foreground">{stateLine}</p>
        {canManage ? null : <p className="text-sm text-muted-foreground">{t("editor.viewOnly")}</p>}
      </div>
      {version || canManage ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {version ? <Button nativeButton={false} render={<Link href={resultsPath} {...(leaving ? { onNavigate: leaving } : {})} />} role="link" variant="outline">{t("results.open")}</Button> : null}
          {!canManage ? null : state === "archived" ? (
            <Button disabled={busy} onClick={() => void onAction("restore")} type="button">{t("actions.restore")}</Button>
          ) : (
            <>
              <Button disabled={!canSave || busy} loading={saving} type="submit" variant="outline">{t("editor.save")}</Button>
              <Button disabled={busy || (Boolean(version) && !changed)} onClick={onPublish} type="button">{t(version ? "editor.publishChanges" : "editor.publish")}</Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button aria-label={t("table.moreOptions", { name: survey.name })} disabled={busy} size="icon-sm" type="button" variant="ghost"><MoreHorizontal /></Button>} />
                <DropdownMenuContent align="end" className="w-fit min-w-44 p-1">
                  {survey.status === "active" ? <DropdownMenuItem onClick={() => void onAction("pause")}><Pause />{t("actions.pause")}</DropdownMenuItem> : null}
                  {survey.status === "paused" ? <DropdownMenuItem onClick={() => void onAction("resume")}><Play />{t("actions.resume")}</DropdownMenuItem> : null}
                  {version ? <DropdownMenuSeparator /> : null}
                  <DropdownMenuItem onClick={() => setConfirming({ what: "archive", open: true })} variant="destructive"><Archive />{t("actions.archive")}</DropdownMenuItem>
                  {version ? null : <DropdownMenuItem onClick={() => setConfirming({ what: "delete", open: true })} variant="destructive"><Trash2 />{t("actions.delete")}</DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      ) : null}
      <ConfirmActionDialog
        cancelLabel={t("actions.cancel")}
        confirmLabel={t(`${confirming.what}.confirm`)}
        confirmVariant="destructive"
        description={t(`${confirming.what}.description`)}
        onConfirm={async () => {
          // A refusal leaves the question open, to try again or cancel.
          if (confirming.what === "delete") await onDelete();
          else if (!(await onAction("archive"))) throw new Error("The survey was not archived.");
        }}
        onOpenChange={(open) => { if (!open) setConfirming((current) => ({ ...current, open: false })); }}
        open={confirming.open}
        pending={busy}
        title={t(`${confirming.what}.title`, { name: survey.name })}
      />
    </div>
  );
}
