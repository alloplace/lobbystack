"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

import { BusinessCards } from "@/components/all-businesses/business-cards";
import type { OpenBusiness } from "@/components/all-businesses/business-cells";
import { BusinessTotals, BusinessTotalsSkeleton } from "@/components/all-businesses/business-totals";
import { BusinessesTable } from "@/components/all-businesses/businesses-table";
import { ListFooter } from "@/components/all-businesses/list-footer";
import { ListToolbar } from "@/components/all-businesses/list-toolbar";
import { TableCardSkeleton } from "@/components/loading-skeletons";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { useSwitchBusiness } from "@/hooks/use-switch-business";
import {
  ALL_BUSINESSES_QUERY_KEY,
  ALL_BUSINESSES_SEARCH_DELAY_MS,
  allBusinessesRequest,
  allBusinessesSearch,
  allBusinessesViewFromSearch,
  type AccountBusinessList,
  type AllBusinessesView,
} from "@/lib/all-businesses";
import { formatRelativeTime, intlLocale } from "@/lib/locale";
import { requestJson } from "@/lib/request-json";
import { cn } from "@/lib/utils";

// The worker counts every business again every five minutes and notes it
// about every half hour, so a count older than this means it has stopped.
const ACTIVITY_STALE_MS = 2 * 60 * 60 * 1000;

/**
 * The All businesses page (docs/features/all-businesses.md): every business
 * the account belongs to on one screen, with what waits in each and the way
 * into it. One request brings a page of them with the totals over all, so the
 * page asks the same of the server for five businesses or five hundred.
 */
