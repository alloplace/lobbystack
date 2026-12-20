"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { requestJson } from "@/lib/request-json";
import { TableCardSkeleton } from "./loading-skeletons";
import { NewPackageDialog } from "./packages/new-package-dialog";
import { packageErrorMessage } from "./packages/package-errors";
import { missingSettings, SENDING_SETTINGS_ANCHOR } from "./packages/package-issues";
import { PackagesNav } from "./packages/packages-nav";
import { fetchPackages, fetchPackageSettings, formatBytes, packageEditorPath, packageListQueryKey, packageSettingsQueryKey, packagesQueryKey, packageUrl, type PackageAction, type PackageListView, type PackageRow, type PackageUsage } from "./packages/package-queries";
import { PackageSettingsCard } from "./packages/package-settings-card";
import { PageSurface } from "./page-surface";
import { useReceptionistChoices, type ReceptionistOption } from "./receptionists/receptionist-choices";
import { ReceptionistNames } from "./receptionists/receptionist-names";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

// The Autoresponders page, /agent/packages: the business's packages of files
// and links a receptionist emails to a caller or visitor who asks for them,
// what its plan allows, and the sending settings every package email goes out
// under (docs/features/info-packages.md). Everyone on the team reads it;
// owners and admins add, switch on, pause, archive, restore and delete
// packages, and change the settings. While the settings lack what every
// package email needs, a plain note at the top points down to their card at
// the bottom. Nothing on the page is red when it opens: the card marks what
// to fix once Save is clicked.

type RowAction = PackageAction | "delete";

const badgeVariants: Record<PackageRow["status"], "default" | "secondary" | "outline"> = { draft: "outline", active: "default", paused: "secondary", archived: "outline" };

/** `textReplies`: the deployment answers texts (AI_TEXT_REPLIES_ENABLED), so the page says packages are given by text too. */
export function LivePackagesSurface({ textReplies = false }: { textReplies?: boolean }) {
  const { t } = useTranslation(["packages", "agent"]);
  const queryClient = useQueryClient();
  const viewId = useId();
  const { businesses, business } = useActiveBusiness();
  const businessId = business?.businessId;
  const canManage = business ? ["business_owner", "business_admin"].includes(business.role) : false;
  const [view, setView] = useState<PackageListView>("current");
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState<{ row: PackageRow; what: "archive" | "delete"; open: boolean } | null>(null);
  const list = useQuery({ queryKey: packageListQueryKey(businessId, view), queryFn: () => fetchPackages(businessId!, view), enabled: Boolean(businessId) });
  const settings = useQuery({ queryKey: packageSettingsQueryKey(businessId), queryFn: () => fetchPackageSettings(businessId!), enabled: Boolean(businessId) });
  const choices = useReceptionistChoices(businessId);

  const act = useMutation({
    mutationFn: async ({ row, action }: { row: PackageRow; action: RowAction }) => {
      const url = packageUrl(businessId!, row.id);
      if (action === "delete") await requestJson(url, { method: "DELETE" });
      else await requestJson(url, { method: "POST", body: JSON.stringify({ action }) });
    },
    onSuccess: async (_result, { row, action }) => {
      toast.success(t(`toast.${action}`, { name: row.name }));
      // The package's own page too, so its editor doesn't open on the status and revision from before.
      await queryClient.invalidateQueries({ queryKey: packagesQueryKey(businessId) });
    },
    onError: (error) => { toast.error(packageErrorMessage(error, t)); },
  });

  const title = t("agent:sections.packages.title");
  if (businesses.isLoading) return <TableCardSkeleton columns={5} />;
  if (!business) return <PageSurface title={title}><p className="text-sm text-muted-foreground">{t("agent:empty.description")}</p></PageSurface>;
  if (list.isError) return <PageSurface title={title}><p className="text-sm text-destructive">{t("page.unavailable")}</p></PageSurface>;
  const notIncluded = list.data?.usage.limits.packages === 0;
  const settingsNeeded = Boolean(list.data && !notIncluded && settings.data && missingSettings(settings.data.settings).length);

  return (
    <PageSurface title={title}>
      <div className="flex w-full flex-col gap-6">
        <PackagesNav current="library" />
        <p className="max-w-3xl text-sm text-muted-foreground">{t(textReplies ? "page.introWithTexts" : "page.intro")}</p>
        {list.data ? <UsageLine usage={list.data.usage} /> : null}
        {settingsNeeded ? <SettingsNeeded /> : null}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <label className="text-sm text-muted-foreground" htmlFor={viewId}>{t("page.view")}</label>
            <NativeSelect className="w-44" id={viewId} onChange={(event) => setView(event.target.value as PackageListView)} value={view}>
              <NativeSelectOption value="current">{t("page.views.current")}</NativeSelectOption>
              <NativeSelectOption value="archived">{t("page.views.archived")}</NativeSelectOption>
            </NativeSelect>
          </div>
          {canManage && !notIncluded ? <Button onClick={() => setAdding(true)}><Plus data-icon="inline-start" />{t("page.new")}</Button> : null}
        </div>
        {list.isPending ? <TableCardSkeleton columns={5} /> : (
          <PackagesTable
            busyId={act.isPending ? act.variables?.row.id ?? null : null}
            canManage={canManage}
            onAction={(row, action) => {
              if (action === "archive" || action === "delete") setConfirming({ row, what: action, open: true });
              else act.mutate({ row, action });
            }}
            receptionists={choices.receptionists}
            rows={list.data.packages}
            view={view}
          />
        )}
        <PackageSettingsCard businessId={business.businessId} canManage={canManage} />
        <NewPackageDialog businessId={business.businessId} onOpenChange={setAdding} open={adding} />
        <ConfirmActionDialog
          cancelLabel={t("actions.cancel")}
          confirmLabel={t(`${confirming?.what ?? "archive"}.confirm`)}
          confirmVariant="destructive"
          description={t(`${confirming?.what ?? "archive"}.description`)}
          onConfirm={async () => { if (confirming) await act.mutateAsync({ row: confirming.row, action: confirming.what }); }}
          onOpenChange={(open) => { if (!open) setConfirming((current) => (current ? { ...current, open: false } : null)); }}
          open={confirming?.open ?? false}
          pending={act.isPending}
          title={t(`${confirming?.what ?? "archive"}.title`, { name: confirming?.row.name ?? "" })}
        />
      </div>
    </PageSurface>
  );
}

