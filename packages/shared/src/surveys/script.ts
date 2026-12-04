import {
  surveyQuestionOffersKeypad,
  SURVEY_NPS_MAX,
  SURVEY_NPS_MIN,
  SURVEY_RATING_MAX,
  SURVEY_RATING_MIN,
  type SurveyCondition,
  type SurveyDefinition,
  type SurveyQuestion,
} from "./definition";

// What a call that runs a survey tells its two models (docs/features/surveys.md).
// The agent core puts these texts into the models' instructions
// (packages/agent-core/src/instructions.ts), and publishing measures the
// script, so a survey too long for a call's instructions is never published.
//
// The voice model runs the survey from a script in its instructions: the
// questions in order, what each takes, and the closing. It isn't fed one
// question at a time, because GPT-Live leaves a command appended in the
// middle of a call unspoken about half the time (agent core, live/greeting.ts),
// and a question that never arrives is a silent call. Typed answers are read
// from the transcript once the call is over, so nothing here records an answer.
//
// The call ends the way every call does: the voice model hands it to the
// backend agent, which hangs up, and the voice model says its last words when
// it hears the call is ending. Allowed to say goodbye first, GPT-Live handed
// the call over in only 7 of 12 test runs, and in 24 of 24 when the goodbye
// came after the result (agent core, instructions.ts), so the closing waits
// for the backend's result too.
//
// Everything here is plain text made from the survey's definition, so the
// same definition always gives the same script, apart from the order choices
// are read in, which `rotation` turns.

/** How a script is written for one call. */
export type SurveyScriptOptions = {
  /** The business, as the caller knows it. */
  displayName: string;
  /** Whether callers can press answers on a phone keypad on this call. */
  keypad: boolean;
  /** Turns the order in which rotated choices are read: any whole number, different from one call to the next. */
  rotation: number;
};

/** A survey call's parts of the voice model's instructions; the agent core's instructions.ts puts each in its place. */
export type SurveyLiveScript = {
  /** In place of the line that says what the receptionist's job is. */
  job: string;
  /** How to turn down an off-topic request, for the topic rule. */
  decline: string;
  /** When the call goes to the backend to be ended, in place of an ordinary call's line about a caller who is done. */
  delegateWhen: string;
  /** In place of the line on what to say when the backend ends the call. */
  ending: string;
  /** The survey itself: what it is for, how to run it, the questions and the closing. */
  script: string;
};

// An owner's text on one line, whatever white space it was typed with.
const flat = (text: string) => text.trim().replace(/\s+/g, " ");
const quoted = (text: string) => `"${flat(text)}"`;

/**
 * A condition in words, naming its question by its number in the survey. A
 * comparison holds only for a question that was answered, as in
 * surveyConditionHolds, which the words say where they could be read otherwise.
 */
function conditionInWords(condition: SurveyCondition, definition: SurveyDefinition): string {
  const index = definition.questions.findIndex((question) => question.key === condition.question);
  const question = definition.questions[index];
  const answer = `the answer to question ${index + 1}`;
  const value = condition.value;
  const choice = typeof value === "string" ? quoted(question?.choices?.find((entry) => entry.key === value)?.label ?? value) : String(value);
  const shown = typeof value === "boolean" ? (value ? "yes" : "no") : question?.choices ? choice : String(value);
  const dated = question?.type === "date";
  switch (condition.operator) {
    case "equals": return `${answer} was ${shown}`;
    case "not_equals": return `question ${index + 1} was answered, and the answer was not ${shown}`;
    case "at_least": return `${answer} was ${shown} or ${dated ? "later" : "higher"}`;
    case "at_most": return `${answer} was ${shown} or ${dated ? "earlier" : "lower"}`;
    case "includes": return `${answer} included ${choice}`;
    case "excludes": return `question ${index + 1} was answered, and the answer didn't include ${choice}`;
    case "within_days": return `${answer} was a date from the day of the call to ${shown} ${value === 1 ? "day" : "days"} after it`;
    case "answered": return `question ${index + 1} was answered`;
    case "not_answered": return `question ${index + 1} wasn't answered`;
  }
}

