"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { surveyTrend } from "@lobbystack/shared";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatSurveyDay, formatSurveyMonth, formatSurveyNumber } from "./survey-results-format";
import type { SurveyDayRange, SurveyResultsData } from "./survey-results-queries";

const SurveyTrendChart = dynamic(() => import("./survey-results-charts").then((module) => module.SurveyTrendChart), { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> });

/**
 * The responses in view over time, spoken and typed: by day, by week or by
 * month as the period is long. All time runs from the first response to
 * today. The same numbers follow as a table for a screen reader, which a
 * chart tells nothing.
 */
export function SurveyResultsTrend({ results, range }: { results: SurveyResultsData; range: SurveyDayRange | null }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const { days, today } = results;
  const trend = useMemo(() => surveyTrend(days, range ?? { from: days[0]?.day ?? today, to: today }), [days, today, range]);
  const points = useMemo(() => trend.points.map((point) => ({
    ...point,
    label: formatSurveyDay(point.start, locale, trend.step === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }),
    title: trend.step === "month" ? formatSurveyMonth(point.start.slice(0, 7), locale) : trend.step === "week" ? t("results.trend.weekOf", { date: formatSurveyDay(point.start, locale) }) : formatSurveyDay(point.start, locale, { dateStyle: "full" }),
  })), [trend, locale, t]);
  const spoken = t("results.spoken");
  const typed = t("results.typed");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("results.trend.title")}</CardTitle>
        <CardDescription>{t(`results.trend.${trend.step}`, { zone: results.timezone })}</CardDescription>
      </CardHeader>
      <CardContent>
        <SurveyTrendChart points={points} spoken={spoken} typed={typed} />
        <table className="sr-only">
          <caption>{t("results.trend.title")}</caption>
          <thead><tr><th scope="col">{t(`results.trend.steps.${trend.step}`)}</th><th scope="col">{spoken}</th><th scope="col">{typed}</th></tr></thead>
          <tbody>
            {points.map((point) => <tr key={point.start}><th scope="row">{point.title}</th><td>{formatSurveyNumber(point.spoken, locale)}</td><td>{formatSurveyNumber(point.typed, locale)}</td></tr>)}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
