"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { INFO_PACKAGE_NAME_MAX_LENGTH, INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH } from "@lobbystack/shared";

import { RequiredMark, RequiredNote } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { requestJson } from "@/lib/request-json";
import { packageErrorMessage } from "./package-errors";
import { packageEditorPath, packageListsQueryKey, packagesUrl, type PackageDetail } from "./package-queries";

// Adds a package from the Autoresponders page: a name, marked with a red
// asterisk as required, and when to offer it. It saves a draft no
// receptionist offers and opens the editor on it.

type Props = { businessId: string; open: boolean; onOpenChange: (open: boolean) => void };

export function NewPackageDialog({ businessId, open, onOpenChange }: Props) {
  const { t } = useTranslation("packages");
  const queryClient = useQueryClient();
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState("");
  const [offerWhen, setOfferWhen] = useState("");
  const [attempted, setAttempted] = useState(false);
  const missing = attempted && !name.trim();

  const create = useMutation({
    mutationFn: async () => (await requestJson<{ package: PackageDetail }>(packagesUrl(businessId), { method: "POST", body: JSON.stringify({ name: name.trim(), offerWhen: offerWhen.trim() }) })).package,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: packageListsQueryKey(businessId) });
      router.push(packageEditorPath(created.id));
    },
    onError: (error) => { toast.error(packageErrorMessage(error, t)); },
  });

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) { setName(""); setOfferWhen(""); setAttempted(false); }
  };

  return (
    <Dialog onOpenChange={(next) => { if (!create.isPending) close(next); }} open={open}>
      <DialogContent>
        <form
          className="grid gap-6"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            if (name.trim() && !create.isPending) create.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("create.title")}</DialogTitle>
            <DialogDescription>{t("create.description")}</DialogDescription>
          </DialogHeader>
          <RequiredNote className="-mt-3" text={t("fields.requiredNote")} />
          <Field data-invalid={missing || undefined}>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-name`}>{t("editor.name")}<RequiredMark className="-ml-1" /></FieldLabel>
              <FieldDescription>{t("create.nameHint")}</FieldDescription>
            </FieldContent>
            <Input aria-invalid={missing || undefined} aria-required id={`${id}-name`} maxLength={INFO_PACKAGE_NAME_MAX_LENGTH} onChange={(event) => setName(event.target.value)} value={name} />
            {missing ? <FieldError>{t("create.nameMissing")}</FieldError> : null}
          </Field>
          <Field>
            <FieldContent>
              <FieldLabel htmlFor={`${id}-offer`}>{t("editor.offerWhen")}</FieldLabel>
              <FieldDescription>{t("editor.offerWhenHint")}</FieldDescription>
            </FieldContent>
            <Textarea id={`${id}-offer`} maxLength={INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH} onChange={(event) => setOfferWhen(event.target.value)} rows={2} value={offerWhen} />
          </Field>
          <DialogFooter>
            <Button disabled={create.isPending} onClick={() => close(false)} type="button" variant="outline">{t("actions.cancel")}</Button>
            <Button disabled={create.isPending} type="submit">{t("create.submit")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
