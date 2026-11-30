"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Circle,
  FileText,
  Headphones,
  Info,
  Phone,
  ShieldBan,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { CallRecordingPlayer } from "@/components/audio/call-recording-player";
import { SurfaceErrorBoundary } from "@/components/surface-error-boundary";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { useReceptionistChoices } from "@/components/receptionists/receptionist-choices";
import { BackLink, DetailSection, MetadataField, truncateId, useCopiedField } from "@/components/detail-fields";
import { SectionBlock } from "@/components/section-block";
import { canRequestTranslation, summarizeTranslations, TranslationBar, TranslationBubble, useShowTranslations, useTranslateRequest } from "@/components/translations/conversation-translations";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { formatDuration } from "@/lib/duration";
import { requestJson } from "@/lib/request-json";
import { getChannelLabel, getContactDisplayName, hasDisplayablePhone, normalizeChannel } from "@/lib/contact-display";
import { formatPhoneNumberDisplay } from "@/lib/phone";
import { useTelemetry } from "@/components/product-analytics";
import { formatDateTime } from "@/lib/locale";
import { subscribeRealtimeQuery } from "@/lib/realtime-query";

import type { CallDetail } from "@lobbystack/domain";
import type { Jsonified } from "@lobbystack/shared";

/** What `GET /api/calls/{callId}` sends, as `getCallDetail` builds it and JSON delivers it (AUDIT-018). */
type Detail = Jsonified<CallDetail>;


function formatDate(value: string, locale: string): string {
  return formatDateTime(value, locale, { dateStyle: "medium", timeStyle: "short" });
}

