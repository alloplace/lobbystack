"use client";

import { requestJson } from "@/lib/request-json";
import { useActiveBusiness, type Business } from "@/hooks/use-active-business";
import { subscribeRealtimeQuery } from "@/lib/realtime-query";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, ArrowLeft, Bot, CircleAlert, Paperclip, SearchIcon, SendHorizontal, User } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { isTextPicture, MESSAGE_TRANSLATION_WAIT_MS, type SmsFailureReason, type SmsHoldReason, type TranslationLocale } from "@lobbystack/shared";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { receptionistQuery, useReceptionistChoices, useReceptionistFilter } from "@/components/receptionists/receptionist-choices";
import { ReceptionistFilter } from "@/components/receptionists/receptionist-filter";
import { canRequestTranslation, summarizeTranslations, TranslationBar, TranslationBubble, TranslationPending, useShowTranslations, useTranslateRequest } from "@/components/translations/conversation-translations";
import { PageHeader } from "@/components/page-header";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { getContactDisplayName } from "@/lib/contact-display";
import { formatDateTime } from "@/lib/locale";
import { useTelemetry } from "@/components/product-analytics";

const PAGE_SIZE = 50;

// channel is the conversation's; messageChannel, in a thread, is how the message itself went, such as "sms" for a text.
// archivedAt is when an owner or admin archived the conversation, which takes it off the list but for Archived.
// receptionistName is the receptionist that answered the conversation; one from before receptionists shows the default.
// In a thread, translation is the message in the business's translation language, made by AI, and translationPending
// says it's on its way (docs/features/translations.md), and aiGenerated marks what the receptionist wrote.
// media, in a thread, is the type of each picture or file a text came with, and mediaType, in the list, the latest
// message's first one's (docs/features/sms.md#see-the-pictures-people-text).
type Message = { id: string; conversationId: string; contactName: string | null; contactPhone: string | null; visitorName: string | null; visitorEmail: string | null; channel: string | null; conversationStatus?: string | null; automationState: string | null; teamRequestedAt?: string | null; archivedAt?: string | null; receptionistId?: string | null; receptionistName?: string | null; messageChannel?: string | null; body: string; direction: string; status: string; failureReason?: SmsFailureReason | null; translation?: string | null; translationLocale?: string | null; sourceLocale?: string | null; translationPending?: boolean; aiGenerated?: boolean; media?: Array<{ contentType: string }>; mediaType?: string | null; createdAt: string };
type MessagesPage = { messages: Message[]; hasNext: boolean };
// translation is the business's translation language, and whether Translate is worth offering for the conversation.
// textReplies: a text conversation the receptionist answers now, so the team takes it over and gives it back.
type Thread = { messages: Message[]; newerConversationId?: string | null; smsReplyHold?: SmsHoldReason | null; translation?: { locale: TranslationLocale; requestable: boolean }; textReplies?: boolean };

/** A website visitor, or someone texting, asked for a person and nobody from the team has joined or texted yet. */
function waitingForTeam(message: Message): boolean {
  return (message.channel === "web_chat" || message.channel === "sms") && message.automationState === "human_handoff" && Boolean(message.teamRequestedAt);
}

/** A website chat that closed: the visitor's widget no longer shows it, so it takes no replies. */
function closedChat(message: Message): boolean {
  return message.channel === "web_chat" && message.conversationStatus === "closed";
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string" ? (error as { code: string }).code : undefined;
}

/** How the delivery of a text the team sent went, by its status, as keys in the messages namespace. */
const textStatusKeys: Record<string, string> = { queued: "page.statusSending", sending: "page.statusSending", sent: "page.statusSent", delivered: "page.statusDelivered", undelivered: "page.statusUndelivered", failed: "page.deliveryFailed" };

/** Why a text can't reach a contact, why one failed before it went out, or that a carrier filtered it, as keys in the messages namespace. */
const smsHoldKeys: Record<SmsFailureReason, string> = { no_phone: "page.smsHold.noPhone", blocked: "page.smsHold.blocked", opted_out: "page.smsHold.optedOut", no_consent: "page.smsHold.noConsent", no_sender: "page.smsHold.noSender", rejected: "page.smsHold.rejected", region_blocked: "page.smsHold.regionBlocked", unsent: "page.smsHold.unsent", filtered: "page.smsHold.filtered" };

