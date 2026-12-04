"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { SurveyCohortListData } from "./survey-cohort-queries";
import { SurveyResponseSheet } from "./survey-response-sheet";
import { fetchSurveyResponse, surveyResponseQueryKey } from "./survey-results-queries";

// The response a link to the results page names (?response=<id>), as the
// button in the email of a cohort's alert does. It is read by its id and not
// looked for in the list, which may not have reached it and leaves out what
// the view does: a test conversation, or a response from before the period.
// It opens beside the page once. Closing it leaves the page as it is: the
// response is not read again, so nothing about it comes back later. The page
// keeps that it was closed, since this component goes with the results when a
// view of them can't be read, and comes back with them. A response the survey
// no longer has, as after its contact was deleted, gets a sentence in its
// place, and so does one that couldn't be read.

type Props = {
  businessId: string;
  surveyId: string;
  /** The response the page's address names. */
  responseId: string;
  /** The business's time zone, which the response's times are written in. */
  timezone: string;
  /** The survey's cohorts with their rules, once they are read. */
  cohorts?: SurveyCohortListData | undefined;
  /** Whether its reader has closed it. */
  closed: boolean;
  onClose: () => void;
};

export function SurveyLinkedResponse({ businessId, surveyId, responseId, timezone, cohorts, closed, onClose }: Props) {
  const { t } = useTranslation("surveys");
  const linked = useQuery({ queryKey: surveyResponseQueryKey(businessId, surveyId, responseId), queryFn: () => fetchSurveyResponse(businessId, surveyId, responseId), enabled: !closed, retry: 1 });
  const found = linked.data;
  // A reading that fails after the response was shown, as when its cohorts are read again, leaves what is shown.
  const missing = found === null ? "results.linked.gone" : found === undefined && linked.isError ? "results.linked.unavailable" : null;
  if (missing) return <p className="text-sm text-muted-foreground" role="status">{t(missing)}</p>;
  return <SurveyResponseSheet cohorts={cohorts} onClose={onClose} open={Boolean(found) && !closed} response={found?.response ?? null} timezone={timezone} version={found?.version} />;
}
