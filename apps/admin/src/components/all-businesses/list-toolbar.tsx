"use client";

import { ArrowUpDown, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALL_BUSINESSES_SEARCH_MAX, allBusinessesFilters, allBusinessesSorts, type AccountBusinessFilter, type AccountBusinessList, type AccountBusinessSort } from "@/lib/all-businesses";
import { intlLocale } from "@/lib/locale";

type ListToolbarProps = {
  /** What the search box holds, which runs a moment ahead of the search itself. */
  text: string;
  onText: (text: string) => void;
  filter: AccountBusinessFilter;
  /** How many businesses each filter holds within the search; absent while the first page loads. */
  counts: AccountBusinessList["counts"] | undefined;
  onFilter: (filter: AccountBusinessFilter) => void;
  sort: AccountBusinessSort;
  onSort: (sort: AccountBusinessSort) => void;
};

/** The search box, the filters with their counts and the order, above the list. */
export function ListToolbar({ text, onText, filter, counts, onFilter, sort, onSort }: ListToolbarProps) {
  const { i18n, t } = useTranslation("dashboard");
  return (
    // One line where there is room for it. Otherwise the search and the order share a line, and the filters take the next.
    <div className="flex flex-col gap-3 @6xl/content:flex-row @6xl/content:items-center">
      <div className="flex items-center gap-3 @6xl/content:contents">
        <div className="relative min-w-0 flex-1 @6xl/content:w-64 @6xl/content:flex-none">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={t("allBusinesses.search.label")}
            autoComplete="off"
            className="px-9 [&::-webkit-search-cancel-button]:appearance-none"
            maxLength={ALL_BUSINESSES_SEARCH_MAX}
            onChange={(event) => onText(event.target.value)}
            placeholder={t("allBusinesses.search.placeholder")}
            type="search"
            value={text}
          />
          {text ? (
            <button
              aria-label={t("allBusinesses.search.clear")}
              className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
              onClick={() => onText("")}
              type="button"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        <Select onValueChange={(value) => onSort(value as AccountBusinessSort)} value={sort}>
          <SelectTrigger aria-label={t("allBusinesses.sort.label")} className="shrink-0 @6xl/content:order-last">
            <ArrowUpDown aria-hidden="true" className="text-muted-foreground" />
            {/* A phone keeps the arrows alone: the order's name is in the list that opens. */}
            <span className="hidden @2xl/content:inline">
              <SelectValue>{(value: AccountBusinessSort) => t("allBusinesses.sort.value", { order: t(`allBusinesses.sort.${value}`) })}</SelectValue>
            </span>
          </SelectTrigger>
          <SelectContent align="end" alignItemWithTrigger={false} className="w-auto min-w-(--anchor-width)">
            {allBusinessesSorts.map((option) => <SelectItem key={option} value={option}>{t(`allBusinesses.sort.${option}`)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="flex min-w-0 @6xl/content:flex-1">
        <div aria-label={t("allBusinesses.filters.label")} className="no-scrollbar flex max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg bg-muted p-[3px]" role="group">
          {allBusinessesFilters.map((option) => (
            <button
              aria-pressed={filter === option}
              className="inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-md border border-transparent px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 outline-none transition-colors hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs dark:text-muted-foreground dark:hover:text-foreground dark:aria-pressed:border-input dark:aria-pressed:bg-input/30 dark:aria-pressed:text-foreground"
              key={option}
              onClick={() => onFilter(option)}
              type="button"
            >
              {t(`allBusinesses.filters.${option}`)}
              {counts ? <span className="font-normal tabular-nums opacity-70">{counts[option].toLocaleString(intlLocale(i18n.language))}</span> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
