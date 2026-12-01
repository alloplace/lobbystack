"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import { fetchSurveyCohorts, surveyCohortPollMs, surveyCohortsQueryKey } from "./survey-cohort-queries";
import { surveyCountedQueryKeys } from "./survey-results-queries";

/**
 * A survey's cohorts with their rules, for its results page.
 *
 * A new or changed rule is applied to the survey's earlier responses in the
 * background, and its cohort says it is sorting until that is done. While
 * one is, the cohorts are read again every few seconds. Once none is, the
 * figures and the list of responses are read again, since they were counted
 * while responses were still joining. `expectSorting` tells the hook of a
 * change that started a sorting, so that the reading that finds it finished
 * counts as its end even when no reading saw it under way.
 */
export function useSurveyCohorts(businessId: string, surveyId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  // When a sorting was first seen or expected, until it is seen to be over.
  const sortingSince = useRef<number | null>(null);
  const cohorts = useQuery({
    queryKey: surveyCohortsQueryKey(businessId, surveyId),
    queryFn: async () => {
      const list = await fetchSurveyCohorts(businessId, surveyId);
      if (list.cohorts.some((cohort) => cohort.sorting)) {
        sortingSince.current ??= Date.now();
      } else if (sortingSince.current !== null) {
        sortingSince.current = null;
        for (const queryKey of surveyCountedQueryKeys(businessId, surveyId)) void queryClient.invalidateQueries({ queryKey });
      }
      return list;
    },
    enabled,
    refetchInterval: (query) => (query.state.data?.cohorts.some((cohort) => cohort.sorting) ? surveyCohortPollMs(Date.now() - (sortingSince.current ?? Date.now())) : false),
  });
  return { ...cohorts, expectSorting: () => { sortingSince.current ??= Date.now(); } };
}