/** A plain note at the top while the sending settings lack what every package email needs, with a link down to their card: a next step, not an error. */
function SettingsNeeded() {
  const { t } = useTranslation("packages");
  return (
    <Alert data-testid="packages-settings-needed" role="note">
      <AlertDescription>
        <p>{t("page.settingsNeeded")} <a className="font-medium text-foreground underline underline-offset-4" href={`#${SENDING_SETTINGS_ANCHOR}`}>{t("editor.openSettings")}</a></p>
      </AlertDescription>
    </Alert>
  );
}

/** What the plan allows and what the business uses of it, in one line. */
function UsageLine({ usage }: { usage: PackageUsage }) {
  const { i18n, t } = useTranslation("packages");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  if (usage.limits.packages === 0) return <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground" data-testid="packages-not-included">{t("usage.notIncluded")}</p>;
  const { limits } = usage;
  const parts = [
    limits.packages === null ? t("usage.packagesUnlimited", { used: usage.packages }) : t("usage.packages", { used: usage.packages, limit: limits.packages }),
    limits.storageBytes === null ? t("usage.storageUnlimited", { used: formatBytes(usage.storageBytes, locale) }) : t("usage.storage", { used: formatBytes(usage.storageBytes, locale), limit: formatBytes(limits.storageBytes, locale) }),
    limits.emailsPerMonth === null ? t("usage.emailsUnlimited", { used: usage.emailsThisMonth }) : t("usage.emails", { used: usage.emailsThisMonth, limit: limits.emailsPerMonth }),
  ];
  return <p className="text-sm text-muted-foreground" data-testid="packages-usage">{parts.join(" · ")}</p>;
}

type TableProps = { rows: PackageRow[]; receptionists: ReceptionistOption[]; view: PackageListView; canManage: boolean; busyId: string | null; onAction: (row: PackageRow, action: RowAction) => void };

