"use client";

import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { TableCardSkeleton } from "@/components/loading-skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getChannelLabel } from "@/lib/contact-display";
import { cn } from "@/lib/utils";
import type { SurveyCohortListData } from "./survey-cohort-queries";
import { SurveyResponseSheet, surveyResponseBadges } from "./survey-response-sheet";
import { formatSurveyMoment, formatSurveyNumber } from "./survey-results-format";
import { fetchSurveyResponses, surveyResponsesQueryKey, type SurveyResponseData, type SurveyResponsePageData, type SurveyResultsData } from "./survey-results-queries";

// The responses behind a survey's results, newest first, a page at a time.
// A response opens beside the list with its answers. The list shows the same
// responses the figures above it count, and the columns that tell responses
// apart show only where the period's responses differ in them. A survey with
// cohorts gets a column that names the ones each response is in. A test
// conversation and a repeat, which the list holds only when the view counts
// them, are marked as what they are.

type Props = {
  businessId: string;
  surveyId: string;
  /** The responses in view, as the results' query names them. */
  query: URLSearchParams;
  results: SurveyResultsData;
  /** The survey's cohorts with their rules, once they are read: what the panel writes a response's place in a cohort from. */
  cohorts?: SurveyCohortListData | undefined;
};

export function SurveyResponsesList({ businessId, surveyId, query, results, cohorts }: Props) {
  const { i18n, t } = useTranslation(["surveys", "common"]);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const list = useInfiniteQuery({
    queryKey: surveyResponsesQueryKey(businessId, surveyId, query),
    queryFn: ({ pageParam }) => fetchSurveyResponses(businessId, surveyId, query, { cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    // The list on the page stays while another view of it loads.
    placeholderData: keepPreviousData,
  });
  // The panel keeps its response while it closes, and the version it was asked, whatever the list reads next: a list read again may no longer hold that response.
  const [opened, setOpened] = useState<{ response: SurveyResponseData; version: SurveyResponsePageData["versions"][number] | undefined; open: boolean } | null>(null);
  const responses = useMemo(() => list.data?.pages.flatMap((page) => page.responses) ?? [], [list.data]);
  const versions = useMemo(() => new Map((list.data?.pages ?? []).flatMap((page) => page.versions).map((version) => [version.id, version])), [list.data]);
  const withSign = results.signs.some((sign) => sign.id);
  const withReceptionist = results.receptionists.length > 1;
  const withCohorts = results.cohorts.length > 0;
  const columns = 4 + Number(withSign) + Number(withReceptionist) + Number(withCohorts);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="font-heading text-base font-medium">{t("results.responses.title")}</h3>
        <p className="max-w-3xl text-sm text-muted-foreground">{t("results.responses.description")}</p>
      </div>
      {list.isError ? <p className="text-sm text-destructive">{t("results.responses.unavailable")}</p> : list.isPending ? <TableCardSkeleton columns={columns} /> : (
        <TableCard className={cn(list.isPlaceholderData && "opacity-60")}>
          <Table aria-label={t("results.responses.title")} className="w-full min-w-[40rem]">
            <TableHeader>
              <TableRow>
                <TableHead>{t("results.responses.started")}</TableHead>
                <TableHead>{t("results.filters.channel")}</TableHead>
                <TableHead>{t("results.responses.status")}</TableHead>
                <TableHead className="text-end">{t("results.responses.answers")}</TableHead>
                {withSign ? <TableHead>{t("results.filters.sign")}</TableHead> : null}
                {withReceptionist ? <TableHead>{t("results.filters.receptionist")}</TableHead> : null}
                {withCohorts ? <TableHead>{t("cohorts.title")}</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {responses.length ? responses.map((response) => (
                <TableRow className="h-12" data-response={response.id} key={response.id}>
                  <TableCell>
                    <button className="rounded-sm text-start font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => setOpened({ response, version: versions.get(response.versionId), open: true })} type="button">
                      {formatSurveyMoment(response.startedAt, locale, results.timezone)}
                    </button>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{getChannelLabel(response.channel, t)}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={surveyResponseBadges[response.status]}>{t(`results.status.${response.status}`)}</Badge>
                      {response.test ? <Badge variant="outline">{t("results.responses.test")}</Badge> : null}
                      {response.repeatOf ? <Badge variant="outline">{t("results.responses.repeat")}</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{formatSurveyNumber(response.answers.filter((answer) => answer.status === "answered").length, locale)}</TableCell>
                  {withSign ? <TableCell className="text-muted-foreground">{response.sign?.label ?? ""}</TableCell> : null}
                  {withReceptionist ? <TableCell className="text-muted-foreground">{response.receptionist?.name ?? ""}</TableCell> : null}
                  {withCohorts ? (
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {response.cohorts.map((cohort) => <Badge className="max-w-40" key={cohort.id} variant="outline"><span className="truncate" title={cohort.name}>{cohort.name}</span></Badge>)}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              )) : (
                <TableRow><TableCell className="h-24 text-center text-muted-foreground" colSpan={columns}>{t("results.responses.empty")}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableCard>
      )}
      {list.hasNextPage ? <Button className="w-fit self-center" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} type="button" variant="outline">{t("results.responses.more")}</Button> : null}
      <SurveyResponseSheet
        cohorts={cohorts}
        onClose={() => setOpened((current) => (current ? { ...current, open: false } : null))}
        open={opened?.open ?? false}
        response={opened?.response ?? null}
        timezone={results.timezone}
        version={opened?.version}
      />
    </section>
  );
}
