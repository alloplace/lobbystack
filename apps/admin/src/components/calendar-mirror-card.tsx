"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, RefreshCcw, Trash2 } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import type { CalendarConnectionViewModel, CalendarOptionViewModel, IntegrationsViewModel } from "@/lib/page-view-models";
import { requestJson } from "@/lib/request-json";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { surfaceClassName } from "@/components/ui/surface";
import { useTelemetry } from "@/components/product-analytics";

/** The Integrations page's calendar cards: Google Calendar and Outlook mirror a calendar; Cal.com and Calendly take bookings. */
export type CalendarIntegrationName = "google" | "microsoft" | "calcom" | "calendly";
export type MirrorCalendarName = "google" | "microsoft";
export const CALENDAR_INTEGRATION_NAMES: readonly CalendarIntegrationName[] = ["google", "microsoft", "calcom", "calendly"];

/** Where each card's words are: integrations.google.*, integrations.outlook.*, integrations.calcom.*, integrations.calendly.* */
export const CALENDAR_INTEGRATION_KEYS: Record<CalendarIntegrationName, string> = { google: "google", microsoft: "outlook", calcom: "calcom", calendly: "calendly" };

export function isCalendarIntegrationName(value: string | null): value is CalendarIntegrationName {
  return value !== null && (CALENDAR_INTEGRATION_NAMES as readonly string[]).includes(value);
}

export function GoogleCalendarLogo() {
  return <svg aria-hidden="true" className="size-7" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M18.316 5.684H24v12.632h-5.684V5.684zM5.684 24h12.632v-5.684H5.684V24zM18.316 5.684V0H1.895A1.894 1.894 0 0 0 0 1.895v16.421h5.684V5.684h12.632zm-7.207 6.25v-.065c.272-.144.5-.349.687-.617s.279-.595.279-.982c0-.379-.099-.72-.3-1.025a2.05 2.05 0 0 0-.832-.714 2.703 2.703 0 0 0-1.197-.257c-.6 0-1.094.156-1.481.467-.386.311-.65.671-.793 1.078l1.085.452c.086-.249.224-.461.413-.633.189-.172.445-.257.767-.257.33 0 .602.088.816.264a.86.86 0 0 1 .322.703c0 .33-.12.589-.36.778-.24.19-.535.284-.886.284h-.567v1.085h.633c.407 0 .748.109 1.02.327.272.218.407.499.407.843 0 .336-.129.614-.387.832s-.565.327-.924.327c-.351 0-.651-.103-.897-.311-.248-.208-.422-.502-.521-.881l-1.096.452c.178.616.505 1.082.977 1.401.472.319.984.478 1.538.477a2.84 2.84 0 0 0 1.293-.291c.382-.193.684-.458.902-.794.218-.336.327-.72.327-1.149 0-.429-.115-.797-.344-1.105a2.067 2.067 0 0 0-.881-.689zm2.093-1.931.602.913L15 10.045v5.744h1.187V8.446h-.827l-2.158 1.557zM22.105 0h-3.289v5.184H24V1.895A1.894 1.894 0 0 0 22.105 0zm-3.289 23.5 4.684-4.684h-4.684V23.5zM0 22.105C0 23.152.848 24 1.895 24h3.289v-5.184H0v3.289z" fill="currentColor" /></svg>;
}

function MirrorLogo({ provider }: { provider: MirrorCalendarName }) {
  return provider === "google" ? <GoogleCalendarLogo /> : <CalendarDays aria-hidden="true" className="size-7" />;
}

export type MirrorCalendarState = {
  connection: CalendarConnectionViewModel | null;
  /** Shown at all: the deployment offers it, or the business connected it before. */
  shown: boolean;
  /** Connected before the variables went away: calm words and Disconnect, never a red warning or Reconnect. */
  unavailable: boolean;
  connected: boolean;
  syncing: boolean;
  calendarOptions: CalendarOptionViewModel[];
  discoveryFailed: boolean;
  needsAttention: boolean;
  /** The page's red banner: the calendars couldn't be listed, or the last sync failed. */
  warn: boolean;
};

/**
 * One mirrored calendar's state on the page. `failed` is whether the page
 * couldn't load at all, which only the first card reports, so the banner
 * shows once. Before Outlook came, the calendars were listed once, for
 * Google, at the top of the answer; a connection now carries its own.
 */
