"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cleanInfoPackageFirstName, INFO_PACKAGE_FIRST_NAME_MAX_LENGTH } from "@lobbystack/shared";

import { RequiredMark, RequiredNote } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { requestJson } from "@/lib/request-json";
import { packageErrorMessage } from "./package-errors";
import { fetchPackages, packageDeliveriesQueryKey, packageListQueryKey, packageListsQueryKey, PACKAGES_PATH, sendPackageUrl, type PackageDelivery } from "./package-queries";

// The team's Send a package (docs/features/info-packages.md#sending-by-hand):
// a package that is on, the address the team checked with the person and the
// first name the email greets, sent as the business's email under the same
// limits as the receptionist's. From a contact's or a call's page it sends any
// package that is on; for a request that wasn't sent, the package the caller
// asked for, to the address heard on the call once someone has checked it.
// Everyone on the team but viewers. The package and the address carry a red
// asterisk as required.

export type SendPackageTarget =
  | { kind: "request"; request: PackageDelivery }
  | { kind: "contact"; contactId: string; email: string | null; name: string | null }
  | { kind: "call"; callId: string; email: string | null; name: string | null };

type Props = { businessId: string; target: SendPackageTarget | null; open: boolean; onOpenChange: (open: boolean) => void };

/** A loose check that the field holds an address; the server checks it for real. */
const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

/** Which contact, call or request the dialog is for: a page's new render of the same one keeps what was typed. */
const keyOf = (target: SendPackageTarget) => (target.kind === "request" ? `request:${target.request.id}` : target.kind === "contact" ? `contact:${target.contactId}` : `call:${target.callId}`);
const firstNameOf = (target: SendPackageTarget) => (target.kind === "request" ? target.request.firstName : cleanInfoPackageFirstName(target.name?.trim().split(/\s+/)[0])) ?? "";
const emailOf = (target: SendPackageTarget) => (target.kind === "request" ? target.request.recipientEmail : target.email) ?? "";