function CallEventTimeline({ events, locale }: { events: Detail["timeline"]; locale: string }) {
  const { t } = useTranslation("calls");
  return (
    <div className="flex items-start gap-0 overflow-x-auto px-2 py-4">
      {events.map((event, index) => {
        const reached = event.status !== "pending";
        const failed = event.status === "failed";
        return (
          <div className="flex items-start" key={`${event.type}-${event.at}`}>
            <div className="flex flex-col items-center gap-1.5">
              <div className="flex size-8 items-center justify-center">
                {failed ? <XCircle className="size-5 text-destructive" /> : reached ? <CheckCircle2 className="size-5 text-emerald-500" /> : <Circle className="size-5 text-muted-foreground/40" />}
              </div>
              <span className={cn("type-body whitespace-nowrap", reached ? failed ? "text-destructive" : "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
                {t(`detail.events.${event.type}`)}
              </span>
              <span className="type-meta">
                {event.at ? <>{formatDateTime(event.at, locale, { month: "short", day: "numeric" })}{", "}{formatDateTime(event.at, locale, { hour: "numeric", minute: "2-digit" })}</> : <>&nbsp;</>}
              </span>
            </div>
            {index < events.length - 1 ? <div className="mt-3.5 h-px w-12 self-start bg-border sm:w-20" /> : null}
          </div>
        );
      })}
    </div>
  );
}

export function LiveCallDetailSurface({ callId }: { callId: string }) {
  const { i18n, t } = useTranslation(["calls", "receptionists"]);
  const router = useRouter();
  const telemetry = useTelemetry();
  const queryClient = useQueryClient();
  const { copiedField, copy } = useCopiedField();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  // Whether the open dialog blocks or unblocks, fixed when it opens so its words don't flip once the change lands.
  const [blockIntent, setBlockIntent] = useState(true);
  const { businesses, business } = useActiveBusiness();
  // Archiving hides the call from the whole team, and blocking stops a number's calls for it, so the server lets only owners and admins do either.
  const canArchive = business ? ["business_owner", "business_admin"].includes(business.role) : false;
  const canBlock = canArchive;
  // With several receptionists the call says which one answered.
  const several = useReceptionistChoices(business?.businessId).receptionists.length > 1;
  const detail = useQuery({
    queryKey: ["call", business?.businessId, callId],
    queryFn: () => requestJson<Detail>(`/api/calls/${encodeURIComponent(callId)}?businessId=${encodeURIComponent(business!.businessId)}`),
    enabled: Boolean(business?.businessId),
  });
  const recording = useQuery({
    queryKey: ["call-recording", callId],
    queryFn: () => requestJson<{ url: string }>(`/api/calls/${encodeURIComponent(callId)}/recording`),
    enabled: detail.data?.recording.state === "available",
  });
  const setArchived = useMutation({
    mutationFn: (archived: boolean) => requestJson<{ archivedAt: string | null }>(`/api/calls/${encodeURIComponent(callId)}?businessId=${encodeURIComponent(business!.businessId)}`, { method: "PATCH", body: JSON.stringify({ action: archived ? "archive" : "restore" }) }),
    onSuccess: async (_, archived) => {
      toast.success(t(archived ? "detail.archive.done" : "detail.archive.restored"));
      if (archived) {
        // Back to the list, which mustn't show the call from its cache while it reloads.
        queryClient.setQueriesData<{ calls: Array<{ id: string }> }>({ queryKey: ["calls", business?.businessId] }, (data) => data && { ...data, calls: data.calls.filter((row) => row.id !== callId) });
        router.push("/calls");
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["call", business?.businessId, callId] }),
        queryClient.invalidateQueries({ queryKey: ["calls", business?.businessId] }),
        queryClient.invalidateQueries({ queryKey: ["contact", business?.businessId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    },
    onError: (_, archived) => { toast.error(t(archived ? "detail.archive.failed" : "detail.archive.restoreFailed")); },
  });
  // Blocks the number the call came from: its next calls are declined and its texts get no replies. The server refuses a call with no number, or one of the business's own.
  const setCallerBlocked = useMutation({
    mutationFn: (blocked: boolean) => requestJson<{ contactId: string; blockedAt: string | null }>(`/api/calls/${encodeURIComponent(callId)}?businessId=${encodeURIComponent(business!.businessId)}`, { method: "PATCH", body: JSON.stringify({ action: blocked ? "block_caller" : "unblock_caller" }) }),
    onSuccess: async (_, blocked) => {
      toast.success(t(blocked ? "detail.blocking.blockSuccess" : "detail.blocking.unblockSuccess"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["call", business?.businessId, callId] }),
        queryClient.invalidateQueries({ queryKey: ["calls", business?.businessId] }),
        queryClient.invalidateQueries({ queryKey: ["contact", business?.businessId] }),
        queryClient.invalidateQueries({ queryKey: ["contacts", business?.businessId] }),
      ]);
    },
    onError: (error) => {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      toast.error(t(code === "own_number" ? "detail.blocking.ownNumber" : code === "caller_has_no_number" ? "detail.blocking.noNumber" : "detail.blocking.updateFailed"));
    },
  });
  // Translate, for a call from before translation or one whose translation didn't finish.
  const translate = useTranslateRequest(
    callId,
    (id) => requestJson<{ queued: boolean }>(`/api/calls/${encodeURIComponent(id)}?businessId=${encodeURIComponent(business!.businessId)}`, { method: "PATCH", body: JSON.stringify({ action: "translate" }) }),
    () => queryClient.invalidateQueries({ queryKey: ["call", business?.businessId, callId] }),
  );
  const completeFollowUp = useMutation({ mutationFn: (inboxItemId: string) => requestJson<{ completed: number }>(`/api/calls/${encodeURIComponent(callId)}?businessId=${encodeURIComponent(business!.businessId)}`, { method: "PATCH", body: JSON.stringify({ action: "complete_follow_up", inboxItemId }) }), onSuccess: async (_, inboxItemId) => { if (business) telemetry.track("web.voice.follow_up_completed", { businessId: business.businessId, callId, inboxItemId }); await Promise.all([queryClient.invalidateQueries({ queryKey: ["call", business?.businessId, callId] }), queryClient.invalidateQueries({ queryKey: ["dashboard"] })]); } });

  useEffect(() => {
    if (!business?.businessId) return;
    // The call ends, then gets its summary, caller name, recording and translations.
    return subscribeRealtimeQuery(queryClient, business.businessId, ["call", business.businessId, callId], ["call.updated", "call.completed", "recording.available", "conversation.updated", "transcript.translated"]);
  }, [business?.businessId, callId, queryClient]);

  if (businesses.isLoading || detail.isLoading) return <DetailPageSkeleton />;
  if (businesses.isError || detail.isError || !detail.data) {
    return (
      <div className="flex flex-1 flex-col gap-6">
        <BackLink href="/calls" label={t("detail.backToList")} />
        <div className="flex flex-col items-center gap-2 py-16 text-center">
          <Phone className="size-8 text-muted-foreground/40" />
          <p className="type-empty-title">{t("detail.notFound")}</p>
          <p className="type-empty-description">{t("detail.notFoundDescription")}</p>
        </div>
      </div>
    );
  }

  const { call, contact } = detail.data;
  const callerName = getContactDisplayName({ name: contact?.name, phone: contact?.phone, email: contact?.email, channels: [call.transport] }, i18n.language, t);
  const hasPhone = hasDisplayablePhone(contact?.phone);
  const callerPhone = hasPhone ? formatPhoneNumberDisplay(contact?.phone, i18n.language) : normalizeChannel(call.transport) === "web_call" ? getChannelLabel(call.transport, t) : t("detail.noNumber");
  // The number blocked now, which the button follows, apart from this call having been declined, which stays true after an unblock.
  const numberBlocked = Boolean(contact?.blockedAt);
  const callWasBlocked = call.disposition?.includes("blocked") ?? false;
  // Only a phone call from a number the page can show has a number to block: not a website or test call, nor a hidden number.
  const canBlockCaller = canBlock && hasPhone && normalizeChannel(call.transport) !== "web_call";

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BackLink href="/calls" label={t("detail.backToList")} />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="type-page-title ph-mask">{callerName}</h1>
          {contact?.blockedAt ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="destructive">{t("detail.blocking.badge")}</Badge>
              <span className="type-body-muted">{t(contact.blockedBy === "receptionist" ? "detail.blocking.blockedByReceptionistInline" : "detail.blocking.blockedAtInline", { time: formatDate(contact.blockedAt, i18n.language) })}</span>
            </div>
          ) : callWasBlocked ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{t("detail.blocking.callBadge")}</Badge>
              <span className="type-body-muted">{t("detail.blocking.callBlockedInline")}</span>
            </div>
          ) : null}
          {call.archivedAt ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{t("detail.archive.badge")}</Badge>
              <span className="type-body-muted">{t("detail.archive.archivedAtInline", { time: formatDate(call.archivedAt, i18n.language) })}</span>
            </div>
          ) : null}
        </div>
        {canArchive || canBlockCaller ? (
          <div className="flex flex-wrap gap-2 self-start">
            {canBlockCaller
              ? <Button disabled={setCallerBlocked.isPending} onClick={() => { setBlockIntent(!numberBlocked); setBlockOpen(true); }} size="sm" variant="outline">{numberBlocked ? <ShieldCheck data-icon="inline-start" /> : <ShieldBan data-icon="inline-start" />}{t(numberBlocked ? "detail.blocking.unblockAction" : "detail.blocking.blockAction")}</Button>
              : null}
            {canArchive ? call.archivedAt
              ? <Button disabled={setArchived.isPending} onClick={() => setArchived.mutate(false)} size="sm" variant="outline"><ArchiveRestore data-icon="inline-start" />{t("detail.archive.restore")}</Button>
              : <Button onClick={() => setArchiveOpen(true)} size="sm" variant="outline"><Archive data-icon="inline-start" />{t("detail.archive.action")}</Button>
              : null}
          </div>
        ) : null}
      </div>

      <div className={cn("grid grid-cols-2 gap-4", several && call.receptionist?.name ? "sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-4")}>
        <MetadataField copied={copiedField === "from"} copyLabel={t("actions.copy")} label={t("detail.metadata.from")} maskValue {...(hasPhone ? { onCopy: () => copy(callerPhone, "from") } : {})} value={callerPhone} />
        {several && call.receptionist?.name ? <MetadataField label={t("receptionists:record.receptionist")} value={call.receptionist.name} /> : null}
        <MetadataField label={t("detail.metadata.duration")} value={formatDuration(call.providerDurationSeconds)} />
        <MetadataField label={t("detail.metadata.started")} value={formatDate(call.startedAt, i18n.language)} />
        <MetadataField copied={copiedField === "id"} copyLabel={t("actions.copy")} label={t("detail.metadata.id")} onCopy={() => copy(call.legacyConvexId ?? call.id, "id")} value={truncateId(call.legacyConvexId ?? call.id)} />
      </div>

      <Separator />

      <SectionBlock title={t("detail.events.title")}>
        <Surface className="px-4"><CallEventTimeline events={detail.data.timeline} locale={i18n.language} /></Surface>
      </SectionBlock>

      <Tabs defaultValue="transcript">
        <TabsList variant="pills">
          <TabsTrigger value="transcript"><FileText className="size-4" />{t("detail.tabs.transcript")}</TabsTrigger>
          <TabsTrigger value="recording"><Headphones className="size-4" />{t("detail.tabs.recording")}</TabsTrigger>
          <TabsTrigger value="details"><Info className="size-4" />{t("detail.tabs.details")}</TabsTrigger>
        </TabsList>
        <TabsContent value="transcript">
          <TranscriptTab canTranslate={canRequestTranslation(business?.role)} detail={detail.data} onTranslate={translate.translate} translating={translate.translating} />
        </TabsContent>
        <TabsContent value="recording">
          <RecordingTab detail={detail.data} src={recording.data?.url ?? null} />
        </TabsContent>
        <TabsContent value="details">
          <DetailsTab detail={detail.data} marking={completeFollowUp.isPending ? completeFollowUp.variables : undefined} onCompleteFollowUp={(inboxItemId) => completeFollowUp.mutate(inboxItemId)} />
        </TabsContent>
      </Tabs>

      <ConfirmActionDialog cancelLabel={t("detail.blocking.cancel")} confirmLabel={t(blockIntent ? "detail.blocking.blockConfirm" : "detail.blocking.unblockConfirm")} confirmVariant={blockIntent ? "destructive" : "default"} description={t(blockIntent ? "detail.blocking.blockDescription" : "detail.blocking.unblockDescription", { number: callerPhone })} descriptionClassName="ph-mask" onConfirm={async () => { await setCallerBlocked.mutateAsync(blockIntent); }} onOpenChange={(open) => { if (!setCallerBlocked.isPending) setBlockOpen(open); }} open={blockOpen} pending={setCallerBlocked.isPending} title={t(blockIntent ? "detail.blocking.blockTitle" : "detail.blocking.unblockTitle")} />
      <ConfirmActionDialog cancelLabel={t("detail.archive.cancel")} confirmLabel={t("detail.archive.confirm")} description={t("detail.archive.description")} onConfirm={async () => { await setArchived.mutateAsync(true); }} onOpenChange={(open) => { if (!setArchived.isPending) setArchiveOpen(open); }} open={archiveOpen} pending={setArchived.isPending} title={t("detail.archive.title")} />
    </div>
  );
}

