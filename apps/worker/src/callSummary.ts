import { hasSummarizableTranscript, type CallSummarizer } from "@lobbystack/agent-core";
import { infoPackagesEnabled } from "@lobbystack/shared";
import { loadCallSummaryInput, recordAiGenerationEvent, recordInfoPackageRequests, recordUnansweredQuestion, type DomainContext, type GeneratedCallSummary, type InfoPackageCallRequest, type UnansweredQuestionChannel } from "@lobbystack/domain";
import { logEvent } from "@lobbystack/telemetry/node";

// A call's summary (docs/features/calls.md), written by the text model while
// the conversation.finalizeSession job finalizes the call: its one line, the
// caller's name, the questions the receptionist couldn't answer, and the info
// packages the caller asked for and didn't get
// (docs/features/info-packages.md#requests-that-werent-sent).

type Dependencies = { domain: DomainContext; callSummarizer?: CallSummarizer | undefined };

type CallUnansweredQuestions = { channel: UnansweredQuestionChannel; conversationId: string; questions: string[] };
type CallPackageRequests = { callerName: string | null; requests: InfoPackageCallRequest[] };

export type CallSummaryFindings = { generated: GeneratedCallSummary; unanswered?: CallUnansweredQuestions; packages?: CallPackageRequests };

/**
 * Ask the text model for a one-line summary, the caller's name, the questions
 * the receptionist couldn't answer and the packages it didn't send, before the
 * call is finalized. Any failure returns undefined and finalization falls back
 * to the transcript heuristic, so a model outage never blocks the call log.
 */
export async function generateCallSummary(dependencies: Dependencies, input: { businessId: string; callId: string }): Promise<CallSummaryFindings | undefined> {
  if (!dependencies.callSummarizer) return undefined;
  const summaryInput = await loadCallSummaryInput(dependencies.domain, input);
  if (!summaryInput || !hasSummarizableTranscript(summaryInput.transcript)) return undefined;
  // The packages go to the model only while PACKAGES_ENABLED is on, as the receptionist only offers them then.
  const packages = infoPackagesEnabled() ? summaryInput.packages : [];
  const startedAt = performance.now();
  try {
    const result = await dependencies.callSummarizer.summarize({
      transcript: summaryInput.transcript,
      locale: summaryInput.locale,
      disposition: summaryInput.disposition,
      ...(packages.length ? { packages: packages.map((entry) => entry.name) } : {}),
    });
    await recordAiGenerationEvent(dependencies.domain, {
      ...result.usage,
      businessId: input.businessId,
      operation: "call.summary",
      callId: input.callId,
      conversationId: summaryInput.conversationId,
    }).catch(() => undefined);
    const requests = result.packageRequests.flatMap((request): InfoPackageCallRequest[] => {
      const found = packages.find((entry) => entry.name === request.package);
      return found ? [{ packageId: found.id, email: request.email }] : [];
    });
    return {
      generated: {
        ...(summaryInput.needsSummary ? { summary: result.summary } : {}),
        ...(summaryInput.needsCallerName ? { callerName: result.callerName } : {}),
      },
      ...(summaryInput.needsUnansweredQuestions && result.unansweredQuestions.length
        ? { unanswered: { channel: summaryInput.channel, conversationId: summaryInput.conversationId, questions: result.unansweredQuestions } }
        : {}),
      ...(requests.length ? { packages: { callerName: result.callerName, requests } } : {}),
    };
  } catch (error) {
    // Only a stable category is recorded: provider errors can echo transcript text.
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    const category = timedOut ? "generation_timeout" : "generation_failed";
    // The log says why a call has no summary and saved no unanswered questions.
    logEvent("warn", "call.summary_failed", { businessId: input.businessId, callId: input.callId, error: category });
    await recordAiGenerationEvent(dependencies.domain, {
      ...dependencies.callSummarizer.modelId,
      businessId: input.businessId,
      operation: "call.summary",
      callId: input.callId,
      conversationId: summaryInput.conversationId,
      latencyMs: performance.now() - startedAt,
      isError: true,
      error: category,
    }).catch(() => undefined);
    return undefined;
  }
}

/**
 * Puts what the receptionist couldn't answer on the business's unanswered
 * questions, for the team to answer on the Knowledge page, and the packages
 * it didn't send on the Sent tab, for the team to send. A failed save only
 * logs: the call is already finalized. Only the run that finalizes the call
 * calls this, so a retried job doesn't save them twice.
 */
export async function saveCallSummaryFindings(dependencies: Dependencies, input: { businessId: string; callId: string; findings: CallSummaryFindings }): Promise<void> {
  const { businessId, callId } = input;
  const unanswered = input.findings.unanswered;
  for (const question of unanswered?.questions ?? []) {
    await recordUnansweredQuestion(dependencies.domain, { businessId, question, channel: unanswered!.channel, callId, conversationId: unanswered!.conversationId })
      .catch((error: unknown) => logEvent("warn", "knowledge.unanswered_question_failed", { businessId, callId, error }));
  }
  const packages = input.findings.packages;
  if (packages) {
    await recordInfoPackageRequests(dependencies.domain, { businessId, callId, callerName: packages.callerName, requests: packages.requests })
      .catch((error: unknown) => logEvent("warn", "info_package.request_failed", { businessId, callId, error }));
  }
}
