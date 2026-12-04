"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { readSurveyResultsLink } from "@lobbystack/shared";

import { useActiveBusiness } from "@/hooks/use-active-business";
import { cn } from "@/lib/utils";
import { BackLink } from "./detail-fields";
import { PageSurface } from "./page-surface";
import { surveyCohortsQueryKey } from "./surveys/survey-cohort-queries";
import { SurveyCohortsCard } from "./surveys/survey-cohorts-card";
import { surveyErrorCode } from "./surveys/survey-errors";
import { SurveyLinkedResponse } from "./surveys/survey-linked-response";
import { surveyEditorPath, SURVEYS_PATH } from "./surveys/survey-queries";
import { SurveyResponsesList } from "./surveys/survey-responses-list";
import { SurveyExportButton } from "./surveys/survey-results-export-button";
import { SurveyResultsFilters } from "./surveys/survey-results-filters";
import { SurveyQuestionResults } from "./surveys/survey-results-questions";
import { fetchSurveyResults, surveyFiguresQueryKey, surveyPeriodRange, surveyResultsQuery, surveyResultsQueryKey, surveyViewIsNarrowed, SURVEY_RESULTS_EVERYTHING, type SurveyResultsData, type SurveyResultsView } from "./surveys/survey-results-queries";
import { SurveyResultsSources, SurveyResultsSummary } from "./surveys/survey-results-summary";
import { SurveyResultsTrend } from "./surveys/survey-results-trend";
import { useSurveyCohorts } from "./surveys/use-survey-cohorts";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";
import { Surface } from "./ui/surface";

// A survey's results, /agent/surveys/<id>/results: how many responses came
// in and how far they got, when and from where, which of the survey's
// cohorts they are in, what each question's answers come to, and the
// responses themselves, which can be saved as a CSV file. Everyone on the
// team reads them; owners and admins also add, change and remove cohorts.
// One row of choices at the top says which responses are in view, and
// everything below it counts those. A person counts once within the days
// their survey sets, so the other responses they give in those days, the
// repeats, are left out until the row's switch counts them. The server counts
// (GET /api/surveys/<id>/results) in the business's time zone and says which
// day is today there, so the page never reads the browser's clock. The
// people who answer choose to, so the numbers describe them and not everyone
// the business serves, and the page says so.
//
// The page's address can ask it to open at a cohort and with a response
// beside it (?cohort=<id>&response=<id>), as the button in the email of a
// cohort's alert does, or at the responses one QR sign brought (?sign=<id>),
// as the button in the email of an alert for many responses from one sign
// does. Its choices are not kept in the address after that.

export function LiveSurveyResultsSurface({ surveyId }: { surveyId: string }) {
  const { t } = useTranslation(["surveys", "agent"]);
  const { businesses, business } = useActiveBusiness();
  const queryClient = useQueryClient();
  const businessId = business?.businessId;
  // What the address asks the page to open at. The view starts there once, and its owner's choices take over.
  const search = useSearchParams();
  const link = useMemo(() => readSurveyResultsLink(search), [search]);
  const [view, setView] = useState<SurveyResultsView>(() => ({ ...SURVEY_RESULTS_EVERYTHING, cohortId: link.cohortId ?? null, signId: link.signId ?? null }));
  // The response the address names opens once. That it was closed is kept here and not with the results
  // below, which a view that couldn't be read takes off the page and reading it again brings back.
  const [closedLink, setClosedLink] = useState<string>();
  // Today at the business, as the results last said: the named periods count back from it.
  const [today, setToday] = useState<string>();
  const query = useMemo(() => surveyResultsQuery(view, today), [view, today]);
  const results = useQuery({
    queryKey: surveyFiguresQueryKey(businessId, surveyId, query),
    queryFn: () => fetchSurveyResults(businessId!, surveyId, query),
    enabled: Boolean(businessId),
    // The figures on the page stay while another view of them loads.
    placeholderData: keepPreviousData,
    retry: (failures, error) => surveyErrorCode(error) !== "survey_not_found" && failures < 2,
  });
  // Kept as the results come in, the way React asks for state that follows what was just read.
  const saidToday = results.data?.today;
  if (saidToday && saidToday !== today) setToday(saidToday);
  // A view narrowed to a cohort the survey no longer has, as after someone else removed it: fresh results for it don't name it.
  const cohortGone = Boolean(view.cohortId && results.data && !results.isPlaceholderData && !results.data.cohorts.some((cohort) => cohort.id === view.cohortId));
  useEffect(() => {
    if (!cohortGone) return;
    // It is no longer a choice, so the view goes back to every cohort. What the page read of the survey
    // before still names it, so all of it is stale: each view is read again when it is next shown, which
    // leaves out the gone cohort's own, and the cohorts are read again now.
    setView((current) => ({ ...current, cohortId: null }));
    void queryClient.invalidateQueries({ queryKey: surveyResultsQueryKey(businessId, surveyId), refetchType: "none" });
    void queryClient.invalidateQueries({ queryKey: surveyCohortsQueryKey(businessId, surveyId) });
  }, [cohortGone, queryClient, businessId, surveyId]);
  const title = t("agent:sections.surveys.title");

  if (businesses.isLoading || (businessId && results.isPending)) {
    return <div className="flex flex-col gap-6"><Skeleton className="h-9 w-64" /><Skeleton className="h-32 w-full" /><Skeleton className="h-72 w-full" /></div>;
  }
  if (!business) return <PageSurface title={title}><p className="text-sm text-muted-foreground">{t("agent:empty.description")}</p></PageSurface>;
  if (!results.data) {
    const gone = surveyErrorCode(results.error) === "survey_not_found";
    return (
      <PageSurface title={title}>
        <BackLink href={SURVEYS_PATH} label={t("editor.back")} />
        <p className="text-sm text-destructive">{t(gone ? "errors.notFound" : "results.unavailable")}</p>
        {gone ? null : (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void results.refetch()} size="sm" type="button" variant="outline">{t("results.retry")}</Button>
            {surveyViewIsNarrowed(view) ? <Button onClick={() => setView(SURVEY_RESULTS_EVERYTHING)} size="sm" type="button" variant="ghost">{t("results.filters.clear")}</Button> : null}
          </div>
        )}
      </PageSurface>
    );
  }
  const canManage = ["business_owner", "business_admin"].includes(business.role);
  const linkedId = link.responseId;
  const linked = linkedId ? { id: linkedId, closed: closedLink === linkedId, onClose: () => setClosedLink(linkedId) } : undefined;
  return <SurveyResultsPage businessId={business.businessId} canManage={canManage} linked={linked} onView={setView} query={query} results={results.data} stale={results.isPlaceholderData} surveyId={surveyId} view={view} />;
}

