"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Send, Unlink } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { formatDateTime } from "@/lib/locale";
import { requestJson } from "@/lib/request-json";
import { TableCardSkeleton } from "../loading-skeletons";
import { PageSurface } from "../page-surface";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { packageErrorMessage } from "./package-errors";
import { fetchPackageDeliveries, packageDeliveriesQueryKey, packageDeliveryUrl, packageEditorPath, packageListsQueryKey, type PackageDelivery, type PackageDeliveryAction } from "./package-queries";
import { PackagesNav } from "./packages-nav";

// The Sent log, /agent/packages/sent (docs/features/info-packages.md#the-sent-log):
// every package email of the business, newest first, with who got which
// package from which call or chat, whether it arrived and how often its
// documents were downloaded. Everyone on the team reads it; everyone but
// viewers sends a package again or turns an email's link off, each after a
// question, since both reach someone outside the business.

const statusVariants: Record<PackageDelivery["status"], "default" | "secondary" | "outline" | "destructive"> = {
  queued: "outline",
  sent: "secondary",
  delivered: "default",
  bounced: "destructive",
  complained: "destructive",
  suppressed: "outline",
  failed: "destructive",
};

type Asking = { delivery: PackageDelivery; action: PackageDeliveryAction; open: boolean };

export function LivePackageSentSurface() {
  const { t } = useTranslation(["packages", "agent"]);
  const queryClient = useQueryClient();
  const { businesses, business } = useActiveBusiness();
  const businessId = business?.businessId;
  const canAct = business ? business.role !== "viewer" : false;
  const [asking, setAsking] = useState<Asking | null>(null);
  const log = useInfiniteQuery({
    queryKey: packageDeliveriesQueryKey(businessId),
    queryFn: ({ pageParam }) => fetchPackageDeliveries(businessId!, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(businessId),
  });

  const act = useMutation({
    mutationFn: async ({ delivery, action }: { delivery: PackageDelivery; action: PackageDeliveryAction }) => {
      await requestJson(packageDeliveryUrl(businessId!, delivery.id), { method: "POST", body: JSON.stringify({ action }) });
    },
    onSuccess: async (_result, { action }) => {
      toast.success(t(action === "resend" ? "toast.resent" : "toast.linkOff"));
      setAsking((current) => (current ? { ...current, open: false } : null));
      await queryClient.invalidateQueries({ queryKey: packageDeliveriesQueryKey(businessId) });
      // A send again counts in the library's "sent this month".
      if (action === "resend") await queryClient.invalidateQueries({ queryKey: packageListsQueryKey(businessId) });
    },
    onError: (error) => { toast.error(packageErrorMessage(error, t)); },
  });

  const title = t("agent:sections.packages.title");
  if (businesses.isLoading) return <TableCardSkeleton columns={6} />;
  if (!business) return <PageSurface title={title}><p className="text-sm text-muted-foreground">{t("agent:empty.description")}</p></PageSurface>;
  if (log.isError) return <PageSurface title={title}><div className="flex w-full flex-col gap-6"><PackagesNav current="sent" /><p className="text-sm text-destructive">{t("sent.unavailable")}</p></div></PageSurface>;
  const rows = log.data?.pages.flatMap((page) => page.deliveries) ?? [];
  const retentionDays = log.data?.pages[0]?.retentionDays;

  return (
    <PageSurface title={title}>
      <div className="flex w-full flex-col gap-6">
        <PackagesNav current="sent" />
        {retentionDays === undefined ? null : <p className="max-w-3xl text-sm text-muted-foreground">{t("sent.intro", { days: retentionDays })}</p>}
        {log.isPending ? <TableCardSkeleton columns={6} /> : (
          <SentTable
            busyId={act.isPending ? act.variables?.delivery.id ?? null : null}
            canAct={canAct}
            onAction={(delivery, action) => setAsking({ delivery, action, open: true })}
            rows={rows}
            timeZone={business.timezone}
          />
        )}
        {log.hasNextPage ? (
          <Button className="self-center" disabled={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()} variant="outline">{t("sent.more")}</Button>
        ) : null}
        <ConfirmActionDialog
          cancelLabel={t("actions.cancel")}
          confirmLabel={t(asking?.action === "turnLinkOff" ? "sent.linkOffDialog.confirm" : "sent.resendDialog.confirm")}
          confirmVariant={asking?.action === "turnLinkOff" ? "destructive" : "default"}
          description={t(asking?.action === "turnLinkOff" ? "sent.linkOffDialog.description" : "sent.resendDialog.description", { recipient: asking?.delivery.recipientEmail ?? "" })}
          onConfirm={async () => { if (asking) await act.mutateAsync({ delivery: asking.delivery, action: asking.action }); }}
          onOpenChange={(open) => { if (!open) setAsking((current) => (current ? { ...current, open: false } : null)); }}
          open={asking?.open ?? false}
          pending={act.isPending}
          title={t(asking?.action === "turnLinkOff" ? "sent.linkOffDialog.title" : "sent.resendDialog.title", { packageName: asking?.delivery.packageName ?? "" })}
        />
      </div>
    </PageSurface>
  );
}

type TableProps = { rows: PackageDelivery[]; canAct: boolean; busyId: string | null; timeZone: string | undefined; onAction: (delivery: PackageDelivery, action: PackageDeliveryAction) => void };

function SentTable({ rows, canAct, busyId, timeZone, onAction }: TableProps) {
  const { i18n, t } = useTranslation("packages");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const when = (value: string) => {
    const options = { dateStyle: "medium", timeStyle: "short" } as const;
    try {
      return formatDateTime(value, locale, timeZone ? { ...options, timeZone } : options);
    } catch {
      // A zone this browser doesn't know: the browser's own is better than no time.
      return formatDateTime(value, locale, options);
    }
  };
  return (
    <TableCard>
      <Table className="w-full min-w-[60rem] table-fixed">
        <colgroup>
          <col className="w-[15%]" />
          <col className="w-[20%]" />
          <col className="w-[22%]" />
          <col className="w-[16%]" />
          <col className="w-[15%]" />
          <col className="w-[12%]" />
          {canAct ? <col className="w-14" /> : null}
        </colgroup>
        <TableHeader>
          <TableRow>
            <TableHead>{t("sent.table.date")}</TableHead>
            <TableHead>{t("sent.table.package")}</TableHead>
            <TableHead>{t("sent.table.recipient")}</TableHead>
            <TableHead>{t("sent.table.from")}</TableHead>
            <TableHead>{t("sent.table.status")}</TableHead>
            <TableHead>{t("sent.table.downloads")}</TableHead>
            {canAct ? <TableHead><span className="sr-only">{t("sent.table.actions")}</span></TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? rows.map((row) => (
            <TableRow className="h-14" data-delivery={row.id} key={row.id}>
              <TableCell className="text-sm tabular-nums">{when(row.sentAt ?? row.createdAt)}</TableCell>
              <TableCell className="max-w-0">
                <Link className="block truncate font-medium underline-offset-4 hover:underline" href={packageEditorPath(row.packageId)} title={row.packageName}>{row.packageName}</Link>
              </TableCell>
              <TableCell className="max-w-0">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm" title={row.recipientEmail}>{row.recipientEmail}</span>
                  {row.firstName ? <span className="truncate text-sm text-muted-foreground">{row.firstName}</span> : null}
                </div>
              </TableCell>
              <TableCell className="max-w-0">
                <div className="flex min-w-0 flex-col">
                  {row.callId ? <Link className="truncate text-sm underline-offset-4 hover:underline" href={`/calls/${encodeURIComponent(row.callId)}`} title={t("sent.openCall")}>{t(`sent.channel.${row.channel}`)}</Link>
                    : <span className="truncate text-sm">{t(`sent.channel.${row.channel}`)}</span>}
                  <span className="truncate text-sm text-muted-foreground">{t(`sent.request.${row.request}`)}</span>
                </div>
              </TableCell>
              <TableCell>
                <div className="flex flex-col items-start gap-1">
                  <Badge title={row.statusReason ?? undefined} variant={statusVariants[row.status]}>{t(`sent.status.${row.status}`)}</Badge>
                  {row.linkState === "on" ? null : <span className="text-xs text-muted-foreground">{t(row.linkState === "off" ? "sent.linkOff" : "sent.linkExpired")}</span>}
                </div>
              </TableCell>
              <TableCell className="text-sm tabular-nums">{t("sent.downloads", { count: row.downloads })}</TableCell>
              {canAct ? <TableCell className="text-right"><SentRowMenu busy={busyId === row.id} onAction={(action) => onAction(row, action)} row={row} /></TableCell> : null}
            </TableRow>
          )) : (
            <TableRow>
              <TableCell className="h-24 text-center text-muted-foreground" colSpan={canAct ? 7 : 6}>{t("sent.empty")}</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableCard>
  );
}

/** Send the package again, except a test, which goes again from the editor; turn the link off while it still works. */
function SentRowMenu({ row, busy, onAction }: { row: PackageDelivery; busy: boolean; onAction: (action: PackageDeliveryAction) => void }) {
  const { t } = useTranslation("packages");
  const canResend = row.request !== "test";
  const canTurnOff = row.linkState === "on";
  if (!canResend && !canTurnOff) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button aria-label={t("sent.moreOptions", { recipient: row.recipientEmail })} disabled={busy} size="icon-sm" variant="ghost"><MoreHorizontal /></Button>} />
      <DropdownMenuContent align="end" className="w-fit min-w-44 p-1">
        {canResend ? <DropdownMenuItem onClick={() => onAction("resend")}><Send />{t("sent.resend")}</DropdownMenuItem> : null}
        {canTurnOff ? <DropdownMenuItem onClick={() => onAction("turnLinkOff")} variant="destructive"><Unlink />{t("sent.turnLinkOff")}</DropdownMenuItem> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