/**
 * The call's turns, caller on the left and receptionist on the right. A turn
 * in another language than the business's has its translation right under it
 * (docs/features/translations.md), which arrives with the call's summary.
 */
function TranscriptTab({ detail, canTranslate, translating, onTranslate }: { detail: Detail; canTranslate: boolean; translating: boolean; onTranslate: () => void }) {
  const { t } = useTranslation("calls");
  const [showTranslations] = useShowTranslations();
  return (
    <div className="flex flex-col gap-3 py-4">
      <TranslationBar canTranslate={canTranslate && detail.translation.requestable} locale={detail.translation.locale} onTranslate={onTranslate} summary={summarizeTranslations(detail.transcript, detail.translation.locale)} translating={translating} />
      <Card size="sm">
        <CardContent className="flex flex-col gap-3 pt-0">
          {detail.transcript.length ? detail.transcript.map((segment) => {
            const caller = segment.speaker === "caller" || segment.speaker === "user";
            return (
              <div className={cn("flex flex-col gap-1", caller ? "items-start" : "items-end")} key={segment.id}>
                <div className={cn("max-w-[80%] px-4 py-2.5", caller ? "rounded-[16px_16px_16px_0] bg-muted" : "rounded-[16px_16px_0_16px] bg-primary/10 dark:bg-primary/20")}>
                  <p className={cn("type-meta mb-1", caller ? "text-muted-foreground" : "text-primary/80 dark:text-primary/60")}>{caller ? t("detail.transcript.caller") : t("detail.transcript.assistant")}</p>
                  <p dir="auto" className="type-body ph-mask whitespace-pre-wrap">{segment.text}</p>
                </div>
                {showTranslations && segment.translation ? <TranslationBubble language={segment.translationLocale} text={segment.translation} tone={caller ? "muted" : "primary"} /> : null}
              </div>
            );
          }) : <div className="flex flex-col items-center gap-2 py-16 text-center"><FileText className="size-8 text-muted-foreground/40" /><p className="type-empty-description">{t("detail.transcript.empty")}</p></div>}
        </CardContent>
      </Card>
    </div>
  );
}

