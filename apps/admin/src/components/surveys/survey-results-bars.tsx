"use client";

import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import { formatSurveyNumber } from "./survey-results-format";

// The two shapes a survey's counts are drawn in: rows for things with names,
// such as choices and channels, and columns for the numbers of a scale. Each
// count is written at its bar, so nothing is read from a bar's length or a
// colour alone. A share is written only where the results give one: a
// group too small to compute from has none.

/** What a bar stands for: an answer, something beside the answers, or the low or the middle part of a scale. */
export type SurveyBarTone = "data" | "muted" | "low" | "middle";

const tones: Record<SurveyBarTone, string> = { data: "bg-chart-2", muted: "bg-muted-foreground", low: "bg-destructive", middle: "bg-muted-foreground/60" };

export type SurveyCountRow = { key: string; label: string; count: number; share?: number | null | undefined; icon?: LucideIcon | undefined; tone?: SurveyBarTone | undefined };

/**
 * Named counts, one to a row. A bar is as long as its count's part of
 * `whole`, or of the largest count when the rows are no parts of one whole.
 */
export function SurveyCountRows({ rows, whole, tone = "data" }: { rows: SurveyCountRow[]; whole?: number | undefined; tone?: SurveyBarTone }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const full = Math.max(1, whole ?? Math.max(0, ...rows.map((row) => row.count)));
  return (
    // One grid for all the rows: the counts share a column as wide as the widest, so every bar is measured on the same track.
    <ul className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-3">
      {rows.map((row) => (
        <li className="col-span-2 grid grid-cols-subgrid items-center" key={row.key}>
          <div className="min-w-0">
            <div className="type-meta mb-1 flex items-center gap-1.5">
              {row.icon ? <row.icon aria-hidden="true" className="size-3.5 shrink-0" /> : null}
              <span className="truncate" title={row.label}>{row.label}</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-muted">
              {/* A count too small for a bar still shows as a dot. */}
              <div className={cn("h-2.5 rounded-full", row.count > 0 ? "min-w-2.5" : "", tones[row.tone ?? tone])} style={{ width: `${Math.min(100, (row.count / full) * 100)}%` }} />
            </div>
          </div>
          <div className="type-meta text-end text-foreground tabular-nums">
            {row.share === null || row.share === undefined
              ? formatSurveyNumber(row.count, locale)
              : t("results.countAndShare", { count: formatSurveyNumber(row.count, locale), share: formatSurveyNumber(row.share, locale) })}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** How many answers each number of a scale got, lowest first, as columns over the numbers. */
export function SurveyScaleColumns({ counts, first, label, tone }: { counts: number[]; first: number; label: string; tone?: (value: number) => SurveyBarTone }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const most = Math.max(1, ...counts);
  return (
    <ol aria-label={label} className="flex h-36 items-stretch">
      {counts.map((count, index) => {
        const value = first + index;
        return (
          <li aria-label={t("results.scaleValue", { value, count: formatSurveyNumber(count, locale) })} className="flex min-w-0 flex-1 flex-col items-center gap-1" key={value}>
            {/* The room above the columns is for the tallest one's count; the columns' line runs unbroken under them. */}
            <div aria-hidden="true" className="flex w-full flex-1 items-end justify-center border-b border-border px-0.5 pt-5 sm:px-1">
              <div className={cn("relative w-full max-w-6 rounded-t-sm", count ? "min-h-0.5" : "", tones[tone?.(value) ?? "data"])} style={{ height: `${(count / most) * 100}%` }}>
                {count ? <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-xs whitespace-nowrap text-foreground tabular-nums">{formatSurveyNumber(count, locale)}</span> : null}
              </div>
            </div>
            <span aria-hidden="true" className="text-xs text-muted-foreground tabular-nums">{value}</span>
          </li>
        );
      })}
    </ol>
  );
}