export function LiveAllBusinessesSurface() {
  const { i18n, t } = useTranslation(["dashboard", "nav"]);
  const { view, text, cursor, setText, change, setCursor } = useAllBusinessesView();
  const { businesses } = useActiveBusiness();
  const { switchBusiness, switchingTo } = useSwitchBusiness();
  const list = useQuery({
    queryKey: [ALL_BUSINESSES_QUERY_KEY, view.q.trim(), view.filter, view.sort, view.size, cursor],
    queryFn: () => requestJson<AccountBusinessList>(allBusinessesRequest(view, cursor)),
    // The page before stays on screen, dimmed, while the next one loads.
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const data = list.data;
  const number = (value: number) => value.toLocaleString(intlLocale(i18n.language));

  const open: OpenBusiness = (business, path = "/") => {
    if (switchingTo) return;
    // A business still in its setup has no dashboard yet: whatever was asked for, it opens on its setup, which is a page outside the dashboard.
    const inSetup = business.setup === "onboarding";
    switchBusiness(business.businessId, { path: inSetup ? "/" : path, reload: inSetup }).catch(() => toast.error(t("allBusinesses.openFailed")));
  };

  const total = data?.totals.businesses ?? businesses.data?.businesses.length;
  const limit = businesses.data?.businessLimit;
  // At the limit the server refuses another business, so the button says why instead of opening the form.
  const atLimit = limit !== undefined && limit.owned >= limit.max;

  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-col gap-1">
        <PageHeader
          actions={atLimit
            ? <Button disabled variant="outline"><Plus data-icon="inline-start" />{t("allBusinesses.createBusiness")}</Button>
            : <Button nativeButton={false} render={<Link href="/onboarding/business?create=true" />} role="link" variant="outline"><Plus data-icon="inline-start" />{t("allBusinesses.createBusiness")}</Button>}
          title={t("allBusinesses.title")}
        />
        {total === undefined ? <Skeleton className="h-7 w-full max-w-lg" /> : <p className="type-page-description">{t("allBusinesses.description", { count: total, total: number(total) })}</p>}
        {atLimit ? <p className="text-sm text-muted-foreground">{t(limit.upgrade ? "nav:sidebar.businessLimitUpgrade" : "nav:sidebar.businessLimitReached")}</p> : null}
      </div>
      {data ? <BusinessTotals totals={data.totals} /> : list.isError ? null : <BusinessTotalsSkeleton />}
      {data ? <ActivityNotice activity={data.activity} readAt={list.dataUpdatedAt} /> : null}
      <ListToolbar
        counts={data?.counts}
        filter={view.filter}
        onFilter={(filter) => change({ filter })}
        onSort={(sort) => change({ sort })}
        onText={setText}
        sort={view.sort}
        text={text}
      />
      {data ? (
        data.page.matched === 0 ? (
          <NothingToShow data={data} onClearSearch={() => setText("")} onShowAll={() => change({ filter: "all" })} view={view} />
        ) : (
          <div aria-busy={list.isPlaceholderData} className={cn("flex flex-col gap-4 transition-opacity", list.isPlaceholderData && "opacity-60")}>
            <BusinessesTable businesses={data.items} className="hidden @5xl/content:block" onOpen={open} switchingTo={switchingTo} />
            <BusinessCards businesses={data.items} className="@5xl/content:hidden" onOpen={open} switchingTo={switchingTo} />
            <ListFooter busy={list.isPlaceholderData} onPage={setCursor} onSize={(size) => change({ size })} page={data.page} size={view.size} />
          </div>
        )
      ) : list.isError ? (
        <Surface className="flex flex-col items-start gap-4 p-6">
          <p role="alert">{t("allBusinesses.error.title")}</p>
          <Button onClick={() => void list.refetch()} variant="outline">{t("allBusinesses.error.retry")}</Button>
        </Surface>
      ) : <TableCardSkeleton columns={6} />}
    </div>
  );
}

/**
 * What the page shows and where in it: the search text, the filter, the order
 * and the rows a page, which the address keeps so a reload or a shared link
 * shows the same, and the page within them, which it does not. The search
 * itself runs a moment after the last keystroke.
 */
function useAllBusinessesView() {
  const urlSearch = useSearchParams().toString();
  const [view, setView] = useState<AllBusinessesView>(() => allBusinessesViewFromSearch(new URLSearchParams(urlSearch)));
  const [text, setTextState] = useState(view.q);
  const [cursor, setCursor] = useState<string | null>(null);
  // The address as this page last wrote it or read it.
  const address = useRef(urlSearch);

  const change = (patch: Partial<AllBusinessesView>) => {
    setView((current) => ({ ...current, ...patch }));
    // A cursor belongs to the list it was made for.
    setCursor(null);
  };

  // Emptying the box shows every business again at once; anything else waits for the typing to pause.
  const setText = (value: string) => {
    setTextState(value);
    if (!value.trim()) change({ q: "" });
  };

  useEffect(() => {
    if (text === view.q || !text.trim()) return;
    const timer = window.setTimeout(() => {
      setView((current) => ({ ...current, q: text }));
      setCursor(null);
    }, ALL_BUSINESSES_SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text, view.q]);

  // An address someone else changed, such as the account menu's link to the plain page, becomes the view.
  useEffect(() => {
    if (urlSearch === address.current) return;
    address.current = urlSearch;
    const next = allBusinessesViewFromSearch(new URLSearchParams(urlSearch));
    setView(next);
    setTextState(next.q);
    setCursor(null);
  }, [urlSearch]);

  // The view becomes the address, without a visit to the server: the list is fetched by the page itself.
  useEffect(() => {
    const search = allBusinessesSearch(view);
    if (search === address.current) return;
    address.current = search;
    window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  }, [view]);

  return { view, text, cursor, setText, change, setCursor };
}

/** Says when the 30-day numbers are not all there yet, or have stopped being counted. */
function ActivityNotice({ activity, readAt }: { activity: AccountBusinessList["activity"]; readAt: number }) {
  const { i18n, t } = useTranslation("dashboard");
  if (activity.pending > 0) {
    return <p className="rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground" role="status">{t("allBusinesses.notices.counting", { count: activity.pending, total: activity.pending.toLocaleString(intlLocale(i18n.language)) })}</p>;
  }
  if (activity.countedAt && readAt - Date.parse(activity.countedAt) > ACTIVITY_STALE_MS) {
    return <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200" role="status">{t("allBusinesses.notices.stale", { when: formatRelativeTime(activity.countedAt, i18n.language, readAt) })}</p>;
  }
  return null;
}

/** In place of the list when it is empty: nothing matches the search, nothing is in the filter, or the account has no business at all. */
function NothingToShow({ data, view, onClearSearch, onShowAll }: { data: AccountBusinessList; view: AllBusinessesView; onClearSearch: () => void; onShowAll: () => void }) {
  const { t } = useTranslation("dashboard");
  const query = view.q.trim();
  // Nothing at all matches the search, whatever the filter.
  const searchFoundNone = Boolean(query) && data.counts.all === 0;
  const none = data.totals.businesses === 0;
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-12 text-center">
      <p className="type-empty-title">{t(none ? "allBusinesses.empty.noneTitle" : "allBusinesses.empty.noMatchTitle")}</p>
      <p className="type-empty-description max-w-md">
        {none ? t("allBusinesses.empty.noneDescription") : searchFoundNone ? t("allBusinesses.empty.noMatchSearch", { query }) : t("allBusinesses.empty.noMatchFilter")}
      </p>
      {none ? null : searchFoundNone
        ? <Button className="mt-2" onClick={onClearSearch} variant="outline">{t("allBusinesses.empty.clearSearch")}</Button>
        : <Button className="mt-2" onClick={onShowAll} variant="outline">{t("allBusinesses.empty.showAll")}</Button>}
    </div>
  );
}