/** The choices in the order to read them: as written, or turned by the call's rotation for choices with no natural order. */
function readingOrder(question: SurveyQuestion, position: number, rotation: number): Array<{ label: string; key: number }> {
  const choices = (question.choices ?? []).map((choice, index) => ({ label: choice.label, key: index + 1 }));
  if (!question.rotateChoices || choices.length < 2) return choices;
  // Each question turns by its own amount, so two rotated questions don't always start on the same place.
  const start = Math.abs(Math.trunc(rotation) + position * 7) % choices.length;
  return [...choices.slice(start), ...choices.slice(0, start)];
}

function scaleEnds(question: SurveyQuestion, low: number, high: number): string {
  const ends = [question.lowLabel ? `${low} means ${quoted(question.lowLabel)}` : "", question.highLabel ? `${high} means ${quoted(question.highLabel)}` : ""].filter(Boolean);
  return ends.length ? ` ${ends.join(" and ")}: say so when you ask.` : "";
}

/** Where a survey runs: a call, whose questions are said aloud, or a website chat, whose questions are written. */
export type SurveyMedium = "call" | "chat";

/**
 * What a question takes as its answer, in words for the model that asks it,
 * and how the keypad gives it when the call has one. A chat's respondent is
 * "the visitor", reads the choices instead of hearing them, and has no keypad.
 */
export function surveyQuestionTakes(question: SurveyQuestion, position: number, options: Pick<SurveyScriptOptions, "keypad" | "rotation">, medium: SurveyMedium = "call"): string {
  const chat = medium === "chat";
  const who = chat ? "visitor" : "caller";
  const keypad = !chat && options.keypad && surveyQuestionOffersKeypad(question);
  const press = keypad ? " The caller may also press it on the keypad." : "";
  switch (question.type) {
    case "text":
      return chat ? "Takes the visitor's own words, as they wrote them. Don't ask them to explain or add more." : "Takes the caller's own words. Let them finish, and don't ask them to explain or add more.";
    case "number": {
      const range = question.min !== undefined && question.max !== undefined ? ` from ${question.min} to ${question.max}`
        : question.min !== undefined ? ` of ${question.min} or more`
          : question.max !== undefined ? ` of ${question.max} or less` : "";
      return `Takes a number${range}.${keypad ? " The caller may also type it on the keypad, then press the pound key." : ""}`;
    }
    case "yes_no":
      return `Takes a yes or a no.${keypad ? " The caller may also press 1 for yes or 2 for no." : ""}`;
    case "single_choice":
    case "multiple_choice": {
      const order = readingOrder(question, position, options.rotation);
      // A choice keeps the key of its place in the survey, whatever order it is read in, so a key means the same choice on every call.
      if (keypad) return `Takes one of these choices, which the caller may say or press. Read them out in this order, each with its key: ${order.map((choice) => `${choice.key} for ${quoted(choice.label)}`).join(", ")}.`;
      const several = question.type === "multiple_choice";
      return `Takes ${several ? "one or more" : "one"} of these choices${several ? `, and the ${who} may pick several` : ""}. ${chat ? "List them" : "Read them out"} in this order: ${order.map((choice) => quoted(choice.label)).join(", ")}.`;
    }
    case "rating":
      return `Takes a whole number from ${SURVEY_RATING_MIN} to ${SURVEY_RATING_MAX}.${scaleEnds(question, SURVEY_RATING_MIN, SURVEY_RATING_MAX)}${press}`;
    case "nps":
      return `Takes a whole number from ${SURVEY_NPS_MIN} to ${SURVEY_NPS_MAX}.${scaleEnds(question, SURVEY_NPS_MIN, SURVEY_NPS_MAX)}${press}`;
    case "date":
      return `Takes a date. Work out a day such as "next Friday" from ${chat ? "today's date" : "when the call started"}.`;
  }
}