type PageProps = {
  businessId: string;
  surveyId: string;
  /** Whether the person may add, change and remove cohorts: owners and admins. */
  canManage: boolean;
  results: SurveyResultsData;
  view: SurveyResultsView;
  onView: (view: SurveyResultsView) => void;
  query: URLSearchParams;
  /** Whether the results shown are of the view before, while this one loads. */
  stale: boolean;
  /** The response the page's address asks to open, if it names one, and whether its reader has closed it. */
  linked?: { id: string; closed: boolean; onClose: () => void } | undefined;
};

function SurveyResultsPage({ businessId, surveyId, canManage, results, view, onView, query, stale, linked }: PageProps) {
  const { t } = useTranslation("surveys");
  const { survey, responses } = results;
  const range = useMemo(() => surveyPeriodRange(view, results.today), [view, results.today]);
  // A survey that was never published has no responses, and none to filter.
  const unpublished = survey.currentVersionId === null && !responses.total && !surveyViewIsNarrowed(view) && !results.tests;
  // The cohorts' rules are read where there is a use for them: a survey with cohorts, or someone who can add one to a published survey.
  const cohorts = useSurveyCohorts(businessId, surveyId, survey.currentVersionId !== null && (canManage || results.cohorts.length > 0));
  const cohortsCard = (
    <SurveyCohortsCard
      businessId={businessId}
      canManage={canManage}
      chosen={view.cohortId}
      cohorts={cohorts.data}
      onChoose={(cohortId) => onView({ ...view, cohortId })}
      onSorting={cohorts.expectSorting}
      results={results}
      surveyId={surveyId}
      unavailable={cohorts.isError}
    />
  );
  return (
    <div className="flex flex-col gap-6">
      <BackLink href={SURVEYS_PATH} label={t("editor.back")} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="min-w-0 truncate font-heading text-lg font-medium" title={survey.name}>{t("results.heading", { name: survey.name })}</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">{t("results.intro")}</p>
        </div>
        <Button className="shrink-0" nativeButton={false} render={<Link href={surveyEditorPath(survey.id)} />} role="link" variant="outline">{t("results.openEditor")}</Button>
      </div>
      {unpublished ? <Surface className="p-8 text-center text-sm text-muted-foreground">{t("results.notPublished")}</Surface> : (
        <>
          {linked ? <SurveyLinkedResponse businessId={businessId} closed={linked.closed} cohorts={cohorts.data} key={linked.id} onClose={linked.onClose} responseId={linked.id} surveyId={surveyId} timezone={results.timezone} /> : null}
          <SurveyResultsFilters onView={onView} results={results} view={view}>
            <SurveyExportButton businessId={businessId} query={query} results={results} stale={stale} surveyId={surveyId} />
          </SurveyResultsFilters>
          <div aria-busy={stale} className={cn("flex flex-col gap-6 transition-opacity", stale && "opacity-60")}>
            {responses.total ? (
              <>
                <SurveyResultsSummary results={results} />
                <SurveyResultsTrend range={range} results={results} />
                <SurveyResultsSources results={results} />
                {cohortsCard}
                <SurveyQuestionResults questions={results.questions} timezone={results.timezone} />
                <SurveyResponsesList businessId={businessId} cohorts={cohorts.data} query={query} results={results} surveyId={surveyId} />
              </>
            ) : (
              <>
                <Surface className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
                  <p>{t(surveyViewIsNarrowed(view) ? "results.emptyNarrowed" : "results.empty")}</p>
                  {results.tests && !view.includeTests ? <p>{t("results.emptyTests", { count: results.tests })}</p> : null}
                  {results.repeats && !view.includeRepeats ? <p>{t("results.emptyRepeats", { count: results.repeats })}</p> : null}
                </Surface>
                {/* A cohort can be set up before the first response, and a view narrowed to an empty one shows which it is. */}
                {survey.currentVersionId === null ? null : cohortsCard}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
