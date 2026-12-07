"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { INFO_PACKAGE_CONTACT_LINE_MAX_LENGTH, INFO_PACKAGE_MAILING_ADDRESS_MAX_LENGTH, INFO_PACKAGE_SENDER_NAME_MAX_LENGTH, intlLocale } from "@lobbystack/shared";

import { RequiredMark, RequiredNote } from "@/components/required-mark";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { requestJson } from "@/lib/request-json";
import { packageErrorMessage } from "./package-errors";
import { missingSettings, REQUIRED_SETTINGS, SENDING_SETTINGS_ANCHOR, settingsFieldOfError, settingsProblem, type SettingsField } from "./package-issues";
import { fetchPackageSettings, packageListsQueryKey, packageSettingsQueryKey, packageSettingsUrl, packagesQueryKey, type PackageSettings } from "./package-queries";

// The Sending settings card on the Autoresponders page: whose name package
// emails go out under, where replies go, and the mailing address and contact
// line anti-spam law asks every message to carry
// (docs/features/info-packages.md#fill-in-the-sending-settings). A business whose
// packages bounced or drew complaints is paused; an owner or admin resumes it.
// The three a package can't go out without carry a red asterisk. Until they
// are filled in and saved, the card says so in red and marks each empty one;
// a link to #sending-settings, as from a package's editor, brings the card
// into view with the cursor in the first of them.

type Form = Record<SettingsField, string>;

const formOf = (settings: PackageSettings): Form => ({
  senderName: settings.saved ? settings.senderName : settings.suggested.senderName,
  replyTo: settings.replyTo,
  mailingAddress: settings.saved ? settings.mailingAddress : settings.suggested.mailingAddress,
  contactLine: settings.contactLine,
  privacyUrl: settings.privacyUrl ?? "",
});

const required = (name: SettingsField) => (REQUIRED_SETTINGS as readonly SettingsField[]).includes(name);

