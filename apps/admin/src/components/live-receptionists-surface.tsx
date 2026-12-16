"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTable, type PaginationState } from "@tanstack/react-table";
import { Archive, ArchiveRestore, ArrowDown, ArrowDownAZ, ArrowUp, MoreHorizontal, Pause, Pencil, Play, Plus, Search, Settings2, Sparkles, Star } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { locationAddress, locationPlace, receptionistPagePath, receptionistsAreListings, runtimeLocaleEndonyms, type HoursWindow, type ReceptionistLocationFields, type ReceptionistUpgrade } from "@lobbystack/shared";

import { useBusinessHours } from "@/components/business-hours-section";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { enterpriseSalesHref } from "@/lib/billing-plans";
import { formatDateTime } from "@/lib/locale";
import { requestJson } from "@/lib/request-json";
import { cn } from "@/lib/utils";
import { DataTablePagination, paginationFeatures } from "./data-table/pagination";
import { TableCardSkeleton } from "./loading-skeletons";
import { PageSurface } from "./page-surface";
import { ReceptionistAvatar } from "./receptionists/receptionist-avatar";
import { receptionistsQueryKey, useReceptionistChoices, type ReceptionistOption } from "./receptionists/receptionist-choices";
import { ReceptionistEditor, type EditableReceptionist, type ReceptionistEditorValues } from "./receptionists/receptionist-editor";
import { receptionistErrorMessage, receptionistLimitMessage, receptionistLocationRefusal, type ReceptionistAction } from "./receptionists/receptionist-errors";
import { sameHours } from "./receptionists/receptionist-hours-section";
import { locationChange, type ReceptionistLocationRow } from "./receptionists/receptionist-location-section";
import { Badge } from "./ui/badge";
import { Button, buttonVariants } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "./ui/item";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { useOpenUpgradePlanDialog } from "./upgrade-plan-dialog-context";

// The Receptionists page, /agent/receptionists: every receptionist of the
// business in a table with a search, a status filter and pages of 10. Owners
// and admins add receptionists, edit what each is called, where it is and
// where its page is, order them, pause, resume, archive and restore them, and pick the
// default one; AI settings changes how each answers. Free and Starter include
// one receptionist, so they see its row and an upgrade card; Pro's next step
// is Enterprise, through sales; self-hosting and the deployment's cap offer
// nothing to buy.

/** A row of the table, as GET /api/receptionists gives it. */
export type ReceptionistRow = ReceptionistOption & {
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  phoneNumbers: number;
  widgetKeys: number;
  entryLinks: number;
  /** Where it is; null gives the business page's address. */
  location: ReceptionistLocationRow | null;
  /** Its own opening hours; null keeps the business's, as the default always does. */
  hours: HoursWindow[] | null;
};

/** The business page's address as a receptionist without a location of its own sees it: its country, and whether it gives the address. */
export type BusinessPageAddress = { countryCode: string | null; published: boolean };

/** How many receptionists the plan allows active, the deployment's cap, how many the business has, and what raises the limit. */
export type ReceptionistAllowance = { plan: string; limit: number; cap: number; active: number; current: number; canAdd: boolean; upgrade: ReceptionistUpgrade };

export type ReceptionistListPage = {
  receptionists: ReceptionistRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: { active: number; paused: number; archived: number };
  allowance: ReceptionistAllowance;
  businessPageAddress: BusinessPageAddress;
};

export type ReceptionistStatusFilter = "all" | "active" | "paused" | "archived";

export type ReceptionistListFilters = { status: ReceptionistStatusFilter; search: string; page: number; pageSize: number };

export const receptionistListQueryKey = (businessId: string | undefined, filters: ReceptionistListFilters) => [...receptionistsQueryKey(businessId), "list", filters] as const;

/** The API address of a page of the table. */
export function receptionistListUrl(businessId: string, filters: ReceptionistListFilters): string {
  const query = new URLSearchParams({ businessId });
  if (filters.status === "archived") query.set("view", "archived");
  else if (filters.status !== "all") query.set("status", filters.status);
  if (filters.search) query.set("search", filters.search);
  query.set("page", String(filters.page));
  query.set("pageSize", String(filters.pageSize));
  return `/api/receptionists?${query.toString()}`;
}

