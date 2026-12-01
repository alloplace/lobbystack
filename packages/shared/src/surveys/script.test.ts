import { describe, expect, it } from "vitest";

import { emptySurveyDefinition, surveyOffersKeypad, validateSurveyDefinition, type SurveyDefinition, type SurveyQuestion } from "./definition";
import { surveyBackendNote, surveyKeypadNotice, surveyLiveScript } from "./script";

const choices = (...labels: string[]) => labels.map((label) => ({ key: label.toLowerCase().replace(/[^a-z]+/g, "_"), label, synonyms: [] }));

/** A café's visit survey whose questions take every path the script has, as an owner would publish it. */
function visitSurvey(change: Partial<SurveyDefinition> = {}): SurveyDefinition {
  const questions: SurveyQuestion[] = [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true, lowLabel: "not at all likely", highLabel: "extremely likely" },
    { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
    { key: "wrong", label: "What went wrong", ask: "What let you down the most?", type: "single_choice", required: false, keypad: true, rotateChoices: true, onlyIf: { question: "recommend", operator: "at_most", value: 6 }, choices: choices("The price", "The wait", "The food or drinks", "Something else") },
    { key: "tried", label: "Tried", ask: "Which of these did you have?", type: "multiple_choice", required: false, choices: choices("Coffee", "Tea", "Pastry") },
    { key: "first", label: "First visit", ask: "Was this your first visit?", type: "yes_no", required: false, keypad: true },
    { key: "service", label: "Service", ask: "How would you rate the service?", type: "rating", required: true, keypad: true, lowLabel: "poor" },
    { key: "party", label: "Party size", ask: "How many people were in your group?", type: "number", required: false, min: 1, max: 40, keypad: true },
    { key: "next", label: "Next visit", ask: "When do you plan to come back?", type: "date", required: false },
    { key: "call_back", label: "Call back", ask: "May the manager call you back about your visit?", type: "yes_no", required: false, role: "follow_up_consent", sensitive: true },
  ];
  return {
    ...emptySurveyDefinition(),
    purpose: "How your visit went, so we can do better",
    opening: "Thanks for taking our short visit survey.",
    audience: "the café's manager",
    closing: "That's everything. Thank you for your time.",
    closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "I'm sorry we fell short. The manager reads every answer." }],
    maxMinutes: 2,
    questions,
    ...change,
  };
}

const onPhone = { displayName: "Kitsilano Coffee", keypad: true, rotation: 0 };
const spoken = { ...onPhone, keypad: false };
const questionsOf = (script: string) => script.split("\n\n").find((part) => part.startsWith("Questions:\n"))!.split("\n").slice(1);