export function mirrorCalendarState(provider: MirrorCalendarName, configured: boolean, data: IntegrationsViewModel | undefined, failed: boolean): MirrorCalendarState {
  const connection = data?.calendarConnections.find((row) => row.provider === provider) ?? null;
  const connected = connection?.status === "connected";
  const syncing = connection?.status === "syncing";
  const ownError = connection && connection.discoveryError !== undefined ? connection.discoveryError : provider === "google" ? data?.discoveryError ?? null : null;
  const calendarOptions = connection?.calendarOptions ?? (provider === "google" ? data?.calendarOptions ?? [] : []);
  const discoveryFailed = configured && Boolean(failed || ownError);
  return {
    connection,
    shown: configured || connection !== null,
    unavailable: !configured && connection !== null,
    connected,
    syncing,
    calendarOptions,
    discoveryFailed,
    needsAttention: Boolean(configured && connection && (!(connected || syncing) || connection.lastSyncError || discoveryFailed)),
    warn: discoveryFailed || Boolean(configured && connection?.lastSyncError),
  };
}

/**
 * Starts a connection: the start route answers with the provider's sign-in
 * page, which sends the owner back to /integrations?calendar=...&status=...
 */
export function useCalendarConnect(businessId: string | undefined) {
  const { t } = useTranslation("settings");
  const telemetry = useTelemetry();
  return useCallback(async (provider: CalendarIntegrationName) => {
    if (!businessId) return;
    telemetry.track("web.integration.calendar_connect_started", { businessId, provider });
    try {
      const result = await requestJson<{ url: string }>(`/api/calendar/${provider}/start?businessId=${encodeURIComponent(businessId)}`);
      window.location.assign(result.url);
    } catch (error) {
      telemetry.track("web.integration.calendar_connect_failed", { businessId, provider });
      toast.error(error instanceof Error ? error.message : t(`integrations.${CALENDAR_INTEGRATION_KEYS[provider]}.connectFailed`));
    }
  }, [businessId, t, telemetry]);
}

export function MirrorCalendarAlert({ provider }: { provider: MirrorCalendarName }) {
  const { t } = useTranslation("settings");
  const key = CALENDAR_INTEGRATION_KEYS[provider];
  return <Alert variant="destructive"><AlertTitle>{t(`integrations.${key}.syncNeedsAttention`)}</AlertTitle><AlertDescription>{t(`integrations.${key}.discoveryFailed`)}</AlertDescription></Alert>;
}

