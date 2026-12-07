"use client";

import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { EntryPointReceptionist } from "../receptionists/entry-point-receptionist";
import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { widgetErrorMessage, type WidgetCreate } from "./use-widget-keys";
import { WebsitesField } from "./widget-fields";
import { InstallPanel } from "./widget-install";
import { NAME_MAX, answeringReceptionist, configFromDraft, displayWebsite, draftFromConfig, mainWebsite, nameFromWebsites, nameToSave, widgetName, type WidgetKeyRecord } from "./widget-model";

// New widget: only what a widget needs to work (a name, its websites and who
// answers), optionally starting from another widget's look and chat options,
// then the new widget's code where the person is looking.

type NewWidgetDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The website a new widget starts with: the deployment's own address. */
  defaultOrigin: string;
  /** The widget whose look and options to start from, when Duplicate opened the dialog. */
  startFromId: string | null;
  widgets: WidgetKeyRecord[];
  receptionists: ReceptionistOption[];
  create: (input: WidgetCreate) => Promise<WidgetKeyRecord>;
  pending: boolean;
  error: unknown;
  /** Opens the new widget's dialog at its look. */
  onCustomize: (record: WidgetKeyRecord) => void;
};

export function NewWidgetDialog(props: NewWidgetDialogProps) {
  const { open, onOpenChange } = props;
  const [created, setCreated] = useState<WidgetKeyRecord | null>(null);
  return (
    // A click beside the form doesn't close it and lose what was typed; Cancel and Escape do. Once the widget exists, it does.
    <Dialog disablePointerDismissal={!created} onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-lg">
        {created ? <ReadyStep created={created} defaultOrigin={props.defaultOrigin} onClose={() => onOpenChange(false)} onCustomize={props.onCustomize} /> : <NewWidgetForm {...props} onCreated={setCreated} />}
      </DialogContent>
    </Dialog>
  );
}

