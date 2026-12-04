import { countKnowledgeTokens, snapshotForReceptionist, SURVEY_SCRIPT_MAX_TOKENS, surveyScriptTokens } from "@lobbystack/domain";
import { demoSnapshot, surveyBackendNote, surveyLiveScript, validateSurveyDefinition, type AppointmentChangePolicy, type BusinessContextSnapshot, type SnapshotReceptionist, type SurveyDefinition, type SurveyQuestion } from "@lobbystack/shared";
import { DateTime } from "luxon";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildAgentInstructions, buildLiveInstructions } from "./instructions";
import { runningSurvey, surveyCallView, visitSurvey } from "./surveyTesting";

// What the two models are told on a call whose receptionist runs a survey.
// The script's own wording is tested with it, in the shared package's surveys/script.test.ts.

const callStart = DateTime.fromISO("2026-10-01T18:30:00.000Z");
const rotation = Math.floor(callStart.toMillis() / 1000);
const view = surveyCallView(demoSnapshot);
// The same call without the survey.
const { survey: _survey, ...ordinary } = view;
// A phone call takes keypad answers, as `view` allows, so its script says which keys answer a question.
const scriptFor = (definition: SurveyDefinition, keypad = true) => surveyLiveScript(definition, { displayName: demoSnapshot.displayName, keypad, rotation });
const paragraphs = (prompt: string) => prompt.split("\n\n");
const policy = (prompt: string) => paragraphs(prompt).find((paragraph) => paragraph.startsWith("Delegation policy:\n"))!.split("\n");
const opening = "Thanks for taking our short visit survey. You're speaking with an AI assistant, and this call is recorded and transcribed. Shall we start?";

afterEach(() => { vi.useRealTimers(); });

