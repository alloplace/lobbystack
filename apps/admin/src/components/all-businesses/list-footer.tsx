"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { allBusinessesPageSizes, type AccountBusinessList } from "@/lib/all-businesses";
import { intlLocale } from "@/lib/locale";

type ListFooterProps = {
  page: AccountBusinessList["page"];
  /** The rows a page holds, as chosen, which the page shown may not have caught up with yet. */
  size: number;
  onSize: (size: number) => void;
  /** Moves to the page a cursor of the page shown names. */
  onPage: (cursor: string) => void;
  /** While another page is on its way, so a second press doesn't skip one. */
  busy: boolean;
};

/**
 * Which businesses are shown out of how many, and the way to the pages before
 * and after. A list that fits the smallest page has nothing to turn, so it
 * keeps the count alone.
 */
export function ListFooter({ page, size, onSize, onPage, busy }: ListFooterProps) {
  const { i18n, t } = useTranslation("dashboard");
  const number = (value: number) => value.toLocaleString(intlLocale(i18n.language));
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-1">
      <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
        {t("allBusinesses.footer.showing", { count: page.matched, from: number(page.from), to: number(page.to), total: number(page.matched) })}
      </p>
      {page.matched > allBusinessesPageSizes[0] ? (
        <nav aria-label={t("allBusinesses.footer.label")} className="flex items-center gap-2">
          <span aria-hidden="true" className="hidden text-sm text-muted-foreground @2xl/content:inline">{t("allBusinesses.footer.rowsPerPage")}</span>
          <Select onValueChange={(value) => onSize(Number(value))} value={String(size)}>
            <SelectTrigger aria-label={t("allBusinesses.footer.rowsPerPage")} className="w-[76px]" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent side="top">
              {allBusinessesPageSizes.map((option) => <SelectItem key={option} value={String(option)}>{option}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button disabled={busy || !page.previousCursor} onClick={() => { if (page.previousCursor) onPage(page.previousCursor); }} size="sm" variant="outline">
            <ChevronLeft data-icon="inline-start" />
            {t("allBusinesses.footer.previous")}
          </Button>
          <Button disabled={busy || !page.nextCursor} onClick={() => { if (page.nextCursor) onPage(page.nextCursor); }} size="sm" variant="outline">
            {t("allBusinesses.footer.next")}
            <ChevronRight data-icon="inline-end" />
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
