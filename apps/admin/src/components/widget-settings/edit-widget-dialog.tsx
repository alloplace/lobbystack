"use client";

import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { intlLocale } from "@/lib/locale";
import { ConfirmActionDialog } from "../confirm-action-dialog";
import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import { Alert, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { widgetErrorMessage, type WidgetSave } from "./use-widget-keys";
import { ChatOptionsFields, GeneralFields, LookFields, type DraftChange } from "./widget-fields";
import { InstallPanel } from "./widget-install";
import { WidgetPreview } from "./widget-preview";
import { answeringReceptionist, configFromDraft, displayWebsite, draftFromRecord, mainWebsite, nameToSave, parseColor, sameDraft, websitesToShow, widgetName, type WidgetDraft, type WidgetKeyRecord } from "./widget-model";
import { ColorDot, StatusBadge, WidgetRowMenu, type RowActions } from "./widget-table";

// A widget's dialog: four tabs, Look and Chat options with a drawing of the
// chat beside them, and a footer that stays in view with Save and says when
// there are changes to save. Closing with unsaved changes asks first, and so
// does leaving the page. People who can't change widgets, and anyone looking
// at a revoked one, get the same tabs to read.

export type EditTab = "general" | "look" | "options" | "install";

/** What the page asks of an open dialog: to close as its X does, asking first about unsaved changes (the browser's Back). */
export type EditWidgetDialogHandle = { requestClose: () => void };

// A tab's panel takes the keyboard on its way to the fields (WAI-ARIA's tabs pattern), so it shows it.
const panelClassName = "rounded-lg focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-4 focus-visible:ring-offset-background";

type EditWidgetDialogProps = {
  open: boolean;
  record: WidgetKeyRecord;
  initialTab: EditTab;
  canManage: boolean;
  businessName: string;
  receptionists: ReceptionistOption[];
  actions: RowActions;
  statusBusy: boolean;
  save: (input: WidgetSave) => Promise<unknown>;
  saving: boolean;
  saveError: unknown;
  /** The dashboard's own address, which names a widget only when it has no other website. */
  defaultOrigin: string;
  onClose: () => void;
  ref?: Ref<EditWidgetDialogHandle>;
};

/** A tab's fields with the drawing of the chat beside them, or below them on a phone. */
function WithPreview({ draft, businessName, children }: { draft: WidgetDraft; businessName: string; children: ReactNode }) {
  return (
    <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_15rem]">
      {children}
      <div className="md:sticky md:top-0 md:self-start"><WidgetPreview businessName={businessName} draft={draft} /></div>
    </div>
  );
}

/** Asks before the page is left or reloaded while `active`. */
function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

function useLastUsedLine(record: WidgetKeyRecord): string {
  const { i18n, t } = useTranslation("settings");
  if (!record.lastUsedAt) return t("widget.edit.neverUsed");
  return t("widget.edit.lastUsed", { date: new Intl.DateTimeFormat(intlLocale(i18n.resolvedLanguage ?? i18n.language), { dateStyle: "medium" }).format(new Date(record.lastUsedAt)) });
}

