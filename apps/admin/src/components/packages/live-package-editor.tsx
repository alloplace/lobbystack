"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pause, Play, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useMemo, useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { fillInfoPackageText, INFO_PACKAGE_BODY_MAX_LENGTH, INFO_PACKAGE_LINK_DAYS_MAX, INFO_PACKAGE_NAME_MAX_LENGTH, INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH, INFO_PACKAGE_SUBJECT_MAX_LENGTH, infoPackageTextFor, interfaceLocales, intlLocale, normalizeInterfaceLocale, type InfoPackageAudience, type InfoPackageTranslations, type InterfaceLocale } from "@lobbystack/shared";

import { PageSurface } from "@/components/page-surface";
import { SegmentedChoice } from "@/components/receptionists/audience-field";
import { useReceptionistChoices } from "@/components/receptionists/receptionist-choices";
import { ReceptionistMultiSelect } from "@/components/receptionists/receptionist-multi-select";
import { RequiredMark, RequiredNote } from "@/components/required-mark";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { requestJson } from "@/lib/request-json";
import { PackageItemsField, type DraftItem } from "./package-items-field";
import { packageErrorMessage, TEXT_VARIABLES } from "./package-errors";
import { blocksTest, isNotReady, ISSUE_FIELDS, missingSettings, PACKAGE_FIELDS, packageFieldOfError, SENDING_SETTINGS_ANCHOR, type PackageField, type PackageIssue, type PackageMarks, type RequiredSetting } from "./package-issues";
import { fetchPackage, fetchPackageSettings, packageListsQueryKey, packageQueryKey, packageSettingsQueryKey, packageUrl, PACKAGES_PATH, type PackageDetail } from "./package-queries";
import { languageName, PackageTranslationsField, type DraftTranslation } from "./package-translations-field";
import { usePackageMarks } from "./use-package-marks";

// A package's editor, /agent/packages/<id>: its name and when the
// receptionist offers it, its files and links, the email's subject and text
// with the same in other languages and a preview in each, how long links
// work, whether files are attached too, and which receptionists offer it
// (docs/features/info-packages.md). As a long
// form it repeats its buttons at the bottom. Owners and admins change it;
// the rest of the team reads it. What it can't be saved or sent without has a
// red asterisk. Nothing is red when it opens: a click of Save, Switch on or
// Send a test lists in red at the top what keeps the package from being sent
// and marks each field to fix, and the marks then follow the draft as it is
// typed (use-package-marks.ts). A refused save marks the field it names.

type Draft = { name: string; offerWhen: string; audience: InfoPackageAudience; receptionistIds: string[]; emailSubject: string; emailBody: string; translations: DraftTranslation[]; linkDays: string; attachFiles: boolean; chatLink: boolean; items: DraftItem[] };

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
    chatLink: found.chatLink,
    items: found.items.map((item) => ({ key: item.id, id: item.id, kind: item.kind, displayName: item.displayName, ...(item.url ? { url: item.url } : {}), ...(item.file ? { fileName: item.file.fileName, sizeBytes: item.file.sizeBytes } : {}) })),
  };
}

/** The field a change to each part of the draft is made in, so a refused save's mark goes once that field changes. */
const FIELD_OF_KEY: Record<keyof Draft, PackageField | null> = { name: "name", offerWhen: null, audience: "receptionists", receptionistIds: "receptionists", emailSubject: "subject", emailBody: "body", translations: "translations", linkDays: "linkDays", attachFiles: null, chatLink: null, items: "items" };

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
    chatLink: draft.chatLink,
    items: draft.items.map((item) => ({ ...(item.id ? { id: item.id } : item.storageObjectId ? { storageObjectId: item.storageObjectId } : { url: item.url }), displayName: item.displayName })),
  };
}