/** What PATCH /api/receptionists/[id] is sent: the fields an edit changed, and of the location only its changed fields. */
export type ReceptionistIdentityChange = Partial<Omit<ReceptionistEditorValues, "location">> & { location?: Partial<ReceptionistLocationFields> | null };

/**
 * What the editor's values change on the receptionist being edited: the
 * location's changed fields, or null to remove it (locationChange), and its
 * whole week of opening hours, or null for the business's, if they changed.
 * The default one keeps its page, language, listing and the business's hours.
 */
export function receptionistIdentityPatch(editing: EditableReceptionist, values: ReceptionistEditorValues): ReceptionistIdentityChange {
  const patch: ReceptionistIdentityChange = {};
  if (values.name !== editing.name) patch.name = values.name;
  if (values.description !== editing.description) patch.description = values.description;
  if (values.knowledgeScope !== editing.knowledgeScope) patch.knowledgeScope = values.knowledgeScope;
  const location = locationChange(editing.location, values.location);
  if (location !== undefined) patch.location = location;
  if (!editing.isDefault) {
    // An emptied page address keeps the one it has.
    if (values.handle && values.handle !== editing.handle) patch.handle = values.handle;
    if (values.locale !== editing.locale) patch.locale = values.locale;
    if (values.listed !== editing.listed) patch.listed = values.listed;
    if (values.hours !== undefined && !sameHours(editing.hours, values.hours)) patch.hours = values.hours;
  }
  return patch;
}

/**
 * Adds a receptionist with POST, leaving out an empty page address, location
 * and week, or sends an edit's changes with PATCH (receptionistIdentityPatch);
 * an edit that changes nothing sends nothing.
 */
async function saveReceptionist(businessId: string, receptionist: ReceptionistRow | null, values: ReceptionistEditorValues): Promise<{ receptionist: { name: string } }> {
  if (!receptionist) {
    const { handle, location, hours, ...rest } = values;
    return await requestJson<{ receptionist: { name: string } }>(`/api/receptionists?businessId=${encodeURIComponent(businessId)}`, { method: "POST", body: JSON.stringify({ ...rest, ...(handle ? { handle } : {}), ...(location ? { location } : {}), ...(hours ? { hours } : {}) }) });
  }
  const patch = receptionistIdentityPatch(receptionist, values);
  if (!Object.keys(patch).length) return { receptionist: { name: receptionist.name } };
  return await requestJson<{ receptionist: { name: string } }>(`/api/receptionists/${encodeURIComponent(receptionist.id)}?businessId=${encodeURIComponent(businessId)}`, { method: "PATCH", body: JSON.stringify(patch) });
}

/** The order with one receptionist moved a place up or down; the default stays first. */
export function movedReceptionistOrder(receptionists: ReceptionistOption[], id: string, direction: -1 | 1): string[] | null {
  const defaults = receptionists.filter((receptionist) => receptionist.isDefault).map((receptionist) => receptionist.id);
  const others = receptionists.filter((receptionist) => !receptionist.isDefault).map((receptionist) => receptionist.id);
  const from = others.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= others.length) return null;
  [others[from], others[to]] = [others[to]!, others[from]!];
  return [...defaults, ...others];
}

type RowAction = Exclude<ReceptionistAction, "add" | "edit" | "order">;

const statusFilters: ReceptionistStatusFilter[] = ["all", "active", "paused", "archived"];