function questionLines(definition: SurveyDefinition, options: SurveyScriptOptions): string[] {
  return definition.questions.map((question, index) => [
    `${index + 1}. ${question.onlyIf ? `Only if ${conditionInWords(question.onlyIf, definition)}. ` : ""}Ask: ${quoted(question.ask)}`,
    `   ${[surveyQuestionTakes(question, index, options), question.required ? "Required." : "", question.sensitive ? "Never repeat the answer back." : ""].filter(Boolean).join(" ")}`,
  ].join("\n"));
}

function closingLines(definition: SurveyDefinition): string {
  if (!definition.closings.length) return `Closing, to say once a backend result says the call is ending: ${quoted(definition.closing)}`;
  return [
    "Closing, to say once a backend result says the call is ending. Say the first one that fits:",
    ...definition.closings.map((closing) => `- If ${conditionInWords(closing.when, definition)}: ${quoted(closing.say)}`),
    `- Otherwise: ${quoted(definition.closing)}`,
  ].join("\n");
}

const minutes = (count: number) => `about ${count} ${count === 1 ? "minute" : "minutes"}`;

/** The voice model's instructions for a call that runs this survey. */
export function surveyLiveScript(definition: SurveyDefinition, options: SurveyScriptOptions): SurveyLiveScript {
  const count = definition.questions.length;
  const about = [
    flat(definition.purpose) ? `- What it is for: ${flat(definition.purpose)}` : "",
    flat(definition.audience) ? `- Who reads the answers: ${flat(definition.audience)}` : "",
    `- How long it takes: ${minutes(definition.maxMinutes)}, for ${count} ${count === 1 ? "question" : "questions"} at most`,
  ].filter(Boolean);
  const rules = [
    "- The call's opening ends by asking whether to start. If the caller says no or doesn't want to take part, ask nothing: hand the call to the backend, which ends it.",
    `- When they agree, tell them in one sentence ${flat(definition.audience) ? "who reads their answers and " : ""}about how long it takes, then ask question 1. If they ask about the survey first, answer from the lines above.`,
    "- Ask one question at a time, in the order below, then wait for the answer. Never put two questions in one turn.",
    "- Ask each question in its own words. On a call in another language, translate them faithfully. Don't reword a question, add examples or suggest an answer.",
    "- After an answer, acknowledge it in a few neutral words and ask the next question. Don't comment on an answer, agree or disagree with it, or defend the business.",
    "- Ask a question marked \"Only if\" only when its condition holds for the answers given so far. Otherwise skip it without mentioning it.",
    "- When an answer doesn't fit what a question marked \"Required\" takes, say what kind of answer it takes and ask it once more. After that second try, or for any other question, take what the caller said and go on.",
    "- The caller may skip any question: say that's fine and go on. They may stop at any time: hand the call to the backend then.",
    "- In reply to a question, \"no\", \"nothing else\" or \"that's all\" is the answer to that question, not a goodbye: go on with the next question.",
    "- Repeat a number or a date back in a word or two so the caller can correct it, unless the question says never to repeat the answer.",
    "- Change an earlier answer only when the caller asks to.",
    options.keypad ? "- Where a question says the caller may press the answer, say so as you ask it. You don't hear key presses: you're told what the caller pressed, which answers the question you just asked." : "",
    `- Keep it moving, so the survey fits in ${minutes(definition.maxMinutes)}.`,
    "- When the survey is over, hand the call to the backend without saying the closing or a goodbye first: you say the closing once its result arrives.",
    "- If a backend result says the survey isn't over, don't mention it: ask the next question.",
  ].filter(Boolean);
  return {
    job: `This call is a survey for ${options.displayName}, not a call for help. Your job is to run the survey under "Survey" below: ask its questions one at a time, in order, and listen to the answers. When the caller asks something about the business, answer briefly as on any call, then return to the question you were on. Don't offer bookings or other help unless the caller asks.`,
    decline: `Decline it yourself without delegating: say briefly that you can only help with questions about ${options.displayName}, then go on with the survey.`,
    delegateWhen: "- The survey is over, because every question that applies has been answered or skipped, or because the caller doesn't want to take part, wants to stop or says goodbye, so the backend can end the call.",
    ending: "When a backend result says the call is ending, say the survey's closing from \"Survey\" below once, then stop talking. If the caller didn't take part or stopped before the end, say a short thank-you and goodbye instead. If you already said the closing, don't say it again. Don't say that you're ending the call. If the caller speaks again before the call ends, reply as usual. If they ask for more, help them, and when they're done, delegate again.",
    script: [
      `Survey:\n${about.join("\n")}`,
      `How to run the survey:\n${rules.join("\n")}`,
      `Questions:\n${questionLines(definition, options).join("\n")}`,
      closingLines(definition),
    ].join("\n\n"),
  };
}

