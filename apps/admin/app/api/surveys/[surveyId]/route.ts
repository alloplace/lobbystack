import { NextResponse } from "next/server";

import {
  archiveSurveyInTransaction,
  deleteSurveyInTransaction,
  getSurveyInTransaction,
  publishSurveyInTransaction,
  readSurveyPatch,
  readSurveyPublishInput,
  restoreSurveyInTransaction,
  setSurveyStatusInTransaction,
  updateSurveyInTransaction,
} from "@lobbystack/domain";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// One survey. GET gives it with its draft and what the draft still lacks, to
// anyone on the team. Owners and admins change it: PATCH saves the name, the
// repeat window, the draft (with draftRevision, the revision the editor read)
// and the receptionists that run it; POST takes an action, publish (also
// with draftRevision), pause, resume, archive or restore; DELETE removes a
// survey that was never published. Nothing a PATCH saves changes the
// questions conversations run: publishing does.

type Params = { params: Promise<{ surveyId: string }> };

const actions = ["publish", "pause", "resume", "archive", "restore"] as const;
type Action = (typeof actions)[number];

export async function GET(request: Request, { params }: Params) {
  try {
    const { surveyId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => {
      const survey = await getSurveyInTransaction(tx, { businessId, surveyId });
      if (!survey) throw jsonError("Survey not found.", 404, "survey_not_found");
      return { survey };
    }));
  } catch (error) { return asApiResponse(error); }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const patch = readSurveyPatch(await readJson(request));
    const { surveyId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      survey: await updateSurveyInTransaction(tx, { businessId, actorUserId: session.user.id, surveyId, patch }),
    }), { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const body = await readJson(request);
    const action = typeof body === "object" && body !== null ? (body as { action?: unknown }).action : undefined;
    if (!(actions as readonly unknown[]).includes(action)) throw jsonError("action must be publish, pause, resume, archive or restore.", 400, "invalid_action");
    const publication = action === "publish" ? readSurveyPublishInput(body) : undefined;
    const { surveyId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
      const actor = { businessId, actorUserId: session.user.id, surveyId };
      switch (action as Action) {
        case "publish": return { survey: await publishSurveyInTransaction(tx, { ...actor, draftRevision: publication!.draftRevision }) };
        case "pause": return { survey: await setSurveyStatusInTransaction(tx, { ...actor, status: "paused" }) };
        case "resume": return { survey: await setSurveyStatusInTransaction(tx, { ...actor, status: "active" }) };
        case "archive": return { survey: await archiveSurveyInTransaction(tx, actor) };
        case "restore": return { survey: await restoreSurveyInTransaction(tx, actor) };
      }
    }, { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}

export async function DELETE(request: Request, { params }: Params) {
  try {
    const { surveyId } = await params;
    await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
      await deleteSurveyInTransaction(tx, { businessId, actorUserId: session.user.id, surveyId });
    }, { minimumRole: "business_admin" });
    return NextResponse.json({ ok: true });
  } catch (error) { return asApiResponse(error); }
}
