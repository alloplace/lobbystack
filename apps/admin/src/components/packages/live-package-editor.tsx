"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pause, Play, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { fillInfoPackageText, INFO_PACKAGE_BODY_MAX_LENGTH, INFO_PACKAGE_LINK_DAYS_MAX, INFO_PACKAGE_NAME_MAX_LENGTH, INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH, INFO_PACKAGE_SUBJECT_MAX_LENGTH, infoPackageTextFor, interfaceLocales, intlLocale, normalizeInterfaceLocale, type InfoPackageAudience, type InfoPackageTranslations, type InterfaceLocale } from "@lobbystack/shared";

import { PageSurface } from "@/components/page-surface";
import { SegmentedChoice } from "@/components/receptionists/audience-field";
import { useReceptionistChoices } from "@/components/receptionists/receptionist-choices";
import { ReceptionistMultiSelect } from "@/components/receptionists/receptionist-multi-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { requestJson } from "@/lib/request-json";
import { PackageItemsField, type DraftItem } from "./package-items-field";
import { packageErrorMessage, TEXT_VARIABLES } from "./package-errors";
import { fetchPackage, fetchPackageSettings, packageListsQueryKey, packageQueryKey, packageSettingsQueryKey, packageUrl, PACKAGES_PATH, type PackageDetail } from "./package-queries";
import { languageName, PackageTranslationsField, type DraftTranslation } from "./package-translations-field";

// A package's editor, /agent/packages/<id>: its name and when the
// receptionist offers it, its files and links, the email's subject and text
// with the same in other languages and a preview in each, how long links
// work, whether files are attached too, and which receptionists offer it
// (docs/features/info-packages.md). As a long
// form it repeats its buttons at the bottom. Owners and admins change it;
// the rest of the team reads it.

type Draft = { name: string; offerWhen: string; audience: InfoPackageAudience; receptionistIds: string[]; emailSubject: string; emailBody: string; translations: DraftTranslation[]; linkDays: string; attachFiles: boolean; items: DraftItem[] };

/** The languages' texts as the server keeps them, in the interface's order, so the order they were added in doesn't count as a change. */
function translationsOf(entries: DraftTranslation[]): InfoPackageTranslations {
  return Object.fromEntries(interfaceLocales.flatMap((locale) => {
    const entry = entries.find((one) => one.locale === locale);
    return entry ? [[locale, { subject: entry.subject, body: entry.body }]] : [];
  }));
}

function draftOf(found: PackageDetail): Draft {
  return {
    name: found.name,
    offerWhen: found.offerWhen,
    audience: found.audience,
    receptionistIds: found.receptionistIds,
    emailSubject: found.emailSubject,
    emailBody: found.emailBody,
    translations: interfaceLocales.flatMap((locale) => {
      const own = found.emailTranslations[locale];
      return own ? [{ locale, subject: own.subject, body: own.body }] : [];
    }),
    linkDays: String(found.linkDays),
    attachFiles: found.attachFiles,
    items: found.items.map((item) => ({ key: item.id, id: item.id, kind: item.kind, displayName: item.displayName, ...(item.url ? { url: item.url } : {}), ...(item.file ? { fileName: item.file.fileName, sizeBytes: item.file.sizeBytes } : {}) })),
  };
}

/** The draft being edited, and the copy of the package it was made from. */
type Editing = { base: PackageDetail; draft: Draft };

/** Whether two drafts hold the same package, as a save would send it. */
function sameContent(left: Draft, right: Draft): boolean {
  return JSON.stringify(patchOf(left, 0)) === JSON.stringify(patchOf(right, 0));
}

/**
 * The draft once a copy of the package arrives: the first one, or a newer one
 * after a refetch (the window regaining focus), a pause or a save in another
 * tab. Edits waiting in the draft are never thrown away. When only the status
 * or the revision moved, they carry over to the new copy. When someone else
 * changed what the draft holds, a draft without edits takes their copy, and
 * one with edits stays on the copy it was made from, so saving it meets the
 * server's conflict instead of overwriting their change.
 */
