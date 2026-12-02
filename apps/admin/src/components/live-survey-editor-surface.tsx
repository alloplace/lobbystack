"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { SurveyDefinition } from "@lobbystack/shared";

import { useActiveBusiness } from "@/hooks/use-active-business";
import { BackLink } from "./detail-fields";
import { PageSurface } from "./page-surface";
import { useReceptionistChoices } from "./receptionists/receptionist-choices";
import { SurveyEditorActions, type SurveyEditorActionsProps } from "./surveys/survey-editor-actions";
import { SurveyEditorContext } from "./surveys/survey-editor-context";
import { SurveyEditorHeader } from "./surveys/survey-editor-header";
import { surveyErrorCode } from "./surveys/survey-errors";
import { SurveyFirstDraftCard } from "./surveys/survey-first-draft";
import { SurveyIssuesProvider, SurveyIssuesSummary } from "./surveys/survey-issues";
import { useSurveyLeaveGuard } from "./surveys/survey-leave-guard";
import { SurveyPlacementCard } from "./surveys/survey-placement";
import { fetchSurvey, fetchSurveys, surveyListQueryKey, surveyQueryKey, SURVEYS_PATH, type SurveyDetail } from "./surveys/survey-queries";
import { SurveyAboutCard, SurveyClosingsCard, SurveyQuestionsCard, SurveyWordsCard } from "./surveys/survey-sections";
import { useSurveyEditor } from "./surveys/use-survey-editor";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

// The survey editor, /agent/surveys/<id>: one survey's draft in cards, top to
// bottom as a conversation meets it. Owners and admins edit, save and
// publish; everyone else on the team reads. An archived survey is read-only
// until it is restored. Nothing typed in the draft reaches a conversation
// before Publish: the receptionists keep asking the published questions. The
// name, who asks and the days before a person counts again apply when saved.
// A survey that was never published starts with a card that has AI write a
// first draft into the editor (surveys/survey-first-draft.tsx). The header's
// buttons stand again under the last card, since a survey's form is long.

export function LiveSurveyEditorSurface({ surveyId }: { surveyId: string }) {
  const { t } = useTranslation(["surveys", "agent"]);
  const { businesses, business } = useActiveBusiness();
  const businessId = business?.businessId;
  // Read afresh each time the editor opens and never behind its back: what is being typed is compared with this copy.
  const survey = useQuery({
    queryKey: surveyQueryKey(businessId, surveyId),
    queryFn: () => fetchSurvey(businessId!, surveyId),
    enabled: Boolean(businessId),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: (failures, error) => surveyErrorCode(error) !== "survey_not_found" && failures < 2,
  });
  const title = t("agent:sections.surveys.title");

  if (businesses.isLoading || (businessId && survey.isPending)) {
    return <div className="flex flex-col gap-6"><Skeleton className="h-9 w-64" /><Skeleton className="h-72 w-full" /><Skeleton className="h-72 w-full" /></div>;
  }
  if (!business) return <PageSurface title={title}><p className="text-sm text-muted-foreground">{t("agent:empty.description")}</p></PageSurface>;
  if (!survey.data) {
    return (
      <PageSurface title={title}>
        <BackLink href={SURVEYS_PATH} label={t("editor.back")} />
        <p className="text-sm text-destructive">{t(surveyErrorCode(survey.error) === "survey_not_found" ? "errors.notFound" : "page.unavailable")}</p>
      </PageSurface>
    );
  }
  const canManage = ["business_owner", "business_admin"].includes(business.role);
  return <SurveyEditor businessId={business.businessId} canManage={canManage} key={survey.data.survey.id} survey={survey.data.survey} />;
}