/** `textReplies`: the deployment answers texts (AI_TEXT_REPLIES_ENABLED), so the link switch names texts too. */
export function LivePackageEditor({ packageId, textReplies = false }: { packageId: string; textReplies?: boolean | undefined }) {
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
  const settingsNow = settings.data?.settings;
  const { issues, problems, marks, shown, fieldId, focusField, issuesRef, reveal, showIssues, refuse, clearAfterSave, touch } = usePackageMarks(editing?.draft, saved, settingsNow);
  /** The server knew of something missing that the page didn't, as settings saved in another tab: ask again, then show it. */
  const recheck = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: packageQueryKey(businessId, packageId) }),
      queryClient.invalidateQueries({ queryKey: packageSettingsQueryKey(businessId) }),
    ]);
    showIssues();
  };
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
    // A draft saves without what it needs to be sent: the marks a click of Save showed stay and say what's left.
    onSuccess: async (next, from) => { clearAfterSave(!next.issues.length); setEditing((current) => afterSave(current, from, next)); await refresh(next); toast.success(t(next.issues.length ? "toast.savedNotReady" : "toast.saved", { name: next.name })); },
    onError: (error) => {
      // A package that is on can't be saved without what it needs to be sent, which the list at the top names.
      if (isNotReady(error)) { void recheck(); toast.error(t("errors.fixToSaveOn")); return; }
      const message = packageErrorMessage(error, t);
      const field = packageFieldOfError(error);
      if (field) refuse(field, message);
      toast.error(message);
    },
  });
  const act = useMutation({
    mutationFn: async (action: "activate" | "pause") => (await requestJson<{ package: PackageDetail }>(packageUrl(businessId!, packageId), { method: "POST", body: JSON.stringify({ action }) })).package,
    onSuccess: async (next, action) => { await refresh(next); toast.success(t(`toast.${action}`, { name: next.name })); },
    onError: (error) => {
      if (isNotReady(error)) { void recheck(); toast.error(t("errors.fixToSend")); return; }
      toast.error(packageErrorMessage(error, t));
    },
  });
  const test = useMutation({
    mutationFn: async (locale: InterfaceLocale | null) => await requestJson<{ sentTo: string }>(`/api/packages/${encodeURIComponent(packageId)}/test?${new URLSearchParams({ businessId: businessId! }).toString()}`, { method: "POST", body: JSON.stringify(locale ? { locale } : {}) }),
    onSuccess: ({ sentTo }) => { toast.success(t("toast.testSent", { email: sentTo })); },
    onError: (error) => {
      if (isNotReady(error)) { void recheck(); toast.error(t("errors.fixToSend")); return; }
      toast.error(packageErrorMessage(error, t));
    },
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
  // The buttons check first what the page already knows, so a save or a send that can't go marks what to fix without asking the server.
  const actions = (
    <EditorActions
      busy={busy}
      canManage={editable}
      dirty={dirty}
      onAct={(action) => {
        if (action === "activate" && issues.length) { showIssues(); toast.error(t("errors.fixToSend")); return; }
        act.mutate(action);
      }}
      onSave={() => {
        const first = PACKAGE_FIELDS.find((field) => problems[field]);
        reveal(first);
        if (first) { toast.error(t("errors.fixToSave")); return; }
        save.mutate(editing);
      }}
      onTest={() => {
        if (issues.some(blocksTest)) { showIssues(); toast.error(t("errors.fixToSend")); return; }
        test.mutate(draft.translations.length ? previewLocale : null);
      }}
      status={saved.status}
    />
  );
  // Always on the draft as it is now: an upload that finishes later adds its file to the edits made meanwhile.
  const set = (next: Partial<Draft>) => {
    touch(Object.keys(next).flatMap((key) => FIELD_OF_KEY[key as keyof Draft] ?? []));
    setEditing((current) => (current ? { ...current, draft: { ...current.draft, ...next } } : current));
  };
  const setItems = (update: (items: DraftItem[]) => DraftItem[]) => {
    touch(["items"]);
    setEditing((current) => (current ? { ...current, draft: { ...current.draft, items: update(current.draft.items) } } : current));
  };
  const senderName = settingsNow?.senderName || settingsNow?.suggested.senderName || "";

  return (
    <PageSurface title={saved.name}>
      <div className="flex w-full flex-col gap-6" data-testid="package-editor">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" href={PACKAGES_PATH}><ArrowLeft className="size-4" />{t("editor.back")}</Link>
          <Badge variant={saved.status === "active" ? "default" : "outline"}>{t(`status.${saved.status}`)}</Badge>
        </div>
        {actions}
        {shown && issues.length ? <IssuesAlert issues={issues} missing={settingsNow ? missingSettings(settingsNow) : null} onGo={focusField} ref={issuesRef} unsaved={settingsNow ? !settingsNow.saved : false} /> : null}
        <RequiredNote text={t("fields.requiredNote")} />
        <DetailsCard disabled={fieldsLocked} draft={draft} fieldId={fieldId} marks={marks} onChange={set} textReplies={textReplies} />
        <EditorCard description={t("editor.filesDescription")} required title={t("editor.files")}>
          <div className="flex flex-col gap-2" id={fieldId("items")}>
            <PackageItemsField businessId={businessId} describedBy={marks.items ? `${fieldId("items")}-error` : undefined} disabled={fieldsLocked} invalid={Boolean(marks.items)} items={draft.items} onChange={setItems} />
            {marks.items ? <FieldError id={`${fieldId("items")}-error`}>{marks.items}</FieldError> : null}
          </div>
        </EditorCard>
        <EmailCard disabled={fieldsLocked} draft={draft} fieldId={fieldId} marks={marks} onChange={set} onPreviewLocale={setPreviewLocale} previewLocale={previewLocale} senderName={senderName} />
        <AudienceCard businessId={businessId} disabled={fieldsLocked} draft={draft} fieldId={fieldId} marks={marks} onChange={set} />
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

type IssuesAlertProps = { issues: PackageIssue[]; missing: RequiredSetting[] | null; unsaved: boolean; onGo: (field: PackageField) => void; ref: Ref<HTMLDivElement> };

/**
 * What keeps the package from being sent, in red at the top: each item takes
 * the cursor to its field, and the sending settings, on the Autoresponders
 * page, are named and linked.
 */
function IssuesAlert({ issues, missing, unsaved, onGo, ref }: IssuesAlertProps) {
  const { i18n, t } = useTranslation("packages");
  const list = new Intl.ListFormat(intlLocale(i18n.resolvedLanguage ?? i18n.language), { type: "conjunction" });
  const settingsWords = () => {
    if (unsaved) return t("issues.settings_unsaved");
    if (missing?.length) return t("issues.settings_missing", { fields: list.format(missing.map((name) => t(`settings.${name}`))) });
    return t("issues.settings_incomplete");
  };
  return (
    <Alert data-testid="package-issues" ref={ref} tabIndex={-1} variant="destructive">
      <AlertTitle>{t("editor.issuesTitle")}</AlertTitle>
      <AlertDescription>
        <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
          {issues.map((issue) => {
            const field = ISSUE_FIELDS[issue];
            if (issue === "settings_incomplete") {
              return <li key={issue}>{settingsWords()} <Link className="font-medium underline underline-offset-4" href={`${PACKAGES_PATH}#${SENDING_SETTINGS_ANCHOR}`}>{t("editor.openSettings")}</Link></li>;
            }
            return (
              <li key={issue}>
                {field ? <button className="text-left underline underline-offset-4" onClick={() => onGo(field)} type="button">{t(`issues.${issue}`)}</button> : t(`issues.${issue}`, { defaultValue: issue })}
              </li>
            );
          })}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

/** A card of the editor; a required one, as Files and links, has a red asterisk after its title. */
function EditorCard({ title, description, required = false, children }: { title: string; description?: string; required?: boolean; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}{required ? <RequiredMark className="ml-1" /> : null}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="grid gap-5">{children}</CardContent>
    </Card>
  );
}

type SectionProps = { draft: Draft; onChange: (next: Partial<Draft>) => void; disabled: boolean; fieldId: (field: PackageField) => string; marks: PackageMarks };

/** A field's red mark under it, named by its input so a screen reader reads it with the field. */
function Mark({ field, fieldId, marks }: Pick<SectionProps, "fieldId" | "marks"> & { field: PackageField }) {
  return marks[field] ? <FieldError id={`${fieldId(field)}-error`}>{marks[field]}</FieldError> : null;
}

/** The input's attributes that mark it red and point at its message. */
function markProps(field: PackageField, fieldId: SectionProps["fieldId"], marks: SectionProps["marks"]) {
  return marks[field] ? { "aria-invalid": true as const, "aria-describedby": `${fieldId(field)}-error` } : {};
}

function DetailsCard({ draft, onChange, disabled, fieldId, marks, textReplies }: SectionProps & { textReplies: boolean }) {
  const { t } = useTranslation("packages");
  const id = useId();
  return (
    <EditorCard description={t("editor.detailsDescription")} title={t("editor.details")}>
      <Field data-invalid={Boolean(marks.name) || undefined}>
        <FieldLabel htmlFor={fieldId("name")}>{t("editor.name")}<RequiredMark className="-ml-1" /></FieldLabel>
        <Input aria-required disabled={disabled} id={fieldId("name")} maxLength={INFO_PACKAGE_NAME_MAX_LENGTH} onChange={(event) => onChange({ name: event.target.value })} value={draft.name} {...markProps("name", fieldId, marks)} />
        <Mark field="name" fieldId={fieldId} marks={marks} />
      </Field>
      <Field>
        <FieldContent>
          <FieldLabel htmlFor={`${id}-offer`}>{t("editor.offerWhen")}</FieldLabel>
          <FieldDescription>{t("editor.offerWhenHint")}</FieldDescription>
        </FieldContent>
        <Textarea disabled={disabled} id={`${id}-offer`} maxLength={INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH} onChange={(event) => onChange({ offerWhen: event.target.value })} rows={2} value={draft.offerWhen} />
      </Field>
      <Field orientation="horizontal">
        <Checkbox checked={draft.chatLink} disabled={disabled} id={`${id}-chat-link`} onCheckedChange={(checked) => onChange({ chatLink: checked === true })} />
        <FieldContent>
          <FieldLabel htmlFor={`${id}-chat-link`}>{t(textReplies ? "editor.chatLinkWithTexts" : "editor.chatLink")}</FieldLabel>
          <FieldDescription>{t(textReplies ? "editor.chatLinkHintWithTexts" : "editor.chatLinkHint")}</FieldDescription>
        </FieldContent>
      </Field>
      <p className="text-xs text-muted-foreground">{t("editor.notRead")}</p>
    </EditorCard>
  );
}

type EmailProps = SectionProps & { senderName: string; previewLocale: InterfaceLocale; onPreviewLocale: (locale: InterfaceLocale) => void };

function EmailCard({ draft, onChange, disabled, senderName, previewLocale, onPreviewLocale, fieldId, marks }: EmailProps) {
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
      <Field data-invalid={Boolean(marks.subject) || undefined}>
        <FieldLabel htmlFor={fieldId("subject")}>{t("editor.subject")}<RequiredMark className="-ml-1" /></FieldLabel>
        <Input aria-required disabled={disabled} id={fieldId("subject")} maxLength={INFO_PACKAGE_SUBJECT_MAX_LENGTH} onChange={(event) => onChange({ emailSubject: event.target.value })} value={draft.emailSubject} {...markProps("subject", fieldId, marks)} />
        <Mark field="subject" fieldId={fieldId} marks={marks} />
      </Field>
      <Field data-invalid={Boolean(marks.body) || undefined}>
        <FieldContent>
          <FieldLabel htmlFor={fieldId("body")}>{t("editor.body")}</FieldLabel>
          <FieldDescription>{t("editor.bodyHint", TEXT_VARIABLES)}</FieldDescription>
        </FieldContent>
        <Textarea disabled={disabled} id={fieldId("body")} maxLength={INFO_PACKAGE_BODY_MAX_LENGTH} onChange={(event) => onChange({ emailBody: event.target.value })} rows={6} value={draft.emailBody} {...markProps("body", fieldId, marks)} />
        <Mark field="body" fieldId={fieldId} marks={marks} />
      </Field>
      <div className="flex flex-col gap-2" id={fieldId("translations")}>
        <PackageTranslationsField describedBy={marks.translations ? `${fieldId("translations")}-error` : undefined} disabled={disabled} invalid={Boolean(marks.translations)} onChange={(next) => onChange({ translations: next })} translations={draft.translations} />
        <Mark field="translations" fieldId={fieldId} marks={marks} />
      </div>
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
        <Field data-invalid={Boolean(marks.linkDays) || undefined}>
          <FieldContent>
            <FieldLabel htmlFor={fieldId("linkDays")}>{t("editor.linkDays")}<RequiredMark className="-ml-1" /></FieldLabel>
            <FieldDescription>{t("editor.linkDaysHint", { max: INFO_PACKAGE_LINK_DAYS_MAX })}</FieldDescription>
          </FieldContent>
          <Input aria-required className="w-28" disabled={disabled} id={fieldId("linkDays")} inputMode="numeric" max={INFO_PACKAGE_LINK_DAYS_MAX} min={1} onChange={(event) => onChange({ linkDays: event.target.value })} type="number" value={draft.linkDays} {...markProps("linkDays", fieldId, marks)} />
          <Mark field="linkDays" fieldId={fieldId} marks={marks} />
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

function AudienceCard({ draft, onChange, disabled, businessId, fieldId, marks }: SectionProps & { businessId: string }) {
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
      {draft.audience === "selected" || marks.receptionists ? (
        <div className="flex flex-col gap-2" id={fieldId("receptionists")}>
          {draft.audience === "selected" ? (
            <ReceptionistMultiSelect alwaysShow className="w-full" describedBy={marks.receptionists ? `${fieldId("receptionists")}-error` : undefined} disabled={disabled} invalid={Boolean(marks.receptionists)} label={t("editor.receptionists")} onChange={(receptionistIds) => onChange({ receptionistIds })} receptionists={choices.receptionists} required value={draft.receptionistIds} />
          ) : null}
          <Mark field="receptionists" fieldId={fieldId} marks={marks} />
        </div>
      ) : null}
    </EditorCard>
  );
}
