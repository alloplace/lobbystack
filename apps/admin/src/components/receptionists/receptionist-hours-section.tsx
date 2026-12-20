"use client";

import { useId } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import type { HoursWindow } from "@lobbystack/shared";

import { HOURS_EDITOR_HREF } from "@/components/business-hours-section";
import { FieldDescription, FieldError, FieldLegend, FieldSet } from "@/components/ui/field";
import { summarizeHours, toDays, useDayNames, WeeklyHoursEditor, windowsForSave, type HoursEditorWeek } from "@/components/weekly-hours-editor";
import { resolveLocale } from "@/lib/locale";
import { timeZoneLabel } from "@/lib/public-profile-page";

// The Opening hours section of a receptionist's dialog: the business's hours,
// or a week of its own, such as a store open on Saturdays that the office
// isn't. Its chats and calls say it's open by them, and its callers book
// inside them. The default receptionist answers for the business, so it
// keeps the business's hours, which AI settings changes.

/** The section's choice: the business's hours, or its own week as the editor holds it. */
export type HoursFormValues = { own: boolean; days: HoursEditorWeek };

/** What keeps its own week from being saved: a day whose times don't work, or no day open at all. */
export type HoursFormIssue = { kind: "invalid"; dayOfWeek: number } | { kind: "closed" };

/** The section's starting choice: its own hours when it has them, else the business's, from whose week its own would start. */
export function hoursFormFrom(own: readonly HoursWindow[] | null | undefined, business: readonly HoursWindow[] | undefined): HoursFormValues {
  return own?.length ? { own: true, days: toDays(own) } : { own: false, days: toDays(business ?? []) };
}

export function hoursFormIssue(value: HoursFormValues): HoursFormIssue | null {
  if (!value.own) return null;
  const result = windowsForSave(value.days);
  if (!result.ok) return { kind: "invalid", dayOfWeek: result.dayOfWeek };
  return result.hours.length ? null : { kind: "closed" };
}

/** What the dialog sends: its own week, or null for the business's. Check hoursFormIssue first. */
export function hoursPayload(value: HoursFormValues): HoursWindow[] | null {
  if (!value.own) return null;
  const result = windowsForSave(value.days);
  return result.ok && result.hours.length ? result.hours : null;
}

/** True when both are the same week, or both the business's. */
export function sameHours(left: readonly HoursWindow[] | null | undefined, right: readonly HoursWindow[] | null | undefined): boolean {
  const key = (hours: readonly HoursWindow[] | null | undefined) => (hours ?? [])
    .map((window) => `${window.dayOfWeek}:${window.openMinutes}-${window.closeMinutes}`)
    .sort()
    .join(",");
  return key(left) === key(right);
}

type Props = {
  value: HoursFormValues;
  onChange: (value: HoursFormValues) => void;
  /** The business's week; undefined while it loads. */
  businessHours: readonly HoursWindow[] | undefined;
  /** The business's time zone, which every receptionist's hours are in; undefined while it loads. */
  timezone?: string | undefined;
  /** The default receptionist gets a note and a link instead of a choice. */
  isDefault: boolean;
  /** Marks what keeps the week from being saved, once Save was clicked. */
  showIssues: boolean;
};

export function ReceptionistHoursSection({ value, onChange, businessHours, timezone, isDefault, showIssues }: Props) {
  const { i18n, t } = useTranslation("receptionists");
  const name = useId();
  const [dayNames, shortDayNames] = useDayNames();
  const business = businessHours === undefined ? null : summarizeHours(toDays(businessHours), shortDayNames) || t("editor.hours.businessNotSet");
  const issue = showIssues ? hoursFormIssue(value) : null;
  // By its name in the dashboard's language, such as Pacific Time, else as stored.
  const zone = timezone ? timeZoneLabel(timezone, resolveLocale(i18n.resolvedLanguage, i18n.language), new Date()) ?? timezone : null;
  const zoneLine = zone ? <FieldDescription>{t("editor.hours.timeZone", { zone })}</FieldDescription> : null;

  if (isDefault) {
    return (
      <FieldSet>
        <FieldLegend variant="label">{t("editor.hours.title")}</FieldLegend>
        <FieldDescription>{t("editor.hours.default")}</FieldDescription>
        {zoneLine}
        {business ? <p className="text-sm">{business}</p> : null}
        <Link className="w-fit text-sm font-medium underline underline-offset-4" href={HOURS_EDITOR_HREF}>{t("editor.hours.defaultLink")}</Link>
      </FieldSet>
    );
  }

  return (
    <FieldSet>
      <FieldLegend variant="label">{t("editor.hours.title")}</FieldLegend>
      <FieldDescription>{t("editor.hours.hint")}</FieldDescription>
      {zoneLine}
      <div className="flex flex-col gap-2 text-sm">
        <label className="flex items-start gap-2">
          <input type="radio" name={name} className="mt-0.5 size-4" checked={!value.own} onChange={() => onChange({ ...value, own: false })} />
          <span className="flex flex-col">
            <span>{t("editor.hours.business")}</span>
            {business ? <span className="text-muted-foreground">{business}</span> : null}
          </span>
        </label>
        <label className="flex items-start gap-2">
          {/* Its own week starts from the business's, which may have arrived after the dialog opened. */}
          <input type="radio" name={name} className="mt-0.5 size-4" checked={value.own} onChange={() => onChange({ own: true, days: value.days.some((day) => day.length) ? value.days : toDays(businessHours ?? []) })} />
          <span>{t("editor.hours.own")}</span>
        </label>
      </div>
      {value.own ? (
        <WeeklyHoursEditor
          className="rounded-xl border border-border px-3"
          days={value.days}
          disabled={false}
          onChange={(dayOfWeek, windows) => onChange({ ...value, days: value.days.map((day, index) => (index === dayOfWeek ? windows : day)) })}
        />
      ) : null}
      {issue ? (
        <FieldError>
          {issue.kind === "invalid" ? t("editor.hours.invalid", { day: dayNames[issue.dayOfWeek] ?? "" }) : t("editor.hours.closed")}
        </FieldError>
      ) : null}
    </FieldSet>
  );
}
