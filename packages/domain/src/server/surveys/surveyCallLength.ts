import { surveyLiveScript, type SurveyDefinition } from "@lobbystack/shared";

import { countKnowledgeTokens } from "../../knowledgeRanking";

// How much of a call's instructions a survey may take.
//
// A call that runs a survey gives the voice model the survey's script whole
// (packages/shared/src/surveys/script.ts), and GPT-Live's instructions hold
// 16,384 tokens. Beside the script go the business's own instructions and
// facts: about 7,300 estimated tokens for the heaviest business, once the
// answers to common questions have given the script their room
// (packages/agent-core/src/instructions.ts). A script may take 7,500, which
// leaves about a tenth of the limit to spare, and the estimate never runs
// under the real count (knowledgeRanking.ts).
//
// The longest survey the field limits allow in English takes about 6,900, so
// only a very long survey in a script that costs more tokens a letter, such as
// Japanese or Russian, is ever too long.

/** The most a survey's script may take of a call's instructions, in estimated tokens. */
export const SURVEY_SCRIPT_MAX_TOKENS = 7_500;

/**
 * What a survey's script takes of a call's instructions, in estimated tokens,
 * at its longest: on a phone call that takes keypad answers. The order
 * choices are read in changes from call to call and the size doesn't.
 */
export function surveyScriptTokens(definition: SurveyDefinition): number {
  return countKnowledgeTokens(surveyLiveScript(definition, { displayName: "", keypad: true, rotation: 0 }).script);
}

/** Whether a call's instructions have room for this survey's script. */
export function surveyFitsCalls(definition: SurveyDefinition): boolean {
  return surveyScriptTokens(definition) <= SURVEY_SCRIPT_MAX_TOKENS;
}