export function rebaseDraft(current: Editing | null, saved: PackageDetail): Editing {
  if (!current) return { base: saved, draft: draftOf(saved) };
  const fresh = draftOf(saved);
  if (sameContent(draftOf(current.base), fresh)) return { base: saved, draft: current.draft };
  return sameContent(current.draft, draftOf(current.base)) ? { base: saved, draft: fresh } : current;
}

/**
 * The draft once a save answers: the saved copy, plus any file whose upload
 * finished while the save was under way. The fields are locked while it
 * saves, so an upload is the only change that can land meanwhile, and it
 * waits for the next save as a new item.
 */
export function afterSave(current: Editing | null, from: Editing, saved: PackageDetail): Editing {
  const fresh = draftOf(saved);
  const sent = new Set(from.draft.items.map((item) => item.key));
  const added = current ? current.draft.items.filter((item) => !sent.has(item.key) && !item.id) : [];
  return { base: saved, draft: added.length ? { ...fresh, items: [...fresh.items, ...added] } : fresh };
}

function patchOf(draft: Draft, revision: number) {
  return {
    revision,
    name: draft.name,
    offerWhen: draft.offerWhen,
    audience: draft.audience,
    receptionistIds: draft.audience === "selected" ? draft.receptionistIds : [],
    emailSubject: draft.emailSubject,
    emailBody: draft.emailBody,
    emailTranslations: translationsOf(draft.translations),
    linkDays: Number(draft.linkDays),
    attachFiles: draft.attachFiles,
    items: draft.items.map((item) => ({ ...(item.id ? { id: item.id } : item.storageObjectId ? { storageObjectId: item.storageObjectId } : { url: item.url }), displayName: item.displayName })),
  };
}

