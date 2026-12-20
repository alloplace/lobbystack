"use client";

import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { HoursWindow } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { intlLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";

// A week of opening hours as the dashboard edits them: a row a day, Monday
// first, each with up to four windows and a switch that opens or closes it.
// AI settings edits the business's week with it, and a receptionist's
// dialog its own week. Its words are in the agent namespace.

/** A window as its time inputs hold it: HH:MM, with midnight as a closing time meaning the end of the day. */
export type HoursEditorWindow = { open: string; close: string };
/** A week for the editor, indexed by dayOfWeek: 0 is Sunday. */
export type HoursEditorWeek = HoursEditorWindow[][];

const MAX_WINDOWS_PER_DAY = 4;
/** Monday first; dayOfWeek counts from Sunday. */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
// A Sunday, so 2024-01-07 plus dayOfWeek days falls on that weekday.
const SUNDAY = Date.UTC(2024, 0, 7, 12);

const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

function minutesOf(value: string, closing: boolean): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return undefined;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  // A time input can't show 24:00, so midnight as a closing time means the end of the day.
  return closing && minutes === 0 ? 1440 : minutes;
}

/** The editor's week from saved windows. */
export function toDays(hours: readonly HoursWindow[]): HoursEditorWeek {
  const days: HoursEditorWeek = Array.from({ length: 7 }, () => []);
  for (const window of hours) days[window.dayOfWeek]?.push({ open: clock(window.openMinutes), close: clock(window.closeMinutes) });
  return days;
}

/** The windows to save, or the first day whose windows don't close after they open or overlap. */
export function windowsForSave(days: HoursEditorWeek): { ok: true; hours: HoursWindow[] } | { ok: false; dayOfWeek: number } {
  const hours: HoursWindow[] = [];
  for (const dayOfWeek of DAY_ORDER) {
    const windows = (days[dayOfWeek] ?? []).map((window) => ({ dayOfWeek, openMinutes: minutesOf(window.open, false), closeMinutes: minutesOf(window.close, true) }));
    const sorted = windows.slice().sort((left, right) => (left.openMinutes ?? 0) - (right.openMinutes ?? 0));
    const valid = sorted.every((window, index) => window.openMinutes !== undefined && window.closeMinutes !== undefined && window.closeMinutes > window.openMinutes && (index === 0 || window.openMinutes >= (sorted[index - 1]!.closeMinutes ?? 0)));
    if (!valid) return { ok: false, dayOfWeek };
    hours.push(...sorted as HoursWindow[]);
  }
  return { ok: true, hours };
}

/** "Mon–Thu 09:00–17:00, Fri 09:00–16:00": open days, consecutive days with the same hours grouped. */
export function summarizeHours(days: HoursEditorWeek, shortDayNames: string[]): string {
  const key = (dayOfWeek: number) => (days[dayOfWeek] ?? []).map((window) => `${window.open}–${window.close}`).join(", ");
  const groups: Array<{ first: number; last: number; hours: string }> = [];
  for (const dayOfWeek of DAY_ORDER) {
    const hours = key(dayOfWeek);
    const previous = groups.at(-1);
    if (previous && previous.hours === hours && DAY_ORDER.indexOf(previous.last) === DAY_ORDER.indexOf(dayOfWeek) - 1) previous.last = dayOfWeek;
    else groups.push({ first: dayOfWeek, last: dayOfWeek, hours });
  }
  return groups.filter((group) => group.hours).map((group) => `${shortDayNames[group.first]}${group.first === group.last ? "" : `–${shortDayNames[group.last]}`} ${group.hours}`).join(", ");
}

/** The weekdays' long and short names in the dashboard's language, by dayOfWeek. */
export function useDayNames(): [string[], string[]] {
  const { i18n } = useTranslation();
  return useMemo(() => (["long", "short"] as const).map((weekday) => {
    const format = new Intl.DateTimeFormat(intlLocale(i18n.language), { weekday, timeZone: "UTC" });
    return Array.from({ length: 7 }, (_, day) => format.format(new Date(SUNDAY + day * 86_400_000)));
  }), [i18n.language]) as [string[], string[]];
}

/** The day rows; onChange gets the day changed and its new windows. */
export function WeeklyHoursEditor({ days, onChange, disabled, className }: { days: HoursEditorWeek; onChange: (dayOfWeek: number, windows: HoursEditorWindow[]) => void; disabled: boolean; className?: string }) {
  const { t } = useTranslation("agent");
  const [dayNames] = useDayNames();
  return (
    <div className={cn("flex flex-col", className)}>
      {DAY_ORDER.map((dayOfWeek) => {
        const windows = days[dayOfWeek] ?? [];
        const day = dayNames[dayOfWeek] ?? "";
        return (
          <div className="flex items-start justify-between gap-4 border-b border-border py-3 last:border-b-0" key={dayOfWeek}>
            <div className="flex min-w-0 flex-col gap-2">
              <span className="text-sm font-medium">{day}</span>
              {windows.length ? (
                <div className="flex flex-col gap-2">
                  {windows.map((window, index) => (
                    <div className="flex items-center gap-2" key={index}>
                      <Input aria-label={t("hours.opensAt", { day })} className="w-32" disabled={disabled} onChange={(event) => onChange(dayOfWeek, windows.map((item, position) => (position === index ? { ...item, open: event.target.value } : item)))} type="time" value={window.open} />
                      <span aria-hidden="true" className="text-muted-foreground">–</span>
                      <Input aria-label={t("hours.closesAt", { day })} className="w-32" disabled={disabled} onChange={(event) => onChange(dayOfWeek, windows.map((item, position) => (position === index ? { ...item, close: event.target.value } : item)))} type="time" value={window.close} />
                      {windows.length > 1 ? <Button aria-label={t("hours.removeWindow")} disabled={disabled} onClick={() => onChange(dayOfWeek, windows.filter((_, position) => position !== index))} size="icon-sm" type="button" variant="ghost"><X /></Button> : null}
                    </div>
                  ))}
                  {windows.length < MAX_WINDOWS_PER_DAY ? (
                    <Button className="w-fit" disabled={disabled} onClick={() => onChange(dayOfWeek, [...windows, { open: windows.at(-1)?.close ?? "13:00", close: "17:00" }])} size="sm" type="button" variant="ghost"><Plus />{t("hours.addWindow")}</Button>
                  ) : null}
                </div>
              ) : <span className="text-sm text-muted-foreground">{t("hours.closed")}</span>}
            </div>
            <Switch aria-label={t("hours.openOn", { day })} checked={windows.length > 0} disabled={disabled} onCheckedChange={(checked) => onChange(dayOfWeek, checked ? [{ open: "09:00", close: "17:00" }] : [])} />
          </div>
        );
      })}
    </div>
  );
}