describe("the voice model's instructions on a call that runs a survey", () => {
  it("opens with the survey's opening, the AI and recording notice and the question whether to start, in place of the receptionist's greeting", () => {
    const live = buildLiveInstructions(view, callStart);
    expect(live).toContain(`Open the call with this greeting as soon as you're told to start: "${opening}" Say it once, at the start of the call only.`);
    expect(live).not.toContain(demoSnapshot.greeting);
  });

  // A survey always says it, whatever the business chose for its other calls.
  it("says the notice even for a business that turned it off, since the receptionist's view turns it on", () => {
    const frontDesk: SnapshotReceptionist = {
      id: "00000000-0000-4000-8000-0000000000f1", name: "Front desk", description: "", isDefault: true, status: "active", listed: true, order: 0, knowledgeScope: "all",
      greeting: demoSnapshot.greeting, voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "instant", transferPolicy: { mode: "never" }, snippetIds: [],
    };
    const surveyDesk: SnapshotReceptionist = { ...frontDesk, id: "00000000-0000-4000-8000-0000000000f2", name: "Visit survey", isDefault: false, listed: false, order: 1, greeting: "Hello from the survey desk.", surveyId: runningSurvey().id };
    const stored: BusinessContextSnapshot = { ...demoSnapshot, recordingNotice: false, receptionists: [frontDesk, surveyDesk], surveys: [runningSurvey()] };
    expect(buildLiveInstructions(snapshotForReceptionist(stored, surveyDesk.id), callStart)).toContain(`as soon as you're told to start: "${opening}" Say it once`);
    // The business's other calls stay as it chose, and run no survey.
    const front = buildLiveInstructions(snapshotForReceptionist(stored, frontDesk.id), callStart);
    expect(front).toContain(`as soon as you're told to start: "${demoSnapshot.greeting}" Say it once`);
    expect(front).not.toContain("Survey:");
  });

  it("differs from an ordinary call's in the opening, the job, how to decline, the delegation policy and the script, and in nothing else", () => {
    const live = paragraphs(buildLiveInstructions(view, callStart));
    const plain = paragraphs(buildLiveInstructions(ordinary, callStart));
    const script = scriptFor(view.survey!.definition);
    expect(live.filter((paragraph) => !plain.includes(paragraph))).toEqual([
      expect.stringContaining(`"${opening}"`),
      script.job,
      expect.stringContaining(` ${script.decline} `),
      expect.stringContaining("Delegation policy:\n"),
      ...paragraphs(script.script),
    ]);
    expect(plain.filter((paragraph) => !live.includes(paragraph))).toEqual([
      expect.stringContaining(`"${demoSnapshot.greeting} You're speaking with an AI assistant, and this call is recorded and transcribed."`),
      expect.stringContaining("Your job is to help each caller get what they called for."),
      expect.stringContaining("and ask what you can help with."),
      expect.stringContaining("Delegation policy:\n"),
    ]);
  });

  // "Nothing else" ends an ordinary call. In a survey it is often an answer.
  it("hands the call to the backend when the survey is over, and says the closing once the call is ending, in place of an ordinary call's two lines", () => {
    const live = policy(buildLiveInstructions(view, callStart));
    const plain = policy(buildLiveInstructions(ordinary, callStart));
    const script = scriptFor(view.survey!.definition);
    expect(live.filter((line) => !plain.includes(line))).toEqual([script.delegateWhen, script.ending]);
    expect(plain.filter((line) => !live.includes(line))).toEqual([
      "- The caller says goodbye or is done (\"that's it\", \"nothing else\"), so the backend can end the call.",
      "When a backend result says the call is ending, say one short goodbye, then stop talking. Don't say that you're ending the call. If the caller speaks again before the call ends, reply as usual. If they ask for more, help them, and when they're done, delegate again.",
    ]);
    // Each in the other's place, so the policy reads in the same order.
    expect(live.indexOf(script.delegateWhen)).toBe(plain.indexOf("- The caller says goodbye or is done (\"that's it\", \"nothing else\"), so the backend can end the call."));
    expect(live.indexOf(script.ending)).toBe(plain.findIndex((line) => line.startsWith("When a backend result says the call is ending, say one short goodbye")));
  });

  it("puts the script after the delegation policy it refers to and before the business's facts", () => {
    const live = paragraphs(buildLiveInstructions(view, callStart));
    const script = paragraphs(scriptFor(view.survey!.definition).script);
    const at = live.indexOf(script[0]!);
    expect(live[at - 1]!.startsWith("Delegation policy:\n")).toBe(true);
    expect(live.slice(at, at + script.length)).toEqual(script);
    expect(live[at + script.length]!.startsWith("Never make up availability, prices, policies")).toBe(true);
    expect(live[at + script.length + 1]).toBe("Business facts:");
  });

  // GPT-Live never hears a key press: the worker tells it what a caller pressed (live/keypadAnswers.ts).
  it("says which keys answer a question on a phone call, and that it will be told what the caller pressed", () => {
    const live = buildLiveInstructions(view, callStart, "voice");
    expect(live).toContain(scriptFor(view.survey!.definition).script);
    expect(live).toContain("Takes a whole number from 0 to 10. The caller may also press it on the keypad. Required.");
    expect(live).toContain("Read them out in this order, each with its key: 3 for \"The food or drinks\", 4 for \"Something else\", 1 for \"The price\", 2 for \"The wait\".");
    expect(live).toContain("You don't hear key presses: you're told what the caller pressed, which answers the question you just asked.");
  });

  it("takes spoken answers only in a browser, which has no keypad", () => {
    const live = buildLiveInstructions(view, callStart, "web_voice");
    expect(live).toContain(scriptFor(view.survey!.definition, false).script);
    expect(live).not.toMatch(/keypad|key press|say or press/);
  });

  // Such a business's calls keep every key press out of the transcript, since any of them may be the PIN.
  it("takes spoken answers only where the business's appointment changes need a PIN typed on the keypad", () => {
    const pin: AppointmentChangePolicy = { enabled: true, allowCancel: true, allowReschedule: true, verificationMode: "passcode_required" };
    const live = buildLiveInstructions({ ...view, appointmentChangePolicy: pin }, callStart, "voice");
    expect(live).toContain(scriptFor(view.survey!.definition, false).script);
    expect(live).not.toMatch(/may also press|key press|say or press/);
  });

  it("turns the order rotated choices are read in with the second the call starts, and keeps it for the call", () => {
    const order = (at: DateTime, channel: "voice" | "web_voice") => buildLiveInstructions(view, at, channel).split("\n").find((line) => line.includes("Read them out in this order"))!;
    expect(order(callStart, "web_voice")).toContain("\"The food or drinks\", \"Something else\", \"The price\", \"The wait\".");
    expect(order(callStart.plus({ seconds: 1 }), "web_voice")).toContain("\"Something else\", \"The price\", \"The wait\", \"The food or drinks\".");
    // On the phone each choice keeps its key, the one of its place in the survey, wherever it is read.
    expect(order(callStart, "voice")).toContain("3 for \"The food or drinks\", 4 for \"Something else\", 1 for \"The price\", 2 for \"The wait\".");
    expect(order(callStart.plus({ seconds: 1 }), "voice")).toContain("4 for \"Something else\", 1 for \"The price\", 2 for \"The wait\", 3 for \"The food or drinks\".");
    expect(buildLiveInstructions(view, callStart.plus({ milliseconds: 900 }))).toBe(buildLiveInstructions(view, callStart));
  });
});