describe("the script a survey call's voice model runs", () => {
  it("is written from a survey an owner could publish", () => {
    expect(validateSurveyDefinition(visitSurvey())).toEqual([]);
  });

  it("says what the survey is for, who reads the answers and how long it takes", () => {
    const { script } = surveyLiveScript(visitSurvey(), onPhone);
    expect(script.startsWith("Survey:\n- What it is for: How your visit went, so we can do better\n- Who reads the answers: the café's manager\n- How long it takes: about 2 minutes, for 9 questions at most\n\nHow to run the survey:\n")).toBe(true);
    const short = surveyLiveScript(visitSurvey({ purpose: "", audience: "", maxMinutes: 1, questions: visitSurvey().questions.slice(0, 1), closings: [] }), onPhone).script;
    expect(short.startsWith("Survey:\n- How long it takes: about 1 minute, for 1 question at most\n\n")).toBe(true);
    // With nobody named as the reader, the first words after the go-ahead are only about the time.
    expect(short).toContain("- When they agree, tell them in one sentence about how long it takes, then ask question 1.");
    expect(surveyLiveScript(visitSurvey(), onPhone).script).toContain("- When they agree, tell them in one sentence who reads their answers and about how long it takes, then ask question 1.");
  });

  it("asks each question in its own words and says what its answer may be", () => {
    expect(questionsOf(surveyLiveScript(visitSurvey(), spoken).script)).toEqual([
      "1. Ask: \"From 0 to 10, how likely are you to recommend us to a friend?\"",
      "   Takes a whole number from 0 to 10. 0 means \"not at all likely\" and 10 means \"extremely likely\": say so when you ask. Required.",
      "2. Ask: \"What is the main reason for your score?\"",
      "   Takes the caller's own words. Let them finish, and don't ask them to explain or add more.",
      "3. Only if the answer to question 1 was 6 or lower. Ask: \"What let you down the most?\"",
      "   Takes one of these choices. Read them out in this order: \"The food or drinks\", \"Something else\", \"The price\", \"The wait\".",
      "4. Ask: \"Which of these did you have?\"",
      "   Takes one or more of these choices, and the caller may pick several. Read them out in this order: \"Coffee\", \"Tea\", \"Pastry\".",
      "5. Ask: \"Was this your first visit?\"",
      "   Takes a yes or a no.",
      "6. Ask: \"How would you rate the service?\"",
      "   Takes a whole number from 1 to 5. 1 means \"poor\": say so when you ask. Required.",
      "7. Ask: \"How many people were in your group?\"",
      "   Takes a number from 1 to 40.",
      "8. Ask: \"When do you plan to come back?\"",
      "   Takes a date. Work out a day such as \"next Friday\" from when the call started.",
      "9. Ask: \"May the manager call you back about your visit?\"",
      "   Takes a yes or a no. Never repeat the answer back.",
    ]);
  });

  it("offers the keypad on a phone call for the questions that take it, each choice with the key of its place in the survey", () => {
    const lines = questionsOf(surveyLiveScript(visitSurvey(), onPhone).script);
    expect(lines[1]).toBe("   Takes a whole number from 0 to 10. 0 means \"not at all likely\" and 10 means \"extremely likely\": say so when you ask. The caller may also press it on the keypad. Required.");
    // Read in the call's order, while a key always means the same choice.
    expect(lines[5]).toBe("   Takes one of these choices, which the caller may say or press. Read them out in this order, each with its key: 3 for \"The food or drinks\", 4 for \"Something else\", 1 for \"The price\", 2 for \"The wait\".");
    // Several choices are always spoken.
    expect(lines[7]).toBe("   Takes one or more of these choices, and the caller may pick several. Read them out in this order: \"Coffee\", \"Tea\", \"Pastry\".");
    expect(lines[9]).toBe("   Takes a yes or a no. The caller may also press 1 for yes or 2 for no.");
    expect(lines[11]).toBe("   Takes a whole number from 1 to 5. 1 means \"poor\": say so when you ask. The caller may also press it on the keypad. Required.");
    expect(lines[13]).toBe("   Takes a number from 1 to 40. The caller may also type it on the keypad, then press the pound key.");
    const script = surveyLiveScript(visitSurvey(), onPhone).script;
    expect(script).toContain("- Where a question says the caller may press the answer, say so as you ask it. You don't hear key presses: you're told what the caller pressed, which answers the question you just asked.");
    expect(surveyLiveScript(visitSurvey(), spoken).script).not.toMatch(/keypad|press|pound/i);
  });

  // Publishing refuses the keypad on the last two, and the script doesn't rely on that.
  it("leaves a question that never asked for the keypad, or can't take it, to be spoken", () => {
    const ten = choices("One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten");
    const definition = visitSurvey({ questions: [
      { key: "score", label: "Score", ask: "How was it?", type: "rating", required: false },
      { key: "pick", label: "Pick", ask: "Which one?", type: "single_choice", required: false, keypad: true, choices: ten },
      { key: "tried", label: "Tried", ask: "Which did you have?", type: "multiple_choice", required: false, keypad: true, choices: choices("Coffee", "Tea") },
    ], closings: [] });
    expect(surveyLiveScript(definition, onPhone).script).not.toMatch(/may also|say or press/);
  });

  it("says a number's range as far as the question sets one", () => {
    const number = (range: { min?: number; max?: number }) => questionsOf(surveyLiveScript(visitSurvey({ questions: [{ key: "n", label: "N", ask: "How many?", type: "number", required: false, ...range }], closings: [] }), spoken).script)[1];
    expect(number({})).toBe("   Takes a number.");
    expect(number({ min: 0 })).toBe("   Takes a number of 0 or more.");
    expect(number({ max: 12 })).toBe("   Takes a number of 12 or less.");
    expect(number({ min: 2, max: 12 })).toBe("   Takes a number from 2 to 12.");
  });

  it("turns the order choices are read in from one call to the next, only where the question asks for it", () => {
    const order = (rotation: number) => questionsOf(surveyLiveScript(visitSurvey(), { ...spoken, rotation }).script);
    const third = (rotation: number) => order(rotation)[5]!.split("order: ")[1]!;
    // The third question starts 14 places on, so four calls in a row start on each of its four choices once.
    expect([0, 1, 2, 3].map(third)).toEqual([
      "\"The food or drinks\", \"Something else\", \"The price\", \"The wait\".",
      "\"Something else\", \"The price\", \"The wait\", \"The food or drinks\".",
      "\"The price\", \"The wait\", \"The food or drinks\", \"Something else\".",
      "\"The wait\", \"The food or drinks\", \"Something else\", \"The price\".",
    ]);
    // The same call always gets the same order, and a question with a natural order is never turned.
    expect(order(7)).toEqual(order(7));
    expect(new Set([0, 1, 2, 3, 4].map((rotation) => order(rotation)[7])).size).toBe(1);
    // Any number turns it, a negative one or a fraction too, and no choice is lost or read twice.
    for (const rotation of [-3, -20, 2.7, 1_764_583_200]) expect(third(rotation).split(", ").map((label) => label.replace(/\.$/, "")).sort()).toEqual(["\"Something else\"", "\"The food or drinks\"", "\"The price\"", "\"The wait\""]);
  });

  it("puts every condition into words, naming the question by its number", () => {
    const base = visitSurvey();
    const when = (condition: SurveyQuestion["onlyIf"]) => questionsOf(surveyLiveScript({ ...base, questions: [...base.questions, { key: "last", label: "Last", ask: "Anything else?", type: "text", required: false, onlyIf: condition! }] }, spoken).script).at(-2);
    expect(when({ question: "recommend", operator: "equals", value: 10 })).toBe("10. Only if the answer to question 1 was 10. Ask: \"Anything else?\"");
    expect(when({ question: "recommend", operator: "at_least", value: 9 })).toBe("10. Only if the answer to question 1 was 9 or higher. Ask: \"Anything else?\"");
    expect(when({ question: "first", operator: "equals", value: true })).toBe("10. Only if the answer to question 5 was yes. Ask: \"Anything else?\"");
    expect(when({ question: "first", operator: "not_equals", value: true })).toBe("10. Only if question 5 was answered, and the answer was not yes. Ask: \"Anything else?\"");
    expect(when({ question: "wrong", operator: "equals", value: "the_wait" })).toBe("10. Only if the answer to question 3 was \"The wait\". Ask: \"Anything else?\"");
    expect(when({ question: "tried", operator: "includes", value: "pastry" })).toBe("10. Only if the answer to question 4 included \"Pastry\". Ask: \"Anything else?\"");
    expect(when({ question: "tried", operator: "excludes", value: "tea" })).toBe("10. Only if question 4 was answered, and the answer didn't include \"Tea\". Ask: \"Anything else?\"");
    expect(when({ question: "next", operator: "at_least", value: "2027-01-01" })).toBe("10. Only if the answer to question 8 was 2027-01-01 or later. Ask: \"Anything else?\"");
    expect(when({ question: "next", operator: "at_most", value: "2027-01-01" })).toBe("10. Only if the answer to question 8 was 2027-01-01 or earlier. Ask: \"Anything else?\"");
    expect(when({ question: "next", operator: "within_days", value: 30 })).toBe("10. Only if the answer to question 8 was a date from the day of the call to 30 days after it. Ask: \"Anything else?\"");
    expect(when({ question: "next", operator: "within_days", value: 1 })).toBe("10. Only if the answer to question 8 was a date from the day of the call to 1 day after it. Ask: \"Anything else?\"");
    expect(when({ question: "why", operator: "answered" })).toBe("10. Only if question 2 was answered. Ask: \"Anything else?\"");
    expect(when({ question: "why", operator: "not_answered" })).toBe("10. Only if question 2 wasn't answered. Ask: \"Anything else?\"");
  });

  it("keeps the closing for the backend's result, the one that fits the answers first", () => {
    const { script } = surveyLiveScript(visitSurvey(), onPhone);
    expect(script.endsWith([
      "Closing, to say once a backend result says the call is ending. Say the first one that fits:",
      "- If the answer to question 1 was 6 or lower: \"I'm sorry we fell short. The manager reads every answer.\"",
      "- Otherwise: \"That's everything. Thank you for your time.\"",
    ].join("\n"))).toBe(true);
    expect(surveyLiveScript(visitSurvey({ closings: [] }), onPhone).script.endsWith("Closing, to say once a backend result says the call is ending: \"That's everything. Thank you for your time.\"")).toBe(true);
  });

  // Allowed to say goodbye first, GPT-Live handed the call over in only 7 of 12 runs (the agent core's instructions.ts).
  it("hands the call to the backend when the survey is over, before any closing or goodbye", () => {
    const { script, delegateWhen, ending } = surveyLiveScript(visitSurvey(), onPhone);
    expect(delegateWhen).toBe("- The survey is over, because every question that applies has been answered or skipped, or because the caller doesn't want to take part, wants to stop or says goodbye, so the backend can end the call.");
    expect(script).toContain("- When the survey is over, hand the call to the backend without saying the closing or a goodbye first: you say the closing once its result arrives.");
    expect(ending.startsWith("When a backend result says the call is ending, say the survey's closing from \"Survey\" below once, then stop talking.")).toBe(true);
    expect(ending).toContain("If the caller didn't take part or stopped before the end, say a short thank-you and goodbye instead.");
    // The same last sentences as an ordinary call's, so a caller who speaks again is still answered.
    expect(ending.endsWith("Don't say that you're ending the call. If the caller speaks again before the call ends, reply as usual. If they ask for more, help them, and when they're done, delegate again.")).toBe(true);
  });

  it("lets nobody be pushed: a caller may decline at the start, skip a question or stop, and no answer is argued with", () => {
    const { script } = surveyLiveScript(visitSurvey(), onPhone);
    expect(script).toContain("- The call's opening ends by asking whether to start. If the caller says no or doesn't want to take part, ask nothing: hand the call to the backend, which ends it.");
    expect(script).toContain("- The caller may skip any question: say that's fine and go on. They may stop at any time: hand the call to the backend then.");
    expect(script).toContain("Don't comment on an answer, agree or disagree with it, or defend the business.");
    expect(script).toContain("- When an answer doesn't fit what a question marked \"Required\" takes, say what kind of answer it takes and ask it once more. After that second try, or for any other question, take what the caller said and go on.");
  });

  // "Nothing else" ends an ordinary call. In a survey it is often the answer to an open question.
  it("takes a short no as an answer, not as the end of the call, and goes on when the backend says the survey isn't over", () => {
    const { script } = surveyLiveScript(visitSurvey(), onPhone);
    expect(script).toContain("- In reply to a question, \"no\", \"nothing else\" or \"that's all\" is the answer to that question, not a goodbye: go on with the next question.");
    expect(script).toContain("- If a backend result says the survey isn't over, don't mention it: ask the next question.");
  });

  it("names the business in the job and when turning down something off topic, and returns to the survey", () => {
    const { job, decline } = surveyLiveScript(visitSurvey(), onPhone);
    expect(job).toBe("This call is a survey for Kitsilano Coffee, not a call for help. Your job is to run the survey under \"Survey\" below: ask its questions one at a time, in order, and listen to the answers. When the caller asks something about the business, answer briefly as on any call, then return to the question you were on. Don't offer bookings or other help unless the caller asks.");
    expect(decline).toBe("Decline it yourself without delegating: say briefly that you can only help with questions about Kitsilano Coffee, then go on with the survey.");
  });

  it("writes text on one line, whatever white space the definition holds", () => {
    const definition = visitSurvey({ purpose: " How your visit went,\nso we can do better ", audience: "the café's\n\nmanager", questions: [{ key: "q", label: "Q", ask: "  How was\n\nyour   visit? ", type: "text", required: false }], closing: " Thanks.\nGoodbye. ", closings: [] });
    const { script } = surveyLiveScript(definition, spoken);
    expect(script.startsWith("Survey:\n- What it is for: How your visit went, so we can do better\n- Who reads the answers: the café's manager\n- How long it takes: ")).toBe(true);
    expect(script).toContain("1. Ask: \"How was your visit?\"");
    expect(script.endsWith("the call is ending: \"Thanks. Goodbye.\"")).toBe(true);
  });
});