function RecordingTab({ detail, src }: { detail: Detail; src: string | null }) {
  const { t } = useTranslation("calls");
  if (!src) {
    return <div className="flex flex-col items-center gap-2 py-16 text-center"><Headphones className="size-8 text-muted-foreground/40" /><p className="type-empty-description">{detail.recording.state === "pending" ? t("detail.recording.pending") : t("detail.recording.unavailable")}</p></div>;
  }
    // The player decodes audio from the provider; a file it can't read must not take the transcript and the details with it.
    return <div className="py-4"><SurfaceErrorBoundary><Card className="ph-no-capture" size="sm"><CallRecordingPlayer className="px-4 py-0" downloadLabel={t("actions.download")} initialDurationSeconds={detail.call.providerDurationSeconds ?? 0} pauseLabel={t("actions.pause")} playLabel={t("actions.play")} src={src} /></Card></SurfaceErrorBoundary></div>;
}

function DetailsTab({ detail, marking, onCompleteFollowUp }: { detail: Detail; marking: string | undefined; onCompleteFollowUp: (inboxItemId: string) => void }) {
  const { t } = useTranslation("calls");
  // Grouped like Home: the call's messages are one follow-up, the newest
  // standing for imported duplicates, and each request is its own.
  const open = detail.followUpTasks.filter((item) => item.status === "open");
  const followUps = open.filter((item) => item.request || item === open.find((other) => !other.request));
  return (
    <div className="py-4">
      <Surface className="flex flex-col">
        <DetailSection title={t("detail.details.followUpTitle", { count: Math.max(1, followUps.length) })}>{followUps.length ? <div className="flex flex-col gap-6">{followUps.map((followUp) => <div className="flex flex-col gap-3" key={followUp.id}><p className="type-item-title">{followUp.title}</p><p className="type-body-muted whitespace-pre-line">{followUp.body}</p><div className="flex items-center gap-2 pt-1"><Button disabled={marking !== undefined} onClick={() => onCompleteFollowUp(followUp.id)} size="sm" variant="outline">{marking === followUp.id ? t("detail.details.markingDone") : t("detail.details.markDone")}</Button></div></div>)}</div> : <p className="type-body-muted">{t("detail.details.noFollowUp")}</p>}</DetailSection>
        <DetailSection className="border-t border-border" title={t("detail.details.callInfoTitle")}>
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-3">
            {detail.call.twilioCallSid ? <><dt className="type-meta">{t("detail.details.twilioCallSid")}</dt><dd className="type-technical-value truncate">{detail.call.twilioCallSid}</dd></> : null}
            {detail.call.gatewaySessionId ? <><dt className="type-meta">{t("detail.details.gatewaySession")}</dt><dd className="type-technical-value truncate">{detail.call.gatewaySessionId}</dd></> : null}
            {/* A GPT-Live call's provider ID is its session, and a Twilio call's is its SID: each shows once. */}
            {detail.call.providerCallId !== detail.call.twilioCallSid && detail.call.providerCallId !== detail.call.gatewaySessionId ? <><dt className="type-meta">{t("detail.details.providerCallId")}</dt><dd className="type-technical-value truncate">{detail.call.providerCallId}</dd></> : null}
            {detail.call.providerDurationSeconds !== null ? <><dt className="type-meta">{t("detail.metadata.duration")}</dt><dd className="type-body">{formatDuration(detail.call.providerDurationSeconds)}</dd></> : null}
          </dl>
        </DetailSection>
      </Surface>
    </div>
  );
}

function DetailPageSkeleton() {
  return <div className="flex flex-1 flex-col gap-6"><Skeleton className="mt-2 h-5 w-24 md:mt-0" /><Skeleton className="h-9 w-64" /><div className="grid grid-cols-2 gap-4 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton className="h-12" key={index} />)}</div><Skeleton className="h-28 w-full" /><Skeleton className="h-80 w-full" /></div>;
}