function PackagesTable({ rows, receptionists, view, canManage, busyId, onAction }: TableProps) {
  const { t } = useTranslation("packages");
  return (
    <TableCard>
      <Table className="w-full min-w-[52rem] table-fixed">
        <colgroup>
          <col className="w-[30%]" />
          <col className="w-[14%]" />
          <col className="w-[22%]" />
          <col className="w-[14%]" />
          <col className="w-[14%]" />
          {canManage ? <col className="w-14" /> : null}
        </colgroup>
        <TableHeader>
          <TableRow>
            <TableHead>{t("table.package")}</TableHead>
            <TableHead>{t("table.status")}</TableHead>
            <TableHead>{t("table.receptionists")}</TableHead>
            <TableHead>{t("table.files")}</TableHead>
            <TableHead>{t("table.sent")}</TableHead>
            {canManage ? <TableHead><span className="sr-only">{t("table.actions")}</span></TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? rows.map((row) => (
            <TableRow className="h-14" data-package={row.id} key={row.id}>
              <TableCell className="max-w-0">
                <div className="flex min-w-0 flex-col">
                  <Link className="truncate font-medium underline-offset-4 hover:underline" href={packageEditorPath(row.id)} title={row.name}>{row.name}</Link>
                  <span className="truncate text-sm text-muted-foreground" title={row.offerWhen}>{row.offerWhen || t("table.noOfferWhen")}</span>
                </div>
              </TableCell>
              <TableCell><Badge variant={badgeVariants[row.status]}>{t(`status.${row.status}`)}</Badge></TableCell>
              <TableCell className="max-w-0">
                {row.audience === "all" ? <span className="text-sm">{t("table.everyone")}</span>
                  : row.receptionistIds.length ? <ReceptionistNames className="block truncate text-sm" everyone={false} receptionistIds={row.receptionistIds} receptionists={receptionists} />
                    : <span className="text-sm text-muted-foreground">{t("table.noReceptionists")}</span>}
              </TableCell>
              <TableCell className="text-sm tabular-nums">{t("table.items", { count: row.itemCount })}</TableCell>
              <TableCell className="text-sm tabular-nums">{t("table.sentCount", { count: row.sentThisMonth })}</TableCell>
              {canManage ? <TableCell className="text-right"><PackageRowMenu busy={busyId === row.id} onAction={(action) => onAction(row, action)} row={row} /></TableCell> : null}
            </TableRow>
          )) : (
            <TableRow>
              <TableCell className="h-24 text-center text-muted-foreground" colSpan={canManage ? 6 : 5}>{t(view === "archived" ? "table.emptyArchived" : canManage ? "table.empty" : "table.emptyViewer")}</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableCard>
  );
}

/** What an owner or admin can do with a package from the list. A package that was sent is archived, never deleted. */
function PackageRowMenu({ row, busy, onAction }: { row: PackageRow; busy: boolean; onAction: (action: RowAction) => void }) {
  const { t } = useTranslation("packages");
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button aria-label={t("table.moreOptions", { name: row.name })} disabled={busy} size="icon-sm" variant="ghost"><MoreHorizontal /></Button>} />
      <DropdownMenuContent align="end" className="w-fit min-w-44 p-1">
        {row.status === "archived" ? (
          <DropdownMenuItem onClick={() => onAction("restore")}><ArchiveRestore />{t("actions.restore")}</DropdownMenuItem>
        ) : (
          <>
            <DropdownMenuItem onClick={() => router.push(packageEditorPath(row.id))}><Pencil />{t("actions.edit")}</DropdownMenuItem>
            {row.status === "active" ? <DropdownMenuItem onClick={() => onAction("pause")}><Pause />{t("actions.pause")}</DropdownMenuItem> : <DropdownMenuItem onClick={() => onAction("activate")}><Play />{t("actions.activate")}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onAction("archive")} variant="destructive"><Archive />{t("actions.archive")}</DropdownMenuItem>
          </>
        )}
        {row.everSent ? null : <DropdownMenuItem onClick={() => onAction("delete")} variant="destructive"><Trash2 />{t("actions.delete")}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
