"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { SURVEY_NAME_MAX_LENGTH } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { requestJson } from "@/lib/request-json";
import { readSurveyName } from "./survey-draft";
import { surveyErrorMessage } from "./survey-errors";
import { surveyEditorPath, surveyListsQueryKey, surveysUrl, type SurveyDetail } from "./survey-queries";

// Adds a survey from the Surveys page: it asks only for a name, saves an
// empty draft that runs for nobody, and opens the editor on it.

type Props = { businessId: string; open: boolean; onOpenChange: (open: boolean) => void };

export function NewSurveyDialog({ businessId, open, onOpenChange }: Props) {
  const { t } = useTranslation("surveys");
  const queryClient = useQueryClient();
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState("");
  // Whether its owner has asked to add the survey, from when an empty name is said to be missing.
  const [attempted, setAttempted] = useState(false);
  const missing = attempted && !readSurveyName(name);

  const create = useMutation({
    mutationFn: async (surveyName: string) => (await requestJson<{ survey: SurveyDetail }>(surveysUrl(businessId), { method: "POST", body: JSON.stringify({ name: surveyName }) })).survey,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: surveyListsQueryKey(businessId) });
      router.push(surveyEditorPath(created.id));
    },
    onError: (error) => { toast.error(surveyErrorMessage(error, t)); },
  });

  const close = (next: boolean) => {
    onOpenChange(next);
    // The next survey starts from an empty field.
    if (!next) { setName(""); setAttempted(false); }
  };

  return (
    <Dialog onOpenChange={(next) => { if (!create.isPending) close(next); }} open={open}>
      <DialogContent>
        <form
          className="grid gap-6"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            const surveyName = readSurveyName(name);
            if (surveyName && !create.isPending) create.mutate(surveyName);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("create.title")}</DialogTitle>
            <DialogDescription>{t("create.description")}</DialogDescription>
          </DialogHeader>
          <Field data-invalid={missing || undefined}>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-name`}>{t("create.name")}</FieldLabel>
              <FieldDescription>{t("create.nameHint")}</FieldDescription>
            </FieldContent>
            <Input aria-describedby={missing ? `${id}-name-issue` : undefined} aria-invalid={missing || undefined} id={`${id}-name`} maxLength={SURVEY_NAME_MAX_LENGTH} onChange={(event) => setName(event.target.value)} value={name} />
            {missing ? <FieldError id={`${id}-name-issue`}>{t("create.nameRequired")}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button disabled={create.isPending} onClick={() => close(false)} type="button" variant="outline">{t("actions.cancel")}</Button>
            <Button loading={create.isPending} loadingLabel={t("create.adding")} type="submit">{t("create.add")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
