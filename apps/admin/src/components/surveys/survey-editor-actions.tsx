"use client";

import { Archive, MoreHorizontal, Pause, Play, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { SurveyLeaveGuard } from "./survey-leave-guard";
import { surveyState, type SurveyAction, type SurveyDetail } from "./survey-queries";
import { surveyResultsPath } from "./survey-results-queries";

// What can be done with a survey from its editor, as one row of buttons. The
// editor shows the row twice, in its header and again under its last card, so
// a long survey is saved from where its owner stopped typing. Save keeps what
// was typed: the draft, which no conversation sees, and the name, who asks and
// the days before a person counts again, which apply at once. Publish makes
// the draft the questions that new conversations get. A survey that was ever
// published links to its results, which everyone on the team reads.

export type SurveyEditorActionsProps = {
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

/**
 * The row of buttons, with the question its menu asks before it archives or
 * deletes. Nothing for someone who can't change a survey that has no results
 * to open either.
 */
export function SurveyEditorActions({ survey, canManage, unpublished, canSave, saving, busy, onPublish, onAction, onDelete, guard, className }: SurveyEditorActionsProps & { className?: string | undefined }) {
  const { t } = useTranslation("surveys");
  // The dialog keeps what it asked about while it closes, so its words don't change on the way out.
  const [confirming, setConfirming] = useState<{ what: "archive" | "delete"; open: boolean }>({ what: "archive", open: false });
  const version = survey.currentVersion;
  if (!version && !canManage) return null;
  const resultsPath = surveyResultsPath(survey.id);
  const leaving = guard(resultsPath);

  return (
    <>
      <div className={cn("flex flex-wrap items-center gap-2", className)}>
        {version ? <Button nativeButton={false} render={<Link href={resultsPath} {...(leaving ? { onNavigate: leaving } : {})} />} role="link" variant="outline">{t("results.open")}</Button> : null}
        {!canManage ? null : surveyState(survey) === "archived" ? (
          <Button disabled={busy} onClick={() => void onAction("restore")} type="button">{t("actions.restore")}</Button>
        ) : (
          <>
            <Button disabled={!canSave || busy} loading={saving} type="submit" variant="outline">{t("editor.save")}</Button>
            {/* A survey that has a version is published again only while its draft differs from it. */}
            <Button disabled={busy || (Boolean(version) && !unpublished)} onClick={onPublish} type="button">{t(version ? "editor.publishChanges" : "editor.publish")}</Button>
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
    </>
  );
}
