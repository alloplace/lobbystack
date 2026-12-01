import { NextResponse } from "next/server";

import { getSurveyResultsInTransaction, readSurveyResultsFilter } from "@lobbystack/domain";
import { asApiResponse, jsonError, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// A survey's results, for its results page: how many responses are in view
// and how far they got, the days they came in, where they came from, and
// each question's figures. Anyone on the team reads them. The query narrows
// the view: from and to as YYYY-MM-DD where the business is, channel,
// receptionist, sign and language (a value, or "none" for the last two),
// cohort, one of the survey's cohorts by its id, tests=1 to include the
// team's own test conversations, and repeats=1 to include the responses of
// people whose other response already counts within the survey's days.

type Params = { params: Promise<{ surveyId: string }> };

export async function GET(request: Request, { params }: Params) {
  try {
    const filter = readSurveyResultsFilter(new URL(request.url).searchParams);
    const { surveyId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => {
      const results = await getSurveyResultsInTransaction(tx, { businessId, surveyId, filter });
      if (!results) throw jsonError("Survey not found.", 404, "survey_not_found");
      return { results };
    }));
  } catch (error) { return asApiResponse(error); }
}