export function LivePackageEditor({ packageId }: { packageId: string }) {
  const { i18n, t } = useTranslation(["packages", "agent"]);
  const queryClient = useQueryClient();
  const { business, businesses } = useActiveBusiness();
  const businessId = business?.businessId;
  const canManage = business ? ["business_owner", "business_admin"].includes(business.role) : false;
  const query = useQuery({ queryKey: packageQueryKey(businessId, packageId), queryFn: () => fetchPackage(businessId!, packageId), enabled: Boolean(businessId) });
  const settings = useQuery({ queryKey: packageSettingsQueryKey(businessId), queryFn: () => fetchPackageSettings(businessId!), enabled: Boolean(businessId) });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [previewLocale, setPreviewLocale] = useState<InterfaceLocale>(() => normalizeInterfaceLocale(i18n.resolvedLanguage ?? i18n.language) ?? "en");
  const saved = query.data?.package;
  useEffect(() => { if (saved) setEditing((current) => rebaseDraft(current, saved)); }, [saved]);
  const dirty = useMemo(() => Boolean(editing && !sameContent(editing.draft, draftOf(editing.base))), [editing]);

  const refresh = async (next: PackageDetail) => {
    queryClient.setQueryData(packageQueryKey(businessId, packageId), { package: next });
    await queryClient.invalidateQueries({ queryKey: packageListsQueryKey(businessId) });
  };
  // Saved against the revision the draft was made from, and the fields are
  // locked while it saves, so the saved copy is the new draft, with a file
  // that finished uploading meanwhile kept for the next save.
  const save = useMutation({
    mutationFn: async (from: Editing) => (await requestJson<{ package: PackageDetail }>(packageUrl(businessId!, packageId), { method: "PATCH", body: JSON.stringify(patchOf(from.draft, from.base.revision)) })).package,
    onSuccess: async (next, from) => { setEditing((current) => afterSave(current, from, next)); await refresh(next); toast.success(t("toast.saved", { name: next.name })); },
    onError: (error) => { toast.error(packageErrorMessage(error, t)); },
  });
  const act = useMutation({
    mutationFn: async (action: "activate" | "pause") => (await requestJson<{ package: PackageDetail }>(packageUrl(businessId!, packageId), { method: "POST", body: JSON.stringify({ action }) })).package,
    onSuccess: async (next, action) => { await refresh(next); toast.success(t(`toast.${action}`, { name: next.name })); },
    onError: (error) => { toast.error(packageErrorMessage(error, t)); },
  });
  const test = useMutation({
    mutationFn: async (locale: InterfaceLocale | null) => await requestJson<{ sentTo: string }>(`/api/packages/${encodeURIComponent(packageId)}/test?${new URLSearchParams({ businessId: businessId! }).toString()}`, { method: "POST", body: JSON.stringify(locale ? { locale } : {}) }),
    onSuccess: ({ sentTo }) => { toast.success(t("toast.testSent", { email: sentTo })); },
    onError: (error) => { toast.error(packageErrorMessage(error, t)); },
  });

  const title = t("agent:sections.packages.title");
  // The first copy becomes the draft just after it renders, so until then the page is still loading.
  if (businesses.isLoading || (businessId && (query.isPending || (saved && !editing)))) return <PageSurface title={title}><p className="text-sm text-muted-foreground">{t("editor.loading")}</p></PageSurface>;
  if (!businessId) return <PageSurface title={title}><p className="text-sm text-muted-foreground">{t("agent:empty.description")}</p></PageSurface>;
  if (query.isError || !saved || !editing) return <PageSurface title={title}><p className="text-sm text-destructive">{packageErrorMessage(query.error, t, "page.unavailable")}</p></PageSurface>;
  const { draft } = editing;
  const editable = canManage && saved.status !== "archived";
  const fieldsLocked = !editable || save.isPending;
  const busy = save.isPending || act.isPending || test.isPending;
  const actions = (
    <EditorActions
      busy={busy}
      canManage={editable}
      dirty={dirty}
      onAct={(action) => act.mutate(action)}
      onSave={() => save.mutate(editing)}
      onTest={() => test.mutate(draft.translations.length ? previewLocale : null)}
      status={saved.status}
    />
  );
  // Always on the draft as it is now: an upload that finishes later adds its file to the edits made meanwhile.
  const set = (next: Partial<Draft>) => setEditing((current) => (current ? { ...current, draft: { ...current.draft, ...next } } : current));
  const setItems = (update: (items: DraftItem[]) => DraftItem[]) => setEditing((current) => (current ? { ...current, draft: { ...current.draft, items: update(current.draft.items) } } : current));
  const senderName = settings.data?.settings.senderName || settings.data?.settings.suggested.senderName || "";

  return (
    <PageSurface title={saved.name}>
      <div className="flex w-full flex-col gap-6" data-testid="package-editor">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" href={PACKAGES_PATH}><ArrowLeft className="size-4" />{t("editor.back")}</Link>
          <Badge variant={saved.status === "active" ? "default" : "outline"}>{t(`status.${saved.status}`)}</Badge>
        </div>
        {actions}
        {saved.issues.length && saved.status !== "archived" ? <IssuesNote issues={saved.issues} /> : null}
        <DetailsCard disabled={fieldsLocked} draft={draft} onChange={set} />
        <EditorCard description={t("editor.filesDescription")} title={t("editor.files")}>
          <PackageItemsField businessId={businessId} disabled={fieldsLocked} items={draft.items} onChange={setItems} />
        </EditorCard>
        <EmailCard disabled={fieldsLocked} draft={draft} onChange={set} onPreviewLocale={setPreviewLocale} previewLocale={previewLocale} senderName={senderName} />
        <AudienceCard businessId={businessId} disabled={fieldsLocked} draft={draft} onChange={set} />
        {actions}
      </div>
    </PageSurface>
  );
}

type ActionsProps = { status: PackageDetail["status"]; canManage: boolean; dirty: boolean; busy: boolean; onSave: () => void; onAct: (action: "activate" | "pause") => void; onTest: () => void };

