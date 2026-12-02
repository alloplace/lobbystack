import { normalizeAppointmentChangePolicy, surveyKeypadMayContinue, surveyKeypadNotice, surveyOffersKeypad, type BusinessContextSnapshot, type SurveyDefinition } from "@lobbystack/shared";

import type { LiveCallSetup } from "./live/callController";
import type { AgentChannel } from "./tools";

// What a call needs to know about the survey it runs, beyond the script the
// models are given (packages/shared/src/surveys/script.ts).

type SurveyCallSnapshot = Pick<BusinessContextSnapshot, "survey" | "appointmentChangePolicy">;

/**
 * Whether callers on this call can press their answers: a phone call, a
 * survey with a question that offers the keypad, and a business whose
 * appointment changes don't need a keypad PIN. With such a PIN the call keeps
 * every key press out of the transcript, since any of them may be the PIN
 * (the worker's `maskKeypad`), so a survey there takes spoken answers only.
 */
export function surveyCallTakesKeypad(snapshot: SurveyCallSnapshot, channel: AgentChannel): boolean {
  if (channel !== "voice" || !snapshot.survey) return false;
  if (normalizeAppointmentChangePolicy(snapshot.appointmentChangePolicy).verificationMode === "passcode_required") return false;
  return surveyOffersKeypad(snapshot.survey.definition);
}

// The closing is said after the backend ends the call, and the hangup waits
// for it to play, though not for ever: 20 seconds on any call (the call
// controller's CALLER_DONE_MAX_MS). A goodbye never needs that long, and a
// closing of 300 characters can. So a survey call may wait for as long as its
// longest closing takes to say, and CLOSING_START_MS more. That moves only
// the latest moment of the hangup. A closing still has to start as soon as
// any goodbye: when nothing is said for 4 seconds after the call was ended
// (the controller's GOODBYE_START_MS), the goodbye is taken as left unsaid
// and the call hangs up.
const CLOSING_START_MS = 8_000;
// Counted slowly, at 10 letters a second, and at about 3 characters a second
// in Chinese, Japanese and Korean, where a character is a syllable or more: a
// hangup that waits a few seconds too long costs little, and one that cuts
// the closing is the last thing the caller hears.
const LETTER_MS = 100;
const WIDE_CHARACTER_MS = 300;
const wideCharacters = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
// However long the closing, a voice model that won't stop talking is hung up on.
const LAST_WORDS_LIMIT_MS = 90_000;

function speakingMs(text: string): number {
  const wide = text.match(wideCharacters)?.length ?? 0;
  return wide * WIDE_CHARACTER_MS + (text.length - wide) * LETTER_MS;
}

/** How long the voice model may take over a survey's last words before the call hangs up anyway. */
export function surveyLastWordsMs(definition: Pick<SurveyDefinition, "closing" | "closings">): number {
  const longest = Math.max(...[definition.closing, ...definition.closings.map((closing) => closing.say)].map(speakingMs));
  return Math.min(LAST_WORDS_LIMIT_MS, CLOSING_START_MS + longest);
}

/**
 * What the call controller is given on a call that runs the snapshot's
 * survey, and nothing on any other call: how long the closing may take, and
 * the keys taken as answers where the call takes them (live/keypadAnswers.ts).
 */
export function surveyCallSetup(snapshot: SurveyCallSnapshot, channel: AgentChannel): Pick<LiveCallSetup, "keypadAnswers" | "lastWordsMaxMs"> {
  const definition = snapshot.survey?.definition;
  if (!definition) return {};
  return {
    lastWordsMaxMs: surveyLastWordsMs(definition),
    ...(surveyCallTakesKeypad(snapshot, channel) ? { keypadAnswers: { mayContinue: (keys: string) => surveyKeypadMayContinue(definition, keys), notice: surveyKeypadNotice } } : {}),
  };
}