function SurveyEditor({ businessId, canManage, survey }: { businessId: string; canManage: boolean; survey: SurveyDetail }) {
  const { t } = useTranslation("surveys");
  const editor = useSurveyEditor({ businessId, survey });
  const leave = useSurveyLeaveGuard(editor.dirty);
  const choices = useReceptionistChoices(businessId);
  const surveys = useQuery({ queryKey: surveyListQueryKey(businessId, "current"), queryFn: () => fetchSurveys(businessId) });
  const readOnly = !canManage || survey.status === "archived";
  const context = useMemo(() => ({ readOnly, published: survey.published }), [readOnly, survey.published]);
  const { values, setValues } = editor;
  const setDraft = (draft: SurveyDefinition) => setValues((current) => ({ ...current, draft }));
  const others = (surveys.data?.surveys ?? []).filter((entry) => entry.id !== survey.id);
  // Without the other surveys the editor still offers every receptionist: the server refuses one that is taken.
  const placement = choices.isError ? "unavailable" : choices.isPending || surveys.isPending ? "loading" : "ready";
  // One set of values for the buttons in the header and for the same buttons under the last card.
  const actions: SurveyEditorActionsProps = {
    busy: editor.busy,
    canManage,
    canSave: editor.canSave,
    guard: leave.guard,
    onAction: editor.onAction,
    onDelete: editor.onDelete,
    onPublish: () => void editor.onPublish(),
    saving: editor.saving,
    survey,
    unpublished: editor.unpublished,
  };
  const reload = () => void editor.reload();

  return (
    <SurveyEditorContext.Provider value={context}>
      <SurveyIssuesProvider issues={editor.issues} showAll={editor.attempted}>
        <form className="flex flex-col gap-6" noValidate onSubmit={(event) => { event.preventDefault(); void editor.onSave(); }}>
          <BackLink href={SURVEYS_PATH} label={t("editor.back")} onNavigate={leave.guard(SURVEYS_PATH)} />
          <SurveyEditorHeader {...actions} />
          {editor.conflict ? <SurveyConflictNotice onReload={reload} /> : null}
          {readOnly ? null : <SurveyIssuesSummary issues={editor.issues} />}
          <SurveyFirstDraftCard businessId={businessId} draft={values.draft} name={values.name} onDraft={setDraft} />
          <SurveyAboutCard draft={values.draft} name={values.name} onDraft={setDraft} onName={(name) => setValues((current) => ({ ...current, name }))} />
          <SurveyWordsCard draft={values.draft} onDraft={setDraft} />
          <SurveyQuestionsCard draft={values.draft} onDraft={setDraft} />
          <SurveyClosingsCard draft={values.draft} onDraft={setDraft} />
          <SurveyPlacementCard
            guard={leave.guard}
            onReceptionists={(receptionistIds) => setValues((current) => ({ ...current, receptionistIds }))}
            onRepeatDays={(repeatDays) => setValues((current) => ({ ...current, repeatDays }))}
            others={others}
            receptionistIds={values.receptionistIds}
            receptionists={choices.receptionists}
            repeatDays={values.repeatDays}
            state={placement}
          />
          {/* Whoever saves from the end of the form sees there too why a save was refused. The lower buttons start
              their row and don't end it as the header's do: a toast shows at that end of the window and would cover them. */}
          {editor.conflict ? <SurveyConflictNotice onReload={reload} repeated /> : null}
          <SurveyEditorActions {...actions} />
          {leave.dialog}
        </form>
      </SurveyIssuesProvider>
    </SurveyEditorContext.Provider>
  );
}

/**
 * The notice that someone else saved the survey first, with the way to read their version. It stands by both rows of
 * buttons. A screen reader announces the first one, and the one that repeats it isn't announced a second time.
 */
function SurveyConflictNotice({ onReload, repeated = false }: { onReload: () => void; repeated?: boolean }) {
  const { t } = useTranslation("surveys");
  return (
    <Alert className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" role={repeated ? undefined : "alert"} variant="destructive">
      <AlertDescription>{t("errors.conflict")}</AlertDescription>
      {/* The button keeps its own colour inside the notice's. */}
      <Button className="shrink-0 text-foreground" onClick={onReload} size="sm" type="button" variant="outline">{t("editor.reload")}</Button>
    </Alert>
  );
}