export function PackageSettingsCard({ businessId, canManage }: { businessId: string; canManage: boolean }) {
  const { i18n, t } = useTranslation("packages");
  const queryClient = useQueryClient();
  const id = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const query = useQuery({ queryKey: packageSettingsQueryKey(businessId), queryFn: () => fetchPackageSettings(businessId) });
  const [form, setForm] = useState<Form | null>(null);
  const [refused, setRefused] = useState<{ field: SettingsField; message: string } | null>(null);
  useEffect(() => { if (query.data) setForm(formOf(query.data.settings)); }, [query.data]);
  const ready = Boolean(query.data && form);
  useEffect(() => {
    if (!ready) return;
    const open = () => {
      if (window.location.hash !== `#${SENDING_SETTINGS_ANCHOR}`) return;
      cardRef.current?.scrollIntoView?.({ block: "start" });
      cardRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus({ preventScroll: true });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [ready]);

  const refuse = (field: SettingsField, message: string) => {
    setRefused({ field, message });
    setTimeout(() => document.getElementById(`${id}-${field}`)?.focus(), 0);
  };
  const save = useMutation({
    mutationFn: async (body: Form | { action: "resume" }) => (await requestJson<{ settings: PackageSettings }>(packageSettingsUrl(businessId), { method: "action" in body ? "POST" : "PUT", body: JSON.stringify("action" in body ? body : { ...body, privacyUrl: body.privacyUrl.trim() || null }) })).settings,
    onSuccess: async (settings, body) => {
      setRefused(null);
      queryClient.setQueryData(packageSettingsQueryKey(businessId), { settings });
      toast.success(t("action" in body ? "toast.resumed" : "toast.settingsSaved"));
      // Whether a package can be switched on depends on the settings.
      await queryClient.invalidateQueries({ queryKey: packagesQueryKey(businessId) });
      await queryClient.invalidateQueries({ queryKey: packageListsQueryKey(businessId) });
    },
    onError: (error) => {
      const message = packageErrorMessage(error, t);
      const field = settingsFieldOfError(error);
      if (field) refuse(field, message);
      toast.error(message);
    },
  });

  if (query.isError) return <p className="text-sm text-destructive">{t("settings.unavailable")}</p>;
  if (!query.data || !form) return null;
  const { settings } = query.data;
  const missing = missingSettings(settings);
  const saved = formOf(settings);
  const dirty = (Object.keys(form) as SettingsField[]).some((name) => form[name] !== saved[name]);
  const list = new Intl.ListFormat(intlLocale(i18n.resolvedLanguage ?? i18n.language), { type: "conjunction" });
  // Red on the field a save was refused for, with the server's words, and on each required field left empty.
  const markOf = (name: SettingsField) => (refused?.field === name ? refused.message : required(name) && !form[name].trim() ? t("settings.required") : undefined);
  const field = (name: SettingsField, max: number, type = "text") => {
    const mark = markOf(name);
    return (
      <Field data-invalid={Boolean(mark) || undefined}>
        <FieldContent>
          <FieldLabel htmlFor={`${id}-${name}`}>{t(`settings.${name}`)}{required(name) ? <RequiredMark className="-ml-1" /> : null}</FieldLabel>
          <FieldDescription>{t(`settings.${name}Hint`)}</FieldDescription>
        </FieldContent>
        <Input
          aria-describedby={mark ? `${id}-${name}-error` : undefined}
          aria-invalid={Boolean(mark) || undefined}
          aria-required={required(name) || undefined}
          disabled={!canManage || save.isPending}
          id={`${id}-${name}`}
          maxLength={max}
          onChange={(event) => { setForm({ ...form, [name]: event.target.value }); if (refused?.field === name) setRefused(null); }}
          type={type}
          value={form[name]}
        />
        {mark ? <FieldError id={`${id}-${name}-error`}>{mark}</FieldError> : null}
      </Field>
    );
  };
  // Checked here first, so a value the server would refuse is marked without asking it.
  const submit = () => {
    const problem = settingsProblem(form);
    if (problem) { refuse(problem.field, t(problem.key)); toast.error(t(problem.key)); return; }
    save.mutate(form);
  };

  return (
    <Card className="scroll-mt-6" data-testid="package-settings" id={SENDING_SETTINGS_ANCHOR} ref={cardRef}>
      <CardHeader>
        <CardTitle>{t("settings.title")}</CardTitle>
        <CardDescription>{t("settings.description")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {missing.length ? (
          <Alert data-testid="package-settings-needed" variant="destructive">
            <AlertTitle>{t("settings.neededTitle")}</AlertTitle>
            <AlertDescription>{settings.saved ? t("settings.neededMissing", { fields: list.format(missing.map((name) => t(`settings.${name}`))) }) : t("settings.neededUnsaved")}</AlertDescription>
          </Alert>
        ) : null}
        {settings.pausedAt ? (
          <Alert variant="destructive">
            <AlertTitle>{t("settings.pausedTitle")}</AlertTitle>
            <AlertDescription>
              <p>{settings.pausedReason === "bounces" || settings.pausedReason === "complaints" ? t(`settings.pausedReasons.${settings.pausedReason}`) : t("settings.paused", { reason: settings.pausedReason ?? "" })}</p>
              {canManage ? <Button className="mt-3" disabled={save.isPending} onClick={() => save.mutate({ action: "resume" })} size="sm" variant="outline">{t("settings.resume")}</Button> : null}
            </AlertDescription>
          </Alert>
        ) : null}
        <RequiredNote text={t("fields.requiredNote")} />
        <div className="grid gap-5 md:grid-cols-2">
          {field("senderName", INFO_PACKAGE_SENDER_NAME_MAX_LENGTH)}
          {field("replyTo", 320, "email")}
          {field("mailingAddress", INFO_PACKAGE_MAILING_ADDRESS_MAX_LENGTH)}
          {field("contactLine", INFO_PACKAGE_CONTACT_LINE_MAX_LENGTH)}
          {field("privacyUrl", 2000, "url")}
        </div>
      </CardContent>
      {canManage ? (
        <CardFooter className="justify-end gap-3">
          {dirty ? <span className="text-sm text-muted-foreground">{t("editor.unsaved")}</span> : null}
          <Button disabled={save.isPending} onClick={submit}>{t(save.isPending ? "actions.saving" : "settings.save")}</Button>
        </CardFooter>
      ) : null}
    </Card>
  );
}
