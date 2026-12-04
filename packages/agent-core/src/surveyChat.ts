import { finishChatSurveyResponse, saveChatSurveyAnswers, type ChatSurveyAnswer, type DomainContext } from "@lobbystack/domain";
import { surveyChatFinishResult, surveyChatNote, surveyChatSaveResult, surveyChatUnavailable, type SurveyAnswerMap, type SurveyChatStatus, type SurveyDefinition } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";
import { tool, type ToolSet } from "ai";
import { z } from "zod";

// A website chat that runs its receptionist's survey (docs/features/surveys.md).
// The chat's agent is built afresh for every message, so it is given the
// survey as that message finds it: a note in its instructions with the
// answers saved so far and the next question, and two tools. saveSurveyAnswers
// saves what the visitor answered and returns the question after it, or the
// closing; finishSurvey ends a survey the visitor doesn't want to go on with.
//
// The words are the shared package's (surveys/chat.ts) and the saving is the
// domain's (surveys/surveyAnswers.ts), which checks every value against its
// question and works out which question comes next. Nothing here decides
// either: a model that proposes a wrong value or key is told so.

/** A website chat's survey as one message finds it: what the chat's route read before it built the agent. */
export type SurveyChat = {
  /** The chat's response, which its answers are saved to. */
  responseId: string;
  /** The questions of the version the chat started with. */
  definition: SurveyDefinition;
  status: SurveyChatStatus;
  /** The answers saved so far. */
  answers: SurveyAnswerMap;
  /** What the chat showed before the visitor's first message: the survey's opening and the question whether to start. */
  opening: string;
  /** Turns the order of choices with no natural order: the same number for the whole chat. */
  rotation: number;
  /** The day at the business, as YYYY-MM-DD, for a question asked only within a number of days. */
  today: string;
};

/** What the chat's agent is told about its survey, after everything else in its instructions. */
export function surveyChatInstructions(displayName: string, chat: SurveyChat): string {
  return surveyChatNote(chat.definition, { status: chat.status, answers: chat.answers }, { displayName, rotation: chat.rotation, today: chat.today, opening: chat.opening });
}

const answerInput = z.object({
  key: z.string().describe("The question's key, as given under \"Next question\", in the last result of this tool, or under \"Answers so far\"."),
  status: z.enum(["answered", "declined", "unclear"]).describe("answered: the visitor gave an answer the question takes. declined: they skipped the question or didn't want to answer it. unclear: what they wrote isn't an answer the question takes."),
  value: z.string().optional().describe("The answer when the status is answered, written the way the question says to save it."),
  values: z.array(z.string()).optional().describe("The choices picked, for a question that takes several."),
  words: z.string().optional().describe("The visitor's own words for this answer, when they wrote more than the value says or when the status is unclear."),
});

/**
 * The two tools of a website chat that runs a survey. Each call is logged
 * with how it went and never with an answer.
 */
export function createSurveyChatTools(input: { domain: DomainContext; businessId: string; conversationId?: string | undefined; chat: SurveyChat }): ToolSet {
  const { domain, businessId, chat } = input;
  const change = { businessId, responseId: chat.responseId, definition: chat.definition, context: { today: chat.today } };
  const log = { businessId, conversationId: input.conversationId, responseId: chat.responseId };
  // The status as the last call left it: a reply can call a tool more than once, and a closing is given only once.
  let status = chat.status;
  return {
    saveSurveyAnswers: tool({
      description: "Save what the visitor answered to the survey's questions. Call it before you reply to an answer. It returns the question to ask next, or the survey's closing once every question has come up. An answer that isn't one its question takes isn't saved, and the result says why.",
      inputSchema: z.object({ answers: z.array(answerInput).describe("One entry for each question the visitor's message answers, usually one.") }),
      execute: async ({ answers }) => {
        const proposed = answers.map((answer): ChatSurveyAnswer => ({
          key: answer.key,
          status: answer.status,
          ...(answer.status === "answered" ? { value: answer.values?.length ? answer.values : answer.value } : {}),
          ...(answer.words?.trim() ? { quote: answer.words } : {}),
        }));
        const saved = await saveChatSurveyAnswers(domain, { ...change, answers: proposed });
        if (!saved) {
          logEvent("warn", "survey.chat_saved", { ...log, outcome: "response_gone" });
          return surveyChatUnavailable;
        }
        const result = surveyChatSaveResult(chat.definition, saved, { rotation: chat.rotation, today: chat.today, before: status });
        status = saved.status;
        logEvent("info", "survey.chat_saved", { ...log, outcome: saved.status, saved: saved.saved.length, refused: saved.refused.length, ...(saved.refused.length ? { reasons: [...new Set(saved.refused.map((refusal) => refusal.reason))].join(",") } : {}) });
        return result;
      },
    }),
    finishSurvey: tool({
      description: "End the survey because the visitor doesn't want to take part or wants to stop. The answers they gave stay saved. Don't call it once the survey is complete.",
      inputSchema: z.object({}),
      execute: async () => {
        const finished = await finishChatSurveyResponse(domain, change);
        if (!finished) {
          logEvent("warn", "survey.chat_finished", { ...log, outcome: "response_gone" });
          return surveyChatUnavailable;
        }
        const result = surveyChatFinishResult(chat.definition, finished, { today: chat.today, before: status });
        status = finished.status;
        logEvent("info", "survey.chat_finished", { ...log, outcome: finished.status });
        return result;
      },
    }),
  };
}
