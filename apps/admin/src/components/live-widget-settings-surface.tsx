"use client";

import { useTable, type PaginationState } from "@tanstack/react-table";
import { Plus, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { useActiveBusiness } from "@/hooks/use-active-business";
import { ConfirmActionDialog } from "./confirm-action-dialog";
import { DataTablePagination, paginationFeatures } from "./data-table/pagination";
import { LiveNotificationSettingsSurface } from "./live-notification-settings-surface";
import { TableCardSkeleton } from "./loading-skeletons";
import { PageSurface } from "./page-surface";
import { useReceptionistChoices } from "./receptionists/receptionist-choices";
import { SectionBlock } from "./section-block";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Surface } from "./ui/surface";
import { EditWidgetDialog, type EditTab, type EditWidgetDialogHandle } from "./widget-settings/edit-widget-dialog";
import { NewWidgetDialog } from "./widget-settings/new-widget-dialog";
import { NEW_WIDGET_DIALOG, useDialogAddress } from "./widget-settings/use-dialog-address";
import { useWidgetKeys, widgetErrorMessage } from "./widget-settings/use-widget-keys";
import { filterCounts, inFilter, matchesSearch, widgetName, type WidgetFilter, type WidgetKeyRecord, type WidgetStatus } from "./widget-settings/widget-model";
import { WidgetTable, type RowActions } from "./widget-settings/widget-table";

// Settings > Website widget: the business's widgets as a table with search
// and a status filter, a New widget dialog that ends with the new widget's
// code, and a dialog per widget for its settings. The person's own alerts
// for website chats follow, saved as they change.

type EditState = { open: boolean; record: WidgetKeyRecord; tab: EditTab; session: number };
type NewState = { open: boolean; startFromId: string | null; session: number };

function WidgetToolbar({ search, onSearch, filter, onFilter, counts, showFilters, onNew }: { search: string; onSearch: (search: string) => void; filter: WidgetFilter; onFilter: (filter: WidgetFilter) => void; counts: Record<WidgetFilter, number>; showFilters: boolean; onNew?: (() => void) | undefined }) {
  const { t } = useTranslation("settings");
  const searchId = useId();
  const filterId = useId();
  const filters: WidgetFilter[] = ["all", "active", "disabled", ...(counts.revoked || filter === "revoked" ? ["revoked" as const] : [])];
  if (!showFilters && !onNew) return null;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      {showFilters ? (
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative w-full sm:max-w-sm">
            <label className="sr-only" htmlFor={searchId}>{t("widget.list.search")}</label>
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-10" id={searchId} onChange={(event) => onSearch(event.target.value)} placeholder={t("widget.list.search")} type="search" value={search} />
          </div>
          <label className="sr-only" htmlFor={filterId}>{t("widget.list.statusFilter")}</label>
          <NativeSelect className="w-full sm:w-44" id={filterId} onChange={(event) => onFilter(event.target.value as WidgetFilter)} value={filter}>
            {filters.map((option) => <NativeSelectOption key={option} value={option}>{t(`widget.list.filters.${option}`, { number: counts[option] })}</NativeSelectOption>)}
          </NativeSelect>
        </div>
      ) : <div />}
      {onNew ? <Button className="flex-none" onClick={onNew}><Plus data-icon="inline-start" />{t("widget.list.new")}</Button> : null}
    </div>
  );
}

function EmptyList({ text, hint, action }: { text: string; hint?: string | undefined; action?: { label: string; onClick: () => void } | undefined }) {
  return (
    <Surface className="flex flex-col items-center gap-1 p-8 text-center">
      <p className="text-sm font-medium">{text}</p>
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      {action ? <Button className="mt-3" onClick={action.onClick} size="sm" variant="outline">{action.label}</Button> : null}
    </Surface>
  );
}

/** The search, the filter and the page of the list, the page going back to the first whenever the others change. */
function useListView(rows: WidgetKeyRecord[]) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<WidgetFilter>("all");
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 20 });
  const visible = rows.filter((record) => inFilter(record, filter) && matchesSearch(record, search));
  const table = useTable({ features: paginationFeatures, data: visible, columns: [], manualPagination: true, rowCount: visible.length, onPaginationChange: setPagination, state: { pagination } });
  // Back to a page that exists when a revoke empties the last one.
  const lastPage = Math.max(0, Math.ceil(visible.length / pagination.pageSize) - 1);
  useEffect(() => {
    if (pagination.pageIndex > lastPage) setPagination((current) => ({ ...current, pageIndex: lastPage }));
  }, [lastPage, pagination.pageIndex]);
  const pageIndex = Math.min(pagination.pageIndex, lastPage);
  const page = visible.slice(pageIndex * pagination.pageSize, (pageIndex + 1) * pagination.pageSize);
  const firstPage = () => setPagination((current) => ({ ...current, pageIndex: 0 }));
  return {
    search, filter, table, visible, page,
    changeSearch: (next: string) => { setSearch(next); firstPage(); },
    changeFilter: (next: WidgetFilter) => { setFilter(next); firstPage(); },
  };
}