/** Save, switch on or pause, and send a test: at the top of the editor and again at the bottom. */
function EditorActions({ status, canManage, dirty, busy, onSave, onAct, onTest }: ActionsProps) {
  const { t } = useTranslation("packages");
  if (!canManage) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={busy || !dirty} onClick={onSave}>{t("actions.save")}</Button>
      {status === "active"
        ? <Button disabled={busy} onClick={() => onAct("pause")} variant="outline"><Pause data-icon="inline-start" />{t("actions.pause")}</Button>
        : <Button disabled={busy || dirty} onClick={() => onAct("activate")} title={dirty ? t("editor.saveFirst") : undefined} variant="outline"><Play data-icon="inline-start" />{t("actions.activate")}</Button>}
      <Button disabled={busy || dirty} onClick={onTest} title={dirty ? t("editor.saveFirst") : undefined} variant="outline"><Send data-icon="inline-start" />{t("actions.sendTest")}</Button>
      {dirty ? <span className="text-sm text-muted-foreground">{t("editor.unsaved")}</span> : null}
    </div>
  );
}

function IssuesNote({ issues }: { issues: PackageDetail["issues"] }) {
  const { t } = useTranslation("packages");
  return (
    <div className="rounded-lg border border-dashed p-4 text-sm" data-testid="package-issues">
      <p className="font-medium">{t("editor.issuesTitle")}</p>
      <ul className="mt-1 list-disc pl-5 text-muted-foreground">{issues.map((issue) => <li key={issue}>{t(`issues.${issue}`)}</li>)}</ul>
    </div>
  );
}

function EditorCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="grid gap-5">{children}</CardContent>
    </Card>
  );
}

type SectionProps = { draft: Draft; onChange: (next: Partial<Draft>) => void; disabled: boolean };

function DetailsCard({ draft, onChange, disabled }: SectionProps) {
  const { t } = useTranslation("packages");
  const id = useId();
  return (
    <EditorCard description={t("editor.detailsDescription")} title={t("editor.details")}>
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>{t("editor.name")}</FieldLabel>
        <Input disabled={disabled} id={`${id}-name`} maxLength={INFO_PACKAGE_NAME_MAX_LENGTH} onChange={(event) => onChange({ name: event.target.value })} value={draft.name} />
      </Field>
      <Field>
        <FieldContent>
          <FieldLabel htmlFor={`${id}-offer`}>{t("editor.offerWhen")}</FieldLabel>
          <FieldDescription>{t("editor.offerWhenHint")}</FieldDescription>
        </FieldContent>
        <Textarea disabled={disabled} id={`${id}-offer`} maxLength={INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH} onChange={(event) => onChange({ offerWhen: event.target.value })} rows={2} value={draft.offerWhen} />
      </Field>
      <p className="text-xs text-muted-foreground">{t("editor.notRead")}</p>
    </EditorCard>
  );
}

type EmailProps = SectionProps & { senderName: string; previewLocale: InterfaceLocale; onPreviewLocale: (locale: InterfaceLocale) => void };

