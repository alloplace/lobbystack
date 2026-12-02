import { afterEach, describe, expect, it, vi } from "vitest";

import { ANSWERS_TOLD, HOLD_MAX_MS, KEY_GAP_MS, KeypadAnswers, NOTICES, RETELL_MS, type KeypadAnswerRules } from "./keypadAnswers";

afterEach(() => vi.useRealTimers());

// A survey with a 0 to 10 score and a number of any size: 1 may go on to 10, and a number goes on.
const notice = (keys: string, again: boolean) => `pressed ${keys}${again ? " (again)" : ""}`;
const score: KeypadAnswerRules = { mayContinue: (keys) => keys === "1", notice };
const anyNumber: KeypadAnswerRules = { mayContinue: () => true, notice };

function taking(rules: KeypadAnswerRules) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const told: Array<{ content: string; eventId: string; at: number }> = [];
  // When the receptionist last spoke, whether it is speaking now and whether it waits for a request's answer, as the call controller keeps them.
  const receptionist = { spokeAt: Number.NEGATIVE_INFINITY, speaking: false, working: false };
  const answers = new KeypadAnswers(rules, {
    tell: (content, eventId) => told.push({ content, eventId, at: performance.now() }),
    speaking: () => receptionist.speaking,
    spokeSince: (at) => receptionist.speaking || receptionist.spokeAt >= at,
    working: () => receptionist.working,
  });
  const press = (keys: string) => { for (const key of keys) answers.press(key); };
  // A few words, over by the time the call looks again.
  const speak = () => { receptionist.spokeAt = performance.now(); };
  // Speech that goes on until stopSpeaking(), as while the receptionist reads a question's choices.
  const startSpeaking = () => { receptionist.spokeAt = performance.now(); receptionist.speaking = true; };
  const stopSpeaking = () => { receptionist.spokeAt = performance.now(); receptionist.speaking = false; };
  // A request handed over, as a survey's last answer has the receptionist ask for the call to be ended, until its answer is in.
  const handOver = () => { receptionist.working = true; };
  const hearBack = () => { receptionist.working = false; };
  return { answers, press, speak, startSpeaking, stopSpeaking, handOver, hearBack, told, contents: () => told.map((entry) => entry.content) };
}

describe("an answer pressed on the keypad", () => {
  it("is told at once when no other key could belong to it", () => {
    const { press, told } = taking(score);
    press("7");
    expect(told).toEqual([{ content: "pressed 7", eventId: "keypad_1", at: 0 }]);
  });

  it("waits a moment for a key that could still belong to it, and is told with that key", async () => {
    const { press, contents } = taking(score);
    press("1");
    await vi.advanceTimersByTimeAsync(KEY_GAP_MS - 1);
    expect(contents()).toEqual([]);
    press("0");
    expect(contents()).toEqual(["pressed 10"]);
  });

  it("is told as it stands once no key has followed for the gap", async () => {
    const { press, contents } = taking(score);
    press("1");
    await vi.advanceTimersByTimeAsync(KEY_GAP_MS);
    expect(contents()).toEqual(["pressed 1"]);
    // The next key starts another answer.
    press("0");
    expect(contents()).toEqual(["pressed 1", "pressed 0"]);
  });

  it("counts the gap from the latest key", async () => {
    const { press, contents } = taking(anyNumber);
    press("1");
    await vi.advanceTimersByTimeAsync(KEY_GAP_MS - 500);
    press("2");
    await vi.advanceTimersByTimeAsync(KEY_GAP_MS - 500);
    expect(contents()).toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(contents()).toEqual(["pressed 12"]);
  });

  it("ends at the pound key, and the star key starts it over", () => {
    const { press, contents } = taking(anyNumber);
    press("12#");
    expect(contents()).toEqual(["pressed 12"]);
    press("34*5#");
    expect(contents()).toEqual(["pressed 12", "pressed 5"]);
  });

  it("is nothing for a pound or star key on its own, or a key that is neither a digit nor a sign", async () => {
    const { press, contents } = taking(anyNumber);
    press("#*#A");
    press("4D");
    await vi.advanceTimersByTimeAsync(KEY_GAP_MS);
    expect(contents()).toEqual(["pressed 4"]);
  });

  it("ends at twelve keys, whatever the rules say", () => {
    const { press, contents } = taking(anyNumber);
    press("1234567890123");
    expect(contents()).toEqual(["pressed 123456789012"]);
  });
});

