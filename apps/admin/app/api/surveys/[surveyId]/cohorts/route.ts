import { NextResponse } from "next/server";

import { createSurveyCohortInTransaction, listSurveyCohortsInTransaction, readSurveyCohortInput } from "@lobbystack/domain";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// A survey's cohorts: groups of its responses that a rule defines, such as
// the ones that gave 0 to 6 on a score. GET gives them in the order they
// were added, with the survey's questions, which are what a rule may name,
// to anyone on the team. Owners and admins add one with POST: a name, a rule
// of up to five conditions joined by "all" or "any", and, if they like, a
// description and an alert. The survey's earlier responses are then sorted
// in the background, and the cohort says it is sorting until that is done.

type Params = { params: Promise<{ surveyId: string }> };

export async function GET(request: Request, { params }: Params) {
  try {
    const { surveyId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => {
      const list = await listSurveyCohortsInTransaction(tx, { businessId, surveyId });
      if (!list) throw jsonError("Survey not found.", 404, "survey_not_found");
      return list;
    }));
  } catch (error) { return asApiResponse(error); }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const cohort = readSurveyCohortInput(await readJson(request));
    const { surveyId } = await params;
    const created = await withOperatorTransaction(request, async ({ session, businessId, tx }) => (
      await createSurveyCohortInTransaction(tx, { businessId, actorUserId: session.user.id, surveyId, cohort })
    ), { minimumRole: "business_admin" });
    return NextResponse.json({ cohort: created }, { status: 201 });
  } catch (error) { return asApiResponse(error); }
}
