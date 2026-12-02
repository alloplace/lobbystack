import type { SurveyChat } from "@lobbystack/agent-core/surveyChat";
import { openChatSurveyResponse, startSurveyResponse, surveyDayAt } from "@lobbystack/domain";
import { surveyChatOpening, surveyChatRotation, type BusinessContextSnapshot, type InterfaceLocale } from "@lobbystack/shared";

import type { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";

/**
 * Starts the survey response of a call whose receptionist runs a survey
 * (docs/features/surveys.md). `snapshot` is the receptionist's view the call
 * was opened with, the one the voice model's instructions were built from, so
 * the response names the version the caller is asked. A call without a survey
 * starts nothing. `entryLinkId` is the QR sign that brought the caller to the
 * page they call from, when the page's chat session names one, and
 * `visitorId` the browser they call from, as that session knows it: a
 * response of someone whose earlier one still counts is a repeat of it.
 *
 * The call doesn't wait for it, and a failure is reported, not thrown: the
 * call goes on, and only its answers would go unread.
 */
export function startCallSurveyResponse(
  domain: ReturnType<typeof createWorkerDomainContext>,
  input: { businessId: string; snapshot: Pick<BusinessContextSnapshot, "survey" | "receptionist">; callId: string; channel: "voice" | "web_voice"; test?: boolean | undefined; entryLinkId?: string | undefined; visitorId?: string | undefined },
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
    ...(input.entryLinkId ? { entryLinkId: input.entryLinkId } : {}),
    ...(input.visitorId ? { visitorId: input.visitorId } : {}),
  }).catch((error: unknown) => reportServerError(error, { operation: "survey.response_start", channel: input.channel }));
}

/**
 * The survey of a website chat whose receptionist runs one, as this message
 * finds it, for the chat's agent (packages/agent-core/src/surveyChat.ts): the
 * chat's response, started with the chat, and the answers saved so far.
 * `snapshot` is the view of the receptionist that answers the chat, and
 * `locale` the widget's language, which the opening the visitor read was in.
 * `entryLinkId` is the QR sign that brought the visitor, when the chat's
 * session names one: a response that starts now names it. The day a
 * condition counts its days from is the day the response started at the
 * business, in every message of the chat, as it is when the response is
 * settled and sorted into cohorts.
 *
 * Nothing for a chat that runs no survey, and for one the receptionist or the
 * team had replied in before its receptionist was given the survey. A
 * failure is reported, not thrown: the visitor still gets an answer, as in
 * any chat.
 */
export async function openChatSurvey(
  domain: ReturnType<typeof createWorkerDomainContext>,
  input: { snapshot: Pick<BusinessContextSnapshot, "businessId" | "survey" | "receptionist" | "timezone">; conversationId: string; locale: InterfaceLocale; entryLinkId?: string | undefined },
): Promise<SurveyChat | undefined> {
  const survey = input.snapshot.survey;
  if (!survey) return undefined;
  try {
    const response = await openChatSurveyResponse(domain, {
      businessId: input.snapshot.businessId,
      conversationId: input.conversationId,
      survey: { id: survey.id, versionId: survey.versionId, definition: survey.definition },
      receptionistId: input.snapshot.receptionist?.id,
      ...(input.entryLinkId ? { entryLinkId: input.entryLinkId } : {}),
    });
    if (!response) return undefined;
    return {
      responseId: response.responseId,
      definition: response.definition,
      status: response.status,
      answers: response.answers,
      opening: surveyChatOpening(response.definition, input.locale),
      rotation: surveyChatRotation(response.responseId),
      today: surveyDayAt(response.startedAt, input.snapshot.timezone),
    };
  } catch (error) {
    void reportServerError(error, { operation: "survey.chat_open", conversationId: input.conversationId });
    return undefined;
  }
}
