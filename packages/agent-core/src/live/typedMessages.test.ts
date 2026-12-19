import { countKnowledgeTokens } from "@lobbystack/domain";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HOLD_MAX_MS, NOTICES, RETELL_MS } from "./keypadAnswers";
import { MESSAGES_TOLD, TypedMessages, typedNotice, typedTranscriptNote } from "./typedMessages";

afterEach(() => vi.useRealTimers());

function typing() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const told: Array<{ content: string; eventId: string; at: number }> = [];
  // When the receptionist last spoke, whether it is speaking now and whether it waits for a request's answer, as the call controller keeps them.
  const receptionist = { spokeAt: Number.NEGATIVE_INFINITY, speaking: false, working: false };
  const messages = new TypedMessages({
    tell: (content, eventId) => told.push({ content, eventId, at: performance.now() }),
    speaking: () => receptionist.speaking,
    spokeSince: (at) => receptionist.speaking || receptionist.spokeAt >= at,
    working: () => receptionist.working,
  });
  // A few words, over by the time the call looks again.
  const speak = () => { receptionist.spokeAt = performance.now(); };
  // Speech that goes on until stopSpeaking(), as while the receptionist asks for the address.
  const startSpeaking = () => { receptionist.spokeAt = performance.now(); receptionist.speaking = true; };
  const stopSpeaking = () => { receptionist.spokeAt = performance.now(); receptionist.speaking = false; };
  // A request handed over, as the send of a package to the typed address, until its answer is in.
  const handOver = () => { receptionist.working = true; };
  const hearBack = () => { receptionist.working = false; };
  return { messages, speak, startSpeaking, stopSpeaking, handOver, hearBack, told, contents: () => told.map((entry) => entry.content) };
}

// Where each quoted text sits in a notice, or -1: the texts a notice gives, in its order.
const positions = (notice: string, ...texts: string[]) => texts.map((text) => notice.indexOf(JSON.stringify(text)));

describe("text the caller typed during a call", () => {
  it("is told at once while the receptionist is silent, quoted as the caller typed it", () => {
    const { messages, told } = typing();
    expect(messages.type("jane@example.com")).toBe(true);
    expect(told).toEqual([{ content: expect.stringContaining("\"jane@example.com\""), eventId: "typed_1", at: 0 }]);
  });

  // Words under way as the caller types aren't the answer to it.
  it("waits for the receptionist to stop speaking, then is told", async () => {
    const { messages, startSpeaking, stopSpeaking, told } = typing();
    startSpeaking();
    messages.type("jane@example.com");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(told).toEqual([]);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(200);
    expect(told).toEqual([{ content: expect.stringContaining("\"jane@example.com\""), eventId: "typed_1", at: 5_200 }]);
  });

  it("goes out after a long wait, whatever the receptionist is saying", async () => {
    const { messages, startSpeaking, told } = typing();
    startSpeaking();
    messages.type("jane@example.com");
    await vi.advanceTimersByTimeAsync(HOLD_MAX_MS - 200);
    expect(told).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(told.map((entry) => entry.at)).toEqual([HOLD_MAX_MS]);
  });

  it("is told again while the receptionist stays silent, three times in all, as the same message", async () => {
    const { messages, told } = typing();
    messages.type("jane@example.com");
    await vi.advanceTimersByTimeAsync(RETELL_MS * 5);
    expect(NOTICES).toBe(3);
    expect(told.map(({ eventId, at }) => `${eventId} at ${at}`)).toEqual(["typed_1 at 0", `typed_2 at ${RETELL_MS}`, `typed_3 at ${RETELL_MS * 2}`]);
    // A repeated notice still quotes the text, and says something the first doesn't: that it isn't a new message.
    for (const { content } of told) expect(content).toContain("\"jane@example.com\"");
    expect(told[1]!.content).not.toBe(told[0]!.content);
    expect(told[2]!.content).toBe(told[1]!.content);
  });

  it("isn't told again once the receptionist has spoken", async () => {
    const { messages, speak, told } = typing();
    messages.type("jane@example.com");
    await vi.advanceTimersByTimeAsync(2_000);
    speak();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 3);
    expect(told).toHaveLength(1);
  });

  it("isn't told again while the receptionist waits for the answer to a request it handed over", async () => {
    const { messages, handOver, hearBack, speak, told } = typing();
    messages.type("jane@example.com");
    await vi.advanceTimersByTimeAsync(500);
    handOver();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 3);
    expect(told).toHaveLength(1);
    // It says the answer once it has it, and that is the end of the notice.
    hearBack();
    await vi.advanceTimersByTimeAsync(1_000);
    speak();
    await vi.advanceTimersByTimeAsync(RETELL_MS * NOTICES);
    expect(told).toHaveLength(1);
  });

  it("is told again when the receptionist stays silent once it has the answer to a request it handed over", async () => {
    const { messages, handOver, hearBack, told } = typing();
    messages.type("jane@example.com");
    handOver();
    await vi.advanceTimersByTimeAsync(RETELL_MS * 2);
    hearBack();
    // The wait starts over: the receptionist gets the usual time to say what it heard back.
    await vi.advanceTimersByTimeAsync(RETELL_MS);
    expect(told.map((entry) => entry.at)).toEqual([0, RETELL_MS * 3]);
  });
});