export function EditWidgetDialog({ open, record, initialTab, canManage, businessName, receptionists, actions, statusBusy, save, saving, saveError, defaultOrigin, onClose, ref }: EditWidgetDialogProps) {
  const { t } = useTranslation("settings");
  const [initial] = useState(() => draftFromRecord(record));
  const [draft, setDraft] = useState<WidgetDraft>(initial);
  const [tab, setTab] = useState<EditTab>(initialTab);
  const [attempted, setAttempted] = useState(false);
  // What to do once the person agrees to drop their changes: close, or open another dialog.
  const [discarding, setDiscarding] = useState<(() => void) | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  // A website typed into its field and not added yet: a change too, saved or refused with the rest.
  const [websiteText, setWebsiteText] = useState("");
  const websitesInput = useRef<HTMLInputElement>(null);
  const typing = websiteText.trim() !== "";
  const readOnly = !canManage || record.status === "revoked";
  const dirty = !readOnly && (typing || !sameDraft(draft, initial, receptionists));
  const lastUsed = useLastUsedLine(record);
  useLeaveWarning(open && dirty);

  const change: DraftChange = (next) => setDraft((current) => ({ ...current, ...next }));
  const guard = (action: () => void) => { if (dirty) setDiscarding(() => action); else action(); };
  useImperativeHandle(ref, () => ({ requestClose: () => guard(onClose) }));
  const name = widgetName(record, defaultOrigin) || t("widget.list.untitled");
  const colorInvalid = attempted && !parseColor(draft.color);
  const website = mainWebsite(record.allowedOrigins, defaultOrigin);

  const submit = async () => {
    setAttempted(true);
    // Leaving the field added what was typed if it was a website, so what's left isn't one, and the field says why.
    if (typing) { setTab("general"); websitesInput.current?.focus(); return; }
    if (!parseColor(draft.color)) { setTab("look"); return; }
    const label = nameToSave(draft, record.label, defaultOrigin);
    const answering = answeringReceptionist(record.receptionistId, receptionists);
    const receptionistId = draft.receptionistId && draft.receptionistId !== answering ? draft.receptionistId : undefined;
    try {
      await save({ id: record.id, ...(label ? { label } : {}), allowedOrigins: draft.websites, config: configFromDraft(draft), ...(receptionistId ? { receptionistId } : {}) });
      toast.success(t("widget.edit.saved", { name: label || name }));
      onClose();
    } catch {
      // The footer shows the mutation's error.
    }
  };

  // The header's menu acts on the widget at once; Duplicate leaves this dialog, so it asks first with unsaved changes.
  const headerActions: RowActions = { ...actions, onDuplicate: actions.onDuplicate ? (widget) => guard(() => actions.onDuplicate?.(widget)) : undefined };

  return (
    <>
      <Dialog onOpenChange={(next) => { if (!next) guard(onClose); }} open={open}>
        <DialogContent
          className="flex max-h-[calc(100svh-2rem)] flex-col gap-0 p-0 sm:max-w-3xl md:h-[min(46rem,calc(100svh-2rem))]"
          // The open tab, rather than the header's menu: the arrow keys move between tabs, Tab goes into the fields.
          initialFocus={() => popup.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? true}
          ref={popup}
        >
          <DialogHeader className="gap-1 border-b px-6 pt-6 pb-4 pe-14">
            <div className="flex min-w-0 items-center gap-2">
              <ColorDot color={record.config.color} />
              <DialogTitle className="truncate leading-normal">{name}</DialogTitle>
              <StatusBadge status={record.status} />
              <div className="ms-auto"><WidgetRowMenu actions={headerActions} canManage={canManage} disabled={statusBusy} ownOrigin={defaultOrigin} record={record} withEdit={false} /></div>
            </div>
            <DialogDescription className="flex min-w-0 flex-wrap gap-x-1.5">
              <span>{lastUsed}</span>
              {record.allowedOrigins.length ? <><span aria-hidden="true">·</span><span className="min-w-0 truncate" dir="ltr">{websitesToShow(record.allowedOrigins, defaultOrigin).map(displayWebsite).join(", ")}</span></> : null}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
            {readOnly ? <Alert className="mb-4"><AlertDescription>{record.status === "revoked" ? t(canManage && actions.onDuplicate ? "widget.edit.revokedDuplicate" : "widget.edit.revoked") : t("widget.readOnly")}</AlertDescription></Alert> : null}
            <Tabs onValueChange={(value) => setTab(value as EditTab)} value={tab}>
              {/* Sideways only: the active tab's line sits a pixel below the list, which would add a scrollbar on Windows. */}
              <div className="overflow-x-auto overflow-y-hidden pb-px">
                <TabsList variant="line">
                  <TabsTrigger value="general">{t("widget.edit.tabs.general")}</TabsTrigger>
                  <TabsTrigger value="look">{t("widget.edit.tabs.look")}</TabsTrigger>
                  <TabsTrigger value="options">{t("widget.edit.tabs.options")}</TabsTrigger>
                  {record.status === "revoked" ? null : <TabsTrigger value="install">{t("widget.edit.tabs.install")}</TabsTrigger>}
                </TabsList>
              </div>
              <div className="pt-4">
                <TabsContent className={panelClassName} keepMounted value="general"><GeneralFields draft={draft} onChange={change} ownOrigin={defaultOrigin} readOnly={readOnly} receptionists={receptionists} websitesTyping={{ onTextChange: setWebsiteText, inputRef: websitesInput }} /></TabsContent>
                <TabsContent className={panelClassName} keepMounted value="look"><WithPreview businessName={businessName} draft={draft}><LookFields businessName={businessName} colorInvalid={colorInvalid} draft={draft} onChange={change} readOnly={readOnly} /></WithPreview></TabsContent>
                <TabsContent className={panelClassName} keepMounted value="options"><WithPreview businessName={businessName} draft={draft}><ChatOptionsFields draft={draft} onChange={change} readOnly={readOnly} /></WithPreview></TabsContent>
                {record.status === "revoked" ? null : <TabsContent className={panelClassName} keepMounted value="install"><InstallPanel website={website ? displayWebsite(website) : null} widgetKey={record.key} /></TabsContent>}
              </div>
            </Tabs>
          </div>
          <div className="flex flex-col gap-3 border-t px-6 py-4">
            {saveError ? <p className="text-sm text-destructive" role="alert">{widgetErrorMessage(saveError, t)}</p> : null}
            {readOnly ? (
              <div className="flex justify-end"><Button onClick={onClose} type="button" variant="outline">{t("widget.edit.close")}</Button></div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span aria-live="polite" className="text-sm text-muted-foreground">{dirty ? t("widget.edit.unsaved") : ""}</span>
                <div className="ms-auto flex gap-2">
                  <Button onClick={() => guard(onClose)} type="button" variant="outline">{t("widget.edit.cancel")}</Button>
                  <Button disabled={!dirty} loading={saving} onClick={() => void submit()} type="button">{t("widget.edit.save")}</Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmActionDialog
        cancelLabel={t("widget.discard.keep")}
        confirmLabel={t("widget.discard.confirm")}
        confirmVariant="destructive"
        description={t("widget.discard.description")}
        onConfirm={() => { const then = discarding; setDiscarding(null); then?.(); }}
        onOpenChange={(next) => { if (!next) setDiscarding(null); }}
        open={discarding !== null}
        title={t("widget.discard.title")}
      />
    </>
  );
}