describe("whether a survey offers the keypad", () => {
  it("does when a question asks for it and its answer can be pressed", () => {
    expect(surveyOffersKeypad(visitSurvey())).toBe(true);
    const spokenOnly = visitSurvey({ questions: visitSurvey().questions.map(({ keypad: _keypad, ...question }) => question) });
    expect(surveyOffersKeypad(spokenOnly)).toBe(false);
    // A question of several choices can't be pressed, whatever it says.
    expect(surveyOffersKeypad({ questions: [{ key: "tried", label: "Tried", ask: "Which?", type: "multiple_choice", required: false, keypad: true, choices: choices("Coffee", "Tea") }] })).toBe(false);
  });
});

describe("what the backend agent is told on a survey call", () => {
  it("ends the call once the survey is over, and never in the middle of it", () => {
    const note = surveyBackendNote(visitSurvey(), { endsCalls: true, keypad: false });
    expect(note).toContain("This call is a survey. The voice model asks the caller the survey's questions, listed below, one at a time and in order. You don't ask them, and you don't record the answers");
    // Its rule for every call ends one when "the caller is done", which a hand-over in the middle of a survey would look like.
    expect(note).toContain("So on this call, a hand-over with no other request ends the call only when the conversation shows one of these: every question below that applies has been answered or skipped; the caller doesn't want to take part; the caller wants to stop or is saying goodbye. Then end it with endCall and the reason caller_finished, and don't write a reply.");
    expect(note).toContain("When questions that apply are still unasked and the caller hasn't asked to stop, don't end the call: reply only \"The survey isn't over. Ask the next question.\"");
    expect(note).toContain("When the caller asks for something else in the middle of the survey, such as a fact about the business or to leave a message, handle that request as usual.");
  });

  it("lists the questions with their conditions, so it can tell which still apply", () => {
    const note = surveyBackendNote(visitSurvey(), { endsCalls: true, keypad: false });
    expect(note.split("The survey's questions, in order:\n")[1]!.split("\n")).toEqual([
      "1. \"From 0 to 10, how likely are you to recommend us to a friend?\"",
      "2. \"What is the main reason for your score?\"",
      "3. Only if the answer to question 1 was 6 or lower: \"What let you down the most?\"",
      "4. \"Which of these did you have?\"",
      "5. \"Was this your first visit?\"",
      "6. \"How would you rate the service?\"",
      "7. \"How many people were in your group?\"",
      "8. \"When do you plan to come back?\"",
      "9. \"May the manager call you back about your visit?\"",
    ]);
  });

  // The conversation the agent reads shows a press as the worker writes it into the transcript.
  it("says that a key press is an answer where the call takes them, and nothing of the keypad elsewhere", () => {
    const sentence = "The caller may press an answer on the phone's keypad. The conversation shows a press as \"[pressed 7]\", and it answers the question asked before it, like an answer said aloud.";
    const pressed = surveyBackendNote(visitSurvey(), { endsCalls: true, keypad: true });
    expect(pressed.split("\n\n")[1]).toBe(sentence);
    const spokenOnly = surveyBackendNote(visitSurvey(), { endsCalls: true, keypad: false });
    expect(spokenOnly).not.toMatch(/keypad|pressed/);
    // The rest is the same note.
    expect(pressed.split("\n\n").filter((paragraph) => paragraph !== sentence)).toEqual(spokenOnly.split("\n\n"));
  });

  it("says nothing about ending the call where the agent can't end one", () => {
    const note = surveyBackendNote(visitSurvey(), { endsCalls: false, keypad: false });
    expect(note).not.toMatch(/endCall|isn't over/);
    expect(note).toContain("This call is a survey.");
    expect(note).toContain("The survey's questions, in order:\n1. ");
  });
});

describe("what the voice model is told when a caller pressed an answer", () => {
  it("gives the keys as pressed, as the answer to the question it just asked", () => {
    expect(surveyKeypadNotice("7")).toBe("The caller pressed 7 on the keypad. If you just asked a survey question, that is their answer to it: treat it as if they had said it, and go on in the language of the conversation. If you didn't, tell them briefly that you weren't expecting a key press, and go on.");
    expect(surveyKeypadNotice("10").startsWith("The caller pressed 10 on the keypad.")).toBe(true);
  });

  // The voice model may answer the first notice just as the second arrives. Taken for a new press, the second would answer the next question.
  it("says that a repeated notice is the same press, to respond to only if it hasn't yet", () => {
    expect(surveyKeypadNotice("7", true)).toBe("The caller is still waiting: they pressed 7 on the keypad a moment ago, and it isn't a new press. If you haven't responded to it yet, treat it as their answer to the survey question you asked and go on in the language of the conversation. If you have, don't respond to it again.");
  });

  // The script tells the voice model that it is told what was pressed: the two have to speak of the same thing.
  it("is what the script's rule for the keypad announces", () => {
    expect(surveyLiveScript(visitSurvey(), onPhone).script).toContain("You don't hear key presses: you're told what the caller pressed, which answers the question you just asked.");
    expect(surveyLiveScript(visitSurvey(), spoken).script).not.toContain("key press");
  });
});
