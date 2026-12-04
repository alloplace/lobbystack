import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

import { createSurveyFirstDraftWriter, describeSurveyFirstDraftFailure, type SurveyFirstDraftWriter, type SurveyFirstDraftWriting } from "@lobbystack/agent-core/surveyFirstDraft";
import { readSurveyFirstDraftInput, recordAiGenerationEvent } from "@lobbystack/domain";
import { surveyFirstDraftFrom, validateSurveyDefinition } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

import { runAfterResponse } from "@/lib/after-response";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";
import { assertSurveyFirstDraftAllowed } from "@/lib/survey-first-draft-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The writer gives a draft up after 45 seconds, which leaves room for the rest.
export const maxDuration = 60;

const ROUTE = "/api/surveys/first-draft";
/** What the generation events of a first draft are recorded under. */
const OPERATION = "survey.first_draft";

// A survey's first draft, written by a text model (docs/features/surveys.md).
// POST takes what an owner or admin wrote about the survey they want, as
// { source, name? }, and answers with { draft, omitted }: a draft in the
// shape the editor holds, and how many proposed questions it had no room for.
//
// Nothing is saved here. The editor shows the draft as changes not yet
// saved, its owner reads and changes it, and it runs for nobody until they
// publish. A model's proposal is read by the rules any draft follows
// (surveyFirstDraftFrom), so the answer can hold a draft that still lacks
// something, which the editor marks as it does in one written by hand.
//
// The request to the model is the deployment's cost, so a person and a
// business can ask only so often (survey-first-draft-limit.ts), and each
// request is recorded as an AI generation with its usage. The owner's words
// go to the model and nowhere else: neither they nor the draft are logged.

type Asked = { businessId: string; userId: string; source: string; name?: string | undefined };

function unrecorded(error: unknown) {
  logEvent("warn", "survey.first_draft_generation_unrecorded", { error: error instanceof Error ? error.name : "unknown" });
}

/** Asks the model and answers with the draft, or with what went wrong. */
async function write(request: Request, writer: SurveyFirstDraftWriter, asked: Asked): Promise<NextResponse> {
  const context = createWorkerDomainContext();
  const startedAt = performance.now();
  let writing: SurveyFirstDraftWriting;
  try {
    writing = await writer.write({ source: asked.source, surveyName: asked.name, abortSignal: request.signal });
  } catch (cause) {
    const latencyMs = performance.now() - startedAt;
    // The owner closed the dialog or left the page: nobody waits for the draft, and nothing went wrong.
    const canceled = request.signal.aborted;
    const failure = describeSurveyFirstDraftFailure(cause);
    const category = canceled ? "generation_canceled" : failure.category;
    await recordAiGenerationEvent(context, { ...writer.modelId, businessId: asked.businessId, operation: OPERATION, latencyMs, isError: true, error: category }).catch(unrecorded);
    if (canceled) return new NextResponse(null, { status: 499 });
    const errorId = randomUUID();
    // The report has the provider's status, code and explanation, never the owner's words or the draft.
    runAfterResponse(() => reportServerError(failure.error, { operation: OPERATION, route: ROUTE, errorId, ...failure.details, category, durationMs: Math.round(latencyMs) }));
    return NextResponse.json({ error: "A draft couldn't be written. Try again.", code: "survey_first_draft_failed", errorId }, { status: 502, headers: { "x-error-id": errorId } });
  }
  await recordAiGenerationEvent(context, { ...writing.usage, businessId: asked.businessId, operation: OPERATION }).catch(unrecorded);
  const { draft, omitted } = surveyFirstDraftFrom(writing.proposal);
  // How the writing went, in counts alone: never the owner's words or the draft's.
  logEvent("info", "survey.first_draft_written", {
    businessId: asked.businessId,
    userId: asked.userId,
    sourceLength: asked.source.length,
    questions: draft.questions.length,
    omitted,
    issues: validateSurveyDefinition(draft).length,
    durationMs: Math.round(writing.usage.latencyMs),
  });
  if (draft.questions.length === 0) return jsonError("Nothing to ask about was found in the description. Say what you want to learn, or list your questions.", 422, "survey_first_draft_empty");
  return NextResponse.json({ draft, omitted });
}

export async function POST(request: Request) {
  try {
    const input = readSurveyFirstDraftInput(await readJson(request));
    // Who asks is checked in a transaction of its own, so none is held open while the model writes.
    const asker = await withOperatorTransaction(request, async ({ session, businessId }) => ({ userId: session.user.id, businessId }), { minimumRole: "business_admin" });
    const writer = createSurveyFirstDraftWriter();
    if (!writer) return jsonError("No AI model is set up to write a draft.", 503, "ai_provider_unavailable");
    await assertSurveyFirstDraftAllowed(asker);
    return await write(request, writer, { ...asker, ...input });
  } catch (error) { return asApiResponse(error); }
}
