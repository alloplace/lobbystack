"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Send, Unlink, X } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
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
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { packageErrorMessage } from "./package-errors";
import { deliveryBounceKey, deliveryStatusKey, deliveryStatusVariants, fetchPackageDeliveries, packageDeliveriesQueryKey, packageDeliveryUrl, packageEditorPath, packageListsQueryKey, packageSentLogQueryKey, type PackageDelivery, type PackageDeliveryAction, type PackageSentFilter } from "./package-queries";
import { PackageSentExportButton } from "./package-sent-export-button";
import { PackagesNav } from "./packages-nav";
import { SendPackageDialog } from "./send-package-dialog";

// The Sent log, /agent/packages/sent (docs/features/info-packages.md#the-sent-log):
// every package email of the business, newest first, with who got which
// package from which call or chat, whether it arrived and how often its
// documents were downloaded, the requests from calls that wait for the
// team (docs/features/info-packages.md#requests-that-werent-sent), and the
// download links website chats showed or texts gave, with no address
// (docs/features/info-packages.md#share-a-link-in-a-chat,
// docs/features/info-packages.md#give-a-package-by-text). Everyone on
// the team reads it; everyone but viewers sends a package again, turns an
// email's, a chat's or a text's link off or dismisses a request, each after a question, and sends a
// request from its own dialog, since these reach someone outside the business.
// Export CSV saves the rows under the filter shown, for everyone who reads it.

type Asking = { delivery: PackageDelivery; action: PackageDeliveryAction; open: boolean };
/** A row's action: one of the questions above, or a request's Send. */
type RowAction = PackageDeliveryAction | "send";

