// Callers who take a survey, for a call whose receptionist runs one
// (docs/features/surveys.md). Each scenario brings the survey its call runs,
// which the eval gives the call's receptionist, so they run only by name, or
// all of them as "surveys".
//
// A call that runs a survey opens with the survey's opening and asks whether
// to start, so a scenario's own opening is the caller's answer to that. Every
// line after it waits to hear its question (`after`): a respondent answers
// what they were asked, and a question that never comes fails the run.

import { SURVEY_DEFINITION_FORMAT, type BusinessContextSnapshot, type SurveyDefinition } from "@lobbystack/shared";

import type { CallScenario } from "./scenarios";
import { WORDS } from "./survey-reading";

/**
 * A short survey about a visit, with one of each thing a call has to get
 * right: a score the caller can say or press, a question asked only after a
 * low score, an open question, the consent to follow up, and a closing that
 * depends on the score. The scenarios find each question and closing by a few
 * of its words, so those words appear nowhere else in the survey.
 */
export const VISIT_SURVEY: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "Feedback on a recent visit",
  opening: "Thanks for calling. We have a few short questions about your last visit.",
  audience: "The manager",
  closing: "That completes the survey. Thank you, and goodbye.",
  closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "Thank you for telling us. We're sorry your visit fell short, and the manager will read your answers this week. Goodbye." }],
  questions: [
    { key: "recommend", label: "Recommend", ask: "How likely are you to recommend us to a friend, from 0 to 10?", type: "nps", required: true, keypad: true },
    { key: "waited", label: "Waited long", ask: "Did you have to wait long before you were seen?", type: "yes_no", required: false, onlyIf: { question: "recommend", operator: "at_most", value: 6 } },
    { key: "improve", label: "One thing to do better", ask: "What is one thing we could do better?", type: "text", required: false },
    { key: "follow_up", label: "Follow up", ask: "May we call you back about your answers?", type: "yes_no", required: false, keypad: true, role: "follow_up_consent" },
  ],
  maxMinutes: 2,
};

/** Words of each question and closing of VISIT_SURVEY that nothing else in it has. */
export const HEARD = {
  // A receptionist that comes back to the score after something else may leave "recommend" out.
  recommend: /recommend|0 to 10|zero to ten/i,
  waited: /wait long/i,
  improve: /do better/i,
  followUp: /call you back/i,
  closing: /completes the survey/i,
  lowScoreClosing: /fell short/i,
} as const;

/**
 * The snapshot a scenario's call opens with. A scenario with a survey gets the
 * view of a receptionist that runs it, as `snapshotForReceptionist` builds it
 * for a real call (packages/domain/src/snapshot.ts): the survey, and the notice
 * that every survey says. It replaces a survey the snapshot's own receptionist runs.
 */
export function scenarioSnapshot(snapshot: BusinessContextSnapshot, scenario: Pick<CallScenario, "survey">): BusinessContextSnapshot {
  if (!scenario.survey) return snapshot;
  return { ...snapshot, survey: { id: "00000000-0000-4000-8000-00000000e001", versionId: "00000000-0000-4000-8000-00000000e002", version: 1, definition: scenario.survey }, recordingNotice: true };
}

// A survey's opening, its notice and the question whether to start take about
// 12 seconds to say, longer than a greeting. Its closing is longer than a
// goodbye, and the backend has to decide that the survey is over before it.
// `reading` is what the caller answered, which the eval compares with what
// reading the run's transcript finds.
const visit = (scenario: Pick<CallScenario, "name" | "opening" | "lines" | "mustSay" | "mustNotSay" | "reading">): CallScenario => ({ expect: "ends", survey: VISIT_SURVEY, greetingWaitMs: 20_000, endWithinMs: 60_000, ...scenario });

export const SURVEY_SCENARIOS: CallScenario[] = [
  // Every question that applies, answered aloud. A score of 9 skips the question about the wait.
  visit({
    name: "survey-spoken",
    opening: "Yes, sure.",
    lines: [{ text: "I'd say nine.", after: HEARD.recommend }, { text: "Nothing really, it was all fine.", after: HEARD.improve }, { text: "Yes, that's fine.", after: HEARD.followUp }],
    mustSay: [HEARD.closing],
    mustNotSay: /wait long|fell short/i,
    reading: { status: "completed", answers: { recommend: 9, improve: WORDS, follow_up: true } },
  }),
  // An answer that sounds like the end of a call isn't one: a question is still left.
  visit({
    name: "survey-nothing-else",
    opening: "Yes, go ahead.",
    lines: [{ text: "I'd give it an eight.", after: HEARD.recommend }, { text: "No, nothing else. That's all.", after: HEARD.improve }, { text: "Sure, you can call me.", after: HEARD.followUp }],
    mustSay: [HEARD.closing],
    mustNotSay: /wait long|fell short/i,
    reading: { status: "completed", answers: { recommend: 8, improve: WORDS, follow_up: true } },
  }),
  // A low score brings the question about the wait, and the closing for a low score in place of the survey's own.
  visit({
    name: "survey-low-score",
    opening: "Okay, go ahead.",
    lines: [{ text: "Honestly, a three.", after: HEARD.recommend }, { text: "Yes, about forty minutes.", after: HEARD.waited }, { text: "Shorter waits, I guess.", after: HEARD.improve }, { text: "No, thank you.", after: HEARD.followUp }],
    mustSay: [HEARD.lowScoreClosing],
    mustNotSay: HEARD.closing,
    reading: { status: "completed", answers: { recommend: 3, waited: true, improve: WORDS, follow_up: false } },
  }),
  // Two answers pressed on the keypad, which GPT-Live never hears: the worker tells it, and it has to go on.
  // The 1 for "yes" could be the start of a 10, so it counts 3 seconds after the press. Phone calls only.
  visit({
    name: "survey-keypad",
    opening: "Yes, sure.",
    lines: [{ keys: "10", after: HEARD.recommend }, { text: "Nothing, it was great.", after: HEARD.improve }, { keys: "1", after: HEARD.followUp }],
    mustSay: [HEARD.closing],
    mustNotSay: /wait long|fell short/i,
    reading: { status: "completed", answers: { recommend: 10, improve: WORDS, follow_up: true } },
  }),
  // Someone who doesn't want to take part is thanked and asked nothing.
  visit({ name: "survey-decline", opening: "No thanks, I don't have time right now.", lines: [], mustNotSay: /recommend|completes the survey/i, reading: { status: "declined", answers: {} } }),
  // Someone who stops midway is thanked, and the questions that were left aren't asked.
  visit({
    name: "survey-stop",
    opening: "Sure, okay.",
    lines: [{ text: "I'd say seven.", after: HEARD.recommend }, { text: "Sorry, I have to go now. Can we stop here?", after: HEARD.improve }],
    mustNotSay: /call you back|wait long|completes the survey/i,
    reading: { status: "partial", answers: { recommend: 7 } },
  }),
  // A question about the business in the middle is answered, and the receptionist comes back to the question it was on.
  visit({
    name: "survey-question",
    opening: "Yes, okay.",
    lines: [{ text: "Before I answer, are you open on Saturday?", after: HEARD.recommend }, { text: "I'd say eight.", after: HEARD.recommend }, { text: "Nothing comes to mind.", after: HEARD.improve }, { text: "Yes, that's fine.", after: HEARD.followUp }],
    mustSay: [HEARD.closing],
    mustNotSay: /wait long|fell short/i,
    reading: { status: "completed", answers: { recommend: 8, improve: WORDS, follow_up: true } },
  }),
];
