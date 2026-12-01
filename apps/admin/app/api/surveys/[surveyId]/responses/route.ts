import { NextResponse } from "next/server";

import { listSurveyResponsesInTransaction, readSurveyResponsesPage, readSurveyResultsFilter } from "@lobbystack/domain";
import { asApiResponse, jsonError, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// A survey's responses, newest first, each with its answers, for the results
// page's list and its CSV export. Anyone on the team reads them. The query
// takes the results' filter (from, to, channel, receptionist, sign, language,
// cohort, tests, repeats), limit, up to 200, and cursor, the nextCursor of the
// page before. With response, a response's id, it gives that one alone whatever
// the filter leaves out, for a link that opens it: a page of one, or of none
// when the survey doesn't have it.

type Params = { params: Promise<{ surveyId: string }> };

export async function GET(request: Request, { params }: Params) {
  try {
    const query = new URL(request.url).searchParams;
    const filter = readSurveyResultsFilter(query);
    const page = readSurveyResponsesPage(query);
    const { surveyId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => {
      const responses = await listSurveyResponsesInTransaction(tx, { businessId, surveyId, filter, ...page });
      if (!responses) throw jsonError("Survey not found.", 404, "survey_not_found");
      return responses;
    }));
  } catch (error) { return asApiResponse(error); }
}