/** Why the server refused a reply, as a key: the chat closed, or the text can't reach the contact ("sms_opted_out"). */
function refusalKey(error: unknown): string | undefined {
  const code = errorCode(error);
  if (code === "chat_closed") return "page.closedReplyRefused";
  const reason = code?.startsWith("sms_") ? code.slice("sms_".length) : "";
  return Object.hasOwn(smsHoldKeys, reason) ? smsHoldKeys[reason as SmsFailureReason] : undefined;
}

function initials(name: string | null, fallback: string): string {
  if (!name) return fallback.slice(0, 2).toUpperCase();
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function conversationName(message: Message, locale: string, t: (key: string) => string): string {
  return getContactDisplayName({ name: message.contactName ?? message.visitorName, phone: message.contactPhone, email: message.visitorEmail, channels: [message.channel] }, locale, t);
}

function conversationSubtitle(message: Message, t: (key: string) => string): string {
  if (message.channel === "web_chat") {
    return message.visitorEmail ?? message.contactName ?? message.visitorName ?? t("page.noChannel");
  }
  return message.contactPhone ?? message.contactName ?? t("page.noChannel");
}

/** A conversation as the list shows it, from its latest message. */
function conversationOf(latest: Message, locale: string, t: (key: string) => string) {
  return { id: latest.conversationId, latest, displayName: conversationName(latest, locale, t), channel: latest.channel === "web_chat" ? "web_chat" : "sms" };
}

const DAY_MS = 86_400_000;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** When a conversation last moved, as an inbox shows it: the time today, Yesterday, or the date. */
function listTime(value: string, locale: string, t: (key: string) => string, now = new Date()): string {
  const date = new Date(value);
  // Rounded, since a day with a clock change is an hour shorter or longer.
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (daysAgo <= 0) return formatDateTime(date, locale, { hour: "numeric", minute: "2-digit" });
  if (daysAgo === 1) return t("page.yesterday");
  return formatDateTime(date, locale, date.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
}

/** A message's time, with its date when it was written before today. */
function messageTime(value: string, locale: string, now = new Date()): string {
  const date = new Date(value);
  if (startOfDay(date) >= startOfDay(now)) return formatDateTime(date, locale, { hour: "numeric", minute: "2-digit" });
  return formatDateTime(date, locale, { ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }), month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** A picture a customer texted, which opens full size in a new tab, or a line saying it can't be shown when it doesn't load. */
function TextPicture({ href, label, t }: { href: string; label: string; t: (key: string) => string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="text-xs opacity-80">{t("page.media.unavailable")}</p>;
  // The dashboard's own signed-in address for it, which Next.js's image optimizer couldn't fetch.
  // eslint-disable-next-line @next/next/no-img-element
  return <a className="block overflow-hidden rounded-lg" href={href} rel="noopener noreferrer" target="_blank"><img alt={label} className="max-h-64 max-w-full object-contain" loading="lazy" onError={() => setFailed(true)} src={href} /></a>;
}

/**
 * The pictures and files a customer texted (docs/features/sms.md#see-the-pictures-people-text), each from the
 * dashboard's address for it, which fetches it from Twilio for the team: a picture drawn, any other file offered as a
 * download. Session replay never records them.
 */
function TextFiles({ businessId, message, t }: { businessId: string; message: Message; t: (key: string, options?: Record<string, unknown>) => string }) {
  return <div className="ph-no-capture mb-2 flex flex-wrap gap-2">{(message.media ?? []).map((file, index) => {
    const href = `/api/messages/${encodeURIComponent(message.id)}/media/${index}?businessId=${encodeURIComponent(businessId)}`;
    return isTextPicture(file.contentType) ? <TextPicture href={href} key={index} label={t("page.media.picture", { number: index + 1 })} t={t} /> : <a className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium underline-offset-4 hover:underline" download href={href} key={index}><Paperclip className="size-4" />{t("page.media.file", { number: index + 1 })}</a>;
  })}</div>;
}

/**
 * One message in the thread. What the receptionist wrote is marked, in every channel. A text shows how its delivery
 * went, and why it failed when it never went out or a carrier filtered it. A message in another language than the business's has its translation under it, or "Translating…" while it's
 * on its way in a conversation that has translations.
 */
function MessageBubble({ message, businessId, locale, t, showTranslation, showPending }: { message: Message; businessId: string | undefined; locale: string; t: (key: string, options?: Record<string, unknown>) => string; showTranslation: boolean; showPending: boolean }) {
  const outbound = message.direction === "outbound";
  const statusKey = outbound && message.messageChannel === "sms" ? textStatusKeys[message.status] : undefined;
  const failed = message.status === "failed" || message.status === "undelivered";
  const translation = !showTranslation ? null : message.translation ? <TranslationBubble language={message.translationLocale} text={message.translation} tone={outbound ? "primary" : "muted"} /> : showPending && message.translationPending ? <TranslationPending /> : null;
  const files = businessId && message.media?.length ? <TextFiles businessId={businessId} message={message} t={t} /> : null;
  return <div className={cn("flex flex-col gap-1", outbound ? "items-end" : "items-start")}><div className={cn("max-w-[80%] rounded-2xl px-4 py-3 text-sm", outbound ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted text-foreground")}>{files}{message.body || !files ? <p className="ph-mask whitespace-pre-wrap" dir="auto">{message.body}</p> : null}<p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] opacity-70"><span>{messageTime(message.createdAt, locale)}</span>{outbound && message.aiGenerated ? <span className="inline-flex items-center gap-1"><Bot className="size-3" />{t("page.aiWritten")}</span> : null}{statusKey ? <span className="inline-flex items-center gap-1">{failed ? <CircleAlert className="size-3" /> : null}{t(statusKey)}</span> : null}</p>{message.failureReason ? <p className="mt-1 text-[11px]">{t(smsHoldKeys[message.failureReason])}</p> : null}</div>{translation}</div>;
}

/**
 * The open conversation's AI controls in its header: who has it, Join chat for a website visitor waiting for a person,
 * and Take over or Resume AI. A website chat has them while it's open, a text conversation while the receptionist
 * answers texts (textReplies), and someone texting who asked for a person is marked waiting either way: the team
 * answers them by texting, which takes the conversation over.
 */
function AutomationControls({ latest, textReplies, pending, onChange, t }: { latest: Message; textReplies: boolean; pending: boolean; onChange: (state: "ai_active" | "human_handoff") => void; t: (key: string) => string }) {
  const chat = latest.channel === "web_chat";
  const waiting = waitingForTeam(latest);
  if (!chat && !textReplies && !waiting) return null;
  const aiActive = latest.automationState !== "human_handoff";
  return <><span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", aiActive ? "bg-teal-50 text-teal-700" : "bg-amber-50 text-amber-700")}>{aiActive ? <Bot className="size-3.5" /> : <User className="size-3.5" />}{aiActive ? t("page.automationAiActive") : waiting ? t(chat ? "page.waitingTitle" : "page.textWaitingTitle") : t("page.automationHumanHandoff")}</span>{waiting && chat ? <Button size="sm" onClick={() => onChange("human_handoff")} disabled={pending}>{t("page.joinChat")}</Button> : null}{chat || textReplies ? <Button size="sm" variant="outline" onClick={() => onChange(aiActive ? "human_handoff" : "ai_active")} disabled={pending}>{aiActive ? t("page.takeOver") : t("page.automationResumeAi")}</Button> : null}</>;
}

/**
 * The open conversation's translations (docs/features/translations.md): the line above it with Translate, whether its
 * bubbles show, and a fresh load when a translation arrives, or when one is still on its way two minutes on.
 */
function useThreadTranslations(business: Business | null | undefined, conversationId: string | null, thread: { data?: Thread | undefined; dataUpdatedAt: number }) {
  const queryClient = useQueryClient();
  const businessId = business?.businessId;
  const messages = thread.data?.messages ?? [];
  const locale = thread.data?.translation?.locale ?? null;
  const summary = summarizeTranslations(messages, locale);
  const onItsWay = messages.some((message) => message.translationPending);
  const [shown] = useShowTranslations();
  // Translate, for a conversation from before translation or one whose translation didn't finish.
  const translate = useTranslateRequest(
    conversationId ?? undefined,
    (id) => requestJson<{ queued: boolean }>(`/api/messages?businessId=${encodeURIComponent(businessId!)}`, { method: "PATCH", body: JSON.stringify({ conversationId: id, action: "translate" }) }),
    () => queryClient.invalidateQueries({ queryKey: ["messages", businessId, "thread"] }),
  );
  useEffect(() => {
    if (!businessId) return;
    // Translations show only in the open thread, so they refresh it alone.
    return subscribeRealtimeQuery(queryClient, businessId, ["messages", businessId, "thread"], ["message.translated"]);
  }, [businessId, queryClient]);
  // One still on its way two minutes after the thread loaded didn't come: the thread loads again then, and the server,
  // by its own clock, offers Translate for it.
  useEffect(() => {
    if (!onItsWay || !businessId || !conversationId) return;
    const timer = window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["messages", businessId, "thread", conversationId] }), MESSAGE_TRANSLATION_WAIT_MS + 5_000);
    return () => window.clearTimeout(timer);
  }, [onItsWay, thread.dataUpdatedAt, businessId, conversationId, queryClient]);
  return {
    bar: { canTranslate: canRequestTranslation(business?.role) && Boolean(thread.data?.translation?.requestable), locale, onTranslate: translate.translate, summary, translating: translate.translating },
    shown,
    // "Translating…" shows only in a conversation that has translations, so one in the business's language looks as it always has.
    showPending: summary.target !== null,
  };
}

export function LiveMessagesSurface() {
  const { i18n, t } = useTranslation(["messages", "receptionists"]);
  const telemetry = useTelemetry();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // A channel, or Archived: the archived conversations of every channel, which the others leave out.
  const [listFilter, setListFilter] = useState<"all" | "web_chat" | "sms" | "archived">("all");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const { business } = useActiveBusiness();
  // Archiving hides a conversation from the whole team, so the server lets only owners and admins do it.
  const canArchive = business ? ["business_owner", "business_admin"].includes(business.role) : false;
  const query = search.trim();
  const archivedList = listFilter === "archived";
  // With several receptionists each conversation says which one answered, and the list filters by it.
  const { receptionists } = useReceptionistChoices(business?.businessId);
  const several = receptionists.length > 1;
  const [receptionistId] = useReceptionistFilter();
  // Both keys sit under ["messages", businessId], so realtime and mutation invalidations refresh the list and the open thread.
  const latestMessages = useInfiniteQuery({
    queryKey: ["messages", business?.businessId, "list", listFilter, query, receptionistId],
    queryFn: ({ pageParam }) => requestJson<MessagesPage>(`/api/messages?limit=${PAGE_SIZE}&offset=${pageParam}&channel=${archivedList ? "all" : listFilter}&search=${encodeURIComponent(query)}${archivedList ? "&archived=true" : ""}${receptionistQuery(receptionistId)}`),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => lastPage.hasNext ? pages.length * PAGE_SIZE : undefined,
    // Keeps the open thread visible while a new search or filter loads.
    placeholderData: keepPreviousData,
    enabled: Boolean(business),
  });
  const thread = useQuery({
    queryKey: ["messages", business?.businessId, "thread", selectedId],
    queryFn: () => requestJson<Thread>(`/api/messages?conversationId=${encodeURIComponent(selectedId!)}`),
    enabled: Boolean(business && selectedId),
  });
  const translations = useThreadTranslations(business, selectedId, thread);
  // A refusal means the conversation changed since it loaded, such as a website chat that closed or a contact who texted STOP: show it as it is now.
  const refreshAfterRefusal = (error: unknown) => {
    if (refusalKey(error)) void queryClient.invalidateQueries({ queryKey: ["messages", business?.businessId] });
  };
  const send = useMutation({
    mutationFn: async () => {
      if (!business || !selected) return;
      await requestJson(`/api/messages?businessId=${encodeURIComponent(business.businessId)}`, { method: "POST", body: JSON.stringify({ conversationId: selectedId, body: draft.trim(), channel: selected.channel }) });
    },
    onSuccess: async () => {
      if (business && selectedId && selected) telemetry.track("web.messages.reply_sent", { businessId: business.businessId, conversationId: selectedId, channel: selected.channel });
      setDraft("");
      await queryClient.invalidateQueries({ queryKey: ["messages", business?.businessId] });
    },
    onError: (error) => {
      toast.error(t(refusalKey(error) ?? "page.sendFailed"));
      refreshAfterRefusal(error);
    },
  });
  const toggleAutomation = useMutation({
    mutationFn: async (state: "ai_active" | "human_handoff") => {
      if (!business || !selectedId) return;
      await requestJson(`/api/messages?businessId=${encodeURIComponent(business.businessId)}`, { method: "PATCH", body: JSON.stringify({ conversationId: selectedId, automationState: state }) });
    },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["messages", business?.businessId] }); },
    onError: (error) => {
      toast.error(t(errorCode(error) === "chat_closed" ? "page.closedTakeOverRefused" : "page.automationUpdateFailed"));
      refreshAfterRefusal(error);
    },
  });
  const setArchived = useMutation({
    mutationFn: ({ conversationId, archived }: { conversationId: string; archived: boolean }) => requestJson<{ archivedAt: string | null }>(`/api/messages?businessId=${encodeURIComponent(business!.businessId)}`, { method: "PATCH", body: JSON.stringify({ conversationId, action: archived ? "archive" : "restore" }) }),
    onSuccess: async (_, { conversationId, archived }) => {
      toast.success(t(archived ? "page.archive.done" : "page.archive.restored"));
      // The conversation leaves the list it was on, which mustn't show it from its cache while it reloads.
      queryClient.setQueriesData<InfiniteData<MessagesPage>>({ queryKey: ["messages", business?.businessId, "list"] }, (data) => data && { ...data, pages: data.pages.map((page) => ({ ...page, messages: page.messages.filter((row) => row.conversationId !== conversationId) })) });
      setSelectedId((current) => current === conversationId ? null : current);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["messages", business?.businessId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    },
    onError: (_, { archived }) => { toast.error(t(archived ? "page.archive.failed" : "page.archive.restoreFailed")); },
  });

  useEffect(() => {
    if (!business?.businessId) return;
    return subscribeRealtimeQuery(queryClient, business?.businessId, ["messages", business?.businessId], ["message.upserted", "message.deliveryUpdated", "conversation.updated"]);
  }, [business?.businessId, queryClient]);

  const conversations = useMemo(() => {
    // Offset pages can overlap when a new message moves a conversation up between page loads; keep the newer, earlier row.
    const latestByConversation = new Map<string, Message>();
    for (const latest of (latestMessages.data?.pages ?? []).flatMap((page) => page.messages)) if (!latestByConversation.has(latest.conversationId)) latestByConversation.set(latest.conversationId, latest);
    return [...latestByConversation.values()].map((latest) => conversationOf(latest, i18n.language, t));
  }, [latestMessages.data, i18n.language, t]);
  const selectedMessages = thread.data?.messages ?? [];
  const threadLatest = selectedMessages.at(-1);
  // A conversation opened from another, such as a visitor's newer chat, may not be on a loaded page of the list.
  const selected = conversations.find((conversation) => conversation.id === selectedId) ?? (threadLatest?.conversationId === selectedId ? conversationOf(threadLatest, i18n.language, t) : null);
  const selectedWaiting = selected ? waitingForTeam(selected.latest) : false;
  // A text conversation the team has while the receptionist answers texts: it answers again on Resume AI, or 12 hours on.
  const textReplies = thread.data?.textReplies === true;
  const selectedTextTeam = textReplies && selected?.latest.automationState === "human_handoff" && !selectedWaiting;
  const selectedClosed = selected ? closedChat(selected.latest) : false;
  const selectedArchivedAt = selected?.latest.archivedAt ?? null;
  const newerConversationId = selectedClosed ? thread.data?.newerConversationId ?? null : null;
  // Replies outside website chats go by text, voice messages included: why a text can't reach this contact, if it can't.
  const selectedSmsHold = selected && selected.channel !== "web_chat" ? thread.data?.smsReplyHold ?? null : null;
  const replyBlocked = selectedClosed || selectedSmsHold !== null;

  function openConversation(conversationId: string, channel: string) {
    if (business) telemetry.track("web.messages.thread_opened", { businessId: business.businessId, conversationId, channel });
    setSelectedId(conversationId);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.trim() && !replyBlocked) send.mutate();
  }

  // On phones the page has no top padding (layout/main.tsx); pt-2 keeps the list and the open chat off the sidebar button.
  return (
    <section className="flex h-full min-w-0 gap-6 pt-2 md:pt-0">
      <div className={cn("flex min-w-0 w-full flex-col gap-3 sm:w-56 lg:w-72 2xl:w-80", selected && "hidden sm:flex")}>
        <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-3 bg-background px-4 pb-2 sm:static sm:z-auto sm:mx-0 sm:p-0">
          <PageHeader className="py-0" title={t("page.title")} />
          <div className="flex flex-wrap items-center gap-1">
            {(["all", "web_chat", "sms", "archived"] as const).map((key) => <Button key={key} size="sm" variant={listFilter === key ? "secondary" : "ghost"} className="px-2.5 text-xs" onClick={() => setListFilter(key)}>{key === "all" ? t("page.filterAll") : key === "web_chat" ? t("page.filterWeb") : key === "sms" ? t("page.filterSms") : t("page.filterArchived")}</Button>)}
          </div>
          <ReceptionistFilter businessId={business?.businessId} className="w-full" size="sm" />
          <div className="relative"><SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label={t("page.searchPlaceholder")} className="pl-10" onChange={(event) => setSearch(event.target.value)} placeholder={t("page.searchPlaceholder")} value={search} /></div>
        </div>
        <div className="-mx-3 no-scrollbar h-full overflow-y-auto p-3">
          {conversations.map((conversation) => <div key={conversation.id}><button className={cn("group flex w-full rounded-md px-2 py-2 text-start text-sm hover:bg-accent hover:text-accent-foreground", selectedId === conversation.id && "bg-muted")} onClick={() => openConversation(conversation.id, conversation.channel)} type="button"><div className="flex w-full gap-2"><Avatar><AvatarFallback className="ph-mask">{initials(conversation.latest.visitorName ?? conversation.latest.contactName, conversation.displayName)}</AvatarFallback></Avatar><div className="min-w-0 flex-1"><div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2"><span className="ph-mask truncate font-semibold">{conversation.displayName}</span><span className="text-[11px] text-muted-foreground">{listTime(conversation.latest.createdAt, i18n.language, t)}</span></div><span className="ph-mask line-clamp-2 text-muted-foreground">{conversation.latest.body || (conversation.latest.mediaType ? t(isTextPicture(conversation.latest.mediaType) ? "page.attachmentPreviewPhoto" : "page.attachmentPreviewDocument") : t("page.emptyPreview"))}</span>{several && !receptionistId && conversation.latest.receptionistName ? <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{conversation.latest.receptionistName}</span> : null}{closedChat(conversation.latest) ? <span className="mt-1 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{t("page.closedBadge")}</span> : waitingForTeam(conversation.latest) ? <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700"><User className="size-3" />{t("page.waitingBadge")}</span> : null}</div>{conversation.channel === "web_chat" ? <span className="mt-0.5 flex size-4 items-center justify-center rounded-full bg-primary/10 text-primary" title="Web chat"><Bot className="size-3" /></span> : null}</div></button><Separator className="my-1" /></div>)}
          {archivedList && latestMessages.isSuccess && !latestMessages.isPlaceholderData && conversations.length === 0 ? <p className="px-2 py-6 text-center text-sm text-muted-foreground">{t("page.archive.empty")}</p> : null}
          {latestMessages.hasNextPage ? <Button className="w-full" loading={latestMessages.isFetchingNextPage} onClick={() => void latestMessages.fetchNextPage()} size="sm" variant="ghost">{t("page.loadMore")}</Button> : null}
        </div>
      </div>
      <div className={cn("hidden min-w-0 w-full flex-1 flex-col border bg-background sm:flex sm:rounded-md", selected && "flex")}>
        {selected ? <><div className="flex flex-wrap items-center gap-3 border-b p-4"><Button className="sm:hidden" onClick={() => setSelectedId(null)} size="icon-sm" variant="ghost"><ArrowLeft /></Button><Avatar><AvatarFallback className="ph-mask">{initials(selected.latest.visitorName ?? selected.latest.contactName, selected.displayName)}</AvatarFallback></Avatar><div className="min-w-0"><p className="ph-mask truncate font-semibold">{selected.displayName}</p><p className="ph-mask truncate text-sm text-muted-foreground">{conversationSubtitle(selected.latest, t)}</p>{several && selected.latest.receptionistName ? <p className="truncate text-xs text-muted-foreground">{t("receptionists:record.line", { name: selected.latest.receptionistName })}</p> : null}</div><div className="ml-auto flex flex-wrap items-center justify-end gap-2">{selectedClosed ? <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">{t("page.closedBadge")}</span> : <AutomationControls latest={selected.latest} onChange={(state) => toggleAutomation.mutate(state)} pending={toggleAutomation.isPending} t={t} textReplies={textReplies} />}{canArchive ? selectedArchivedAt ? <Button disabled={setArchived.isPending} onClick={() => setArchived.mutate({ conversationId: selected.id, archived: false })} size="sm" variant="outline"><ArchiveRestore data-icon="inline-start" />{t("page.archive.restore")}</Button> : <Button onClick={() => setArchiveOpen(true)} size="sm" variant="outline"><Archive data-icon="inline-start" />{t("page.archive.action")}</Button> : null}</div></div>{selectedArchivedAt ? <p className="border-b bg-muted px-4 py-2 text-xs text-muted-foreground">{t("page.archive.archivedOn", { date: formatDateTime(selectedArchivedAt, i18n.language, { year: "numeric", month: "short", day: "numeric" }) })}</p> : null}<div role="status">{selectedClosed ? <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-xs text-muted-foreground"><p>{t(newerConversationId ? "page.closedNewerDescription" : "page.closedDescription")}</p>{newerConversationId ? <Button onClick={() => openConversation(newerConversationId, "web_chat")} size="sm" variant="outline">{t("page.openNewerChat")}</Button> : null}</div> : selectedWaiting && !(selected.latest.channel === "sms" && selectedSmsHold) ? <p className="border-b bg-amber-50 px-4 py-2 text-xs text-amber-800">{t(selected.latest.channel === "sms" ? "page.textWaitingDescription" : "page.waitingDescription")}</p> : selectedSmsHold ? <p className="border-b bg-muted px-4 py-2 text-xs text-muted-foreground">{t(smsHoldKeys[selectedSmsHold])}</p> : selectedTextTeam ? <p className="border-b bg-muted px-4 py-2 text-xs text-muted-foreground">{t("page.textTeamDescription")}</p> : null}</div><TranslationBar className="border-b px-4 py-2" {...translations.bar} /><div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">{selectedMessages.map((message) => <MessageBubble businessId={business?.businessId} key={message.id} locale={i18n.language} message={message} showPending={translations.showPending} showTranslation={translations.shown} t={(key, options) => t(key, options ?? {})} />)}</div><form className="flex gap-2 border-t p-4" onSubmit={submit}><Input className="h-11" disabled={replyBlocked} onChange={(event) => setDraft(event.target.value)} placeholder={selectedClosed ? t("page.closedComposerPlaceholder") : selectedSmsHold ? t("page.smsHoldPlaceholder") : selected.channel === "web_chat" ? t("page.composerPlaceholderWeb") : t("page.composerPlaceholderSms")} value={draft} /><Button aria-label={t("page.send")} disabled={!draft.trim() || replyBlocked} loading={send.isPending} size="icon-lg" type="submit"><SendHorizontal /></Button></form></> : <div className="m-auto p-8 text-center text-sm text-muted-foreground">{t("page.selectConversation")}</div>}
      </div>
      <ConfirmActionDialog cancelLabel={t("page.archive.cancel")} confirmLabel={t("page.archive.confirm")} description={t("page.archive.description")} onConfirm={async () => { if (selected) await setArchived.mutateAsync({ conversationId: selected.id, archived: true }); }} onOpenChange={(open) => { if (!setArchived.isPending) setArchiveOpen(open); }} open={archiveOpen} pending={setArchived.isPending} title={t("page.archive.title")} />
    </section>
  );
}
