// Keys a caller presses as answers, on a call that takes them: today a call
// that runs a survey with questions that offer the keypad (../surveyCall.ts).
// GPT-Live never hears a key press, so the call controller hands each press
// here, and GPT-Live is told what was pressed once the answer is whole. The
// press itself reaches the transcript as on any call.
//
// An answer is whole at once, unless another key could still belong to it, as
// 1 could be the start of 10. Then it ends at the pound key, or KEY_GAP_MS
// after the last key. The star key starts it over.
//
// GPT-Live can leave an appended instruction unspoken: it ignored 8 of 16
// greeting commands until the caller spoke (docs/voice/runtime.md). A caller
// who pressed a key and hears nothing has no reason to speak, so a notice the
// receptionist hasn't answered goes out again, NOTICES times in all, as the
// greeting command does. GPT-Live may be about to answer the first notice as
// the second arrives, so a repeated one says that it is the same press.
//
// Callers press a key as soon as they hear their choice, often while the
// receptionist is still reading the others. Words already under way would
// then pass for the answer to the notice, and one GPT-Live left unspoken
// would never go out again. So a notice waits until the receptionist has
// stopped speaking, as a wrap-up's goodbye command waits for a pause.
//
// A receptionist that has handed a request over says nothing until it has the
// answer, and that request may be what it made of the press: a survey's last
// answer has it ask for the call to be ended. Told the same press again
// meanwhile, it could hand over a second request, which puts the first one's
// answer aside and holds up the end of the call. So while a request is out a
// notice isn't told again, and the wait for the receptionist's words starts
// over, as the call's own waits for a goodbye do.

/** How keys become answers on a call, and what GPT-Live is told of them. */
export type KeypadAnswerRules = {
  /** Whether another key could still belong to the answer `keys` starts, as 1 could be the start of 10. */
  mayContinue: (keys: string) => boolean;
  /** What GPT-Live is told when the caller pressed `keys`. `again` is the same press told once more, which the words have to say. */
  notice: (keys: string, again: boolean) => string;
};

/** What taking keypad answers needs from the call. */
export type KeypadAnswerCall = {
  /** Appends a notice to GPT-Live's instructions. The call leaves it out while it is ending, being transferred or waiting to hang up. */
  tell: (content: string, eventId: string) => void;
  /** Whether the receptionist is speaking, or words it has said are still playing to the caller. */
  speaking: () => boolean;
  /** Whether the receptionist has spoken since `at`, in performance.now() time. */
  spokeSince: (at: number) => boolean;
  /** Whether the receptionist has handed a request over and is waiting for its answer, saying nothing until it comes. */
  working: () => boolean;
};

// The wait for a key that could still belong to the answer: time to press the
// 0 of a 10, without leaving a caller who pressed only 1 in a long silence.
export const KEY_GAP_MS = 3_000;
// When GPT-Live followed an appended command, it spoke within 4 seconds, so a
// notice still unanswered after this long is taken as unspoken.
export const RETELL_MS = 4_500;
export const NOTICES = 3;
// A notice waits this long at most for the receptionist to stop speaking, and
// goes out then whatever it is saying: a held notice must not be lost.
export const HOLD_MAX_MS = 20_000;
export const HOLD_POLL_MS = 200;
// No answer has more keys than this, so a caller leaning on the keypad can't grow one without end.
const MAX_KEYS = 12;
// Each notice stays in GPT-Live's context for the rest of the call. A survey
// has 20 questions at most, so a call that pressed this many answers isn't
// answering one, and is told no more: the presses still reach the transcript.
export const ANSWERS_TOLD = 60;

export class KeypadAnswers {
  private keys = "";
  private gapTimer: ReturnType<typeof setTimeout> | undefined;
  // Waits for the receptionist to stop speaking, then for its answer to the notice.
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private answers = 0;
  private told = 0;

  constructor(private readonly rules: KeypadAnswerRules, private readonly call: KeypadAnswerCall) {}

  /** Takes one key as the phone sent it: a digit, the star or the pound key. Any other key is left out. */
  press(key: string): void {
    if (key === "#") return this.answer();
    if (key !== "*" && !/^[0-9]$/.test(key)) return;
    clearTimeout(this.gapTimer);
    if (key === "*") {
      this.keys = "";
      return;
    }
    // The caller has gone on to another answer, so an earlier one isn't told again, or at all if it was still waiting.
    clearTimeout(this.noticeTimer);
    this.keys += key;
    if (this.keys.length >= MAX_KEYS || !this.rules.mayContinue(this.keys)) return this.answer();
    this.gapTimer = setTimeout(() => this.answer(), KEY_GAP_MS);
  }

  /** Stops waiting for keys and for the receptionist, when the call is over. */
  stop(): void {
    clearTimeout(this.gapTimer);
    clearTimeout(this.noticeTimer);
    this.keys = "";
  }

  // The keys so far are the answer. A newer answer replaces one the receptionist hasn't answered yet.
  private answer(): void {
    clearTimeout(this.gapTimer);
    const keys = this.keys;
    this.keys = "";
    if (!keys) return;
    clearTimeout(this.noticeTimer);
    if (++this.answers > ANSWERS_TOLD) return;
    this.tell(keys, 1);
  }

  // Tells GPT-Live once the receptionist has stopped speaking, and again if it then says nothing.
  private tell(keys: string, notice: number, dueAt = performance.now()): void {
    const now = performance.now();
    if (this.call.speaking() && now - dueAt < HOLD_MAX_MS) {
      this.noticeTimer = setTimeout(() => this.tell(keys, notice, dueAt), HOLD_POLL_MS);
      return;
    }
    this.call.tell(this.rules.notice(keys, notice > 1), `keypad_${++this.told}`);
    if (notice >= NOTICES) return;
    const retell = () => {
      if (this.call.spokeSince(now)) return;
      // Silent for a reason: it waits for the answer to a request it handed over. It gets the same time again.
      if (this.call.working()) this.noticeTimer = setTimeout(retell, RETELL_MS);
      else this.tell(keys, notice + 1);
    };
    this.noticeTimer = setTimeout(retell, RETELL_MS);
  }
}