/** The Receptionists page; `listings` is the brand's setting unless a test sets it. */
export function LiveReceptionistsSurface({ listings = receptionistsAreListings() }: { listings?: boolean } = {}) {
  const { i18n, t } = useTranslation(["receptionists", "agent", "settings"]);
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const openUpgradePlanDialog = useOpenUpgradePlanDialog();
  const statusId = useId();
  const searchId = useId();
  const { businesses, business } = useActiveBusiness();
  const businessId = business?.businessId;
  const canManage = business ? ["business_owner", "business_admin"].includes(business.role) : false;
  const locale = i18n.resolvedLanguage ?? i18n.language;

  const [status, setStatus] = useState<ReceptionistStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 10 });
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ReceptionistRow | null>(null);
  const [archiveCandidate, setArchiveCandidate] = useState<ReceptionistRow | null>(null);
  const [defaultCandidate, setDefaultCandidate] = useState<ReceptionistRow | null>(null);
  const [sortOpen, setSortOpen] = useState(false);

  const filters: ReceptionistListFilters = { status, search: search.trim(), page: pagination.pageIndex + 1, pageSize: pagination.pageSize };
  const list = useQuery({
    queryKey: receptionistListQueryKey(businessId, filters),
    queryFn: () => requestJson<ReceptionistListPage>(receptionistListUrl(businessId!, filters)),
    enabled: Boolean(businessId),
    placeholderData: keepPreviousData,
  });
  const choices = useReceptionistChoices(businessId);
  const businessHours = useBusinessHours(businessId ?? "");
  const rows = list.data?.receptionists ?? [];
  const total = list.data?.total ?? 0;
  const counts = list.data?.counts;
  const allowance = list.data?.allowance;
  const currentCount = counts ? counts.active + counts.paused : 0;
  const everyCount = counts ? currentCount + counts.archived : 0;
  const defaultReceptionist = choices.receptionists.find((receptionist) => receptionist.isDefault) ?? null;

  const table = useTable({ features: paginationFeatures, data: rows, columns: [], manualPagination: true, rowCount: total, onPaginationChange: setPagination, state: { pagination } });

  // Back to a page that exists after archiving the last row of the last one.
  useEffect(() => {
    if (!list.data) return;
    setPagination((current) => {
      const lastPage = Math.max(0, Math.ceil(total / current.pageSize) - 1);
      return current.pageIndex > lastPage ? { ...current, pageIndex: lastPage } : current;
    });
  }, [list.data, total]);

  const invalidate = useCallback(async () => { await queryClient.invalidateQueries({ queryKey: receptionistsQueryKey(businessId) }); }, [businessId, queryClient]);

  const save = useMutation({
    mutationFn: async ({ receptionist, values }: { receptionist: ReceptionistRow | null; values: ReceptionistEditorValues }) => await saveReceptionist(businessId!, receptionist, values),
    onSuccess: async (result, { receptionist }) => {
      toast.success(t(receptionist ? "toast.saved" : "toast.added", { name: result.receptionist.name }));
      setEditorOpen(false);
      setEditing(null);
      await invalidate();
    },
  });

  const act = useMutation({
    mutationFn: async ({ receptionist, action }: { receptionist: ReceptionistRow; action: RowAction }) => (
      await requestJson<{ receptionist: { name: string; status: string } | null }>(`/api/receptionists/${encodeURIComponent(receptionist.id)}?businessId=${encodeURIComponent(businessId!)}`, { method: "POST", body: JSON.stringify({ action }) })
    ),
    onSuccess: async (result, { receptionist, action }) => {
      const name = receptionist.name;
      if (action === "restore") toast.success(t(receptionist.status === "active" && result.receptionist?.status === "paused" ? "toast.restoredPaused" : "toast.restored", { name }));
      else toast.success(t({ pause: "toast.paused", resume: "toast.resumed", archive: "toast.archived", make_default: "toast.madeDefault" }[action], { name }));
      await invalidate();
    },
    onError: (error, { action }) => { toast.error(receptionistErrorMessage(error, t, action, allowance)); },
  });

  // A custom order, or "alphabetical": by name from now on, new receptionists included.
  const reorder = useMutation({
    mutationFn: async (order: string[] | "alphabetical") => await requestJson(`/api/receptionists/order?businessId=${encodeURIComponent(businessId!)}`, { method: "PUT", body: JSON.stringify(order === "alphabetical" ? { order } : { receptionistIds: order }) }),
    onSuccess: invalidate,
    onError: (error) => { toast.error(receptionistErrorMessage(error, t, "order")); },
  });

  const startAdding = useCallback(() => {
    if (!allowance) return;
    if (allowance.canAdd) {
      save.reset();
      setEditing(null);
      setEditorOpen(true);
    } else if (allowance.current >= allowance.cap) {
      toast.error(t("errors.cap"));
    } else if (allowance.limit <= 1 && allowance.upgrade === "plan") {
      openUpgradePlanDialog();
    } else {
      toast.error(receptionistLimitMessage(allowance, t));
    }
  }, [allowance, openUpgradePlanDialog, save, t]);

  // Add receptionist in a dropdown opens this page with ?add=1.
  const wantsAdd = searchParams.get("add") === "1";
  useEffect(() => {
    if (!wantsAdd || !list.data) return;
    const query = new URLSearchParams(searchParams.toString());
    query.delete("add");
    const rest = query.toString();
    router.replace(rest ? `${pathname}?${rest}` : pathname, { scroll: false });
    if (canManage) startAdding();
    // Once per arrival with ?add=1.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsAdd, Boolean(list.data)]);

  const changeFilter = (next: Partial<Pick<ReceptionistListFilters, "status" | "search">>) => {
    if (next.status !== undefined) setStatus(next.status);
    if (next.search !== undefined) setSearch(next.search);
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  };

  if (businesses.isLoading) return <TableCardSkeleton columns={6} />;
  if (!business) return <PageSurface title={t("agent:sections.receptionists.title")}><p className="text-sm text-muted-foreground">{t("agent:empty.description")}</p></PageSurface>;
  if (list.isError) return <PageSurface title={t("agent:sections.receptionists.title")}><p className="text-sm text-destructive">{t("page.unavailable")}</p></PageSurface>;

  // Ordering moves rows through the whole list, so it needs every current row in its place: no search, no status filter.
  const ordering = canManage && status === "all" && !search.trim() && currentCount >= 3;
  const orderIds = choices.receptionists.filter((receptionist) => !receptionist.isDefault).map((receptionist) => receptionist.id);
  const showFilters = everyCount > 1 || status !== "all" || Boolean(search);
  const columns = 6 + (ordering ? 1 : 0) + (canManage ? 1 : 0);

  return (
    <PageSurface title={t("agent:sections.receptionists.title")}>
      <div className="flex w-full flex-col gap-6">
        {allowance ? <AllowanceNotice allowance={allowance} canManage={canManage} onUpgrade={openUpgradePlanDialog} salesHref={enterpriseSalesHref(t("settings:billing.upgradeDialog.enterpriseSubject"))} /> : null}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {showFilters ? (
            <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative w-full sm:max-w-sm">
                <label className="sr-only" htmlFor={searchId}>{t("toolbar.search")}</label>
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id={searchId} type="search" className="pl-10" placeholder={t("toolbar.search")} value={search} onChange={(event) => changeFilter({ search: event.target.value })} />
              </div>
              <label className="sr-only" htmlFor={statusId}>{t("toolbar.status")}</label>
              <NativeSelect id={statusId} className="w-full sm:w-44" value={status} onChange={(event) => changeFilter({ status: event.target.value as ReceptionistStatusFilter })}>
                {statusFilters.map((filter) => (
                  <NativeSelectOption key={filter} value={filter}>
                    {t(`toolbar.${filter}`, { number: filter === "all" ? currentCount : counts?.[filter] ?? 0 })}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          ) : <div />}
          {canManage ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {currentCount >= 3 && status !== "archived" ? (
                <Button variant="outline" onClick={() => setSortOpen(true)} disabled={reorder.isPending}><ArrowDownAZ data-icon="inline-start" />{t("toolbar.sort")}</Button>
              ) : null}
              <Button onClick={startAdding} disabled={!allowance}><Plus data-icon="inline-start" />{t("toolbar.add")}</Button>
            </div>
          ) : null}
        </div>

        {list.isLoading ? <TableCardSkeleton columns={6} /> : (
          <>
            <TableCard>
              <Table className="w-full min-w-[64rem] table-fixed">
                <colgroup>
                  <col className="w-[25%]" />
                  <col className="w-[18%]" />
                  <col className="w-[17%]" />
                  <col className="w-[10%]" />
                  <col className="w-[16%]" />
                  <col className="w-[12%]" />
                  {ordering ? <col className="w-20" /> : null}
                  {canManage ? <col className="w-14" /> : null}
                </colgroup>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("table.receptionist")}</TableHead>
                    <TableHead>{t("table.page")}</TableHead>
                    <TableHead>{t("table.location")}</TableHead>
                    <TableHead>{t("table.status")}</TableHead>
                    <TableHead>{t("table.answers")}</TableHead>
                    <TableHead>{t("table.language")}</TableHead>
                    {ordering ? <TableHead>{t("table.order")}</TableHead> : null}
                    {canManage ? <TableHead><span className="sr-only">{t("table.actions")}</span></TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length ? rows.map((row) => {
                    const place = orderIds.indexOf(row.id);
                    const busy = act.isPending && act.variables?.receptionist.id === row.id;
                    return (
                      <TableRow key={row.id} className="h-14" data-receptionist={row.id}>
                        <TableCell className="max-w-0">
                          <div className="flex min-w-0 items-center gap-3">
                            <ReceptionistAvatar id={row.id} name={row.name} />
                            <div className="flex min-w-0 flex-col">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="truncate font-medium" title={row.name}>{row.name}</span>
                                {row.isDefault ? <Badge variant="secondary" className="flex-none"><Star data-icon="inline-start" aria-hidden="true" />{t("table.default")}</Badge> : null}
                              </div>
                              {row.description ? <span className="truncate text-sm text-muted-foreground" title={row.description}>{row.description}</span> : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="max-w-0">
                          {row.archivedAt ? <span className="text-sm text-muted-foreground">—</span> : (
                            <div className="flex min-w-0 flex-col">
                              <a className="truncate text-sm text-foreground underline-offset-4 hover:underline" dir="ltr" href={receptionistPagePath(business.slug, row.isDefault ? null : row.handle)} rel="noreferrer" target="_blank">
                                {receptionistPagePath(business.slug, row.isDefault ? null : row.handle)}
                              </a>
                              {!row.listed ? <span className="truncate text-xs text-muted-foreground">{t("table.notListed")}</span> : null}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="max-w-0"><LocationCell row={row} pageAddress={list.data?.businessPageAddress} listings={listings} /></TableCell>
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            <Badge variant={row.archivedAt || row.status === "paused" ? "outline" : "secondary"}>{t(row.archivedAt ? "status.archived" : `status.${row.status}`)}</Badge>
                            {row.archivedAt ? <span className="text-xs text-muted-foreground">{t("table.archivedOn", { date: formatDateTime(row.archivedAt, locale, { dateStyle: "medium" }) })}</span> : null}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-0">
                          <EntryPointCounts row={row} />
                        </TableCell>
                        <TableCell className="max-w-0">
                          <span className={row.isDefault || !row.locale ? "truncate text-sm text-muted-foreground" : "truncate text-sm"}>
                            {row.isDefault || !row.locale ? t("table.businessLanguage") : runtimeLocaleEndonyms[row.locale as keyof typeof runtimeLocaleEndonyms] ?? row.locale}
                          </span>
                        </TableCell>
                        {ordering ? (
                          <TableCell>
                            {row.isDefault ? null : (
                              <div className="flex items-center gap-1">
                                <Button aria-label={t("table.moveUp", { name: row.name })} disabled={reorder.isPending || place <= 0} onClick={() => { const order = movedReceptionistOrder(choices.receptionists, row.id, -1); if (order) reorder.mutate(order); }} size="icon-sm" variant="ghost"><ArrowUp /></Button>
                                <Button aria-label={t("table.moveDown", { name: row.name })} disabled={reorder.isPending || place < 0 || place >= orderIds.length - 1} onClick={() => { const order = movedReceptionistOrder(choices.receptionists, row.id, 1); if (order) reorder.mutate(order); }} size="icon-sm" variant="ghost"><ArrowDown /></Button>
                              </div>
                            )}
                          </TableCell>
                        ) : null}
                        {canManage ? (
                          <TableCell className="text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger render={<Button aria-label={t("table.moreOptions", { name: row.name })} disabled={busy} size="icon-sm" variant="ghost"><MoreHorizontal /></Button>} />
                              <DropdownMenuContent align="end" className="w-fit min-w-44 p-1">
                                {row.archivedAt ? (
                                  <DropdownMenuItem onClick={() => act.mutate({ receptionist: row, action: "restore" })}><ArchiveRestore />{t("actions.restore")}</DropdownMenuItem>
                                ) : (
                                  <>
                                    <DropdownMenuItem onClick={() => { save.reset(); setEditing(row); setEditorOpen(true); }}><Pencil />{t("actions.edit")}</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => router.push(`/agent?receptionist=${encodeURIComponent(row.id)}`)}><Settings2 />{t("actions.aiSettings")}</DropdownMenuItem>
                                    {row.isDefault ? null : (
                                      <>
                                        <DropdownMenuSeparator />
                                        {row.status === "active"
                                          ? <DropdownMenuItem onClick={() => act.mutate({ receptionist: row, action: "pause" })}><Pause />{t("actions.pause")}</DropdownMenuItem>
                                          : <DropdownMenuItem onClick={() => act.mutate({ receptionist: row, action: "resume" })}><Play />{t("actions.resume")}</DropdownMenuItem>}
                                        {row.status === "active" ? <DropdownMenuItem onClick={() => setDefaultCandidate(row)}><Star />{t("actions.makeDefault")}</DropdownMenuItem> : null}
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem onClick={() => setArchiveCandidate(row)} variant="destructive"><Archive />{t("actions.archive")}</DropdownMenuItem>
                                      </>
                                    )}
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    );
                  }) : (
                    <TableRow>
                      <TableCell className="h-24 text-center text-muted-foreground" colSpan={columns}>{t(status === "archived" && !search.trim() ? "table.emptyArchived" : "table.empty")}</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableCard>
            <DataTablePagination
              labels={{
                rowsPerPage: t("agent:pagination.rowsPerPage"),
                pageOf: (page, pages) => t("agent:pagination.pageOf", { page, total: pages }),
                firstPage: t("agent:pagination.firstPage"),
                previousPage: t("agent:pagination.previousPage"),
                nextPage: t("agent:pagination.nextPage"),
                lastPage: t("agent:pagination.lastPage"),
                goToPage: (page) => t("agent:pagination.goToPage", { page }),
              }}
              table={table}
            />
          </>
        )}

        <ReceptionistEditor
          open={editorOpen}
          onOpenChange={(open) => { setEditorOpen(open); if (!open) setEditing(null); }}
          editing={editing}
          receptionists={choices.receptionists}
          businessSlug={business.slug}
          businessLocale={business.defaultLocale}
          defaultCountry={list.data?.businessPageAddress.countryCode}
          businessHours={businessHours.data?.hours}
          businessTimezone={businessHours.data?.timezone}
          pending={save.isPending}
          error={save.error ? receptionistErrorMessage(save.error, t, editing ? "edit" : "add", allowance, { listings }) : null}
          locationRefusal={save.error ? receptionistLocationRefusal(save.error, save.variables?.values.location) : null}
          listings={listings}
          save={(values) => save.mutate({ receptionist: editing, values })}
        />
        <ConfirmActionDialog
          cancelLabel={t("actions.cancel")}
          confirmLabel={t("archive.confirm")}
          confirmVariant="destructive"
          description={t("archive.description")}
          onConfirm={async () => { if (archiveCandidate) await act.mutateAsync({ receptionist: archiveCandidate, action: "archive" }); }}
          onOpenChange={(open) => { if (!open) setArchiveCandidate(null); }}
          open={archiveCandidate !== null}
          pending={act.isPending}
          title={t("archive.title", { name: archiveCandidate?.name ?? "" })}
        />
        <ConfirmActionDialog
          cancelLabel={t("actions.cancel")}
          confirmLabel={t("makeDefault.confirm")}
          description={t("makeDefault.description", { current: defaultReceptionist?.name ?? "" })}
          onConfirm={async () => { if (defaultCandidate) await act.mutateAsync({ receptionist: defaultCandidate, action: "make_default" }); }}
          onOpenChange={(open) => { if (!open) setDefaultCandidate(null); }}
          open={defaultCandidate !== null}
          pending={act.isPending}
          title={t("makeDefault.title", { name: defaultCandidate?.name ?? "" })}
        />
        <ConfirmActionDialog
          cancelLabel={t("actions.cancel")}
          confirmLabel={t("sort.confirm")}
          description={t("sort.description")}
          onConfirm={async () => { await reorder.mutateAsync("alphabetical"); toast.success(t("toast.sorted")); }}
          onOpenChange={setSortOpen}
          open={sortOpen}
          pending={reorder.isPending}
          title={t("sort.title")}
        />
      </div>
    </PageSurface>
  );
}

/** Where the receptionist is: its own street and city, else the business page's address while that page gives one, which a listing never borrows. */
function LocationCell({ row, pageAddress, listings }: { row: ReceptionistRow; pageAddress: BusinessPageAddress | undefined; listings: boolean }) {
  const { t } = useTranslation("receptionists");
  const place = row.location ? locationPlace(locationAddress(row.location)) : null;
  if (place) return <span className="block truncate text-sm" title={place}>{place}</span>;
  if (row.archivedAt) return <span className="text-sm text-muted-foreground">—</span>;
  return <span className="block truncate text-sm text-muted-foreground">{t(pageAddress?.published && !listings ? "table.businessAddress" : "table.noLocation")}</span>;
}

/** The phone numbers, website widgets and QR links that open a receptionist, or that it answers only its page. */
function EntryPointCounts({ row }: { row: ReceptionistRow }) {
  const { t } = useTranslation("receptionists");
  if (row.archivedAt) return <span className="text-sm text-muted-foreground">—</span>;
  const lines = [
    row.phoneNumbers ? t("table.numbers", { count: row.phoneNumbers }) : null,
    row.widgetKeys ? t("table.widgets", { count: row.widgetKeys }) : null,
    row.entryLinks ? t("table.links", { count: row.entryLinks }) : null,
  ].filter((line): line is string => line !== null);
  if (!lines.length) return <span className="text-sm text-muted-foreground">{t("table.pageOnly")}</span>;
  return <div className="flex min-w-0 flex-col text-sm">{lines.map((line) => <span key={line} className="truncate">{line}</span>)}</div>;
}

/**
 * The plan's receptionists: an upgrade card on a plan with one that can have
 * more, else how many are active and what stops another. More come from a
 * plan the business can buy (See plans), or from Enterprise, which is agreed
 * with sales (Contact sales); self-hosting and the deployment's cap have
 * nothing to buy.
 */
function AllowanceNotice({ allowance, canManage, onUpgrade, salesHref }: { allowance: ReceptionistAllowance; canManage: boolean; onUpgrade: () => void; salesHref: string }) {
  const { t } = useTranslation("receptionists");
  const action = allowance.upgrade === "plan"
    ? <Button onClick={onUpgrade} size="sm" variant="outline">{t("allowance.upgrade")}</Button>
    : allowance.upgrade === "sales"
      ? <a className={cn(buttonVariants({ size: "sm", variant: "outline" }))} href={salesHref}>{t("allowance.contactSales")}</a>
      : null;
  if (allowance.limit <= 1 && action) {
    return (
      <Item variant="outline">
        <ItemMedia variant="icon"><Sparkles aria-hidden="true" /></ItemMedia>
        <ItemContent>
          <ItemTitle>{t("allowance.upgradeTitle")}</ItemTitle>
          <ItemDescription>{t(allowance.upgrade === "sales" ? "allowance.salesDescription" : "allowance.upgradeDescription")}{canManage ? null : ` ${t("allowance.upgradeAsk")}`}</ItemDescription>
        </ItemContent>
        {canManage ? <ItemActions>{action}</ItemActions> : null}
      </Item>
    );
  }
  const capped = allowance.current >= allowance.cap;
  const full = !capped && allowance.active >= allowance.limit;
  return (
    <div className="flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <p>
        {t("allowance.used", { active: allowance.active, count: allowance.limit })}
        {capped ? ` ${t("allowance.cap", { count: allowance.cap })}` : full ? ` ${receptionistLimitMessage(allowance, t)}` : ""}
      </p>
      {full && canManage && action ? <div className="self-start sm:self-auto">{action}</div> : null}
    </div>
  );
}
