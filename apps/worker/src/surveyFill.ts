import type { SurveyAnswerReader, SurveyReading } from "@lobbystack/agent-core";
import type { JobEnvelope } from "@lobbystack/contracts";
import { loadSurveyFillInput, recordAiGenerationEvent, saveCallSurveyFill, settleChatSurveyResponse, type CallSurveyFillInput, type DomainContext } from "@lobbystack/domain";
import { isUuid, surveyFill, surveySaidAnything } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

import type { JobResult } from "./handlers";
import { businessIdOrThrow } from "./jobInput";

// Settling a survey response once its conversation is over
// (docs/features/surveys.md): the survey.fill job.
//
// A call saves no answer while it runs. Once it is over, a text model reads
// its transcript and proposes what became of each question, the shared
// package checks every proposal against the caller's own words and the
// survey (surveys/fill.ts), and what passes is saved with the response's
// status, the caller's language and the call's end. A response is saved
// once. A reading that fails, or one that found an answer and quoted nothing
// the caller said, saves nothing: the job fails and is tried again, 12 times
// in all (longRetryJobTypes in packages/jobs), and a response that no try
// could read stays started.
//
// A chat saves each answer as the visitor gives it, so nothing is read: the
// job only looks at the chat's response and closes it when the visitor has
// left, or leaves it for a later look that the domain queues.

type Dependencies = { domain: DomainContext; surveyAnswerReader?: SurveyAnswerReader | undefined };

/** What the generation events of a reading are recorded under. */
export const SURVEY_FILL_OPERATION = "survey.fill";

/**
 * Reads a finished call's answers and saves what the checks keep. A caller
 * who said and pressed nothing answered nothing, so no model is asked. A
 * reading that fails throws, so the job tries again later: nothing else
 * queues it again. So does a reading that found an answer and of which the
 * checks kept nothing because a quote isn't the caller's words: saved, it
 * would settle a caller who answered as one who declined, for good.
 */
async function fillCallResponse(dependencies: Dependencies, businessId: string, input: CallSurveyFillInput): Promise<JobResult> {
  const { responseId } = input;
  const call = { businessId, callId: input.callId, ...(input.conversationId ? { conversationId: input.conversationId } : {}) };
  const ids = { ...call, responseId };
  const said = input.turns.filter((turn) => turn.respondent).map((turn) => turn.text);
  if (!surveySaidAnything(said)) {
    const saved = await saveCallSurveyFill(dependencies.domain, { businessId, responseId, entries: [], status: "declined" });
    if (saved) logEvent("info", "survey.fill_completed", { ...ids, kind: "call", status: "declined", read: false });
    return { status: saved ? "completed" : "skipped", entityId: responseId };
  }
  const reader = dependencies.surveyAnswerReader;
  if (!reader) {
    // Without a text model the response stays started. Nothing reads the call later: a model set afterwards reads the calls that end from then on.
    logEvent("warn", "survey.fill_skipped", { ...ids, reason: "no_model" });
    return { status: "skipped", entityId: responseId };
  }
  const startedAt = performance.now();
  let reading: SurveyReading;
  try {
    reading = await reader.read({ definition: input.definition, turns: input.turns, callDay: input.callDay });
  } catch (error) {
    // Only the category: a provider's error can repeat what the caller said.
    const failure = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError") ? "generation_timeout" : "generation_failed";
    logEvent("warn", "survey.fill_failed", { ...ids, error: failure });
    await recordAiGenerationEvent(dependencies.domain, { ...reader.modelId, ...call, operation: SURVEY_FILL_OPERATION, latencyMs: performance.now() - startedAt, isError: true, error: failure }).catch(() => undefined);
    throw new Error(`Reading the survey call's answers failed (${failure}).`);
  }
  await recordAiGenerationEvent(dependencies.domain, { ...reading.usage, ...call, operation: SURVEY_FILL_OPERATION }).catch(() => undefined);
  const fill = surveyFill(input.definition, { said, proposals: reading.proposals, context: { today: input.callDay } });
  if (!fill.entries.length && fill.counts.unverified > 0 && reading.proposals.some((proposal) => proposal.status === "answered")) {
    logEvent("warn", "survey.fill_failed", { ...ids, error: "nothing_verified", ...fill.counts });
    throw new Error("Reading the survey call's answers failed (nothing_verified).");
  }
  const saved = await saveCallSurveyFill(dependencies.domain, { businessId, responseId, entries: fill.entries, status: fill.status, language: reading.language });
  // How the reading went, in counts alone: never an answer or a caller's words.
  if (saved) logEvent("info", "survey.fill_completed", { ...ids, kind: "call", status: fill.status, read: true, ...fill.counts });
  return { status: saved ? "completed" : "skipped", entityId: responseId };
}

/**
 * survey.fill: settles a survey response once its conversation is over. A
 * call's answers are read from its transcript. A chat's response is closed
 * when its visitor has left, and looked at again later while they can still
 * come back. Skipped for a response that is settled already, as a job
 * delivered twice finds it, or that isn't one of the business's.
 */
export async function runSurveyFillJob(dependencies: Dependencies, job: JobEnvelope): Promise<JobResult> {
  const businessId = businessIdOrThrow(job);
  const responseId = isUuid(job.payload.responseId) ? job.payload.responseId : undefined;
  if (!responseId) return { status: "skipped" };
  const input = await loadSurveyFillInput(dependencies.domain, { businessId, responseId });
  if (!input) return { status: "skipped", entityId: responseId };
  if (input.kind === "call") return await fillCallResponse(dependencies, businessId, input);
  const settled = await settleChatSurveyResponse(dependencies.domain, { businessId, responseId });
  const closed = settled?.outcome === "settled" && settled.changed;
  if (closed) logEvent("info", "survey.fill_completed", { businessId, responseId, kind: "chat", status: settled.status });
  return { status: closed ? "completed" : "skipped", entityId: responseId };
}