export function SendPackageDialog({ businessId, target, open, onOpenChange }: Props) {
  const { t } = useTranslation("packages");
  const queryClient = useQueryClient();
  const id = useId();
  const request = target?.kind === "request" ? target.request : null;
  const [packageId, setPackageId] = useState("");
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [attempted, setAttempted] = useState(false);
  // Each opening starts from what its contact, call or request knows.
  const openFor = open && target ? keyOf(target) : null;
  const [filledFor, setFilledFor] = useState<string | null>(null);
  if (openFor !== filledFor) {
    setFilledFor(openFor);
    if (openFor && target) {
      setPackageId("");
      setEmail(emailOf(target));
      setFirstName(firstNameOf(target));
      setAttempted(false);
    }
  }
  const packages = useQuery({ queryKey: packageListQueryKey(businessId, "current"), queryFn: () => fetchPackages(businessId, "current"), enabled: open && !request });
  const choices = (packages.data?.packages ?? []).filter((row) => row.status === "active");
  const emailInvalid = attempted && !looksLikeEmail(email);
  const firstNameInvalid = attempted && firstName.trim() !== "" && !cleanInfoPackageFirstName(firstName);
  const packageMissing = attempted && !request && !packageId;

  const send = useMutation({
    mutationFn: async () => await requestJson<{ sentTo: string; deliveryId: string }>(sendPackageUrl(businessId), {
      method: "POST",
      body: JSON.stringify({
        ...(request ? { requestId: request.id } : { packageId }),
        email: email.trim(),
        firstName: firstName.trim() || null,
        ...(target?.kind === "contact" ? { contactId: target.contactId } : {}),
        ...(target?.kind === "call" ? { callId: target.callId } : {}),
      }),
    }),
    onSuccess: async (result) => {
      toast.success(t("send.done", { email: result.sentTo }));
      onOpenChange(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: packageDeliveriesQueryKey(businessId) }),
        // A send counts in the library's "sent this month", and fills an empty email on the contact.
        queryClient.invalidateQueries({ queryKey: packageListsQueryKey(businessId) }),
        queryClient.invalidateQueries({ queryKey: ["contact", businessId] }),
      ]);
    },
    onError: (error) => { toast.error(packageErrorMessage(error, t)); },
  });

  const noPackages = !request && packages.isSuccess && choices.length === 0;
  // Without the list there is nothing to choose, so the dialog says so and offers to load it again.
  const listFailed = !request && packages.isError;
  return (
    <Dialog onOpenChange={(next) => { if (!send.isPending) onOpenChange(next); }} open={open}>
      <DialogContent>
        <form
          className="grid gap-6"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            const ready = (request || packageId) && looksLikeEmail(email) && (firstName.trim() === "" || cleanInfoPackageFirstName(firstName));
            if (ready && !send.isPending) send.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{request ? t("send.requestTitle", { packageName: request.packageName }) : t("send.title")}</DialogTitle>
            <DialogDescription>{t("send.description")}</DialogDescription>
          </DialogHeader>
          <RequiredNote className="-mt-3" text={t("fields.requiredNote")} />
          {request ? null : listFailed ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-destructive" role="alert">
              {t("send.packagesUnavailable")}
              <Button disabled={packages.isFetching} onClick={() => void packages.refetch()} size="sm" type="button" variant="outline">{t("send.retry")}</Button>
            </div>
          ) : noPackages ? (
            <p className="text-sm text-muted-foreground">{t("send.noPackages")} <Link className="underline underline-offset-4" href={PACKAGES_PATH}>{t("send.openPackages")}</Link></p>
          ) : (
            <Field data-invalid={packageMissing || undefined}>
              <FieldLabel htmlFor={`${id}-package`}>{t("send.package")}<RequiredMark className="-ml-1" /></FieldLabel>
              <NativeSelect aria-invalid={packageMissing || undefined} aria-required className="w-full" disabled={packages.isPending} id={`${id}-package`} onChange={(event) => setPackageId(event.target.value)} value={packageId}>
                <NativeSelectOption value="">{t("send.choosePackage")}</NativeSelectOption>
                {choices.map((row) => <NativeSelectOption key={row.id} value={row.id}>{row.name}</NativeSelectOption>)}
              </NativeSelect>
              {packageMissing ? <FieldError>{t("send.packageMissing")}</FieldError> : null}
            </Field>
          )}
          <Field data-invalid={emailInvalid || undefined}>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-email`}>{t("send.email")}<RequiredMark className="-ml-1" /></FieldLabel>
              <FieldDescription>{request ? t(request.recipientEmail ? "send.emailHeard" : "send.emailUnclear") : t("send.emailHint")}</FieldDescription>
            </FieldContent>
            <Input aria-invalid={emailInvalid || undefined} aria-required autoComplete="off" className="ph-mask" id={`${id}-email`} inputMode="email" maxLength={320} onChange={(event) => setEmail(event.target.value)} type="email" value={email} />
            {emailInvalid ? <FieldError>{t("send.emailInvalid")}</FieldError> : null}
          </Field>
          <Field data-invalid={firstNameInvalid || undefined}>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-first-name`}>{t("send.firstName")}</FieldLabel>
              <FieldDescription>{t("send.firstNameHint")}</FieldDescription>
            </FieldContent>
            <Input aria-invalid={firstNameInvalid || undefined} autoComplete="off" className="ph-mask" id={`${id}-first-name`} maxLength={INFO_PACKAGE_FIRST_NAME_MAX_LENGTH} onChange={(event) => setFirstName(event.target.value)} value={firstName} />
            {firstNameInvalid ? <FieldError>{t("send.firstNameInvalid")}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button disabled={send.isPending} onClick={() => onOpenChange(false)} type="button" variant="outline">{t("actions.cancel")}</Button>
            <Button disabled={send.isPending || noPackages || listFailed} type="submit">{t(send.isPending ? "send.sending" : "send.submit")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A Send a package button for a contact's or a call's page, with its dialog. */
export function SendPackageButton({ businessId, target }: { businessId: string; target: () => SendPackageTarget }) {
  const { t } = useTranslation("packages");
  const [sending, setSending] = useState<{ target: SendPackageTarget; open: boolean } | null>(null);
  return (
    <>
      <Button onClick={() => setSending({ target: target(), open: true })} size="sm" variant="outline"><Send data-icon="inline-start" />{t("send.action")}</Button>
      <SendPackageDialog businessId={businessId} onOpenChange={(open) => setSending((current) => (current ? { ...current, open } : null))} open={sending?.open ?? false} target={sending?.target ?? null} />
    </>
  );
}
