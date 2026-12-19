"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ENTRY_LINK_CODE_LENGTH, ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH, ENTRY_LINK_LABEL_MAX_LENGTH, hostnamesOf, readExternalLinkUrl, type ExternalLinkUrlProblem } from "@lobbystack/shared";

import { intlLocale, resolveLocale } from "@/lib/locale";

import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { EntryPointReceptionist } from "../receptionists/entry-point-receptionist";
import type { ReceptionistOption } from "../receptionists/receptionist-choices";

// New link, and Edit link from a row's menu, on the QR code page: the label
// the team knows the link by and, with several receptionists, who answers it.
// New external link makes one that opens a web address on another website
// instead: its form maps the label to that address. The code is made by the
// server when the link is created and never changes, so a printed sign keeps
// working whatever the link is changed to.

/** What the dialog saves: the body of POST /api/entry-links, or what PATCH changes. */
export type QrLinkValues = { label: string; receptionistId: string } | { label: string; externalUrl: string };

/** The host names this dashboard answers on, which an external link may not open: the signs' and the page's own. */
function dashboardHostnames(host: string): string[] {
  return hostnamesOf([`https://${host}`, typeof window === "undefined" ? "" : window.location.origin]);
}

/** The web address an external link opens, which the owner types; `error` says why it can't be saved, from the dialog's check or the server's. */
function ExternalUrlField({ id, value, onChange, error, hint }: { id: string; value: string; onChange: (value: string) => void; error: string | null; hint: string }) {
  const { t } = useTranslation("settings");
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldContent>
        <FieldLabel htmlFor={id}>{t("qrCode.links.dialog.address")}</FieldLabel>
      </FieldContent>
      <Input
        aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
        aria-invalid={error ? true : undefined}
        autoCapitalize="none"
        autoComplete="off"
        dir="ltr"
        id={id}
        inputMode="url"
        onChange={(event) => onChange(event.target.value)}
        placeholder={t("qrCode.links.dialog.addressPlaceholder")}
        spellCheck={false}
        type="url"
        value={value}
      />
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
    </Field>
  );
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whether the link opens a web address on another website: an external link. */
  external: boolean;
  /** The link being changed; null makes a new one. */
  editing: { label: string; code: string; receptionistId: string | null; externalUrl: string | null } | null;
  receptionists: ReceptionistOption[];
  /** Who answers a new link to begin with: the receptionist the list is filtered to, else the default one. */
  initialReceptionistId: string | null;
  /** The domain signs carry, such as demo.alloplace.com. */
  host: string;
  pending: boolean;
  /** Why the server refused the last save, in the dashboard's language. */
  error: string | null;
  /** The field the server's refusal is about, which shows it in place of the form's alert. */
  errorField?: "label" | "externalUrl" | undefined;
  save: (values: QrLinkValues) => void;
};

