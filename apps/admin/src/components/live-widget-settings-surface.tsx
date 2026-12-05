"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { Check, Copy, Globe, Palette, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isInterfaceLocale, widgetEmbedSnippet, widgetTalkSnippet, type InterfaceLocale } from "@lobbystack/shared";

import { requestJson } from "@/lib/request-json";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { LiveNotificationSettingsSurface } from "./live-notification-settings-surface";
import { EntryPointReceptionist } from "./receptionists/entry-point-receptionist";
import { useReceptionistChoices, type ReceptionistOption } from "./receptionists/receptionist-choices";
import { entryPointErrorMessage, isEntryPointError } from "./receptionists/receptionist-errors";
import { PageSurface } from "./page-surface";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { intlLocale } from "@/lib/locale";


/** Languages the widget interface can be forced to, with their settings label keys. */
const WIDGET_LOCALE_OPTIONS: Array<{ value: InterfaceLocale; labelKey: string }> = [
  { value: "en", labelKey: "widget.locales.english" },
  { value: "fr", labelKey: "widget.locales.french" },
  { value: "es", labelKey: "widget.locales.spanish" },
  { value: "sr", labelKey: "widget.locales.serbian" },
];
type WidgetKeyConfig = { color?: string; position?: "bottom-right" | "bottom-left" | "bottom-center"; title?: string; subtitle?: string; greeting?: string; localeOverride?: InterfaceLocale; leadForm?: { enabled?: boolean; requirePhone?: boolean; requireEmail?: boolean; showBeforeChat?: boolean }; liveChat?: { enabled: boolean } };
// `key` is null for revoked keys and for keys created before keys were kept.
// receptionistId names who answers the key's chats (the default receptionist unless the owner picked another).
type WidgetKeyRecord = { id: string; key: string | null; label: string | null; status: "active" | "disabled" | "revoked"; allowedOrigins: string[]; config: WidgetKeyConfig; lastUsedAt: string | null; createdAt: string; receptionistId?: string | null };
type WidgetKeySave = { id: string; label: string; allowedOrigins: string[]; config: WidgetKeyConfig; receptionistId?: string };
type KeysResponse = { keys: WidgetKeyRecord[] };
type CreatedKey = { id: string; key: string } | null;
const DEFAULT_COLOR = "#0f766e";

function originsFromText(value: string): string[] {
  return value.split(/\s*[\n,]\s*/).map((item) => item.trim()).filter(Boolean);
}

// The origins field is a single-line input, which strips newlines, so join with commas.
function originsToText(origins: string[]): string {
  return origins.join(", ");
}

/**
 * defaultOrigin is the website a new key's allowed origins start with, the deployment's own address
 * (APP_BASE_URL's origin), which the owner can change. Empty leaves the field empty.
 */
