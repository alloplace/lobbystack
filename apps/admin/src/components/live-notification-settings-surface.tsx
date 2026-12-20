"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { useActiveBusiness } from "@/hooks/use-active-business";
import { requestJson } from "@/lib/request-json";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";
import { Switch } from "@/components/ui/switch";
import { SmsPhoneVerificationDialog } from "@/components/sms-phone-verification-dialog";
import { CallTranscriptSettingsCard, type CallTranscriptState } from "@/components/call-transcript-settings-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type EventKey = "voiceMessage" | "pausedSms" | "surveyCohort" | "surveyBurst" | "widgetChat" | "widgetChatLimit" | "liveChatRequest" | "smsFailed" | "calendarSync" | "transferFailed" | "aiReplyFailed" | "webhookDisabled" | "infoPackages" | "callTranscript";
type Preferences = { emailEnabled: boolean; smsEnabled: boolean; smsConsent: boolean; eventPreferences: Record<EventKey, { email: boolean; sms: boolean }>; dailySummaryEnabled: boolean; dailySummarySendTime: string | null; canUseSms: boolean; smsUnavailableReason: "phone_unverified" | "sender_missing" | null; callTranscript?: CallTranscriptState };
// The email after each call goes by email only, and only when the business sends it to this person.
const communicationEvents: EventKey[] = ["voiceMessage", "pausedSms", "surveyCohort", "surveyBurst", "callTranscript"];
// A reply the receptionist couldn't send to a text: shown only where AI_TEXT_REPLIES_ENABLED is on.
const issueEvents: EventKey[] = ["smsFailed", "calendarSync", "transferFailed", "aiReplyFailed", "webhookDisabled"];
// Info package emails paused or stopped by the plan's limit: shown only where PACKAGES_ENABLED is on.
const packageEvents: EventKey[] = ["infoPackages"];
const widgetEvents: EventKey[] = ["widgetChat", "liveChatRequest", "widgetChatLimit"];

export function LiveNotificationSettingsSurface({ widgetOnly = false, packages = false, textReplies = false }: { widgetOnly?: boolean; packages?: boolean; textReplies?: boolean }) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const { businesses, business } = useActiveBusiness();
  const preferences = useQuery({ queryKey: ["notification-preferences", business?.businessId], queryFn: () => requestJson<Preferences>(`/api/notification-preferences?businessId=${encodeURIComponent(business!.businessId)}`), enabled: Boolean(business?.businessId) });
  const [pendingPhoneVerification, setPendingPhoneVerification] = useState<Preferences | null>(null);
  useEffect(() => { setPendingPhoneVerification(null); }, [business?.businessId]);
  const [draft, setDraft] = useState<Preferences | null>(null);
  useEffect(() => { if (preferences.data) setDraft(preferences.data); }, [preferences.data]);
  const save = useMutation({ mutationFn: (next: Preferences) => requestJson(`/api/notification-preferences?businessId=${encodeURIComponent(business!.businessId)}`, { method: "PUT", body: JSON.stringify(next) }), onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["notification-preferences", business?.businessId] }); }, onError: () => toast.error(t("notifications.toast.saveFailed")) });
  function persist(next: Preferences) { setDraft(next); save.mutate(next); }
  // Consent is the opt-in disclosure in the dialog: sending the code, or turning
  // alerts on with a verified phone, is the operator's agreement. Anyone without
  // consent on record goes through it.
  function enableSms(next: Preferences) { persist({ ...next, smsConsent: true }); }
  // The server records consent and turns SMS on when it approves the code.
  function phoneVerified() {
    if (!pendingPhoneVerification) return;
    setDraft({ ...pendingPhoneVerification, smsConsent: true, canUseSms: true, smsUnavailableReason: null });
    setPendingPhoneVerification(null);
    void queryClient.invalidateQueries({ queryKey: ["notification-preferences", business?.businessId] });
  }
  // A verified phone only needs the consent, which this save records.
  function consented() {
    if (!pendingPhoneVerification) return;
    const next = pendingPhoneVerification;
    setPendingPhoneVerification(null);
    enableSms(next);
  }

  if (!draft || preferences.isLoading || businesses.isLoading) return <div className="flex flex-col gap-12"><Skeleton className="h-40 w-full rounded-xl" /><Skeleton className="h-64 w-full rounded-xl" /><Skeleton className="h-40 w-full rounded-xl" /></div>;
  return <><div className="w-full overflow-y-auto pb-12"><div className="flex w-full flex-col gap-12"><section className="flex flex-col gap-4"><h3 className="text-sm font-medium">{t("notifications.sources.title")}</h3><Surface className="flex flex-col"><Item className="rounded-none border-x-0 border-t-0 border-b border-border last:border-b-0"><ItemContent><ItemTitle>{t("notifications.sources.email.title")}</ItemTitle><ItemDescription>{t("notifications.sources.email.description")}</ItemDescription></ItemContent><ItemActions><Switch aria-label={t("notifications.sources.email.title")} checked={draft.emailEnabled} onCheckedChange={(checked) => persist({ ...draft, emailEnabled: checked })} /></ItemActions></Item><Item className="rounded-none border-x-0 border-t-0 border-b border-border last:border-b-0"><ItemContent><ItemTitle>{t("notifications.sources.sms.title")}</ItemTitle><ItemDescription>{t(draft.smsUnavailableReason === "sender_missing" ? "notifications.sources.sms.senderMissingDescription" : "notifications.sources.sms.description")}</ItemDescription></ItemContent><ItemActions><Switch aria-label={t("notifications.sources.sms.title")} checked={draft.smsEnabled} disabled={draft.smsUnavailableReason === "sender_missing"} onCheckedChange={(checked) => { const next = { ...draft, smsEnabled: checked }; if (!checked) { persist(next); return; } if (draft.smsUnavailableReason === "phone_unverified" || !draft.smsConsent) { setPendingPhoneVerification(next); return; } enableSms(next); }} /></ItemActions></Item></Surface></section><NotificationTable draft={draft} events={widgetOnly ? widgetEvents : communicationEvents} onChange={persist} t={t} textReplies={textReplies} title={t("notifications.communication.title")} />{!widgetOnly && business?.businessId && draft.callTranscript?.canEdit ? <CallTranscriptSettingsCard businessId={business.businessId} settings={draft.callTranscript} /> : null}{!widgetOnly ? <NotificationTable draft={draft} events={[...issueEvents.filter((event) => event !== "aiReplyFailed" || textReplies), ...(packages ? packageEvents : [])]} onChange={persist} t={t} textReplies={textReplies} title={t("notifications.systemIssues.title")} /> : null}</div></div>
    {business?.businessId ? <SmsPhoneVerificationDialog businessId={business.businessId} onOpenChange={open => { if (!open) setPendingPhoneVerification(null); }} onConsent={consented} onVerified={phoneVerified} open={pendingPhoneVerification !== null} phoneVerified={draft.smsUnavailableReason !== "phone_unverified"} /> : null}
  </>;
}