export function LiveWidgetSettingsSurface({ defaultOrigin = "" }: { defaultOrigin?: string } = {}) {
  const { t } = useTranslation("settings");
  const { businesses, business } = useActiveBusiness();
  const businessId = business?.businessId;
  const canManage = business ? ["business_owner", "business_admin"].includes(business.role) : false;
  const { billing, keys, create, save, setStatus, changing } = useWidgetKeys(businessId);
  const { receptionists } = useReceptionistChoices(businessId);
  const rows = keys.data?.keys ?? [];
  const counts = filterCounts(rows);
  const view = useListView(rows);
  const issuanceEnabled = billing.data?.widgetIssuanceEnabled === true;
  const canCreate = canManage && issuanceEnabled;
  const sessions = useRef(0);
  const [newWidget, setNewWidget] = useState<NewState>({ open: false, startFromId: null, session: 0 });
  const [editing, setEditing] = useState<EditState | null>(null);
  // Kept after the confirmation closes, so its title doesn't change while it fades.
  const [revoking, setRevoking] = useState<WidgetKeyRecord | null>(null);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const askRevoke = (record: WidgetKeyRecord) => { setRevoking(record); setRevokeOpen(true); };

  const openEdit = (record: WidgetKeyRecord, tab: EditTab = "general") => { save.reset(); setEditing({ open: true, record, tab, session: ++sessions.current }); };
  const closeEdit = () => setEditing((current) => current && { ...current, open: false });
  const openNew = (startFromId: string | null) => { closeEdit(); create.reset(); setNewWidget({ open: true, startFromId, session: ++sessions.current }); };

  // The open dialog is in the address: Back closes it, and a link or a reload opens it.
  const editDialog = useRef<EditWidgetDialogHandle>(null);
  useDialogAddress(editing?.open ? editing.record.id : newWidget.open ? NEW_WIDGET_DIALOG : null, {
    ready: Boolean(business) && keys.isSuccess && !billing.isPending,
    onBack: () => {
      // A question on top of the dialog goes first.
      if (revokeOpen) setRevokeOpen(false);
      else if (editing?.open) editDialog.current?.requestClose();
      else setNewWidget((current) => ({ ...current, open: false }));
    },
    onLink: (dialog) => {
      if (dialog === NEW_WIDGET_DIALOG) {
        if (!canCreate) return false;
        openNew(null);
        return true;
      }
      const record = rows.find((row) => row.id === dialog);
      if (record) openEdit(record);
      return Boolean(record);
    },
  });
  // Each change waits for its own answer: a mutation's own callbacks would follow only the latest of several.
  const changeStatus = async (record: WidgetKeyRecord, status: Exclude<WidgetStatus, "revoked">) => {
    // In a widget's dialog its badge says it; a toast there would cover the dialog's Save.
    const quiet = Boolean(editing?.open);
    try {
      await setStatus.mutateAsync({ id: record.id, status });
      if (!quiet) toast.success(t(status === "disabled" ? "widget.actions.paused" : "widget.actions.resumed", { name: widgetName(record, defaultOrigin) || t("widget.list.untitled") }));
    } catch (error) {
      toast.error(widgetErrorMessage(error, t));
    }
  };
  const actions: RowActions = { onOpen: (record) => openEdit(record), onDuplicate: canCreate ? (record) => openNew(record.id) : undefined, onStatus: (record, status) => void changeStatus(record, status), onRevoke: askRevoke };
  const busyIds = new Set(changing.map((change) => change.id));

  // Nothing to show: a search that finds nothing, else a status no widget has (All, when every one was revoked).
  const searching = Boolean(view.search.trim());
  const list = businesses.isLoading || keys.isLoading ? <TableCardSkeleton columns={5} />
    : businesses.isError || keys.isError ? <EmptyList action={{ label: t("widget.list.retry"), onClick: () => void (businesses.isError ? businesses.refetch() : keys.refetch()) }} text={t("widget.list.unavailable")} />
      : rows.length === 0 ? <EmptyList hint={canCreate ? t("widget.list.emptyHint") : undefined} text={t("widget.list.empty")} />
        : view.visible.length === 0 ? <EmptyList hint={!searching && view.filter === "all" && canCreate ? t("widget.list.emptyHint") : undefined} text={searching ? t("widget.list.noMatches") : t(`widget.list.emptyFilter.${view.filter}`)} />
          : <WidgetTable actions={actions} busyIds={busyIds} canManage={canManage} ownOrigin={defaultOrigin} receptionists={receptionists} rows={view.page} />;

  return (
    <PageSurface title={t("widget.title")}>
      <div className="flex w-full flex-col gap-12">
        <SectionBlock description={t("widget.list.description")} title={t("widget.list.title")}>
          {/* For the people who could make widgets: it tells them they can still change theirs, which members can't. */}
          {canManage && billing.isSuccess && !issuanceEnabled ? <Alert><AlertTitle>{t("widget.restricted.title")}</AlertTitle><AlertDescription>{t("widget.restricted.description")}</AlertDescription></Alert> : null}
          {business && !canManage ? <Alert><AlertDescription>{t("widget.readOnlyList")}</AlertDescription></Alert> : null}
          <WidgetToolbar counts={counts} filter={view.filter} onFilter={view.changeFilter} onNew={canCreate ? () => openNew(null) : undefined} onSearch={view.changeSearch} search={view.search} showFilters={rows.length > 1 || Boolean(view.search) || view.filter !== "all"} />
          {list}
          {view.filter === "all" && !view.search && counts.revoked ? <button className="self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => view.changeFilter("revoked")} type="button">{t("widget.list.showRevoked", { number: counts.revoked })}</button> : null}
          <DataTablePagination labels={{
            rowsPerPage: t("agent:pagination.rowsPerPage"),
            pageOf: (page, pages) => t("agent:pagination.pageOf", { page, total: pages }),
            firstPage: t("agent:pagination.firstPage"),
            previousPage: t("agent:pagination.previousPage"),
            nextPage: t("agent:pagination.nextPage"),
            lastPage: t("agent:pagination.lastPage"),
            goToPage: (page) => t("agent:pagination.goToPage", { page }),
          }} table={view.table} />
        </SectionBlock>
        <SectionBlock description={t("widget.alerts.description")} title={t("widget.alerts.title")}>
          <LiveNotificationSettingsSurface widgetOnly />
        </SectionBlock>
      </div>
      <NewWidgetDialog
        create={create.mutateAsync} defaultOrigin={defaultOrigin} error={create.error} key={`new-${newWidget.session}`}
        onCustomize={(record) => { setNewWidget((current) => ({ ...current, open: false })); openEdit(record, "look"); }}
        onOpenChange={(open) => setNewWidget((current) => ({ ...current, open }))}
        open={newWidget.open} pending={create.isPending} receptionists={receptionists} startFromId={newWidget.startFromId} widgets={rows}
      />
      {editing ? (
        <EditWidgetDialog
          actions={actions} businessName={business?.name ?? ""} canManage={canManage} defaultOrigin={defaultOrigin} initialTab={editing.tab} key={`edit-${editing.session}`} onClose={closeEdit} open={editing.open} ref={editDialog}
          receptionists={receptionists} record={rows.find((record) => record.id === editing.record.id) ?? editing.record}
          save={save.mutateAsync} saveError={save.error} saving={save.isPending} statusBusy={busyIds.has(editing.record.id)}
        />
      ) : null}
      <ConfirmActionDialog
        cancelLabel={t("widget.revoke.cancel")} confirmLabel={t("widget.revoke.confirm")} confirmVariant="destructive" description={t("widget.revoke.description")}
        onConfirm={async () => {
          if (!revoking) return;
          try {
            await setStatus.mutateAsync({ id: revoking.id, status: "revoked" });
          } catch (error) {
            toast.error(widgetErrorMessage(error, t));
            throw error;
          }
          if (editing?.record.id === revoking.id) closeEdit();
          toast.success(t("widget.actions.revoked", { name: widgetName(revoking, defaultOrigin) || t("widget.list.untitled") }));
        }}
        onOpenChange={setRevokeOpen} open={revokeOpen} pending={revoking ? busyIds.has(revoking.id) : false}
        title={t("widget.revoke.title", { name: revoking ? widgetName(revoking, defaultOrigin) || t("widget.list.untitled") : "" })}
      />
    </PageSurface>
  );
}