/** `textReplies`: the deployment answers texts (AI_TEXT_REPLIES_ENABLED), so the tab names texts beside chats and calls. */
export function LivePackageSentSurface({ textReplies = false }: { textReplies?: boolean }) {
  const { t } = useTranslation(["packages", "agent"]);
  const queryClient = useQueryClient();
  const { businesses, business } = useActiveBusiness();
  const businessId = business?.businessId;
  const canAct = business ? business.role !== "viewer" : false;
  const [asking, setAsking] = useState<Asking | null>(null);
  const [sending, setSending] = useState<{ request: PackageDelivery; open: boolean } | null>(null);
  const [filter, setFilter] = useState<PackageSentFilter>("all");
  const filterId = useId();
  const log = useInfiniteQuery({
    queryKey: packageSentLogQueryKey(businessId, filter),
    queryFn: ({ pageParam }) => fetchPackageDeliveries(businessId!, pageParam, filter),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(businessId),
  });

  const act = useMutation({
    mutationFn: async ({ delivery, action }: { delivery: PackageDelivery; action: PackageDeliveryAction }) => {
      await requestJson(packageDeliveryUrl(businessId!, delivery.id), { method: "POST", body: JSON.stringify({ action }) });
    },
    onSuccess: async (_result, { action, delivery }) => {
      toast.success(t(action === "resend" ? "toast.resent" : action === "dismiss" ? "toast.dismissed" : delivery.status === "shared" ? "toast.linkOffChat" : "toast.linkOff"));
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
  const waiting = log.data?.pages[0]?.waiting ?? 0;
  const dialogKey = asking?.action === "turnLinkOff" ? "linkOffDialog" : asking?.action === "dismiss" ? "dismissDialog" : "resendDialog";
  // A chat's or a text's link went to no address, so its question names where it was given instead.
  const dialogDescription = asking?.action === "turnLinkOff" && asking.delivery.status === "shared" ? (asking.delivery.channel === "text" ? "descriptionText" : "descriptionChat") : "description";

  return (
    <PageSurface title={title}>
      <div className="flex w-full flex-col gap-6">
        <PackagesNav current="sent" />
        {retentionDays === undefined ? null : <p className="max-w-3xl text-sm text-muted-foreground">{t(textReplies ? "sent.introWithTexts" : "sent.intro", { days: retentionDays })}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm text-muted-foreground" htmlFor={filterId}>{t("page.view")}</label>
          <NativeSelect className="w-60" id={filterId} onChange={(event) => setFilter(event.target.value as PackageSentFilter)} value={filter}>
            <NativeSelectOption value="all">{t("sent.filter.all")}</NativeSelectOption>
            <NativeSelectOption value="requested">{t("sent.filter.requested", { count: waiting })}</NativeSelectOption>
            <NativeSelectOption value="shared">{t(textReplies ? "sent.filter.sharedWithTexts" : "sent.filter.shared")}</NativeSelectOption>
          </NativeSelect>
          <PackageSentExportButton businessId={business.businessId} className="ml-auto" disabled={log.isPending || rows.length === 0} filter={filter} timeZone={business.timezone} />
        </div>
        {log.isPending ? <TableCardSkeleton columns={6} /> : (
          <SentTable
            busyId={act.isPending ? act.variables?.delivery.id ?? null : null}
            canAct={canAct}
            empty={t(filter === "requested" ? "sent.emptyRequests" : filter === "shared" ? (textReplies ? "sent.emptyLinksWithTexts" : "sent.emptyLinks") : "sent.empty")}
            onAction={(delivery, action) => {
              if (action === "send") setSending({ request: delivery, open: true });
              else setAsking({ delivery, action, open: true });
            }}
            rows={rows}
            timeZone={business.timezone}
          />
        )}
        {log.hasNextPage ? (
          <Button className="self-center" disabled={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()} variant="outline">{t("sent.more")}</Button>
        ) : null}
        <ConfirmActionDialog
          cancelLabel={t("actions.cancel")}
          confirmLabel={t(`sent.${dialogKey}.confirm`)}
          confirmVariant={asking?.action === "resend" ? "default" : "destructive"}
          description={t(`sent.${dialogKey}.${dialogDescription}`, { recipient: asking?.delivery.recipientEmail ?? "", packageName: asking?.delivery.packageName ?? "" })}
          onConfirm={async () => { if (asking) await act.mutateAsync({ delivery: asking.delivery, action: asking.action }); }}
          onOpenChange={(open) => { if (!open) setAsking((current) => (current ? { ...current, open: false } : null)); }}
          open={asking?.open ?? false}
          pending={act.isPending}
          title={t(`sent.${dialogKey}.title`, { packageName: asking?.delivery.packageName ?? "" })}
        />
        <SendPackageDialog
          businessId={business.businessId}
          onOpenChange={(open) => setSending((current) => (current ? { ...current, open } : null))}
          open={sending?.open ?? false}
          target={sending ? { kind: "request", request: sending.request } : null}
        />
      </div>
    </PageSurface>
  );
}

type TableProps = { rows: PackageDelivery[]; canAct: boolean; busyId: string | null; timeZone: string | undefined; empty: string; onAction: (delivery: PackageDelivery, action: RowAction) => void };

function SentTable({ rows, canAct, busyId, timeZone, empty, onAction }: TableProps) {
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
                  {row.recipientEmail ? <span className="ph-mask truncate text-sm" title={row.recipientEmail}>{row.recipientEmail}</span> : <span className="truncate text-sm text-muted-foreground">{t(row.status !== "shared" ? "sent.noAddress" : row.channel === "text" ? "sent.linkInText" : "sent.linkInChat")}</span>}
                  {row.firstName ? <span className="ph-mask truncate text-sm text-muted-foreground">{row.firstName}</span> : null}
                  {row.status === "requested" && row.recipientEmail ? <span className="truncate text-xs text-muted-foreground">{t("sent.heardOnCall")}</span> : null}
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
                  <Badge title={deliveryBounceKey(row) ? t(deliveryBounceKey(row)!) : row.statusReason ?? undefined} variant={deliveryStatusVariants[row.status]}>{t(deliveryStatusKey(row))}</Badge>
                  {row.linkState === "on" || row.status === "requested" ? null : <span className="text-xs text-muted-foreground">{t(row.linkState === "off" ? "sent.linkOff" : "sent.linkExpired")}</span>}
                </div>
              </TableCell>
              <TableCell className="text-sm tabular-nums">{row.status === "requested" ? "—" : t("sent.downloads", { count: row.downloads })}</TableCell>
              {canAct ? <TableCell className="text-right"><SentRowMenu busy={busyId === row.id} onAction={(action) => onAction(row, action)} row={row} /></TableCell> : null}
            </TableRow>
          )) : (
            <TableRow>
              <TableCell className="h-24 text-center text-muted-foreground" colSpan={canAct ? 7 : 6}>{empty}</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableCard>
  );
}

/**
 * A request: send it, after checking the address, or dismiss it. An email:
 * send the package again, except a test, which goes again from the editor;
 * turn the link off while it still works. A chat's or a text's link: turn it
 * off, as it went to no address to send again.
 */
function SentRowMenu({ row, busy, onAction }: { row: PackageDelivery; busy: boolean; onAction: (action: RowAction) => void }) {
  const { t } = useTranslation("packages");
  const requested = row.status === "requested";
  const chatLink = row.status === "shared";
  const canResend = !requested && !chatLink && row.request !== "test";
  const canTurnOff = !requested && row.linkState === "on";
  if (!requested && !canResend && !canTurnOff) return null;
  const label = requested ? t("sent.requestOptions", { packageName: row.packageName }) : chatLink ? t("sent.linkOptions", { packageName: row.packageName }) : t("sent.moreOptions", { recipient: row.recipientEmail ?? "" });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button aria-label={label} disabled={busy} size="icon-sm" variant="ghost"><MoreHorizontal /></Button>} />
      <DropdownMenuContent align="end" className="w-fit min-w-44 p-1">
        {requested ? <DropdownMenuItem onClick={() => onAction("send")}><Send />{t("sent.sendRequest")}</DropdownMenuItem> : null}
        {requested ? <DropdownMenuItem onClick={() => onAction("dismiss")} variant="destructive"><X />{t("sent.dismiss")}</DropdownMenuItem> : null}
        {canResend ? <DropdownMenuItem onClick={() => onAction("resend")}><Send />{t("sent.resend")}</DropdownMenuItem> : null}
        {canTurnOff ? <DropdownMenuItem onClick={() => onAction("turnLinkOff")} variant="destructive"><Unlink />{t("sent.turnLinkOff")}</DropdownMenuItem> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
