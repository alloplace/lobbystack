"use client";

import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/locale";
import { SurveyEditorActions, type SurveyEditorActionsProps } from "./survey-editor-actions";
import { surveyState, type SurveyState } from "./survey-queries";

// The top of the survey editor: the survey's name, what it is doing now, and
// the row of buttons for what can be done with it (survey-editor-actions.tsx),
// which the editor shows again under its last card.

const badgeVariants: Record<SurveyState, "default" | "secondary" | "outline"> = { draft: "outline", running: "default", unassigned: "secondary", paused: "outline", archived: "outline" };

export function SurveyEditorHeader(props: SurveyEditorActionsProps) {
  const { survey, canManage, unpublished } = props;
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const state = surveyState(survey);
  const version = survey.currentVersion;
  const date = (value: string | null) => (value ? formatDateTime(value, locale, { dateStyle: "medium" }) : "");
  const stateLine = state === "archived"
    ? t("editor.state.archived", { date: date(survey.archivedAt) })
    : version ? t(`editor.state.${state}`, { version: version.version, date: date(version.publishedAt) }) : t("editor.state.draft");
  const changed = Boolean(version) && unpublished;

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
      <SurveyEditorActions {...props} className="shrink-0" />
    </div>
  );
}
