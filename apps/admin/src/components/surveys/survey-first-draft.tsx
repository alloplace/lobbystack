"use client";

import { useMutation } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  readSurveyFirstDraftSource,
  surveyDraftHasContent,
  SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH,
  SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH,
  SURVEY_MAX_QUESTIONS,
  type SurveyDefinition,
  type SurveyFirstDraft,
} from "@lobbystack/shared";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { requestJson } from "@/lib/request-json";
import { cn } from "@/lib/utils";
import { readSurveyName } from "./survey-draft";
import { useSurveyEditorContext } from "./survey-editor-context";
import { surveyErrorMessage } from "./survey-errors";
import { surveyFirstDraftUrl } from "./survey-queries";
import { formatSurveyNumber } from "./survey-results-format";

// A survey's first draft, written by AI (docs/features/surveys.md). The card
// sits at the top of the editor of a survey that was never published. Its
// owner says what they want to learn, or pastes the questions they already
// ask, and the draft that comes back takes the place of the editor's wording,
// questions and closings by answer.
//
// The draft is only put into the editor: nothing is saved until its owner
// saves, and no conversation uses it until they publish. A published survey
// has no card, because a new draft would name its questions anew and the
// answers already given are kept under the old names.

type Props = {
  businessId: string;
  /** The survey's name as the editor has it now, which tells the model what the survey is about. */
  name: string;
  draft: SurveyDefinition;
  onDraft: (draft: SurveyDefinition) => void;
};

export function SurveyFirstDraftCard({ businessId, name, draft, onDraft }: Props) {
  const { t } = useTranslation("surveys");
  const { readOnly, published } = useSurveyEditorContext();
  const [open, setOpen] = useState(false);
  // What its owner wrote stays while the page is open, so a draft that missed can be asked for again in other words.
  const [source, setSource] = useState("");
  if (readOnly || published) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("firstDraft.title")}</CardTitle>
        <CardDescription>{t("firstDraft.description")}</CardDescription>
        <CardAction>
          <Button onClick={() => setOpen(true)} size="sm" type="button" variant="outline">
            <Sparkles data-icon="inline-start" />{t("firstDraft.open")}
          </Button>
        </CardAction>
      </CardHeader>
      <SurveyFirstDraftDialog businessId={businessId} name={name} onDraft={onDraft} onOpenChange={setOpen} onSource={setSource} open={open} replaces={surveyDraftHasContent(draft)} source={source} />
    </Card>
  );
}

type DialogProps = Pick<Props, "businessId" | "name" | "onDraft"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: string;
  onSource: (source: string) => void;
  /** Whether the editor holds anything the new draft takes the place of. */
  replaces: boolean;
};

function SurveyFirstDraftDialog({ businessId, name, onDraft, open, onOpenChange, source, onSource, replaces }: DialogProps) {
  const { i18n, t } = useTranslation("surveys");
  const id = useId();
  // Whether its owner has asked for a draft, from when too few words are said to be too few.
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  // Leaving the page stops the request too.
  useEffect(() => () => request.current?.abort(), []);
  const finish = () => {
    request.current = null;
    setAttempted(false);
    setFailure(null);
    onOpenChange(false);
  };

  const write = useMutation({
    mutationFn: async (input: { source: string; signal: AbortSignal }) => {
      const surveyName = readSurveyName(name);
      return await requestJson<SurveyFirstDraft>(surveyFirstDraftUrl(businessId), { method: "POST", body: JSON.stringify({ source: input.source, ...(surveyName ? { name: surveyName } : {}) }), signal: input.signal });
    },
    onSuccess: ({ draft, omitted }, input) => {
      // Its owner stopped waiting, so the editor keeps what it has.
      if (input.signal.aborted) return;
      onDraft(draft);
      finish();
      toast.success(omitted > 0 ? t("firstDraft.toast.omitted", { count: omitted, limit: SURVEY_MAX_QUESTIONS }) : t("firstDraft.toast.ready"));
    },
    onError: (error, input) => { if (!input.signal.aborted) setFailure(surveyErrorMessage(error, t)); },
  });

  const words = readSurveyFirstDraftSource(source);
  const tooLong = words.length > SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH;
  const tooShort = words.length < SURVEY_FIRST_DRAFT_SOURCE_MIN_LENGTH;
  // What is wrong with the words themselves. A draft the server couldn't write is no fault of theirs, so it is said beside the field.
  const issue = tooLong
    ? t("firstDraft.dialog.tooLong", { limit: formatSurveyNumber(SURVEY_FIRST_DRAFT_SOURCE_MAX_LENGTH, i18n.resolvedLanguage ?? i18n.language) })
    : attempted && tooShort ? t("firstDraft.dialog.tooShort") : null;

  /** Closes the dialog. A request under way is stopped, so nothing more is written for a draft nobody waits for. */
  const cancel = () => {
    request.current?.abort();
    write.reset();
    finish();
  };
  const ask = () => {
    setAttempted(true);
    setFailure(null);
    if (write.isPending || tooLong || tooShort) return;
    const controller = new AbortController();
    request.current = controller;
    write.mutate({ source: words, signal: controller.signal });
  };

  return (
    // A click beside the dialog doesn't end a request its owner is waiting for: Cancel does.
    <Dialog onOpenChange={(next) => { if (!next && !write.isPending) cancel(); }} open={open}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("firstDraft.dialog.title")}</DialogTitle>
          <DialogDescription>{t("firstDraft.dialog.description")}</DialogDescription>
        </DialogHeader>
        <Field data-invalid={issue ? true : undefined}>
          <FieldContent>
            <FieldLabel htmlFor={`${id}-source`}>{t("firstDraft.dialog.source")}</FieldLabel>
            <FieldDescription>{t("firstDraft.dialog.sourceHint")}</FieldDescription>
          </FieldContent>
          <Textarea
            aria-describedby={issue ? `${id}-issue` : undefined}
            aria-invalid={issue ? true : undefined}
            className="max-h-72 min-h-40 overflow-y-auto"
            id={`${id}-source`}
            onChange={(event) => { onSource(event.target.value); setFailure(null); }}
            placeholder={t("firstDraft.dialog.sourcePlaceholder")}
            readOnly={write.isPending}
            value={source}
          />
          {issue ? <FieldError id={`${id}-issue`}>{issue}</FieldError> : null}
        </Field>
        {failure && !issue ? <Alert variant="destructive"><AlertDescription>{failure}</AlertDescription></Alert> : null}
        {replaces ? <Alert role="note"><AlertDescription>{t("firstDraft.dialog.replaces")}</AlertDescription></Alert> : null}
        {/* Always there, so a screen reader hears the line when it appears. Empty, it takes no room. */}
        <p aria-live="polite" className={cn("text-sm text-muted-foreground", !write.isPending && "sr-only")}>{write.isPending ? t("firstDraft.dialog.wait") : null}</p>
        <DialogFooter>
          <Button onClick={cancel} type="button" variant="outline">{t("actions.cancel")}</Button>
          <Button loading={write.isPending} loadingLabel={t("firstDraft.dialog.writing")} onClick={ask} type="button">{t("firstDraft.dialog.write")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