function NewWidgetForm({ onOpenChange, defaultOrigin, startFromId, widgets, receptionists, create, pending, error, onCreated }: NewWidgetDialogProps & { onCreated: (record: WidgetKeyRecord) => void }) {
  const { t } = useTranslation("settings");
  const id = useId();
  const startingFrom = widgets.find((widget) => widget.id === startFromId);
  const [name, setName] = useState("");
  const defaultWebsite = defaultOrigin ? [defaultOrigin] : [];
  const [websites, setWebsites] = useState<string[]>(defaultWebsite);
  const [startFrom, setStartFrom] = useState(startingFrom?.id ?? "");
  // A duplicate is answered by the receptionist of the widget it copies, until the owner picks another.
  // One that was archived since can't answer a new widget, so the default does.
  const listed = (widget: WidgetKeyRecord | undefined) => widget?.receptionistId && receptionists.some((receptionist) => receptionist.id === widget.receptionistId) ? widget.receptionistId : null;
  const [receptionistId, setReceptionistId] = useState<string | null>(listed(startingFrom));
  const [receptionistPicked, setReceptionistPicked] = useState(false);
  const [attempted, setAttempted] = useState(false);
  // A website typed into its field and not added yet.
  const [websiteText, setWebsiteText] = useState("");
  const websitesInput = useRef<HTMLInputElement>(null);
  // By name, revoked widgets last and marked: their look can still be copied, but they show nowhere.
  const sources = [...widgets].sort((a, b) => Number(a.status === "revoked") - Number(b.status === "revoked") || widgetName(a, defaultOrigin).localeCompare(widgetName(b, defaultOrigin)));
  const defaultName = receptionists.find((receptionist) => receptionist.isDefault)?.name ?? "";

  const submit = async () => {
    setAttempted(true);
    // Leaving the field added what was typed if it was a website, so what's left isn't one, and the field says why.
    if (websiteText.trim()) { websitesInput.current?.focus(); return; }
    if (!websites.length || pending) return;
    const source = widgets.find((widget) => widget.id === startFrom);
    const label = nameToSave({ name, websites }, null, defaultOrigin);
    const defaultId = answeringReceptionist(null, receptionists);
    try {
      onCreated(await create({
        ...(label ? { label } : {}),
        allowedOrigins: websites,
        config: configFromDraft(draftFromConfig(source?.config ?? {})),
        ...(receptionistId && receptionistId !== defaultId ? { receptionistId } : {}),
      }));
    } catch {
      // The dialog shows the mutation's error.
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("widget.new.title")}</DialogTitle>
        <DialogDescription>{t("widget.new.description")}</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>{t("widget.fields.name")}</FieldLabel>
          <Input id={`${id}-name`} maxLength={NAME_MAX} onChange={(event) => setName(event.target.value)} placeholder={nameFromWebsites(websites, defaultOrigin) || t("widget.fields.namePlaceholder")} value={name} />
          <FieldDescription>{t("widget.fields.nameHint")}</FieldDescription>
        </Field>
        <WebsitesField compact onChange={setWebsites} requireOne={attempted} typing={{ onTextChange: setWebsiteText, inputRef: websitesInput }} websites={websites} />
        <EntryPointReceptionist hint={t("widget.fields.receptionistHint", { name: defaultName })} label={t("widget.fields.receptionist")} onChange={(picked) => { setReceptionistId(picked); setReceptionistPicked(true); }} receptionists={receptionists} value={receptionistId} />
        {sources.length ? (
          <Field>
            <FieldLabel htmlFor={`${id}-from`}>{t("widget.new.startFrom")}</FieldLabel>
            <NativeSelect className="w-full" id={`${id}-from`} onChange={(event) => {
              const next = event.target.value;
              setStartFrom(next);
              if (!receptionistPicked) setReceptionistId(listed(widgets.find((widget) => widget.id === next)));
            }} value={startFrom}>
              <NativeSelectOption value="">{t("widget.new.startFromNone")}</NativeSelectOption>
              {sources.map((widget) => <NativeSelectOption key={widget.id} value={widget.id}>{t(widget.status === "revoked" ? "widget.new.startFromRevoked" : "widget.new.startFromWidget", { name: widgetName(widget, defaultOrigin) || t("widget.list.untitled") })}</NativeSelectOption>)}
            </NativeSelect>
            <FieldDescription>{t("widget.new.startFromHint")}</FieldDescription>
          </Field>
        ) : null}
      </FieldGroup>
      {error ? <p className="text-sm text-destructive" role="alert">{widgetErrorMessage(error, t)}</p> : null}
      <DialogFooter>
        <Button onClick={() => onOpenChange(false)} type="button" variant="outline">{t("widget.new.cancel")}</Button>
        <Button loading={pending} onClick={() => void submit()} type="button">{t("widget.new.create")}</Button>
      </DialogFooter>
    </>
  );
}

function ReadyStep({ created, defaultOrigin, onClose, onCustomize }: { created: WidgetKeyRecord; defaultOrigin: string; onClose: () => void; onCustomize: (record: WidgetKeyRecord) => void }) {
  const { t } = useTranslation("settings");
  const main = mainWebsite(created.allowedOrigins, defaultOrigin);
  const website = main ? displayWebsite(main) : null;
  // The form that had the keyboard is gone: the new title takes it, so a screen reader says the widget is ready.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 outline-none" ref={title} tabIndex={-1}>
          <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><Check className="size-4" /></span>
          {t("widget.ready.title")}
        </DialogTitle>
        <DialogDescription>{website ? t("widget.ready.description", { website }) : t("widget.ready.descriptionAny")}</DialogDescription>
      </DialogHeader>
      <InstallPanel website={website} widgetKey={created.key} />
      <DialogFooter className="sm:justify-between">
        <Button onClick={() => onCustomize(created)} type="button" variant="outline">{t("widget.ready.customize")}</Button>
        <Button onClick={onClose} type="button">{t("widget.ready.done")}</Button>
      </DialogFooter>
    </>
  );
}
