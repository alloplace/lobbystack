"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, KeyRound, Webhook, Workflow, Zap } from "lucide-react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { useSetupAction } from "@/lib/use-setup-action";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { brandLinks } from "@lobbystack/shared";

import type { IntegrationsViewModel } from "@/lib/page-view-models";
import { requestJson } from "@/lib/request-json";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/page-header";
import { surfaceClassName } from "@/components/ui/surface";
import { CALENDAR_INTEGRATION_KEYS, isCalendarIntegrationName, MirrorCalendarAlert, MirrorCalendarCard, MirrorCalendarDialog, mirrorCalendarState, useCalendarConnect, type CalendarIntegrationName, type MirrorCalendarName, type MirrorCalendarState } from "@/components/calendar-mirror-card";
import { SchedulerAlert, SchedulerCard, SchedulerDialog, SCHEDULERS, schedulersQueryKey, schedulerState, useSchedulers, type SchedulerName, type SchedulerState } from "@/components/scheduler-card";
import { useTelemetry } from "@/components/product-analytics";
import { cn } from "@/lib/utils";

/** The mirrored calendars, in the order the page shows them. */
const MIRRORS: readonly MirrorCalendarName[] = ["google", "microsoft"];

/**
 * Which calendar integrations the deployment offers, which the page reads on the server from each one's variables
 * (docs/features/timezone-and-calendar.md, docs/features/calendar-integrations.md): googleCalendar needs
 * GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI, outlookCalendar the three MICROSOFT_ ones, calcom the
 * three CALCOM_ ones and calendly the three CALENDLY_ ones. Without them there is no way to connect that integration, so
 * its card shows only to a business that connected it before, which can't use it now and can only disconnect it.
 */