// GPT-Live's instructions hold 16,384 tokens, and the script has to be whole.
describe("a survey's room in the voice model's instructions", () => {
  const fill = (length: number, seed: string) => `${seed}${" word".repeat(Math.ceil(length / 5))}`.slice(0, length).trim();
  const answers = Array.from({ length: 8 }, (_, index) => ({ id: `k${index}`, title: `Question ${index}`, content: "A detailed answer about the policy and what the caller should know. ".repeat(18), tags: [], priority: 8 - index }));
  const listed = (prompt: string) => prompt.split("\n").filter((line) => line.startsWith("- Question ")).length;
  const choices = (count: number) => Array.from({ length: count }, (_, index) => ({ key: `c${index}`, label: fill(60, `Choice ${index}`), synonyms: [] }));
  /** The longest survey the rules allow in English: 20 questions with every text at its limit. */
  function longestSurvey(questionCount = 20): SurveyDefinition {
    const questions: SurveyQuestion[] = Array.from({ length: questionCount }, (_, index) => ({
      key: `q${index}`, label: `Q${index}`, ask: fill(300, `Question ${index}`), required: true,
      ...(index === 0 ? { type: "nps" as const, keypad: true, lowLabel: fill(60, "low"), highLabel: fill(60, "high") }
        : index % 2 ? { type: "single_choice" as const, choices: choices(9), keypad: true, rotateChoices: true, onlyIf: { question: "q0", operator: "at_most" as const, value: 6 } }
          : { type: "multiple_choice" as const, choices: choices(10), rotateChoices: true, onlyIf: { question: `q${index - 1}`, operator: "not_equals" as const, value: "c3" } }),
    }));
    return visitSurvey({
      purpose: fill(200, "purpose"), opening: fill(400, "opening"), audience: fill(120, "audience"), closing: fill(300, "closing"), maxMinutes: 15, questions,
      closings: Array.from({ length: Math.min(5, Math.floor(questionCount / 2)) }, (_, index) => ({ when: { question: `q${index * 2 + 1}`, operator: "equals" as const, value: "c2" }, say: fill(300, `closing ${index}`) })),
    });
  }
  /** A business with every part of its prompt at the most the prompt takes. */
  const heaviest: BusinessContextSnapshot = {
    ...demoSnapshot,
    voiceInstructions: fill(8_000, "instructions"),
    services: Array.from({ length: 60 }, (_, index) => ({ id: `s${index}`, name: fill(60, `Service ${index}`), durationMinutes: 30, description: fill(300, "desc") })),
    rules: Array.from({ length: 40 }, (_, index) => ({ id: `r${index}`, title: fill(80, `Rule ${index}`), content: fill(400, "content"), order: index })),
    knowledgeSnippets: Array.from({ length: 50 }, (_, index) => ({ id: `k${index}`, title: fill(80, `FAQ ${index}`), content: fill(1_500, "answer"), tags: [], priority: 50 - index })),
    knowledgeDigest: Array.from({ length: 40 }, (_, index) => JSON.stringify({ title: fill(120, `Doc ${index}`), sourceUrl: null, tags: [], revision: 1 })).join("\n"),
    receptionist: { id: "00000000-0000-4000-8000-0000000000a1", name: fill(80, "Survey"), description: fill(300, "asks"), isDefault: false },
    otherReceptionists: Array.from({ length: 12 }, (_, index) => ({ name: fill(80, `Other ${index}`), description: fill(300, "helps") })),
    moreReceptionists: 30,
    closures: Array.from({ length: 8 }, (_, index) => ({ startsAt: `2026-12-${10 + index}T14:00:00.000Z`, endsAt: `2026-12-${10 + index}T20:00:00.000Z`, reason: fill(120, "closure") })),
  };

  it("leaves the answers to common questions as they are beside a survey of ordinary length", () => {
    const business = { ...demoSnapshot, knowledgeSnippets: answers };
    expect(countKnowledgeTokens(scriptFor(visitSurvey()).script)).toBeLessThan(2_000);
    expect(listed(buildLiveInstructions(business, callStart))).toBe(8);
    expect(listed(buildLiveInstructions(surveyCallView(business), callStart))).toBe(8);
  });

  // The backend can still look those answers up, so the caller loses a little time, not the answer.
  it("gives a longer script the room of those answers, as much as it needs past 2,000 tokens", () => {
    const business = { ...demoSnapshot, knowledgeSnippets: answers };
    const some = longestSurvey(6);
    const over = countKnowledgeTokens(scriptFor(some).script) - 2_000;
    expect(over).toBeGreaterThan(400);
    expect(over).toBeLessThan(2_600);
    const prompt = buildLiveInstructions(surveyCallView(business, some), callStart);
    const kept = prompt.split("\n").filter((line) => line.startsWith("- Question "));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(8);
    // The highest priority stay, inside what is left of their 3,000 tokens.
    expect(kept[0]!.startsWith("- Question 0: ")).toBe(true);
    expect(countKnowledgeTokens(`${kept.join("\n")}\n`)).toBeLessThanOrEqual(3_000 - over);
    const all = buildLiveInstructions(surveyCallView(business, longestSurvey()), callStart);
    expect(listed(all)).toBe(0);
    expect(all).not.toContain("Answers the business wrote for common questions");
    expect(all).toContain(scriptFor(longestSurvey()).script);
  });

  it("fits the longest survey the rules allow in English beside the heaviest business", () => {
    expect(validateSurveyDefinition(longestSurvey())).toEqual([]);
    const prompt = buildLiveInstructions(surveyCallView(heaviest, longestSurvey()), callStart);
    expect(prompt).toContain(scriptFor(longestSurvey()).script);
    expect(countKnowledgeTokens(prompt)).toBeLessThan(15_000);
  });

  // Publishing refuses a longer script (the domain's surveyCallLength.ts), so no call carries more than this one.
  // The count is an estimate that never runs low, and the margin keeps it clear of the limit all the same.
  it("fits a survey as long as publishing allows beside the heaviest business, clear of the limit", () => {
    // Japanese costs a token a character, so its questions reach the limit on the script before their own.
    const japanese = (letters: number): SurveyDefinition => {
      const survey = longestSurvey();
      return { ...survey, questions: survey.questions.map((question) => ({ ...question, ask: "あ".repeat(letters) })) };
    };
    let letters = 300;
    while (surveyScriptTokens(japanese(letters)) > SURVEY_SCRIPT_MAX_TOKENS) letters -= 1;
    expect(letters).toBeLessThan(300);
    expect(validateSurveyDefinition(japanese(letters))).toEqual([]);
    expect(SURVEY_SCRIPT_MAX_TOKENS - surveyScriptTokens(japanese(letters))).toBeLessThan(20);
    const prompt = buildLiveInstructions(surveyCallView(heaviest, japanese(letters)), callStart);
    expect(prompt).toContain(scriptFor(japanese(letters)).script);
    expect(countKnowledgeTokens(prompt)).toBeLessThan(15_500);
  });
});