export function QrLinkDialog({ open, onOpenChange, external, editing, receptionists, initialReceptionistId, host, pending, error, errorField, save }: Props) {
  const { t, i18n } = useTranslation("settings");
  const ids = { label: useId(), address: useId() };
  const defaultId = receptionists.find((receptionist) => receptionist.isDefault)?.id ?? null;
  const [label, setLabel] = useState("");
  const [receptionistId, setReceptionistId] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [submitted, setSubmitted] = useState(false);
  // Each save the dialog's own checks block, which then moves to the first field they mark, as a refusal of a field by the server does.
  const [blocked, setBlocked] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const fieldRefused = Boolean(error) && (errorField === "label" || (errorField === "externalUrl" && external));
  useEffect(() => {
    if (blocked || fieldRefused) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [blocked, fieldRefused]);
  // Fill the form afresh each time it opens.
  useEffect(() => {
    if (!open) return;
    setLabel(editing?.label ?? "");
    setReceptionistId(editing?.receptionistId ?? null);
    setUrl(editing?.externalUrl ?? "");
    setSubmitted(false);
  }, [editing, open]);

  // A new link starts with the receptionist the list shows, else the default; the choices can arrive after the dialog opens.
  const chosen = receptionistId ?? initialReceptionistId ?? defaultId;
  const labelMissing = submitted && !label.trim();
  const labelError = labelMissing ? t("qrCode.links.dialog.labelMissing") : errorField === "label" ? error : null;
  // The address is checked as the server checks it, once the form has been sent.
  const urlProblem: ExternalLinkUrlProblem | undefined = external && submitted ? readExternalLinkUrl(url, { ownHosts: dashboardHostnames(host) }).problem : undefined;
  const max = new Intl.NumberFormat(intlLocale(resolveLocale(i18n.resolvedLanguage, i18n.language))).format(ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH);
  const urlError = urlProblem ? t(`qrCode.links.externalUrl.${urlProblem}`, { max }) : external && errorField === "externalUrl" ? error : null;
  const several = receptionists.length > 1;
  const defaultName = receptionists.find((receptionist) => receptionist.isDefault)?.name ?? "";
  const title = external ? (editing ? "editExternalTitle" : "newExternalTitle") : editing ? "editTitle" : "newTitle";
  const description = editing ? "editDescription" : external ? "newExternalDescription" : several ? "newDescription" : "newDescriptionOne";

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t(`qrCode.links.dialog.${title}`)}</DialogTitle>
          <DialogDescription>{t(`qrCode.links.dialog.${description}`)}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-6"
          noValidate
          ref={form}
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitted(true);
            if (pending) return;
            const tidyLabel = label.replace(/\s+/g, " ").trim();
            const urlRefused = external && Boolean(readExternalLinkUrl(url, { ownHosts: dashboardHostnames(host) }).problem);
            if (!tidyLabel || urlRefused) {
              setBlocked((count) => count + 1);
              return;
            }
            if (external) {
              save({ label: tidyLabel, externalUrl: url.trim() });
            } else if (chosen) {
              save({ label: tidyLabel, receptionistId: chosen });
            }
          }}
        >
          <FieldGroup>
            <Field data-invalid={labelError ? true : undefined}>
              <FieldContent>
                <FieldLabel htmlFor={ids.label}>{t("qrCode.links.dialog.label")}</FieldLabel>
              </FieldContent>
              <Input
                aria-describedby={labelError ? `${ids.label}-error ${ids.label}-hint` : `${ids.label}-hint`}
                aria-invalid={labelError ? true : undefined}
                autoComplete="off"
                id={ids.label}
                maxLength={ENTRY_LINK_LABEL_MAX_LENGTH}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={t("qrCode.links.dialog.labelPlaceholder")}
                value={label}
              />
              {labelError ? <FieldError id={`${ids.label}-error`}>{labelError}</FieldError> : null}
              <FieldDescription id={`${ids.label}-hint`}>{t("qrCode.links.dialog.labelHint")}</FieldDescription>
            </Field>
            {external ? (
              <ExternalUrlField
                hint={editing ? t("qrCode.links.dialog.externalAddressHint", { address: `${host}/q/${editing.code}` }) : t("qrCode.links.dialog.externalAddressNewHint", { host })}
                id={ids.address}
                error={urlError}
                onChange={setUrl}
                value={url}
              />
            ) : (
              <>
                {several ? (
                  <Field>
                    <EntryPointReceptionist
                      hint={t("qrCode.links.dialog.answeredByHint", { name: defaultName })}
                      label={t("qrCode.links.dialog.answeredBy")}
                      onChange={setReceptionistId}
                      receptionists={receptionists}
                      value={chosen}
                    />
                  </Field>
                ) : null}
                <Field>
                  <FieldContent>
                    <FieldLabel htmlFor={ids.address}>{t("qrCode.links.dialog.address")}</FieldLabel>
                  </FieldContent>
                  <Input
                    aria-describedby={`${ids.address}-hint`}
                    className="font-mono text-muted-foreground"
                    dir="ltr"
                    id={ids.address}
                    readOnly
                    value={`${host}/q/${editing ? editing.code : "·".repeat(ENTRY_LINK_CODE_LENGTH)}`}
                  />
                  <FieldDescription id={`${ids.address}-hint`}>{editing ? t("qrCode.links.dialog.addressHint") : t("qrCode.links.dialog.addressNewHint")}</FieldDescription>
                </Field>
              </>
            )}
          </FieldGroup>
          {error && !fieldRefused ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <DialogFooter>
            <Button disabled={pending} onClick={() => onOpenChange(false)} type="button" variant="outline">{t("qrCode.links.dialog.cancel")}</Button>
            <Button loading={pending} type="submit">{editing ? t("qrCode.links.dialog.save") : t("qrCode.links.dialog.create")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