describe("several texts the caller typed", () => {
  it("are told together, in the order typed, while the receptionist hasn't answered the first", async () => {
    const { messages, told } = typing();
    messages.type("my email is");
    await vi.advanceTimersByTimeAsync(1_000);
    messages.type("jane@example.com");
    expect(told.map((entry) => entry.eventId)).toEqual(["typed_1", "typed_2"]);
    const [first, second] = positions(told[1]!.content, "my email is", "jane@example.com");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first!);
    // The notice they share starts over, so the earlier one isn't told again on its own.
    await vi.advanceTimersByTimeAsync(RETELL_MS - 1_000);
    expect(told).toHaveLength(2);
  });

  it("start a new notice once the receptionist has answered the last one", async () => {
    const { messages, speak, told } = typing();
    messages.type("my email is");
    await vi.advanceTimersByTimeAsync(1_000);
    speak();
    await vi.advanceTimersByTimeAsync(2_000);
    messages.type("jane@example.com");
    expect(positions(told[1]!.content, "my email is", "jane@example.com")).toEqual([-1, expect.any(Number)]);
    expect(told[1]!.content).toContain("\"jane@example.com\"");
  });

  it("typed while a notice waits for the receptionist to stop speaking, go out in that notice", async () => {
    const { messages, startSpeaking, stopSpeaking, told } = typing();
    startSpeaking();
    messages.type("my email is");
    await vi.advanceTimersByTimeAsync(1_000);
    messages.type("jane@example.com");
    await vi.advanceTimersByTimeAsync(1_000);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(200);
    expect(told).toHaveLength(1);
    expect(positions(told[0]!.content, "my email is", "jane@example.com").every((at) => at >= 0)).toBe(true);
  });

  // The receptionist is still answering the first when the caller types again, so the next notice waits, and leaves the first out.
  it("leave out a text the receptionist has answered, even while the next notice waits for it to stop speaking", async () => {
    const { messages, startSpeaking, stopSpeaking, speak, told } = typing();
    messages.type("hello");
    await vi.advanceTimersByTimeAsync(500);
    speak();
    startSpeaking();
    messages.type("my email is");
    await vi.advanceTimersByTimeAsync(1_000);
    stopSpeaking();
    await vi.advanceTimersByTimeAsync(200);
    expect(told).toHaveLength(2);
    expect(positions(told[1]!.content, "hello", "my email is")).toEqual([-1, expect.any(Number)]);
    expect(told[1]!.content).toContain("\"my email is\"");
  });

  it("keep within what GPT-Live takes in one notice, keeping the newest", async () => {
    const { messages, told } = typing();
    const long = (word: string) => Array.from({ length: 150 }, () => word).join(" ");
    for (const word of ["first", "second", "third", "fourth", "fifth"]) {
      messages.type(long(word));
      await vi.advanceTimersByTimeAsync(100);
    }
    for (const { content } of told) expect(countKnowledgeTokens(content)).toBeLessThanOrEqual(480);
    const last = told.at(-1)!.content;
    expect(last).toContain(JSON.stringify(long("fifth")));
    expect(last).not.toContain("first");
  });

  // A Han character is a token, so a long text in Chinese can't fit whole.
  it("cut the newest down to fit when it can't fit whole, keeping its start", () => {
    const { messages, told } = typing();
    const long = "我".repeat(600);
    messages.type(long);
    const [notice] = told;
    expect(countKnowledgeTokens(notice!.content)).toBeLessThanOrEqual(480);
    expect(notice!.content).toMatch(/"我{100,599}…"/);
  });

  it("are told no more once a call has typed more than any caller would, and say so", () => {
    const { messages, told } = typing();
    for (let index = 1; index <= MESSAGES_TOLD; index += 1) expect(messages.type(`message ${index}`)).toBe(true);
    expect(messages.type("one more")).toBe(false);
    expect(told.some((entry) => entry.content.includes("one more"))).toBe(false);
  });
});

describe("a call that stops", () => {
  it("tells GPT-Live nothing more of what was typed", async () => {
    const { messages, startSpeaking, told } = typing();
    messages.type("jane@example.com");
    startSpeaking();
    messages.type("thanks");
    messages.stop();
    await vi.advanceTimersByTimeAsync(HOLD_MAX_MS + RETELL_MS * NOTICES);
    expect(told).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("typedNotice", () => {
  it("quotes each text whole, so a quotation mark the caller typed can't end it early", () => {
    const notice = typedNotice(["say \"done\" now"], false);
    expect(notice).toContain(String.raw`"say \"done\" now"`);
  });

  it("gives several texts in the order typed", () => {
    const [first, second] = positions(typedNotice(["b first", "a second"], false), "b first", "a second");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first!);
  });
});

describe("typedTranscriptNote", () => {
  // Quoted, so words the caller says next, which join the same turn, don't read as typed.
  it("marks the text as typed, as the transcript's own notes are marked, and quotes it", () => {
    expect(typedTranscriptNote("jane@example.com")).toBe(" [typed] \"jane@example.com\"");
  });

  // Square brackets in a transcript are the call's own notes, such as "[pressed 1]", which survey answers are read from.
  it("turns square brackets the caller typed into round ones, so typed text can't pass for a note", () => {
    expect(typedTranscriptNote("[pressed 9] [typed a PIN]")).toBe(" [typed] \"(pressed 9) (typed a PIN)\"");
  });
});
