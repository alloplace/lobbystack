import { surveyKeypadNotice, type AppointmentChangePolicy } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { surveyCallSetup, surveyCallTakesKeypad, surveyLastWordsMs } from "./surveyCall";
import { runningSurvey, visitSurvey } from "./surveyTesting";

const pin: AppointmentChangePolicy = { enabled: true, allowCancel: true, allowReschedule: true, verificationMode: "passcode_required" };

describe("whether a survey call takes keypad answers", () => {

  it("does on a phone call whose survey has a question that offers the keypad", () => {
    expect(surveyCallTakesKeypad({ survey: runningSurvey() }, "voice")).toBe(true);
  });

  it("doesn't in a browser, without a survey, or when no question offers the keypad", () => {
    expect(surveyCallTakesKeypad({ survey: runningSurvey() }, "web_voice")).toBe(false);
    expect(surveyCallTakesKeypad({}, "voice")).toBe(false);
    const spokenOnly = visitSurvey({ questions: visitSurvey().questions.map(({ keypad: _keypad, ...question }) => question) });
    expect(surveyCallTakesKeypad({ survey: runningSurvey(spokenOnly) }, "voice")).toBe(false);
  });

  // Such a call keeps every key press out of the transcript, since any of them may be the PIN.
  it("doesn't where the business's appointment changes need a PIN typed on the keypad", () => {
    expect(surveyCallTakesKeypad({ survey: runningSurvey(), appointmentChangePolicy: pin }, "voice")).toBe(false);
    // The worker masks key presses for that kind of check even while changes are off, so the survey follows it.
    expect(surveyCallTakesKeypad({ survey: runningSurvey(), appointmentChangePolicy: { ...pin, enabled: false } }, "voice")).toBe(false);
    expect(surveyCallTakesKeypad({ survey: runningSurvey(), appointmentChangePolicy: { ...pin, verificationMode: "otp_required" } }, "voice")).toBe(true);
  });
});

// The hangup waits 20 seconds at most for a goodbye (the call controller's CALLER_DONE_MAX_MS), and a closing can take longer to say.
describe("how long a survey's last words may take before the call hangs up anyway", () => {
  const sorry = "I'm sorry we fell short. The manager reads every answer.";

  it("is the time to say its longest closing slowly, a tenth of a second a letter, with 8 seconds to start it", () => {
    expect(visitSurvey().closings.map((closing) => closing.say)).toEqual([sorry]);
    expect(surveyLastWordsMs(visitSurvey())).toBe(8_000 + sorry.length * 100);
    expect(surveyLastWordsMs(visitSurvey({ closings: [] }))).toBe(8_000 + "That's everything. Thank you for your time.".length * 100);
  });

  it("gives a closing at its 300-character limit 38 seconds", () => {
    expect(surveyLastWordsMs(visitSurvey({ closing: "a".repeat(300), closings: [] }))).toBe(38_000);
    expect(surveyLastWordsMs(visitSurvey({ closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "a".repeat(300) }] }))).toBe(38_000);
  });

  it("counts a character of Chinese, Japanese or Korean as three times a letter", () => {
    expect(surveyLastWordsMs(visitSurvey({ closing: "ありがとうございました。", closings: [] }))).toBe(8_000 + 11 * 300 + 100);
    expect(surveyLastWordsMs(visitSurvey({ closing: "谢谢您", closings: [] }))).toBe(8_000 + 3 * 300);
    expect(surveyLastWordsMs(visitSurvey({ closing: "감사합니다", closings: [] }))).toBe(8_000 + 5 * 300);
  });

  it("stops at a minute and a half, however long the closing", () => {
    expect(surveyLastWordsMs(visitSurvey({ closing: "あ".repeat(300), closings: [] }))).toBe(90_000);
  });
});

describe("what the call controller is given on a call that runs a survey", () => {
  const lastWordsMaxMs = surveyLastWordsMs(visitSurvey());

  it("is nothing on a call that runs no survey", () => {
    expect(surveyCallSetup({}, "voice")).toEqual({});
    expect(surveyCallSetup({ appointmentChangePolicy: pin }, "web_voice")).toEqual({});
  });

  it("is the time for the closing on every survey call, and the keys taken as answers only where the call takes them", () => {
    expect(surveyCallSetup({ survey: runningSurvey() }, "voice")).toEqual({ lastWordsMaxMs, keypadAnswers: { mayContinue: expect.any(Function), notice: expect.any(Function) } });
    expect(surveyCallSetup({ survey: runningSurvey() }, "web_voice")).toEqual({ lastWordsMaxMs });
    expect(surveyCallSetup({ survey: runningSurvey(), appointmentChangePolicy: pin }, "voice")).toEqual({ lastWordsMaxMs });
  });

  it("takes keys by the survey's own questions, and tells the voice model in the words its script announces", () => {
    const { keypadAnswers } = surveyCallSetup({ survey: runningSurvey() }, "voice");
    // The visit survey asks for a score from 0 to 10, so a 1 may go on to 10.
    expect(keypadAnswers!.mayContinue("1")).toBe(true);
    expect(keypadAnswers!.mayContinue("7")).toBe(false);
    expect(keypadAnswers!.mayContinue("10")).toBe(false);
    expect(keypadAnswers!.notice("10", false)).toBe(surveyKeypadNotice("10"));
    expect(keypadAnswers!.notice("10", true)).toBe(surveyKeypadNotice("10", true));
  });
});
