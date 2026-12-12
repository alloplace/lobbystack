"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, CalendarClock, RefreshCcw, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import type { SchedulerConnectionViewModel, SchedulerLinkOptionsViewModel, SchedulersViewModel } from "@/lib/page-view-models";
import { requestJson } from "@/lib/request-json";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { surfaceClassName } from "@/components/ui/surface";
import { useTelemetry } from "@/components/product-analytics";

/** The schedulers a service can book in instead of LobbyStack, in the order the page shows them. */
export type SchedulerName = "calcom" | "calendly";
export const SCHEDULERS: readonly SchedulerName[] = ["calcom", "calendly"];
const NAMES: Record<SchedulerName, string> = { calcom: "Cal.com", calendly: "Calendly" };

// The choice that books a service in LobbyStack, and the one that leaves it with the other scheduler.
const IN_APP = "__lobbystack__";
const ELSEWHERE = "__elsewhere__";

export function schedulersQueryKey(businessId: string | undefined) {
  return ["schedulers", businessId] as const;
}

/** The business's connected schedulers, for owners and admins. */
export function useSchedulers(businessId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: schedulersQueryKey(businessId), queryFn: () => requestJson<SchedulersViewModel>(`/api/schedulers?businessId=${encodeURIComponent(businessId!)}`), enabled: Boolean(businessId && enabled) });
}

export type SchedulerState = {
  connection: SchedulerConnectionViewModel | null;
  /** Shown at all: the deployment offers it, or the business connected it before. */
  shown: boolean;
  /** Connected before the variables went away: calm words and Disconnect only. */
  unavailable: boolean;
  /** The scheduler refused LobbyStack's access, so its services take requests. */
  needsAttention: boolean;
};

export function schedulerState(provider: SchedulerName, configured: boolean, data: SchedulersViewModel | undefined): SchedulerState {
  const connection = (data?.connections ?? []).find((row) => row.provider === provider) ?? null;
  return { connection, shown: configured || connection !== null, unavailable: !configured && connection !== null, needsAttention: configured && connection?.status === "error" };
}

function SchedulerLogo({ provider }: { provider: SchedulerName }) {
  return provider === "calcom" ? <CalendarCheck aria-hidden="true" className="size-7" /> : <CalendarClock aria-hidden="true" className="size-7" />;
}

export function SchedulerAlert({ provider }: { provider: SchedulerName }) {
  const { t } = useTranslation("settings");
  return <Alert variant="destructive"><AlertTitle>{t("integrations.scheduler.needsAttention", { name: NAMES[provider] })}</AlertTitle><AlertDescription>{t("integrations.scheduler.reconnectRequired", { name: NAMES[provider] })}</AlertDescription></Alert>;
}