function EmailCard({ draft, onChange, disabled, senderName, previewLocale, onPreviewLocale }: EmailProps) {
  const { i18n, t } = useTranslation("packages");
  const id = useId();
  const dashboardLocale = i18n.resolvedLanguage ?? i18n.language;
  const values = { first_name: t("editor.sampleFirstName"), business_name: senderName, package_name: draft.name };
  const languages = draft.translations.length > 0;
  const translations = translationsOf(draft.translations);
  const shown = infoPackageTextFor({ subject: draft.emailSubject, body: draft.emailBody }, translations, languages ? previewLocale : null);
  const ownText = languages && Boolean(translations[previewLocale]?.subject.trim());
  return (
    <EditorCard description={t("editor.emailDescription")} title={t("editor.email")}>
      <Field>
        <FieldLabel htmlFor={`${id}-subject`}>{t("editor.subject")}</FieldLabel>
        <Input disabled={disabled} id={`${id}-subject`} maxLength={INFO_PACKAGE_SUBJECT_MAX_LENGTH} onChange={(event) => onChange({ emailSubject: event.target.value })} value={draft.emailSubject} />
      </Field>
      <Field>
        <FieldContent>
          <FieldLabel htmlFor={`${id}-body`}>{t("editor.body")}</FieldLabel>
          <FieldDescription>{t("editor.bodyHint", TEXT_VARIABLES)}</FieldDescription>
        </FieldContent>
        <Textarea disabled={disabled} id={`${id}-body`} maxLength={INFO_PACKAGE_BODY_MAX_LENGTH} onChange={(event) => onChange({ emailBody: event.target.value })} rows={6} value={draft.emailBody} />
      </Field>
      <PackageTranslationsField disabled={disabled} onChange={(next) => onChange({ translations: next })} translations={draft.translations} />
      <div className="rounded-lg bg-muted/50 p-4" data-testid="package-preview">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase text-muted-foreground">{t("editor.preview")}</p>
          {languages ? (
            <NativeSelect aria-label={t("editor.previewIn")} onChange={(event) => onPreviewLocale(event.target.value as InterfaceLocale)} size="sm" value={previewLocale}>
              {interfaceLocales.map((locale) => <NativeSelectOption key={locale} value={locale}>{languageName(locale, dashboardLocale)}</NativeSelectOption>)}
            </NativeSelect>
          ) : null}
        </div>
        <div lang={ownText ? intlLocale(previewLocale) : undefined}>
          <p className="mt-2 font-medium">{fillInfoPackageText(shown.subject, values) || t("editor.noSubject")}</p>
          <p className="mt-2 whitespace-pre-line text-sm">{fillInfoPackageText(shown.body, values)}</p>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t("editor.previewHint")}</p>
        {languages ? <p className="mt-1 text-xs text-muted-foreground">{t(ownText ? "editor.previewOwnText" : "editor.previewMainText", { language: languageName(previewLocale, dashboardLocale) })}</p> : null}
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Field>
          <FieldContent>
            <FieldLabel htmlFor={`${id}-days`}>{t("editor.linkDays")}</FieldLabel>
            <FieldDescription>{t("editor.linkDaysHint", { max: INFO_PACKAGE_LINK_DAYS_MAX })}</FieldDescription>
          </FieldContent>
          <Input className="w-28" disabled={disabled} id={`${id}-days`} inputMode="numeric" max={INFO_PACKAGE_LINK_DAYS_MAX} min={1} onChange={(event) => onChange({ linkDays: event.target.value })} type="number" value={draft.linkDays} />
        </Field>
        <Field orientation="horizontal">
          <Checkbox checked={draft.attachFiles} disabled={disabled} id={`${id}-attach`} onCheckedChange={(checked) => onChange({ attachFiles: checked === true })} />
          <FieldContent>
            <FieldLabel htmlFor={`${id}-attach`}>{t("editor.attachFiles")}</FieldLabel>
            <FieldDescription>{t("editor.attachFilesHint")}</FieldDescription>
          </FieldContent>
        </Field>
      </div>
    </EditorCard>
  );
}

function AudienceCard({ draft, onChange, disabled, businessId }: SectionProps & { businessId: string }) {
  const { t } = useTranslation("packages");
  const choices = useReceptionistChoices(businessId);
  return (
    <EditorCard description={t("editor.audienceDescription")} title={t("editor.audience")}>
      <SegmentedChoice
        disabled={disabled}
        label={t("editor.audience")}
        hideLabel
        onChange={(audience) => onChange({ audience })}
        options={[{ value: "all", label: t("editor.audienceAll") }, { value: "selected", label: t("editor.audienceSelected") }]}
        value={draft.audience}
      />
      {draft.audience === "selected" ? (
        <ReceptionistMultiSelect className="w-full" disabled={disabled} hideLabel label={t("editor.receptionists")} onChange={(receptionistIds) => onChange({ receptionistIds })} receptionists={choices.receptionists} value={draft.receptionistIds} />
      ) : null}
    </EditorCard>
  );
}
