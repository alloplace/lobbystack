"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { BookingMode, HoursWindow } from "@lobbystack/shared";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Item, ItemActions, ItemContent, ItemDescription } from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";
import { useTelemetry } from "@/components/product-analytics";
import { requestJson } from "@/lib/request-json";
import { summarizeHours, toDays, useDayNames, WeeklyHoursEditor, windowsForSave, type HoursEditorWeek, type HoursEditorWindow } from "./weekly-hours-editor";

// The week's helpers live with the editor; AI settings' tests and pages import them from here too.
export { summarizeHours, windowsForSave } from "./weekly-hours-editor";

export type HoursSource = "none" | "generated" | "operator";
export type BusinessHoursState = { timezone: string; hoursSource: HoursSource; bookingMode: BookingMode; hours: HoursWindow[] };

/** The id of the opening hours section, which a link opens the editor with. */
export const HOURS_EDITOR_ANCHOR = "opening-hours";
/** Where the dashboard edits opening hours. */
export const HOURS_EDITOR_HREF = `/agent/basic-settings#${HOURS_EDITOR_ANCHOR}`;
// Opens the editor when the link is followed on the page that already shows it, where nothing remounts.
const OPEN_HOURS_EDITOR_EVENT = "lobbystack:open-hours-editor";

export function businessHoursQueryKey(businessId: string) {
  return ["business-hours", businessId] as const;
}

export function useBusinessHours(businessId: string) {
  const query = useQuery({
    queryKey: businessHoursQueryKey(businessId),
    queryFn: () => requestJson<BusinessHoursState>(`/api/hours?businessId=${encodeURIComponent(businessId)}`),
    enabled: Boolean(businessId),
  });
  // Ignore anything that isn't an hours response, so a failed or odd reply never shows a false warning.
  const data = query.data && Array.isArray(query.data.hours) ? query.data : undefined;
  return { ...query, data };
}

/** True when instant booking is on but nothing is bookable, because the business has no opening hours. */
export function needsHoursForBooking(state: BusinessHoursState | undefined): boolean {
  return Boolean(state && state.bookingMode === "instant" && state.hours.length === 0);
}

/**
 * The warning that instant booking has no opening hours to book in. Its
 * button opens the hours editor at href, AI settings by default; AI settings
 * itself passes its own address, so what it shows stays as it is.
 */
export function BookingWithoutHoursAlert({ className, href = HOURS_EDITOR_HREF }: { className?: string; href?: string }) {
  const { t } = useTranslation("agent");
  return (
    <Alert className={className}>
      <AlertTitle className="flex items-center gap-2"><CalendarClock aria-hidden="true" className="size-4" />{t("hours.noHoursAlert.title")}</AlertTitle>
      <AlertDescription>{t("hours.noHoursAlert.description")}</AlertDescription>
      <div className="pt-2">
        <Button nativeButton={false} render={<Link href={href} onClick={() => window.dispatchEvent(new Event(OPEN_HOURS_EDITOR_EVENT))} />} size="sm" variant="outline">{t("hours.noHoursAlert.action")}</Button>
      </div>
    </Alert>
  );
}

/**
 * The business's weekly hours, as one line with Edit. headingLevel 3 sits it
 * inside a part of the page; shared says every receptionist answers by them
 * unless it has hours of its own, as AI settings does with several.
 */
export function BusinessHoursSection({ businessId, canManage, headingLevel = 2, shared = false }: { businessId: string; canManage: boolean; headingLevel?: 2 | 3; shared?: boolean }) {
  const { t } = useTranslation("agent");
  const telemetry = useTelemetry();
  const queryClient = useQueryClient();
  const query = useBusinessHours(businessId);
  const state = query.data;
  const [days, setDays] = useState<HoursEditorWeek>(() => toDays([]));
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Collapsed to a one-line summary unless a link points here, such as the no-hours warning.
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!canManage) return;
    const open = () => setEditing(true);
    if (window.location.hash === `#${HOURS_EDITOR_ANCHOR}`) open();
    window.addEventListener(OPEN_HOURS_EDITOR_EVENT, open);
    return () => window.removeEventListener(OPEN_HOURS_EDITOR_EVENT, open);
  }, [canManage]);
  useEffect(() => { if (state) setDays(toDays(state.hours)); }, [state]);
  const [dayNames, shortDayNames] = useDayNames();
  const loading = !businessId || query.isLoading;
  const disabled = !canManage || saving || !state;
  const Heading = headingLevel === 3 ? "h3" : "h2";

  function update(dayOfWeek: number, windows: HoursEditorWindow[]) {
    setDays((current) => current.map((day, index) => (index === dayOfWeek ? windows : day)));
    setStatus(null);
    setError(null);
  }

  async function save() {
    const result = windowsForSave(days);
    if (!result.ok) {
      setError(t("hours.invalid", { day: dayNames[result.dayOfWeek] }));
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const saved = await requestJson<BusinessHoursState>(`/api/hours?businessId=${encodeURIComponent(businessId)}`, { method: "PUT", body: JSON.stringify({ hours: result.hours }) });
      queryClient.setQueryData(businessHoursQueryKey(businessId), saved);
      telemetry.track("web.agent.settings_saved", { businessId, setting: "hours" });
      setStatus(t("actions.saved"));
      setEditing(false);
    } catch {
      toast.error(t("actions.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const note = state?.hoursSource === "generated" ? t("hours.generated") : state && !state.hours.length ? t("hours.empty") : null;
  const savedDays = useMemo(() => toDays(state?.hours ?? []), [state]);
  function close() {
    setEditing(false);
    setError(null);
    if (state) setDays(toDays(state.hours));
  }
  return (
    <section className="flex scroll-mt-6 flex-col gap-3" id={HOURS_EDITOR_ANCHOR}>
      <div className="flex flex-col gap-1">
        <Heading className="font-heading text-sm leading-snug font-medium">{t("hours.title")}</Heading>
        <p className="text-sm text-muted-foreground">{shared ? t("hours.sharedDescription") : t("hours.description")}</p>
      </div>
      {note ? <p className="text-sm text-muted-foreground" data-testid="hours-note">{note}</p> : null}
      <Surface className="flex flex-col">
        <Item variant="default">
          <ItemContent>
            {loading ? <Skeleton className="h-5 w-64 rounded-md" /> : <ItemDescription data-testid="hours-summary">{summarizeHours(savedDays, shortDayNames) || t("hours.notSet")}</ItemDescription>}
          </ItemContent>
          <ItemActions>
            {status ? <span className="text-sm text-muted-foreground">{status}</span> : null}
            <Button disabled={!canManage || loading} onClick={() => { setEditing(true); setStatus(null); }} size="sm" type="button" variant="outline">{t("hours.edit")}</Button>
          </ItemActions>
        </Item>
      </Surface>
      <Dialog onOpenChange={(open) => { if (!open && !saving) close(); }} open={editing}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-lg">
          <DialogHeader><DialogTitle>{t("hours.title")}</DialogTitle></DialogHeader>
          <WeeklyHoursEditor className="-mx-1 overflow-y-auto px-1" days={days} disabled={disabled} onChange={update} />
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <DialogFooter>
            <Button disabled={saving} onClick={close} type="button" variant="outline">{t("hours.cancel")}</Button>
            <Button disabled={disabled || loading} onClick={() => void save()} type="button">{saving ? t("actions.saving") : t("hours.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