/**
 * The row's title or description key: the email after each call is named for what the business puts in it, and a new
 * text's alert says when it comes where the receptionist answers texts.
 */
function eventText(draft: Preferences, event: EventKey, part: "title" | "description", textReplies: boolean): string {
  if (event === "pausedSms" && part === "description" && textReplies) return "notifications.events.pausedSms.answeredDescription";
  return event === "callTranscript" ? `notifications.events.callTranscript.${draft.callTranscript?.content ?? "summary"}.${part}` : `notifications.events.${event}.${part}`;
}

function NotificationTable({ draft, events, onChange, title, t, textReplies }: { draft: Preferences; events: EventKey[]; onChange: (next: Preferences) => void; title: string; t: (key: string) => string; textReplies: boolean }) {
  // An older server sends no callTranscript, so its row stays hidden.
  const rows = events.filter((event) => event !== "callTranscript" || draft.callTranscript);
  return <section className="flex flex-col gap-4"><div><h3 className="text-sm font-medium text-foreground">{title}</h3></div><Surface><Table><TableHeader className="bg-transparent"><TableRow className="border-b border-border hover:bg-transparent"><TableHead className="h-12 px-6 align-middle text-sm font-medium text-foreground">{t("notifications.communication.eventColumn")}</TableHead>{draft.emailEnabled ? <TableHead className="h-12 w-[120px] px-6 text-center align-middle text-sm font-medium text-foreground">{t("notifications.sources.email.title")}</TableHead> : null}{draft.smsEnabled ? <TableHead className="h-12 w-[120px] px-6 text-center align-middle text-sm font-medium text-foreground">{t("notifications.sources.sms.title")}</TableHead> : null}</TableRow></TableHeader><TableBody>{rows.map((event) => {
    const checked = draft.eventPreferences[event]?.email ?? false;
    // Someone the business leaves out keeps what they chose, and can still turn it off.
    const unavailable = event === "callTranscript" ? draft.callTranscript?.unavailableReason ?? null : null;
    return <TableRow className="border-b border-border last:border-b-0 hover:bg-transparent" key={event}><TableCell className="whitespace-normal px-6 py-5"><div className="flex flex-col gap-1 pr-4"><span className="text-sm font-medium text-foreground">{t(eventText(draft, event, "title", textReplies))}</span><span className="text-sm text-muted-foreground">{t(eventText(draft, event, "description", textReplies))}</span>{unavailable ? <span className="text-sm text-muted-foreground">{t(`notifications.events.callTranscript.unavailable.${unavailable}`)}</span> : null}</div></TableCell>{draft.emailEnabled ? <TableCell className="px-6 py-5 text-center align-middle !pr-6"><div className="flex w-full justify-center"><Checkbox aria-label={`${t("notifications.sources.email.title")} - ${t(eventText(draft, event, "title", textReplies))}`} checked={checked} disabled={Boolean(unavailable) && !checked} onCheckedChange={(next) => onChange({ ...draft, eventPreferences: { ...draft.eventPreferences, [event]: { ...(draft.eventPreferences[event] ?? { email: false, sms: false }), email: next === true } } })} /></div></TableCell> : null}{draft.smsEnabled ? <TableCell className="px-6 py-5 text-center align-middle !pr-6"><div className="flex w-full justify-center">{event === "callTranscript" ? <span className="text-sm text-muted-foreground" title={t("notifications.events.callTranscript.emailOnly")}><span aria-hidden="true">–</span><span className="sr-only">{t("notifications.events.callTranscript.emailOnly")}</span></span> : <Checkbox aria-label={`${t("notifications.sources.sms.title")} - ${t(`notifications.events.${event}.title`)}`} checked={draft.eventPreferences[event]?.sms ?? false} onCheckedChange={(next) => onChange({ ...draft, eventPreferences: { ...draft.eventPreferences, [event]: { ...(draft.eventPreferences[event] ?? { email: false, sms: false }), sms: next === true } } })} />}</div></TableCell> : null}</TableRow>;
  })}</TableBody></Table></Surface></section>;
}