describe("a keypad answer the receptionist hasn't answered", () => {
  it("is told again while the receptionist stays silent, three times in all", async () => {
    const { press, told } = taking(score);
    press("7");
    await vi.advanceTimersByTimeAsync(RETELL_MS * 5);
    expect(NOTICES).toBe(3);
    // A repeated notice says that it is the same press.
    expect(told).toEqual([
      { content: "pressed 7", eventId: "keypad_1", at: 0 },
      { content: "pressed 7 (again)", eventId: "keypad_2", at: RETELL_MS },
      { content: "pressed 7 (again)", eventId: "keypad_3", at: RETELL_MS * 2 },
    ]);
  });

  it("isn't told again once the receptionist has spoken", async () => {
    const { press, speak, contents } = taking(score);
    press("7");
    await vi.advanceTimersByTimeAsync(2_000);
    speak();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 3);
    expect(contents()).toEqual(["pressed 7"]);
  });

  it("stops at the second notice when the receptionist speaks after that one", async () => {
    const { press, speak, contents } = taking(score);
    press("7");
    await vi.advanceTimersByTimeAsync(RETELL_MS);
    expect(contents()).toEqual(["pressed 7", "pressed 7 (again)"]);
    speak();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 3);
    expect(contents()).toEqual(["pressed 7", "pressed 7 (again)"]);
  });

  // Words the receptionist was saying before the press don't answer it.
  it("isn't told again while the receptionist waits for the answer to a request it handed over", async () => {
    const { press, speak, handOver, hearBack, contents } = taking(score);
    press("7");
    await vi.advanceTimersByTimeAsync(500);
    handOver();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 3);
    expect(contents()).toEqual(["pressed 7"]);
    // It says the answer once it has it, and that is the end of the notice.
    hearBack();
    await vi.advanceTimersByTimeAsync(1_000);
    speak();
    await vi.advanceTimersByTimeAsync(RETELL_MS * NOTICES);
    expect(contents()).toEqual(["pressed 7"]);
  });

  it("is told again when the receptionist stays silent once it has the answer to a request it handed over", async () => {
    const { press, handOver, hearBack, contents } = taking(score);
    press("7");
    handOver();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 2);
    hearBack();
    // The wait starts over: the receptionist gets the usual time to say what it heard back.
    await vi.advanceTimersByTimeAsync(RETELL_MS - 1);
    expect(contents()).toEqual(["pressed 7"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(contents()).toEqual(["pressed 7", "pressed 7 (again)"]);
  });

  it("doesn't take what the receptionist said before the press for its answer", async () => {
    const { press, speak, contents } = taking(score);
    speak();
    await vi.advanceTimersByTimeAsync(1);
    press("7");
    await vi.advanceTimersByTimeAsync(RETELL_MS);
    expect(contents()).toEqual(["pressed 7", "pressed 7 (again)"]);
  });

  it("gives way to the next answer, which is told from the start", async () => {
    const { press, told } = taking(score);
    press("7");
    await vi.advanceTimersByTimeAsync(RETELL_MS - 1_000);
    press("8");
    await vi.advanceTimersByTimeAsync(RETELL_MS - 1);
    expect(told.map((entry) => entry.content)).toEqual(["pressed 7", "pressed 8"]);
    await vi.advanceTimersByTimeAsync(RETELL_MS * 4);
    expect(told.map((entry) => `${entry.eventId} ${entry.content}`)).toEqual(["keypad_1 pressed 7", "keypad_2 pressed 8", "keypad_3 pressed 8 (again)", "keypad_4 pressed 8 (again)"]);
  });

  it("isn't told again while the caller is typing the next answer", async () => {
    const { press, contents } = taking(score);
    press("7");
    await vi.advanceTimersByTimeAsync(RETELL_MS - 1_000);
    // A 1 may be the start of 10, so it waits for its gap, past the first answer's second notice.
    press("1");
    await vi.advanceTimersByTimeAsync(KEY_GAP_MS - 1);
    expect(contents()).toEqual(["pressed 7"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(contents()).toEqual(["pressed 7", "pressed 1"]);
  });
});

// Callers press as soon as they hear their choice, often while the others are still being read.
describe("a key pressed while the receptionist is speaking", () => {
  it("is told once the receptionist has stopped, not before", async () => {
    const { press, startSpeaking, stopSpeaking, told } = taking(score);
    startSpeaking();
    press("7");
    await vi.advanceTimersByTimeAsync(6_000);
    expect(told).toEqual([]);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(200);
    expect(told).toEqual([{ content: "pressed 7", eventId: "keypad_1", at: 6_200 }]);
  });

  // The words under way at the press aren't its answer, so the wait for one starts when the notice goes out.
  it("is told again when the receptionist says nothing after the notice", async () => {
    const { press, startSpeaking, stopSpeaking, told } = taking(score);
    startSpeaking();
    press("7");
    await vi.advanceTimersByTimeAsync(3_000);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(200 + RETELL_MS);
    expect(told).toEqual([
      { content: "pressed 7", eventId: "keypad_1", at: 3_200 },
      { content: "pressed 7 (again)", eventId: "keypad_2", at: 3_200 + RETELL_MS },
    ]);
  });

  it("isn't told again once the receptionist has answered the notice", async () => {
    const { press, speak, startSpeaking, stopSpeaking, contents } = taking(score);
    startSpeaking();
    press("7");
    await vi.advanceTimersByTimeAsync(3_000);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(1_000);
    speak();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 3);
    expect(contents()).toEqual(["pressed 7"]);
  });

  it("gives way to a newer answer, and only that one is told", async () => {
    const { press, startSpeaking, stopSpeaking, contents } = taking(score);
    startSpeaking();
    press("7");
    await vi.advanceTimersByTimeAsync(2_000);
    press("8");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(contents()).toEqual([]);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(200);
    expect(contents()).toEqual(["pressed 8"]);
  });

  it("isn't told again when the receptionist starts to answer just as the second notice is due", async () => {
    const { press, startSpeaking, stopSpeaking, contents } = taking(score);
    press("7");
    await vi.advanceTimersByTimeAsync(RETELL_MS - 1);
    startSpeaking();
    await vi.advanceTimersByTimeAsync(2_000);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 3);
    expect(contents()).toEqual(["pressed 7"]);
  });

  // A held notice must not be lost. Told mid-speech, its answer can't be told from the words under way, so it goes out once.
  it("is told after 20 seconds whatever the receptionist is saying", async () => {
    const { press, startSpeaking, stopSpeaking, told } = taking(score);
    startSpeaking();
    press("7");
    await vi.advanceTimersByTimeAsync(HOLD_MAX_MS - 1);
    expect(told).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(HOLD_MAX_MS).toBe(20_000);
    expect(told).toEqual([{ content: "pressed 7", eventId: "keypad_1", at: HOLD_MAX_MS }]);
    await vi.advanceTimersByTimeAsync(1_000);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 3);
    expect(told).toHaveLength(1);
  });
});

// Each notice stays in GPT-Live's context, and a survey has 20 questions at most.
describe("a caller who keeps pressing keys", () => {
  it("is told to GPT-Live for 60 answers, and no more after that", async () => {
    const { press, contents } = taking(score);
    press("7".repeat(ANSWERS_TOLD));
    expect(ANSWERS_TOLD).toBe(60);
    expect(contents()).toHaveLength(60);
    press("789");
    await vi.advanceTimersByTimeAsync(RETELL_MS * 4);
    // Neither the new answers nor a repeat of the last one told.
    expect(contents()).toEqual(Array.from({ length: 60 }, () => "pressed 7"));
  });
});

describe("a call that is over", () => {
  it("tells nothing more: neither keys still waiting for the gap nor an unanswered notice", async () => {
    const { answers, press, contents } = taking(score);
    press("7");
    press("1");
    answers.stop();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 4);
    expect(contents()).toEqual(["pressed 7"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops a notice still waiting for the receptionist to stop speaking", async () => {
    const { answers, press, startSpeaking, stopSpeaking, contents } = taking(score);
    startSpeaking();
    press("7");
    answers.stop();
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 4);
    expect(contents()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
