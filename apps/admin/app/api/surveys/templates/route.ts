import { NextResponse } from "next/server";

import { isSurveyTemplatesEnabled, listSurveyTemplatesInTransaction } from "@lobbystack/domain";
import { asApiResponse, jsonError, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// The Surveys page's template library (docs/features/surveys.md): the
// templates this deployment offers, without their surveys, the business's
// own industry group first. Anyone on the team reads it. It answers 404 while
// SURVEY_TEMPLATES_ENABLED is off.

export async function GET(request: Request) {
  try {
    if (!isSurveyTemplatesEnabled()) return jsonError("Not found.", 404, "not_found");
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => ({
      templates: await listSurveyTemplatesInTransaction(tx, { businessId }),
    })));
  } catch (error) { return asApiResponse(error); }
}