export function MirrorCalendarCard({ provider, state, loading, canManage, onOpen, onConnect }: { provider: MirrorCalendarName; state: MirrorCalendarState; loading: boolean; canManage: boolean; onOpen(): void; onConnect(): void }) {
  const { t } = useTranslation("settings");
  const key = CALENDAR_INTEGRATION_KEYS[provider];
  const { connection, unavailable, connected, syncing } = state;
  return <li className={`${surfaceClassName} p-4`}>
    <div className="mb-8 flex items-center justify-between gap-3"><div className="flex size-10 shrink-0 items-center justify-center"><MirrorLogo provider={provider} /></div><div className="flex items-center gap-2">
      {loading ? <Skeleton className="h-9 w-24 rounded-md" /> : unavailable ? <Button disabled={!canManage} onClick={onOpen} size="sm" type="button" variant="outline" className="text-muted-foreground">{t(`integrations.${key}.unavailable`)}</Button> : <Button disabled={!canManage} onClick={() => connection ? onOpen() : onConnect()} size="sm" type="button" variant="outline" className={connected ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300" : undefined}>{connected ? t("integrations.actions.connected") : syncing ? t("integrations.status.syncing") : connection ? t(`integrations.${key}.reconnect`) : t("integrations.actions.connect")}</Button>}
    </div></div>
    <div className="flex flex-col gap-1"><h2 className="type-section-title text-lg">{t(`integrations.cards.${key}.title`)}</h2><p className="type-body-muted line-clamp-2">{unavailable ? t(`integrations.${key}.unavailableDescription`) : t(`integrations.cards.${key}.description`)}</p></div>
  </li>;
}

export function MirrorCalendarDialog({ provider, configured, state, open, onOpenChange, canManage, businessId, onConnect }: { provider: MirrorCalendarName; configured: boolean; state: MirrorCalendarState; open: boolean; onOpenChange(open: boolean): void; canManage: boolean; businessId: string | undefined; onConnect(): void }) {
  const { t } = useTranslation("settings");
  const telemetry = useTelemetry();
  const queryClient = useQueryClient();
  const key = CALENDAR_INTEGRATION_KEYS[provider];
  const { connection, unavailable, connected, syncing, calendarOptions, discoveryFailed, needsAttention } = state;
  const [selectedCalendarId, setSelectedCalendarId] = useState("");
  useEffect(() => { setSelectedCalendarId(connection?.selectedCalendarId ?? ""); }, [connection?.id, connection?.selectedCalendarId]);

  const update = useMutation({
    mutationFn: (input: { method: "PATCH" | "POST" | "DELETE"; calendarId?: string }) => requestJson(`/api/integrations?businessId=${encodeURIComponent(businessId!)}${input.method === "DELETE" ? `&connectionId=${encodeURIComponent(connection!.id)}` : ""}`, { method: input.method, ...(input.method !== "DELETE" ? { body: JSON.stringify({ connectionId: connection!.id, ...(input.calendarId ? { calendarId: input.calendarId } : {}) }) } : {}) }),
    onSuccess: async (_, input) => {
      await queryClient.invalidateQueries({ queryKey: ["integrations", businessId] });
      if (input.method === "DELETE") {
        if (businessId) telemetry.track("web.integration.calendar_disconnect_completed", { businessId, provider, scope: connection?.staffId ? "staff" : "business" });
        onOpenChange(false);
        toast.success(t(`integrations.${key}.disconnectedSuccess`));
      } else if (input.method === "PATCH") toast.success(t(`integrations.${key}.calendarSaved`));
    },
    onError: (error) => toast.error(error.message),
  });

  // Picking a calendar saves it; there's no separate save step.
  function selectCalendar(calendarId: string) {
    setSelectedCalendarId(calendarId);
    if (calendarId && calendarId !== connection?.selectedCalendarId) update.mutate({ method: "PATCH", calendarId });
  }

  const label = (calendar: CalendarOptionViewModel) => calendar.primary ? t(`integrations.${key}.primaryCalendarLabel`, { summary: calendar.summary }) : calendar.summary;
  return <Dialog onOpenChange={onOpenChange} open={open}><DialogContent className="w-full gap-0 p-0 sm:max-w-md">
    <DialogHeader className="flex-row items-center gap-3 p-6 pb-4"><MirrorLogo provider={provider} /><div className="flex flex-col gap-1"><DialogTitle>{t(`integrations.${key}.sheetTitle`)}</DialogTitle><DialogDescription>{unavailable ? t(`integrations.${key}.unavailableDescription`) : t(`integrations.${key}.sheetDescription`)}</DialogDescription></div></DialogHeader>
    {unavailable ? (connection?.selectedCalendarId ? <p className="type-body-muted px-6 pb-6">{t(`integrations.${key}.unavailableBookings`)}</p> : null) : <div className="flex flex-col gap-4 px-6 pb-6">
      {connection && needsAttention ? <Alert variant="destructive"><AlertTitle>{connected || syncing ? t(`integrations.${key}.syncNeedsAttention`) : t("integrations.status.reconnectRequired")}</AlertTitle><AlertDescription className="flex flex-col gap-3"><span>{t(`integrations.${key}.discoveryFailed`)}</span>{connected ? <Button className="w-fit" disabled={!canManage || update.isPending || syncing} onClick={() => update.mutate({ method: "POST" })} size="sm" variant="outline"><RefreshCcw data-icon="inline-start" />{t(`integrations.${key}.refreshCalendars`)}</Button> : null}</AlertDescription></Alert> : null}
      {connection ? <Field><FieldLabel htmlFor={`calendar-selection-${provider}`}>{t(`integrations.${key}.calendarLabel`)}</FieldLabel>
        <Select disabled={!canManage || discoveryFailed || !calendarOptions.length || update.isPending} items={calendarOptions.map((calendar) => ({ value: calendar.id, label: label(calendar) }))} onValueChange={(value) => selectCalendar(value ?? "")} value={selectedCalendarId}>
          <SelectTrigger id={`calendar-selection-${provider}`} className="w-full"><SelectValue placeholder={t(`integrations.${key}.selectCalendar`)} /></SelectTrigger>
          <SelectContent><SelectGroup>{calendarOptions.map((calendar) => <SelectItem key={calendar.id} value={calendar.id} disabled={!["owner", "writer"].includes(calendar.accessRole ?? "")}>{label(calendar)}</SelectItem>)}</SelectGroup></SelectContent>
        </Select>
      </Field> : configured ? <Button disabled={!canManage} onClick={onConnect}>{t(`integrations.${key}.connect`)}</Button> : null}
    </div>}
    {connection ? <DialogFooter className="m-0 flex-row justify-between rounded-b-xl border-t px-6 py-4 sm:justify-between">
      <Button disabled={!canManage || update.isPending} onClick={() => update.mutate({ method: "DELETE" })} size="sm" variant="ghost"><Trash2 data-icon="inline-start" />{t(`integrations.${key}.disconnect`)}</Button>
      {unavailable ? null : <Button disabled={!canManage} onClick={onConnect} size="sm" variant={needsAttention && !connected && !syncing ? "default" : "outline"}>{t(`integrations.${key}.reconnect`)}</Button>}
    </DialogFooter> : null}
  </DialogContent></Dialog>;
}