/**
 * What the voice model is told when the caller pressed `keys` on a call that
 * takes keypad answers. It never hears a key press, and the call can't tell
 * which question the press answers, so the voice model, which knows what it
 * just asked, is given the keys as pressed. A press outside a question, as
 * during the opening, gets a word and the survey goes on.
 *
 * `again` is the same press told once more, because the voice model stayed
 * silent after the first notice. It may be about to speak all the same, so
 * the words say that this is no new press: taken for one, it would answer
 * the next question too.
 */
export function surveyKeypadNotice(keys: string, again = false): string {
  if (again) return `The caller is still waiting: they pressed ${keys} on the keypad a moment ago, and it isn't a new press. If you haven't responded to it yet, treat it as their answer to the survey question you asked and go on in the language of the conversation. If you have, don't respond to it again.`;
  return `The caller pressed ${keys} on the keypad. If you just asked a survey question, that is their answer to it: treat it as if they had said it, and go on in the language of the conversation. If you didn't, tell them briefly that you weren't expecting a key press, and go on.`;
}

/**
 * What the backend agent is told on a call that runs this survey. It asks no
 * question and records no answer: it answers what the voice model hands it,
 * and it is the one that can hang up, so it has to know when the survey is
 * over. A hand-over in the middle, as after "nothing else" to an open
 * question, must not end the call, so it gets the questions to tell by, and
 * its rule for this call narrows the one every call has for a caller who is done.
 */
export function surveyBackendNote(definition: SurveyDefinition, options: { endsCalls: boolean; keypad: boolean }): string {
  const questions = definition.questions.map((question, index) => `${index + 1}. ${question.onlyIf ? `Only if ${conditionInWords(question.onlyIf, definition)}: ` : ""}${quoted(question.ask)}`);
  return [
    "This call is a survey. The voice model asks the caller the survey's questions, listed below, one at a time and in order. You don't ask them, and you don't record the answers: they are read from the call's transcript afterwards.",
    options.keypad ? "The caller may press an answer on the phone's keypad. The conversation shows a press as \"[pressed 7]\", and it answers the question asked before it, like an answer said aloud." : "",
    options.endsCalls
      ? "The voice model hands the call to you when the survey is over, and sometimes too early, as when a caller answers \"nothing else\" to a question. So on this call, a hand-over with no other request ends the call only when the conversation shows one of these: every question below that applies has been answered or skipped; the caller doesn't want to take part; the caller wants to stop or is saying goodbye. Then end it with endCall and the reason caller_finished, and don't write a reply. A question marked \"Only if\" applies only when its condition holds for the answers given. When questions that apply are still unasked and the caller hasn't asked to stop, don't end the call: reply only \"The survey isn't over. Ask the next question.\""
      : "",
    "When the caller asks for something else in the middle of the survey, such as a fact about the business or to leave a message, handle that request as usual. The voice model then returns to the survey.",
    `The survey's questions, in order:\n${questions.join("\n")}`,
  ].filter(Boolean).join("\n\n");
}
