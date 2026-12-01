import { NextResponse } from "next/server";

import { createSurveyInTransaction, listSurveysInTransaction, readSurveyCreateInput } from "@lobbystack/domain";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// The business's surveys, for the Surveys page. GET lists the ones in use,
// newest first, or the archived ones with ?view=archived, each without its
// draft. Anyone on the team reads them; owners and admins add one with POST,
// as a draft that runs for nobody until it is published.

export async function GET(request: Request) {
  try {
    const view = new URL(request.url).searchParams.get("view");
    if (view !== null && view !== "current" && view !== "archived") throw jsonError("view must be current or archived.", 400, "invalid_view");
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => ({
      surveys: await listSurveysInTransaction(tx, { businessId, view: view ?? "current" }),
    })));
  } catch (error) { return asApiResponse(error); }
}

/** Adds a survey named `name`, empty or starting from `draft`. */
export async function POST(request: Request) {
  try {
    const survey = readSurveyCreateInput(await readJson(request));
    const created = await withOperatorTransaction(request, async ({ session, businessId, tx }) => (
      await createSurveyInTransaction(tx, { businessId, actorUserId: session.user.id, survey })
    ), { minimumRole: "business_admin" });
    return NextResponse.json({ survey: created }, { status: 201 });
  } catch (error) { return asApiResponse(error); }
}