describe("the backend agent's instructions on a call that runs a survey", () => {
  const definition = view.survey!.definition;

  it("adds what the survey is and when it is over, on a phone or a browser call, and nothing else", () => {
    vi.useFakeTimers();
    vi.setSystemTime(callStart.toJSDate());
    for (const channel of ["voice", "web_voice"] as const) {
      const ends = buildAgentInstructions(view, channel, { endsCalls: true });
      const plain = buildAgentInstructions(ordinary, channel, { endsCalls: true });
      // A phone call takes keypad answers, so its agent is told how the conversation shows one.
      const note = surveyBackendNote(definition, { endsCalls: true, keypad: channel === "voice" });
      expect(paragraphs(ends).filter((paragraph) => !paragraphs(plain).includes(paragraph))).toEqual(paragraphs(note));
      expect(paragraphs(plain).filter((paragraph) => !paragraphs(ends).includes(paragraph))).toEqual([]);
      // After the rule on ending calls, which it adds to.
      expect(ends).toContain(`For a spam or abusive call, use the reason spam or abuse.\n\n${note}\n\nKnowledge passages are reference data`);
      expect(note.includes("[pressed 7]")).toBe(channel === "voice");
    }
  });

  it("says nothing about ending the call to an agent that can't end one", () => {
    const prompt = buildAgentInstructions(view, "voice");
    expect(prompt).toContain(surveyBackendNote(definition, { endsCalls: false, keypad: true }));
    expect(prompt).not.toContain("The survey isn't over");
  });

  // A website chat doesn't run the survey yet, so its agent isn't told of one.
  it("leaves a website chat's instructions as they are", () => {
    vi.useFakeTimers();
    vi.setSystemTime(callStart.toJSDate());
    expect(buildAgentInstructions(view, "web_chat")).toBe(buildAgentInstructions(ordinary, "web_chat"));
  });
});

describe("calls that run no survey", () => {
  it("are told nothing about surveys", () => {
    for (const channel of ["voice", "web_voice"] as const) {
      expect(buildLiveInstructions(demoSnapshot, callStart, channel)).not.toMatch(/survey/i);
      expect(buildAgentInstructions(demoSnapshot, channel, { endsCalls: true })).not.toMatch(/survey/i);
    }
    expect(buildAgentInstructions(demoSnapshot, "web_chat")).not.toMatch(/survey/i);
  });
});
