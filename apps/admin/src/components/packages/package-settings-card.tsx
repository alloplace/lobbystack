"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { INFO_PACKAGE_CONTACT_LINE_MAX_LENGTH, INFO_PACKAGE_MAILING_ADDRESS_MAX_LENGTH, INFO_PACKAGE_SENDER_NAME_MAX_LENGTH } from "@lobbystack/shared";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { requestJson } from "@/lib/request-json";
import { packageErrorMessage } from "./package-errors";
import { fetchPackageSettings, packageListsQueryKey, packageSettingsQueryKey, packageSettingsUrl, packagesQueryKey, type PackageSettings } from "./package-queries";

// The Sending settings card on the Info packages page: whose name package
// emails go out under, where replies go, and the mailing address and contact
// line anti-spam law asks every message to carry
// (docs/features/info-packages.md#fill-in-the-sending-settings). A business whose
// packages bounced or drew complaints is paused; an owner or admin resumes it.

type Form = { senderName: string; replyTo: string; mailingAddress: string; contactLine: string; privacyUrl: string };

const formOf = (settings: PackageSettings): Form => ({
  senderName: settings.saved ? settings.senderName : settings.suggested.senderName,
  replyTo: settings.replyTo,
  mailingAddress: settings.saved ? settings.mailingAddress : settings.suggested.mailingAddress,
  contactLine: settings.contactLine,
  privacyUrl: settings.privacyUrl ?? "",
});

export function PackageSettingsCard({ businessId, canManage }: { businessId: string; canManage: boolean }) {
  const { t } = useTranslation("packages");
  const queryClient = useQueryClient();
  const id = useId();
  const query = useQuery({ queryKey: packageSettingsQueryKey(businessId), queryFn: () => fetchPackageSettings(businessId) });
  const [form, setForm] = useState<Form | null>(null);
  useEffect(() => { if (query.data) setForm(formOf(query.data.settings)); }, [query.data]);

  const save = useMutation({
    mutationFn: async (body: Form | { action: "resume" }) => (await requestJson<{ settings: PackageSettings }>(packageSettingsUrl(businessId), { method: "action" in body ? "POST" : "PUT", body: JSON.stringify("action" in body ? body : { ...body, privacyUrl: body.privacyUrl.trim() || null }) })).settings,
    onSuccess: async (settings, body) => {
      queryClient.setQueryData(packageSettingsQueryKey(businessId), { settings });
      toast.success(t("action" in body ? "toast.resumed" : "toast.settingsSaved"));
      // Whether a package can be switched on depends on the settings.
      await queryClient.invalidateQueries({ queryKey: packagesQueryKey(businessId) });
      await queryClient.invalidateQueries({ queryKey: packageListsQueryKey(businessId) });
    },
    onError: (error) => { toast.error(packageErrorMessage(error, t)); },
  });

  if (query.isError) return <p className="text-sm text-destructive">{t("settings.unavailable")}</p>;
  if (!query.data || !form) return null;
  const { settings } = query.data;
  const field = (name: keyof Form, max: number, type = "text") => (
    <Field>
      <FieldContent>
        <FieldLabel htmlFor={`${id}-${name}`}>{t(`settings.${name}`)}</FieldLabel>
        <FieldDescription>{t(`settings.${name}Hint`)}</FieldDescription>
      </FieldContent>
      <Input disabled={!canManage || save.isPending} id={`${id}-${name}`} maxLength={max} onChange={(event) => setForm({ ...form, [name]: event.target.value })} type={type} value={form[name]} />
    </Field>
  );

  return (
    <Card data-testid="package-settings">
      <CardHeader>
        <CardTitle>{t("settings.title")}</CardTitle>
        <CardDescription>{t("settings.description")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {settings.pausedAt ? (
          <Alert variant="destructive">
            <AlertTitle>{t("settings.pausedTitle")}</AlertTitle>
            <AlertDescription>
              <p>{settings.pausedReason === "bounces" || settings.pausedReason === "complaints" ? t(`settings.pausedReasons.${settings.pausedReason}`) : t("settings.paused", { reason: settings.pausedReason ?? "" })}</p>
              {canManage ? <Button className="mt-3" disabled={save.isPending} onClick={() => save.mutate({ action: "resume" })} size="sm" variant="outline">{t("settings.resume")}</Button> : null}
            </AlertDescription>
          </Alert>
        ) : null}
        <div className="grid gap-5 md:grid-cols-2">
          {field("senderName", INFO_PACKAGE_SENDER_NAME_MAX_LENGTH)}
          {field("replyTo", 320, "email")}
          {field("mailingAddress", INFO_PACKAGE_MAILING_ADDRESS_MAX_LENGTH)}
          {field("contactLine", INFO_PACKAGE_CONTACT_LINE_MAX_LENGTH)}
          {field("privacyUrl", 2000, "url")}
        </div>
        {!settings.saved || !settings.senderName || !settings.replyTo || !settings.mailingAddress ? <p className="text-sm text-muted-foreground">{t("settings.incomplete")}</p> : null}
      </CardContent>
      {canManage ? (
        <CardFooter className="justify-end">
          <Button disabled={save.isPending} onClick={() => save.mutate(form)}>{t(save.isPending ? "actions.saving" : "settings.save")}</Button>
        </CardFooter>
      ) : null}
    </Card>
  );
}
