"use client";

import { Building2, CircleAlert, MessageSquare, Phone } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";
import { surfaceClassName } from "@/components/ui/surface";
import type { AccountBusinessList } from "@/lib/all-businesses";
import { intlLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";

import { TrendMark } from "./business-cells";

// Five tiles on a wide screen. A narrow one drops the count of businesses,
// which the line under the page's title already gives, and stacks the other
// four two by two. Each tile's three lines sit on the grid's own rows, so a
// name that wraps in one tile keeps the numbers of a row of tiles level.
const gridClassName = "grid grid-cols-2 gap-px bg-border @2xl/content:grid-cols-4 @5xl/content:grid-cols-5";
const tileClassName = "row-span-3 grid min-w-0 grid-rows-subgrid gap-y-3 bg-card p-4 @2xl/content:p-5";
const wideOnly = "hidden @5xl/content:grid";

/** The numbers over every business of the account, whatever the search and the filter show below. */
export function BusinessTotals({ totals }: { totals: AccountBusinessList["totals"] }) {
  const { i18n, t } = useTranslation("dashboard");
  const number = (value: number) => value.toLocaleString(intlLocale(i18n.language));
  const live = totals.liveCalls === 0 ? t("allBusinesses.totals.liveNone")
    : totals.liveCalls === 1 ? t("allBusinesses.totals.liveOne")
      : t("allBusinesses.totals.liveDetail", { count: totals.liveBusinesses, total: number(totals.liveBusinesses) });
  return (
    <section aria-label={t("allBusinesses.totals.label")}>
      <dl className={cn(surfaceClassName, gridClassName)}>
        <Total className={wideOnly} detail={t("allBusinesses.totals.businessesDetail", { ready: number(totals.ready), notSetUp: number(totals.notSetUp) })} icon={<Building2 />} label={t("allBusinesses.totals.businesses")} value={number(totals.businesses)} />
        <Total detail={t("allBusinesses.totals.attentionDetail", { count: totals.openItems, total: number(totals.openItems) })} icon={<CircleAlert />} label={t("allBusinesses.totals.attention")} value={number(totals.needsAttention)} />
        <Total detail={<TrendMark current={totals.calls30d} detail digits={1} previous={totals.callsPrevious30d} />} icon={<Phone />} label={t("allBusinesses.totals.calls")} value={number(totals.calls30d)} />
        <Total detail={<TrendMark current={totals.chatMessages30d} detail digits={1} previous={totals.chatMessagesPrevious30d} />} icon={<MessageSquare />} label={t("allBusinesses.totals.messages")} value={number(totals.chatMessages30d)} />
        <Total detail={live} icon={<LiveDot on={totals.liveCalls > 0} />} label={t("allBusinesses.totals.live")} value={number(totals.liveCalls)} />
      </dl>
    </section>
  );
}

function Total({ icon, label, value, detail, className }: { icon: ReactNode; label: string; value: string; detail: ReactNode; className?: string }) {
  return (
    <div className={cn(tileClassName, className)}>
      <dt className="flex min-w-0 items-start gap-2 text-sm leading-5 font-medium text-foreground [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
        {icon}
        <span className="min-w-0">{label}</span>
      </dt>
      <dd className="text-3xl leading-none font-normal text-foreground tabular-nums">{value}</dd>
      <dd className="text-sm leading-5 text-muted-foreground">{detail}</dd>
    </div>
  );
}

/** Green and pulsing while a call is in progress somewhere, grey otherwise. */
function LiveDot({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className="relative mt-1.5 flex size-2 shrink-0">
      {on ? <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" /> : null}
      <span className={cn("relative inline-flex size-2 rounded-full", on ? "bg-emerald-500" : "bg-muted-foreground/40")} />
    </span>
  );
}

export function BusinessTotalsSkeleton() {
  return (
    <div className={cn(surfaceClassName, gridClassName)}>
      {Array.from({ length: 5 }).map((_, index) => (
        <div className={cn(tileClassName, index === 0 && wideOnly)} key={index}>
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-4 w-32" />
        </div>
      ))}
    </div>
  );
}
