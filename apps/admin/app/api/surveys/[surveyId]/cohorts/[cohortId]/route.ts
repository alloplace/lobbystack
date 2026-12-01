import { NextResponse } from "next/server";

import { deleteSurveyCohortInTransaction, readSurveyCohortPatch, updateSurveyCohortInTransaction } from "@lobbystack/domain";
import { asApiResponse, readJson, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// One of a survey's cohorts, for owners and admins. PATCH changes its name,
// description, rule or alert: a new rule sorts the survey's earlier responses
// again, and the cohort says it is sorting meanwhile. DELETE removes the
// cohort with the record of which responses were in it; the responses stay.

type Params = { params: Promise<{ surveyId: string; cohortId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  try {
    const patch = readSurveyCohortPatch(await readJson(request));
    const { surveyId, cohortId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      cohort: await updateSurveyCohortInTransaction(tx, { businessId, actorUserId: session.user.id, surveyId, cohortId, patch }),
    }), { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}

export async function DELETE(request: Request, { params }: Params) {
  try {
    const { surveyId, cohortId } = await params;
    await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
      await deleteSurveyCohortInTransaction(tx, { businessId, actorUserId: session.user.id, surveyId, cohortId });
    }, { minimumRole: "business_admin" });
    return NextResponse.json({ ok: true });
  } catch (error) { return asApiResponse(error); }
}