export function LiveIntegrationsSurface({ googleCalendar = true, outlookCalendar = false, calcom = false, calendly = false }: { googleCalendar?: boolean; outlookCalendar?: boolean; calcom?: boolean; calendly?: boolean }) {
  const { t } = useTranslation("settings");
  const telemetry = useTelemetry();
  const searchParams = useSearchParams();
  const handledCallback = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const [openCalendar, setOpenCalendar] = useState<CalendarIntegrationName | null>(null);
  const [zapierOpen, setZapierOpen] = useState(false);
  const [makeOpen, setMakeOpen] = useState(false);
  // The brand's own Zapier integration and Make app; a brand without one shows no card for it.
  const { makeUrl, zapierUrl } = brandLinks();
  const { business } = useActiveBusiness();
  const canManage = business ? ["business_owner", "business_admin"].includes(business.role) : false;
  const configured: Record<MirrorCalendarName, boolean> = { google: googleCalendar, microsoft: outlookCalendar };
  const integrations = useQuery({ queryKey: ["integrations", business?.businessId], queryFn: () => requestJson<IntegrationsViewModel>(`/api/integrations?businessId=${encodeURIComponent(business!.businessId)}`), enabled: Boolean(business?.businessId && canManage), refetchInterval: (query) => query.state.data?.calendarConnections.some((connection) => connection.status === "syncing" && configured[connection.provider as MirrorCalendarName]) ? 2000 : false });
  // A page that couldn't load shows its banner once, on the first calendar it offers.
  const failedOn = MIRRORS.find((provider) => configured[provider]);
  const mirrors = Object.fromEntries(MIRRORS.map((provider) => [provider, mirrorCalendarState(provider, configured[provider], integrations.data, integrations.isError && failedOn === provider)])) as Record<MirrorCalendarName, MirrorCalendarState>;
  const connect = useCalendarConnect(business?.businessId);
  const schedulerConfigured: Record<SchedulerName, boolean> = { calcom, calendly };
  const schedulers = useSchedulers(business?.businessId, canManage);
  const schedulerStates = Object.fromEntries(SCHEDULERS.map((provider) => [provider, schedulerState(provider, schedulerConfigured[provider], schedulers.data)])) as Record<SchedulerName, SchedulerState>;

  const googleShown = mirrors.google.shown;
  const outlookShown = mirrors.microsoft.shown;
  useSetupAction(canManage, useCallback((action: string) => {
    // The setup guide's calendar step opens the first calendar the page shows.
    const calendar = action === "calendar" ? (googleShown ? "google" : outlookShown ? "microsoft" : undefined) : action === "outlook" && outlookShown ? "microsoft" : undefined;
    if (calendar) { setOpenCalendar(calendar); return true; }
    if (action === "zapier" && zapierUrl) { setZapierOpen(true); return true; }
    if (action === "make" && makeUrl) { setMakeOpen(true); return true; }
    return false;
  }, [googleShown, outlookShown, makeUrl, zapierUrl]));
  useEffect(() => {
    const calendar = searchParams.get("calendar"); const status = searchParams.get("status"); const key = `${calendar}:${status}`;
    if (!isCalendarIntegrationName(calendar) || !status || handledCallback.current === key) return;
    handledCallback.current = key;
    const words = CALENDAR_INTEGRATION_KEYS[calendar];
    if (status === "success") { if (business) telemetry.track("web.integration.calendar_connect_completed", { businessId: business.businessId, provider: calendar }); toast.success(t(`integrations.${words}.connectedSuccess`)); void queryClient.invalidateQueries({ queryKey: ["integrations", business?.businessId] }); void queryClient.invalidateQueries({ queryKey: schedulersQueryKey(business?.businessId) }); setOpenCalendar(calendar); }
    else { if (business) telemetry.track("web.integration.calendar_connect_failed", { businessId: business.businessId, provider: calendar }); toast.error(t(status === "unavailable" ? `integrations.${words}.unavailableConnect` : `integrations.${words}.connectFailed`)); }
  }, [business, queryClient, searchParams, t, telemetry]);

  return <>
    <div className="flex flex-col gap-6">
      <PageHeader title={t("sections.integrations")} />
      {MIRRORS.filter((provider) => mirrors[provider].warn).map((provider) => <MirrorCalendarAlert key={provider} provider={provider} />)}
      {SCHEDULERS.filter((provider) => schedulerStates[provider].needsAttention).map((provider) => <SchedulerAlert key={provider} provider={provider} />)}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{MIRRORS.filter((provider) => mirrors[provider].shown).map((provider) => <MirrorCalendarCard key={provider} canManage={canManage} loading={integrations.isLoading} onConnect={() => void connect(provider)} onOpen={() => setOpenCalendar(provider)} provider={provider} state={mirrors[provider]} />)}{SCHEDULERS.filter((provider) => schedulerStates[provider].shown).map((provider) => <SchedulerCard key={provider} canManage={canManage} loading={schedulers.isLoading} onConnect={() => void connect(provider)} onOpen={() => setOpenCalendar(provider)} provider={provider} state={schedulerStates[provider]} />)}<li className={`${surfaceClassName} p-4`}>
        <div className="mb-8 flex items-center justify-between gap-3"><div className="flex size-10 shrink-0 items-center justify-center"><Webhook aria-hidden="true" className="size-7" /></div><Button disabled={!canManage} nativeButton={false} render={<Link href="/integrations/webhooks" />} size="sm" variant="outline">{t("integrations.actions.manage")}</Button></div>
        <div className="flex flex-col gap-1"><h2 className="type-section-title text-lg">{t("integrations.cards.webhooks.title")}</h2><p className="type-body-muted line-clamp-2">{t("integrations.cards.webhooks.description")}</p></div>
      </li>{zapierUrl ? <li className={`${surfaceClassName} p-4`}>
        <div className="mb-8 flex items-center justify-between gap-3"><div className="flex size-10 shrink-0 items-center justify-center"><Zap aria-hidden="true" className="size-7" /></div><Button disabled={!canManage} onClick={() => setZapierOpen(true)} size="sm" type="button" variant="outline">{t("integrations.actions.connect")}</Button></div>
        <div className="flex flex-col gap-1"><h2 className="type-section-title text-lg">{t("integrations.cards.zapier.title")}</h2><p className="type-body-muted line-clamp-2">{t("integrations.cards.zapier.description")}</p></div>
      </li> : null}{makeUrl ? <li className={`${surfaceClassName} p-4`}>
        <div className="mb-8 flex items-center justify-between gap-3"><div className="flex size-10 shrink-0 items-center justify-center"><Workflow aria-hidden="true" className="size-7" /></div><Button disabled={!canManage} onClick={() => setMakeOpen(true)} size="sm" type="button" variant="outline">{t("integrations.actions.connect")}</Button></div>
        <div className="flex flex-col gap-1"><h2 className="type-section-title text-lg">{t("integrations.cards.make.title")}</h2><p className="type-body-muted line-clamp-2">{t("integrations.cards.make.description")}</p></div>
      </li> : null}</ul>
    </div>
    {zapierUrl ? <Dialog onOpenChange={setZapierOpen} open={zapierOpen}><DialogContent className="w-full gap-0 p-0 sm:max-w-md">
      <DialogHeader className="flex-row items-center gap-3 p-6 pb-4"><Zap aria-hidden="true" className="size-7 shrink-0" /><div className="flex flex-col gap-1"><DialogTitle>{t("integrations.zapier.title")}</DialogTitle><DialogDescription>{t("integrations.zapier.description")}</DialogDescription></div></DialogHeader>
      <ol className="flex list-decimal flex-col gap-4 px-6 pb-4 pl-11 text-sm">
        <li><p>{t("integrations.zapier.steps.invite")}</p><a className={cn(buttonVariants({ size: "sm", variant: "outline" }), "mt-2")} href={zapierUrl} rel="noopener noreferrer" target="_blank"><ExternalLink data-icon="inline-start" />{t("integrations.zapier.openInvite")}</a></li>
        <li><p>{t("integrations.zapier.steps.key")}</p><Link className={cn(buttonVariants({ size: "sm", variant: "outline" }), "mt-2")} href="/settings/api-keys?setup=zapier"><KeyRound data-icon="inline-start" />{t("integrations.zapier.createKey")}</Link></li>
        <li><p>{t("integrations.zapier.steps.zap", { url: typeof window === "undefined" ? "" : window.location.origin })}</p></li>
      </ol>
      <p className="type-body-muted px-6 pb-6">{t("integrations.zapier.bookingNote")}</p>
    </DialogContent></Dialog> : null}
    {makeUrl ? <Dialog onOpenChange={setMakeOpen} open={makeOpen}><DialogContent className="w-full gap-0 p-0 sm:max-w-md">
      <DialogHeader className="flex-row items-center gap-3 p-6 pb-4"><Workflow aria-hidden="true" className="size-7 shrink-0" /><div className="flex flex-col gap-1"><DialogTitle>{t("integrations.make.title")}</DialogTitle><DialogDescription>{t("integrations.make.description")}</DialogDescription></div></DialogHeader>
      <ol className="flex list-decimal flex-col gap-4 px-6 pb-4 pl-11 text-sm">
        <li><p>{t("integrations.make.steps.invite")}</p><a className={cn(buttonVariants({ size: "sm", variant: "outline" }), "mt-2")} href={makeUrl} rel="noopener noreferrer" target="_blank"><ExternalLink data-icon="inline-start" />{t("integrations.make.openInvite")}</a></li>
        <li><p>{t("integrations.make.steps.key")}</p><Link className={cn(buttonVariants({ size: "sm", variant: "outline" }), "mt-2")} href="/settings/api-keys?setup=make"><KeyRound data-icon="inline-start" />{t("integrations.make.createKey")}</Link></li>
        <li><p>{t("integrations.make.steps.scenario", { url: typeof window === "undefined" ? "" : window.location.origin })}</p></li>
      </ol>
      <p className="type-body-muted px-6 pb-6">{t("integrations.make.bookingNote")}</p>
    </DialogContent></Dialog> : null}
    {MIRRORS.filter((provider) => mirrors[provider].shown).map((provider) => <MirrorCalendarDialog key={provider} businessId={business?.businessId} canManage={canManage} configured={configured[provider]} onConnect={() => void connect(provider)} onOpenChange={(open) => setOpenCalendar(open ? provider : null)} open={openCalendar === provider} provider={provider} state={mirrors[provider]} />)}
    {SCHEDULERS.filter((provider) => schedulerStates[provider].shown).map((provider) => <SchedulerDialog key={provider} businessId={business?.businessId} canManage={canManage} connections={schedulers.data?.connections ?? []} onConnect={() => void connect(provider)} onOpenChange={(open) => setOpenCalendar(open ? provider : null)} open={openCalendar === provider} provider={provider} state={schedulerStates[provider]} />)}
  </>;
}
