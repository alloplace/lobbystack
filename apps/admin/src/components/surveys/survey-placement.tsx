"use client";

import Link from "next/link";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { intlLocale, SURVEY_REPEAT_DAYS_MAX } from "@lobbystack/shared";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import { ReceptionistMultiSelect } from "../receptionists/receptionist-multi-select";
import { readRepeatDays } from "./survey-draft";
import { useSurveyEditorContext } from "./survey-editor-context";
import type { SurveyLeaveGuard } from "./survey-leave-guard";
import type { SurveyRow } from "./survey-queries";

// Who runs a survey: the receptionists whose every call and chat is the
// survey, and how long the same phone or browser counts as one respondent.
// The default receptionist answers the business's own calls, so it is never
// offered; a receptionist runs one survey at a time, so one that runs another
// survey is named, not offered.

/** Where a receptionist is added: the Receptionists page, with its form open. */
const ADD_RECEPTIONIST_PATH = "/agent/receptionists?add=1";

type Props = {
  /** Asks before the link that adds a receptionist leaves unsaved changes behind. */
  guard: SurveyLeaveGuard["guard"];
  /** Whether the receptionists and the other surveys have been read: nothing is offered, or said to be missing, before then. */
  state: "loading" | "unavailable" | "ready";
  /** The business's receptionists that aren't archived. */
  receptionists: ReceptionistOption[];
  /** The business's other surveys in use, which may hold a receptionist already. */
  others: SurveyRow[];
  receptionistIds: string[];
  onReceptionists: (receptionistIds: string[]) => void;
  /** The repeat window as typed. */
  repeatDays: string;
  onRepeatDays: (repeatDays: string) => void;
};

export function SurveyPlacementCard({ guard, state, receptionists, others, receptionistIds, onReceptionists, repeatDays, onRepeatDays }: Props) {
  const { i18n, t } = useTranslation(["surveys", "receptionists"]);
  const { readOnly } = useSurveyEditorContext();
  const id = useId();
  const takenBy = new Map<string, string>();
  for (const survey of others) for (const receptionistId of survey.receptionistIds) takenBy.set(receptionistId, survey.name);
  const own = receptionists.filter((receptionist) => !receptionist.isDefault);
  const free = own.filter((receptionist) => !takenBy.has(receptionist.id));
  const taken = own.filter((receptionist) => takenBy.has(receptionist.id));
  const list = new Intl.ListFormat(intlLocale(i18n.resolvedLanguage ?? i18n.language), { style: "long", type: "conjunction" });
  const repeatInvalid = readRepeatDays(repeatDays) === null;
  const onLeave = guard(ADD_RECEPTIONIST_PATH);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("placement.title")}</CardTitle>
        <CardDescription>{t("placement.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <div className="flex flex-col gap-3">
            {state === "ready" && free.length ? (
              <ReceptionistMultiSelect alwaysShow disabled={readOnly} label={t("placement.receptionists")} onChange={onReceptionists} receptionists={free} value={receptionistIds} />
            ) : (
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t("placement.receptionists")}</span>
                {state === "loading" ? <Skeleton className="h-10 w-full" /> : null}
                {state === "unavailable" ? <p className="text-sm text-destructive">{t("receptionists:page.unavailable")}</p> : null}
                {state === "ready" ? <p className="text-sm text-muted-foreground">{t(taken.length ? "placement.allTaken" : "placement.none")}</p> : null}
              </div>
            )}
            {state === "ready" && taken.length ? (
              <p className="text-sm text-muted-foreground">
                {t("placement.taken", { list: list.format(taken.map((receptionist) => t("placement.takenBy", { receptionist: receptionist.name, survey: takenBy.get(receptionist.id) ?? "" }))) })}
              </p>
            ) : null}
            {readOnly ? null : <div><Link className={cn(buttonVariants({ size: "sm", variant: "outline" }))} href={ADD_RECEPTIONIST_PATH} {...(onLeave ? { onNavigate: onLeave } : {})}>{t("placement.addReceptionist")}</Link></div>}
          </div>
          <Field data-invalid={repeatInvalid || undefined}>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-repeat`}>{t("placement.repeatDays")}</FieldLabel>
              <FieldDescription>{t("placement.repeatDaysHint")}</FieldDescription>
            </FieldContent>
            <Input aria-describedby={repeatInvalid ? `${id}-repeat-issue` : undefined} aria-invalid={repeatInvalid || undefined} className="w-full sm:w-32" disabled={readOnly} id={`${id}-repeat`} inputMode="numeric" max={SURVEY_REPEAT_DAYS_MAX} min={0} onChange={(event) => onRepeatDays(event.target.value)} step={1} type="number" value={repeatDays} />
            {repeatInvalid ? <FieldError id={`${id}-repeat-issue`}>{t("placement.repeatDaysInvalid", { limit: SURVEY_REPEAT_DAYS_MAX })}</FieldError> : null}
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