export function LiveWidgetSettingsSurface({ defaultOrigin = "" }: { defaultOrigin?: string } = {}) {
  const { i18n, t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const [label, setLabel] = useState("");
  const [origins, setOrigins] = useState(defaultOrigin);
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [position, setPosition] = useState<"bottom-right" | "bottom-left" | "bottom-center">("bottom-right");
  const [leadEnabled, setLeadEnabled] = useState(false);
  const [leadRequireEmail, setLeadRequireEmail] = useState(false);
  const [leadRequirePhone, setLeadRequirePhone] = useState(false);
  const [leadShowBeforeChat, setLeadShowBeforeChat] = useState(false);
  const [liveChatEnabled, setLiveChatEnabled] = useState(false);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [greeting, setGreeting] = useState("");
  const [localeOverride, setLocaleOverride] = useState<"" | InterfaceLocale>("");
  // Null, or the default receptionist, leaves a new key with whoever is the default.
  const [receptionistId, setReceptionistId] = useState<string | null>(null);
  const [createdKey, setCreatedKey] = useState<CreatedKey>(null);
  const [copied, setCopied] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const { businesses, business } = useActiveBusiness();
  const billing = useQuery({ queryKey: ["billing", business?.businessId], queryFn: () => requestJson<{ widgetIssuanceEnabled?: boolean }>(`/api/billing?businessId=${encodeURIComponent(business!.businessId)}`), enabled: Boolean(business?.businessId) });
  const keys = useQuery({ queryKey: ["widget-keys", business?.businessId], queryFn: () => requestJson<KeysResponse>(`/api/widget-keys?businessId=${encodeURIComponent(business!.businessId)}`), enabled: Boolean(business?.businessId) });
  // With several receptionists each key names who answers its chats.
  const { receptionists } = useReceptionistChoices(business?.businessId);
  const defaultReceptionistId = receptionists.find((receptionist) => receptionist.isDefault)?.id ?? null;

  const create = useMutation({
    mutationFn: async () => await requestJson<{ key: { id: string; key: string } }>(`/api/widget-keys?businessId=${encodeURIComponent(business!.businessId)}`, {
      method: "POST",
      body: JSON.stringify({ ...(label.trim() ? { label: label.trim() } : {}), allowedOrigins: originsFromText(origins), config: { color, position, ...(title.trim() ? { title: title.trim() } : {}), ...(subtitle.trim() ? { subtitle: subtitle.trim() } : {}), ...(greeting.trim() ? { greeting: greeting.trim() } : {}), ...(localeOverride ? { localeOverride } : {}), leadForm: { enabled: leadEnabled, requireEmail: leadRequireEmail, requirePhone: leadRequirePhone, showBeforeChat: leadShowBeforeChat }, liveChat: { enabled: liveChatEnabled } }, ...(receptionistId && receptionistId !== defaultReceptionistId ? { receptionistId } : {}) }),
    }),
    onSuccess: async (result) => {
      setCreatedKey(result.key);
      setLabel(""); setOrigins(defaultOrigin); setCopied(false); setReceptionistId(null);
      setColor(DEFAULT_COLOR); setPosition("bottom-right"); setTitle(""); setSubtitle(""); setGreeting(""); setLocaleOverride("");
      setLeadEnabled(false); setLeadRequireEmail(false); setLeadRequirePhone(false); setLeadShowBeforeChat(false); setLiveChatEnabled(false);
      await queryClient.invalidateQueries({ queryKey: ["widget-keys", business?.businessId] });
    },
    meta: { inlineError: true },
  });

  const patch = useMutation({
    mutationFn: async (input: WidgetKeySave) => await requestJson(`/api/widget-keys?businessId=${encodeURIComponent(business!.businessId)}&id=${encodeURIComponent(input.id)}`, { method: "PATCH", body: JSON.stringify({ label: input.label, allowedOrigins: input.allowedOrigins, config: input.config, ...(input.receptionistId ? { receptionistId: input.receptionistId } : {}) }) }),
    onMutate: () => setSavedId(null),
    onSuccess: async (_result, input) => {
      setSavedId(input.id);
      await queryClient.invalidateQueries({ queryKey: ["widget-keys", business?.businessId] });
    },
    meta: { inlineError: true },
  });

  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "active" | "disabled" | "revoked" }) => await requestJson(`/api/widget-keys?businessId=${encodeURIComponent(business!.businessId)}&id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: async () => await queryClient.invalidateQueries({ queryKey: ["widget-keys", business?.businessId] }),
  });

  const rows = keys.data?.keys ?? [];
  const embedOrigin = typeof window !== "undefined" ? window.location.origin : "";
  const issuanceEnabled = billing.data?.widgetIssuanceEnabled === true;

  return (
    <PageSurface title={t("widget.title")}>
      {createdKey ? (
        <Card className="border-border bg-muted/30">
          <CardHeader><CardTitle className="flex items-center gap-2 text-foreground"><Check className="size-5" />{t("widget.created.title")}</CardTitle><CardDescription>{t("widget.created.description")}</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded-lg bg-foreground px-3 py-2 text-sm text-primary-foreground">{createdKey.key}</code>
              <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(createdKey.key); setCopied(true); }}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? t("widget.created.copied") : t("widget.created.copy")}</Button>
              <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(widgetEmbedSnippet(embedOrigin, createdKey.key)); setCopied(true); }}>{t("widget.created.copySnippet")}</Button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-foreground p-3 text-xs text-background" dir="ltr">{widgetEmbedSnippet(embedOrigin, createdKey.key)}</pre>
            <p className="text-sm text-foreground">{t("widget.created.hint")}</p>
            <TalkSnippet snippet={widgetTalkSnippet(embedOrigin, createdKey.key)} t={t} />
            <Button variant="ghost" size="sm" onClick={() => setCreatedKey(null)}>{t("widget.created.done")}</Button>
          </CardContent>
        </Card>
      ) : null}

      {issuanceEnabled ? (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Plus className="size-5 text-muted-foreground" />{t("widget.create.title")}</CardTitle><CardDescription>{t("widget.create.description")}</CardDescription></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-2 text-sm font-medium sm:col-span-2">{t("widget.fields.label")}<input className="min-h-11 w-full rounded-xl border border-border px-3 font-normal" value={label} onChange={(event) => setLabel(event.target.value)} placeholder={t("widget.fields.labelPlaceholder")} /></label>
            <label className="space-y-2 text-sm font-medium sm:col-span-2">{t("widget.fields.origins")}<input className="min-h-11 w-full rounded-xl border border-border px-3 font-normal" value={origins} onChange={(event) => setOrigins(event.target.value)} placeholder="https://example.com, https://www.example.com" /></label>
            <label className="space-y-2 text-sm font-medium">{t("widget.fields.color")}<div className="flex items-center gap-2"><input className="h-11 w-16 rounded-xl border p-1" type="color" value={color} onChange={(event) => setColor(event.target.value)} /><span className="text-sm text-muted-foreground">{color}</span></div></label>
            <label className="space-y-2 text-sm font-medium">{t("widget.fields.position")}<select className="min-h-11 w-full rounded-xl border border-border bg-background px-3 font-normal" value={position} onChange={(event) => setPosition(event.target.value as typeof position)}><option value="bottom-right">{t("widget.positions.bottomRight")}</option><option value="bottom-left">{t("widget.positions.bottomLeft")}</option><option value="bottom-center">{t("widget.positions.bottomCenter")}</option></select></label>
            <label className="space-y-2 text-sm font-medium">{t("widget.fields.title")}<input className="min-h-11 w-full rounded-xl border border-border px-3 font-normal" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("widget.fields.titlePlaceholder")} /></label>
            <label className="space-y-2 text-sm font-medium">{t("widget.fields.subtitle")}<input className="min-h-11 w-full rounded-xl border border-border px-3 font-normal" value={subtitle} onChange={(event) => setSubtitle(event.target.value)} placeholder={t("widget.fields.subtitlePlaceholder")} /></label>
            <label className="space-y-2 text-sm font-medium sm:col-span-2">{t("widget.fields.greeting")}<textarea className="min-h-20 w-full rounded-xl border border-border p-3 font-normal" value={greeting} onChange={(event) => setGreeting(event.target.value)} placeholder={t("widget.fields.greetingPlaceholder")} /></label>
            <label className="space-y-2 text-sm font-medium">{t("widget.fields.localeOverride")}<select className="min-h-11 w-full rounded-xl border border-border bg-background px-3 font-normal" value={localeOverride} onChange={(event) => setLocaleOverride(event.target.value as typeof localeOverride)}><option value="">{t("widget.locales.visitor")}</option>{WIDGET_LOCALE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{t(option.labelKey)}</option>)}</select></label>
            <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2"><input className="size-4" type="checkbox" checked={leadEnabled} onChange={(event) => setLeadEnabled(event.target.checked)} />{t("widget.fields.leadEnabled")}</label>
            {leadEnabled ? <div className="grid gap-2 sm:col-span-2 sm:grid-cols-3"><label className="flex items-center gap-2 text-sm"><input className="size-4" type="checkbox" checked={leadRequireEmail} onChange={(event) => setLeadRequireEmail(event.target.checked)} />{t("widget.fields.requireEmail")}</label><label className="flex items-center gap-2 text-sm"><input className="size-4" type="checkbox" checked={leadRequirePhone} onChange={(event) => setLeadRequirePhone(event.target.checked)} />{t("widget.fields.requirePhone")}</label><label className="flex items-center gap-2 text-sm"><input className="size-4" type="checkbox" checked={leadShowBeforeChat} onChange={(event) => setLeadShowBeforeChat(event.target.checked)} />{t("widget.fields.showBeforeChat")}</label></div> : null}
            <label className="flex items-start gap-2 text-sm font-medium sm:col-span-2"><input className="mt-0.5 size-4" type="checkbox" checked={liveChatEnabled} onChange={(event) => setLiveChatEnabled(event.target.checked)} /><span>{t("widget.fields.liveChat")}<span className="block text-xs font-normal text-muted-foreground">{t("widget.fields.liveChatHint")}</span></span></label>
            {receptionists.length > 1 ? <div className="sm:col-span-2"><WidgetKeyReceptionist receptionists={receptionists} value={receptionistId} onChange={setReceptionistId} t={t} /></div> : null}
            <div className="sm:col-span-2"><Button loading={create.isPending} disabled={!business || !origins.trim()} onClick={() => create.mutate()}>{t("widget.create.action")}</Button>{create.isError ? <p className="mt-2 text-sm text-destructive">{isEntryPointError(create.error) ? entryPointErrorMessage(create.error, t) : create.error.message}</p> : null}</div>
          </CardContent>
        </Card>
      ) : billing.isSuccess ? (
        <Alert>
          <AlertTitle>{t("widget.restricted.title")}</AlertTitle>
          <AlertDescription>{t("widget.restricted.description")}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2"><Globe className="size-5 text-muted-foreground" />{t("widget.keys.title")}</CardTitle>
            <CardDescription>{business?.name ?? t("widget.keys.fallbackBusiness")}</CardDescription>
          </div>
          <Button variant="ghost" onClick={() => void keys.refetch()}><RefreshCw className="size-4" />{t("widget.keys.refresh")}</Button>
        </CardHeader>
        <CardContent>
          {businesses.isLoading || keys.isLoading ? <p className="py-12 text-center text-sm text-muted-foreground">{t("widget.keys.loading")}</p> : null}
          {businesses.isError || keys.isError ? <p className="py-12 text-center text-sm text-destructive">{t("widget.keys.unavailable")}</p> : null}
          {!keys.isLoading && !keys.isError ? <div className="space-y-3">
            {rows.length ? rows.map((row) => <WidgetKeyEditor key={row.id} row={row} receptionists={receptionists} onSave={(input) => patch.mutate(input)} onStatus={(status) => setStatus.mutate({ id: row.id, status })} busy={patch.isPending || setStatus.isPending} saved={savedId === row.id} embedOrigin={embedOrigin} locale={i18n.resolvedLanguage ?? i18n.language} t={t} />) : <p className="py-12 text-center text-sm text-muted-foreground">{t("widget.keys.empty")}</p>}
            {patch.isError ? <p className="text-sm text-destructive">{isEntryPointError(patch.error) ? entryPointErrorMessage(patch.error, t) : patch.error.message}</p> : null}
            {setStatus.isError ? <p className="text-sm text-destructive">{setStatus.error.message}</p> : null}
          </div> : null}
        </CardContent>
      </Card>
      <LiveNotificationSettingsSurface widgetOnly />
    </PageSurface>
  );
}

/** Who answers a widget key's chats, and what the choice does. */
function WidgetKeyReceptionist({ receptionists, value, onChange, disabled = false, t }: { receptionists: ReceptionistOption[]; value: string | null | undefined; onChange: (receptionistId: string) => void; disabled?: boolean; t: TFunction<"settings"> }) {
  const defaultName = receptionists.find((receptionist) => receptionist.isDefault)?.name ?? "";
  return <EntryPointReceptionist disabled={disabled} hint={t("widget.fields.receptionistHint", { name: defaultName })} label={t("widget.fields.receptionist")} onChange={onChange} receptionists={receptionists} value={value} />;
}

/** A script tag to put on a website, with its copy button. */
function WidgetSnippet({ title, hint, snippet, copyLabel, t }: { title: string; hint?: string; snippet: string; copyLabel: string; t: TFunction<"settings"> }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* The words take the room beside the button, which wraps below them only on a narrow screen. */}
        <div className="min-w-0 flex-1 basis-64 space-y-0.5">
          <p className="text-sm font-medium">{title}</p>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(snippet); setCopied(true); }}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? t("widget.keys.snippetCopied") : copyLabel}</Button>
      </div>
      <pre className="overflow-x-auto rounded-xl bg-muted p-3 text-xs" dir="ltr">{snippet}</pre>
    </div>
  );
}

/** The second snippet: only the Talk button, which starts a call in the visitor's browser, without the chat. */
function TalkSnippet({ snippet, t }: { snippet: string; t: TFunction<"settings"> }) {
  return <WidgetSnippet title={t("widget.keys.talkSnippet")} hint={t("widget.keys.talkSnippetHint")} snippet={snippet} copyLabel={t("widget.keys.copyTalkSnippet")} t={t} />;
}

function WidgetKeyEditor({ row, receptionists, onSave, onStatus, busy, saved, embedOrigin, locale, t }: { row: WidgetKeyRecord; receptionists: ReceptionistOption[]; onSave: (input: WidgetKeySave) => void; onStatus: (status: "active" | "disabled" | "revoked") => void; busy: boolean; saved: boolean; embedOrigin: string; locale: string; t: TFunction<"settings"> }) {
  const [label, setLabel] = useState(row.label ?? "");
  const [origins, setOrigins] = useState(originsToText(row.allowedOrigins));
  const [config, setConfig] = useState<WidgetKeyConfig>(row.config);
  // Sent with Save only when the owner picked a receptionist other than the one answering now (a key that names nobody has the default).
  const [receptionistId, setReceptionistId] = useState<string | null>(row.receptionistId ?? null);
  const answering = row.receptionistId ?? receptionists.find((receptionist) => receptionist.isDefault)?.id ?? null;
  return (
    <article className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Palette className="size-4 text-muted-foreground" />
          <p className="font-semibold">{row.label ?? t("widget.keys.untitled")}</p>
          <Badge variant={row.status === "active" ? "default" : row.status === "disabled" ? "secondary" : "destructive"}>{t(`widget.status.${row.status}`)}</Badge>
        </div>
        <div className="flex items-center gap-2">
          {row.status === "active" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => onStatus("disabled")}>{t("widget.keys.pause")}</Button> : row.status === "disabled" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => onStatus("active")}>{t("widget.keys.resume")}</Button> : null}
          {row.status !== "revoked" ? <Button size="sm" variant="destructive" disabled={busy} onClick={() => { if (window.confirm(t("widget.keys.revokeConfirm"))) onStatus("revoked"); }}><Trash2 className="size-4" />{t("widget.keys.revoke")}</Button> : null}
        </div>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {/* Full width, as in the form above: the origins label is a sentence long, and side by side it would push its field below the label's. */}
        <label className="space-y-1.5 text-sm font-medium sm:col-span-2">{t("widget.fields.label")}<input className="min-h-10 w-full rounded-xl border border-border px-3 font-normal" value={label} onChange={(event) => setLabel(event.target.value)} /></label>
        <label className="space-y-1.5 text-sm font-medium sm:col-span-2">{t("widget.fields.origins")}<input className="min-h-10 w-full rounded-xl border border-border px-3 font-normal" value={origins} onChange={(event) => setOrigins(event.target.value)} /></label>
        <label className="space-y-1.5 text-sm font-medium">{t("widget.fields.color")}<div className="flex items-center gap-2"><input className="h-10 w-14 rounded-xl border p-1" type="color" value={config.color ?? DEFAULT_COLOR} onChange={(event) => setConfig({ ...config, color: event.target.value })} /><span className="text-xs text-muted-foreground">{config.color ?? DEFAULT_COLOR}</span></div></label>
        <label className="space-y-1.5 text-sm font-medium">{t("widget.fields.position")}<select className="min-h-10 w-full rounded-xl border border-border bg-background px-3 font-normal" value={config.position ?? "bottom-right"} onChange={(event) => setConfig({ ...config, position: event.target.value as NonNullable<WidgetKeyConfig["position"]> })}><option value="bottom-right">{t("widget.positions.bottomRight")}</option><option value="bottom-left">{t("widget.positions.bottomLeft")}</option><option value="bottom-center">{t("widget.positions.bottomCenter")}</option></select></label>
        <label className="space-y-1.5 text-sm font-medium">{t("widget.fields.title")}<input className="min-h-10 w-full rounded-xl border border-border px-3 font-normal" value={config.title ?? ""} onChange={(event) => setConfig({ ...config, title: event.target.value })} /></label>
        <label className="space-y-1.5 text-sm font-medium">{t("widget.fields.subtitle")}<input className="min-h-10 w-full rounded-xl border border-border px-3 font-normal" value={config.subtitle ?? ""} onChange={(event) => setConfig({ ...config, subtitle: event.target.value })} /></label>
        <label className="space-y-1.5 text-sm font-medium sm:col-span-2">{t("widget.fields.greeting")}<textarea className="min-h-16 w-full rounded-xl border border-border p-2 font-normal" value={config.greeting ?? ""} onChange={(event) => setConfig({ ...config, greeting: event.target.value })} /></label>
        <label className="space-y-1.5 text-sm font-medium">{t("widget.fields.localeOverride")}<select className="min-h-10 w-full rounded-xl border border-border bg-background px-3 font-normal" value={config.localeOverride ?? ""} onChange={(event) => { const next = { ...config }; if (isInterfaceLocale(event.target.value)) next.localeOverride = event.target.value; else delete next.localeOverride; setConfig(next); }}><option value="">{t("widget.locales.visitor")}</option>{WIDGET_LOCALE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{t(option.labelKey)}</option>)}</select></label>
        <p className="text-xs text-muted-foreground sm:col-span-2">{t("widget.keys.appearanceHint")}</p>
        <div className="space-y-2 text-sm sm:col-span-2"><p className="font-medium">{t("widget.leadCapture.title")}</p><div className="flex flex-wrap gap-x-4 gap-y-2"><label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(config.leadForm?.enabled)} onChange={(event) => setConfig({ ...config, leadForm: { ...config.leadForm, enabled: event.target.checked } })} />{t("widget.leadCapture.enabled")}</label><label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(config.leadForm?.requireEmail)} onChange={(event) => setConfig({ ...config, leadForm: { enabled: Boolean(config.leadForm?.enabled), ...config.leadForm, requireEmail: event.target.checked } })} />{t("widget.fields.requireEmail")}</label><label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(config.leadForm?.requirePhone)} onChange={(event) => setConfig({ ...config, leadForm: { enabled: Boolean(config.leadForm?.enabled), ...config.leadForm, requirePhone: event.target.checked } })} />{t("widget.fields.requirePhone")}</label><label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(config.leadForm?.showBeforeChat)} onChange={(event) => setConfig({ ...config, leadForm: { enabled: Boolean(config.leadForm?.enabled), ...config.leadForm, showBeforeChat: event.target.checked } })} />{t("widget.fields.showBeforeChat")}</label></div></div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2"><input className="mt-0.5" type="checkbox" checked={Boolean(config.liveChat?.enabled)} onChange={(event) => setConfig({ ...config, liveChat: { enabled: event.target.checked } })} /><span className="font-medium">{t("widget.fields.liveChat")}<span className="block text-xs font-normal text-muted-foreground">{t("widget.fields.liveChatHint")}</span></span></label>
        {receptionists.length > 1 && row.status !== "revoked" ? <div className="sm:col-span-2"><WidgetKeyReceptionist disabled={busy} receptionists={receptionists} value={receptionistId} onChange={setReceptionistId} t={t} /></div> : null}
      </div>
      {row.status !== "revoked" ? (
        row.key ? (
          <div className="mt-3 space-y-4">
            <WidgetSnippet title={t("widget.keys.snippet")} snippet={widgetEmbedSnippet(embedOrigin, row.key)} copyLabel={t("widget.created.copySnippet")} t={t} />
            <TalkSnippet snippet={widgetTalkSnippet(embedOrigin, row.key)} t={t} />
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            <p className="text-sm font-medium">{t("widget.keys.snippet")}</p>
            <p className="text-xs text-muted-foreground">{t("widget.keys.noSnippet")}</p>
          </div>
        )
      ) : null}
      <div className="mt-3 flex items-center gap-3">
        <Button size="sm" disabled={busy} onClick={() => onSave({ id: row.id, label: label.trim() || (row.label ?? ""), allowedOrigins: originsFromText(origins), config, ...(receptionistId && receptionistId !== answering ? { receptionistId } : {}) })}>{t("widget.keys.save")}</Button>
        {saved ? <p className="flex items-center gap-1 text-xs text-muted-foreground" role="status"><Check className="size-3.5" />{t("widget.keys.saved")}</p> : null}
        {row.lastUsedAt ? <p className="text-xs text-muted-foreground">{t("widget.keys.lastUsed", { date: new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium" }).format(new Date(row.lastUsedAt)) })}</p> : null}
      </div>
    </article>
  );
}
