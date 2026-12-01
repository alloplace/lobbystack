import { startSurveyResponse } from "@lobbystack/domain";
import type { BusinessContextSnapshot } from "@lobbystack/shared";

import type { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";

/**
 * Starts the survey response of a call whose receptionist runs a survey
 * (docs/features/surveys.md). `snapshot` is the receptionist's view the call
 * was opened with, the one the voice model's instructions were built from, so
 * the response names the version the caller is asked. A call without a survey
 * starts nothing.
 *
 * The call doesn't wait for it, and a failure is reported, not thrown: the
 * call goes on, and only its answers would go unread.
 */
export function startCallSurveyResponse(
  domain: ReturnType<typeof createWorkerDomainContext>,
  input: { businessId: string; snapshot: Pick<BusinessContextSnapshot, "survey" | "receptionist">; callId: string; channel: "voice" | "web_voice"; test?: boolean | undefined },
): void {
  const survey = input.snapshot.survey;
  if (!survey) return;
  void startSurveyResponse(domain, {
    businessId: input.businessId,
    surveyId: survey.id,
    surveyVersionId: survey.versionId,
    receptionistId: input.snapshot.receptionist?.id,
    channel: input.channel,
    callId: input.callId,
    test: input.test === true,
  }).catch((error: unknown) => reportServerError(error, { operation: "survey.response_start", channel: input.channel }));
}