export function SchedulerCard({ provider, state, loading, canManage, onOpen, onConnect }: { provider: SchedulerName; state: SchedulerState; loading: boolean; canManage: boolean; onOpen(): void; onConnect(): void }) {
  const { t } = useTranslation("settings");
  const { connection, unavailable, needsAttention } = state;
  const name = NAMES[provider];
  const linked = connection?.links.length ?? 0;
  const description = unavailable ? t("integrations.scheduler.unavailableDescription", { name }) : connection && !needsAttention ? (linked ? t("integrations.scheduler.linkedCount", { count: linked, name }) : t("integrations.scheduler.linkedNone")) : t(`integrations.cards.${provider}.description`);
  return <li className={`${surfaceClassName} p-4`}>
    <div className="mb-8 flex items-center justify-between gap-3"><div className="flex size-10 shrink-0 items-center justify-center"><SchedulerLogo provider={provider} /></div><div className="flex items-center gap-2">
      {loading ? <Skeleton className="h-9 w-24 rounded-md" /> : unavailable ? <Button disabled={!canManage} onClick={onOpen} size="sm" type="button" variant="outline" className="text-muted-foreground">{t("integrations.scheduler.unavailable")}</Button> : <Button disabled={!canManage} onClick={() => connection ? onOpen() : onConnect()} size="sm" type="button" variant="outline" className={connection && !needsAttention ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300" : undefined}>{!connection ? t("integrations.actions.connect") : needsAttention ? t("integrations.scheduler.reconnect", { name }) : t("integrations.actions.connected")}</Button>}
    </div></div>
    <div className="flex flex-col gap-1"><h2 className="type-section-title text-lg">{t(`integrations.cards.${provider}.title`)}</h2><p className="type-body-muted line-clamp-2">{description}</p></div>
  </li>;
}

/** The connection's dialog: what it books, its links, and Disconnect. */
export function SchedulerDialog({ provider, state, open, onOpenChange, canManage, businessId, onConnect, connections }: { provider: SchedulerName; state: SchedulerState; open: boolean; onOpenChange(open: boolean): void; canManage: boolean; businessId: string | undefined; onConnect(): void; connections: SchedulerConnectionViewModel[] }) {
  const { t } = useTranslation("settings");
  const telemetry = useTelemetry();
  const queryClient = useQueryClient();
  const { connection, unavailable, needsAttention } = state;
  const name = NAMES[provider];
  const account = connection?.accountEmail ?? connection?.accountName;
  const disconnect = useMutation({
    mutationFn: () => requestJson(`/api/schedulers/${encodeURIComponent(connection!.id)}?businessId=${encodeURIComponent(businessId!)}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: schedulersQueryKey(businessId) });
      if (businessId) telemetry.track("web.integration.calendar_disconnect_completed", { businessId, provider, scope: "business" });
      onOpenChange(false);
      toast.success(t("integrations.scheduler.disconnectedSuccess", { name }));
    },
    onError: (error) => toast.error(error.message),
  });
  return <Dialog onOpenChange={onOpenChange} open={open}><DialogContent className="w-full gap-0 p-0 sm:max-w-lg">
    <DialogHeader className="flex-row items-center gap-3 p-6 pb-4"><SchedulerLogo provider={provider} /><div className="flex flex-col gap-1"><DialogTitle>{name}</DialogTitle><DialogDescription>{unavailable ? t("integrations.scheduler.unavailableDescription", { name }) : t("integrations.scheduler.sheetDescription", { name })}</DialogDescription></div></DialogHeader>
    {unavailable ? null : <div className="flex flex-col gap-4 px-6 pb-6">
      {account ? <p className="type-body-muted">{t("integrations.scheduler.account", { account })}</p> : null}
      {needsAttention ? <SchedulerAlert provider={provider} /> : null}
      {connection && !needsAttention && !connection.webhook ? <p className="type-body-muted">{t("integrations.scheduler.noWebhook", { name })}</p> : null}
      {connection && !needsAttention && open ? <SchedulerLinks businessId={businessId} canManage={canManage} connection={connection} connections={connections} name={name} /> : null}
      {!connection ? <Button disabled={!canManage} onClick={onConnect}>{t("integrations.scheduler.connect", { name })}</Button> : null}
    </div>}
    {connection ? <DialogFooter className="m-0 flex-row justify-between rounded-b-xl border-t px-6 py-4 sm:justify-between">
      <Button disabled={!canManage || disconnect.isPending} onClick={() => disconnect.mutate()} size="sm" variant="ghost"><Trash2 data-icon="inline-start" />{t("integrations.scheduler.disconnect")}</Button>
      {unavailable ? null : <Button disabled={!canManage} onClick={onConnect} size="sm" variant={needsAttention ? "default" : "outline"}>{t("integrations.scheduler.reconnect", { name })}</Button>}
    </DialogFooter> : null}
  </DialogContent></Dialog>;
}

type LinkChoice = Record<string, string>;

/** Each service's choice as the dialog starts it: its event type here, the other scheduler, or LobbyStack. */
function initialChoices(options: SchedulerLinkOptionsViewModel, connectionId: string): LinkChoice {
  return Object.fromEntries(options.services.map((service) => [service.id, !service.link ? IN_APP : service.link.connectionId === connectionId ? service.link.eventTypeId : ELSEWHERE]));
}

function SchedulerLinks({ connection, connections, businessId, canManage, name }: { connection: SchedulerConnectionViewModel; connections: SchedulerConnectionViewModel[]; businessId: string | undefined; canManage: boolean; name: string }) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const optionsKey = ["scheduler-links", businessId, connection.id] as const;
  const options = useQuery({ queryKey: optionsKey, queryFn: () => requestJson<SchedulerLinkOptionsViewModel>(`/api/schedulers/${encodeURIComponent(connection.id)}/links?businessId=${encodeURIComponent(businessId!)}`), enabled: Boolean(businessId), retry: false });
  const initial = useMemo(() => options.data ? initialChoices(options.data, connection.id) : {}, [options.data, connection.id]);
  const [choices, setChoices] = useState<LinkChoice>({});
  useEffect(() => { setChoices(initial); }, [initial]);
  const changed = Object.entries(choices).filter(([serviceId, choice]) => choice !== initial[serviceId] && choice !== ELSEWHERE);
  const save = useMutation({
    mutationFn: () => requestJson(`/api/schedulers/${encodeURIComponent(connection.id)}/links?businessId=${encodeURIComponent(businessId!)}`, { method: "PUT", body: JSON.stringify({ links: changed.map(([serviceId, choice]) => ({ serviceId, eventTypeId: choice === IN_APP ? null : choice })) }) }),
    onSuccess: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: schedulersQueryKey(businessId) }), queryClient.invalidateQueries({ queryKey: optionsKey })]);
      toast.success(t("integrations.scheduler.saved", { name }));
    },
    onError: (error) => toast.error(error.message),
  });
  if (options.isLoading) return <div className="flex flex-col gap-2"><Skeleton className="h-9 w-full rounded-md" /><Skeleton className="h-9 w-full rounded-md" /></div>;
  if (options.isError || !options.data) return <Alert variant="destructive"><AlertTitle>{t("integrations.scheduler.loadFailed", { name })}</AlertTitle><AlertDescription className="flex flex-col gap-3"><span>{options.error?.message}</span><Button className="w-fit" onClick={() => void options.refetch()} size="sm" variant="outline"><RefreshCcw data-icon="inline-start" />{t("integrations.scheduler.retry")}</Button></AlertDescription></Alert>;
  const { eventTypes, services } = options.data;
  const otherName = (connectionId: string | undefined) => NAMES[connections.find((row) => row.id === connectionId)?.provider ?? "calcom"];
  const label = (eventType: SchedulerLinkOptionsViewModel["eventTypes"][number]) => eventType.unsupported ? t("integrations.scheduler.eventTypeUnsupported", { eventType: eventType.name, reason: t(`integrations.scheduler.unsupported.${eventType.unsupported}`) }) : t("integrations.scheduler.eventTypeOption", { eventType: eventType.name, minutes: eventType.durationMinutes });
  if (!services.length) return <p className="type-body-muted">{t("integrations.scheduler.noServices")}</p>;
  return <div className="flex flex-col gap-3">
    <div className="flex flex-col gap-1"><h3 className="text-sm font-medium">{t("integrations.scheduler.servicesTitle")}</h3><p className="type-body-muted">{eventTypes.length ? t("integrations.scheduler.servicesHint", { name }) : t("integrations.scheduler.noEventTypes", { name })}</p></div>
    <ul className="flex max-h-80 flex-col gap-3 overflow-y-auto">{services.map((service) => {
      const elsewhere = service.link && service.link.connectionId !== connection.id ? otherName(service.link.connectionId) : null;
      const items = [...(elsewhere ? [{ value: ELSEWHERE, label: t("integrations.scheduler.booksIn", { name: elsewhere }) }] : [{ value: IN_APP, label: t("integrations.scheduler.bookInApp") }]), ...eventTypes.map((eventType) => ({ value: eventType.id, label: label(eventType) }))];
      return <li key={service.id} className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center">
        <label className="truncate text-sm" htmlFor={`scheduler-link-${service.id}`}>{service.active ? service.name : t("integrations.scheduler.inactive", { service: service.name })}</label>
        <Select disabled={!canManage || save.isPending} items={items} onValueChange={(value) => setChoices((current) => ({ ...current, [service.id]: value ?? IN_APP }))} value={choices[service.id] ?? IN_APP}>
          <SelectTrigger id={`scheduler-link-${service.id}`} className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectGroup>{items.map((item) => <SelectItem key={item.value} value={item.value} disabled={eventTypes.some((eventType) => eventType.id === item.value && eventType.unsupported)}>{item.label}</SelectItem>)}</SelectGroup></SelectContent>
        </Select>
      </li>;
    })}</ul>
    <Button className="w-fit" disabled={!canManage || !changed.length || save.isPending} onClick={() => save.mutate()}>{t("integrations.scheduler.save")}</Button>
  </div>;
}
