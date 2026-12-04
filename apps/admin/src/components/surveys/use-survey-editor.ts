"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { sameSurveyDefinition, SURVEY_REPEAT_DAYS_MAX } from "@lobbystack/shared";

import { requestJson } from "@/lib/request-json";
import { readRepeatDays, readSurveyName, surveyDraftIssues, surveyEditorValues, surveyPatch, type SurveyEditorValues } from "./survey-draft";
import { surveyErrorCode, surveyErrorMessage } from "./survey-errors";
import { fetchSurvey, surveyListsQueryKey, surveyQueryKey, surveyUrl, SURVEYS_PATH, type SurveyAction, type SurveyDetail } from "./survey-queries";

// What the survey editor does with a survey: holds the fields while they are
// edited, saves them, publishes the draft, and pauses, resumes, archives,
// restores or deletes the survey. Saving sends only what changed, with the
// draft's revision, so two people editing one survey don't overwrite each
// other unseen: the second save is refused, and the editor offers a reload.

type RowAction = Exclude<SurveyAction, "publish">;

export function useSurveyEditor({ businessId, survey }: { businessId: string; survey: SurveyDetail }) {
  const { t } = useTranslation("surveys");
  const queryClient = useQueryClient();
  const router = useRouter();
  const [values, setValues] = useState<SurveyEditorValues>(() => surveyEditorValues(survey));
  // Whether its owner has asked to publish, from when every field says what it still lacks.
  const [attempted, setAttempted] = useState(false);
  const [conflict, setConflict] = useState(false);
  const url = surveyUrl(businessId, survey.id);
  const issues = useMemo(() => surveyDraftIssues(values.draft), [values.draft]);
  const patch = useMemo(() => surveyPatch(survey, values), [survey, values]);
  const fieldsValid = readSurveyName(values.name) !== "" && readRepeatDays(values.repeatDays) !== null;
  const dirty = patch !== null;
  // Whether the questions here differ from the ones conversations run, saved or not: what publishing would change.
  const unpublished = useMemo(() => survey.published !== null && !sameSurveyDefinition(values.draft, survey.published), [survey.published, values.draft]);

  const store = (saved: SurveyDetail) => {
    queryClient.setQueryData(surveyQueryKey(businessId, survey.id), { survey: saved });
    void queryClient.invalidateQueries({ queryKey: surveyListsQueryKey(businessId) });
  };
  const refused = (error: unknown) => {
    if (surveyErrorCode(error) === "survey_draft_conflict") setConflict(true);
    else toast.error(surveyErrorMessage(error, t));
  };

  const save = useMutation({
    mutationFn: async ({ body }: { body: Record<string, unknown>; sent: SurveyEditorValues }) => (await requestJson<{ survey: SurveyDetail }>(url, { method: "PATCH", body: JSON.stringify(body) })).survey,
    onSuccess: (saved, { sent }) => {
      store(saved);
      // What was typed while the save was under way stays, for the next save.
      setValues((current) => (current === sent ? surveyEditorValues(saved) : current));
    },
    onError: refused,
  });
  const act = useMutation({
    mutationFn: async (body: { action: SurveyAction; draftRevision?: number }) => (await requestJson<{ survey: SurveyDetail }>(url, { method: "POST", body: JSON.stringify(body) })).survey,
    onSuccess: store,
    onError: refused,
  });
  const remove = useMutation({
    mutationFn: async () => await requestJson<{ ok: true }>(url, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: surveyListsQueryKey(businessId) });
      toast.success(t("toast.deleted", { name: survey.name }));
      router.push(SURVEYS_PATH);
    },
    onError: refused,
  });

  // A reload or a closed tab would lose what isn't saved, so the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Saves what changed and gives the survey as saved; null when a field is wrong or the server refused. */
  const saveChanges = async (): Promise<SurveyDetail | null> => {
    if (!fieldsValid) return null;
    if (!patch) return survey;
    try {
      return await save.mutateAsync({ body: patch, sent: values });
    } catch {
      return null;
    }
  };

  const onSave = async () => {
    if (!patch) return;
    if (await saveChanges()) toast.success(t("toast.saved"));
  };

  const onPublish = async () => {
    setAttempted(true);
    if (!fieldsValid || issues.length) {
      toast.error(t("editor.fixFirst"));
      return;
    }
    const saved = await saveChanges();
    if (!saved) return;
    try {
      const published = await act.mutateAsync({ action: "publish", draftRevision: saved.draftRevision });
      setAttempted(false);
      toast.success(t(published.status === "paused" ? "toast.publishedPaused" : published.receptionistIds.length ? "toast.published" : "toast.publishedUnassigned"));
    } catch {
      // refused() has said why.
    }
  };

  /**
   * Pauses, resumes, archives or restores the survey, and says whether it did: a refusal has been explained by then.
   * Archiving starts the fields again from what the server has, so what was typed is saved first, as it is before
   * publishing, and the survey isn't archived when that can't be saved.
   */
  const onAction = async (action: RowAction): Promise<boolean> => {
    if (action === "archive" && dirty) {
      if (!fieldsValid) {
        toast.error(readSurveyName(values.name) === "" ? t("fields.nameRequired") : t("placement.repeatDaysInvalid", { limit: SURVEY_REPEAT_DAYS_MAX }));
        return false;
      }
      if (!(await saveChanges())) return false;
    }
    try {
      const changed = await act.mutateAsync({ action });
      // An archived survey lets go of its receptionists, so the fields start again from what the server has.
      if (action === "archive" || action === "restore") setValues(surveyEditorValues(changed));
      const key = action === "restore" ? (changed.status === "paused" ? "toast.restored" : "toast.restoredDraft") : { pause: "toast.paused", resume: "toast.resumed", archive: "toast.archived" }[action];
      toast.success(t(key, { name: changed.name }));
      return true;
    } catch {
      return false;
    }
  };

  /** Reads the survey again after someone else changed it, dropping what wasn't saved here. When it can't be read, what was typed and the offer both stay. */
  const reload = async () => {
    try {
      const fresh = await fetchSurvey(businessId, survey.id);
      queryClient.setQueryData(surveyQueryKey(businessId, survey.id), fresh);
      setValues(surveyEditorValues(fresh.survey));
      setConflict(false);
      setAttempted(false);
    } catch (error) {
      toast.error(surveyErrorMessage(error, t));
    }
  };

  return {
    values,
    setValues,
    issues,
    attempted,
    conflict,
    dirty,
    unpublished,
    canSave: dirty && fieldsValid,
    saving: save.isPending,
    busy: save.isPending || act.isPending || remove.isPending,
    onSave,
    onPublish,
    onAction,
    onDelete: async () => { await remove.mutateAsync(); },
    reload,
  };
}
