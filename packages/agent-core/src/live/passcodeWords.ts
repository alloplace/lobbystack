import { CONTACT_PASSCODE_MIN_LENGTH } from "@lobbystack/shared";

import type { KeypadPasscodeOutcome } from "../tools";

// What GPT-Live hears, and the next request sees, about a PIN the caller types
// on the phone's keypad. The call controller takes the keys and checks the PIN
// (callController.ts#collectPasscode); these are its words.

// What GPT-Live hears once the caller has typed a PIN, since it never hears key presses.
export function passcodeCommand(outcome: KeypadPasscodeOutcome): string {
  if (outcome.status === "accepted") return "The caller typed their PIN on the keypad and it was accepted. In the language of the conversation, tell them briefly, then ask whether to go ahead with the change they asked for.";
  if (outcome.status === "retry") {
    const left = outcome.attemptsLeft;
    return `The PIN the caller typed on the keypad didn't match${left ? `, and they have ${left} more ${left === 1 ? "try" : "tries"}` : ""}. In the language of the conversation, tell them briefly and ask them to type it again, then press the pound key.`;
  }
  return ["The PIN the caller typed on the keypad wasn't accepted.", outcome.reason ?? "", "In the language of the conversation, tell them briefly and offer to pass their request to the team."].filter(Boolean).join(" ");
}

// What GPT-Live hears, and the next request sees, when the keypad stops taking
// a PIN the caller didn't finish. GPT-Live was told to wait quietly, so without
// it the call would sit silent. The conversation may have moved on meanwhile.
// Another try needs the backend to start the keypad again.
export const PASSCODE_STOPPED = "The keypad stopped taking the PIN after a minute without a key press. If you're still waiting for the caller to type it, tell them briefly in the language of the conversation and ask whether they want to try again; if they do, delegate to the backend to start the keypad again before you ask for the PIN. If the conversation has moved on, don't bring it up.";
// What GPT-Live hears when the caller presses the pound key before typing as
// many digits as the shortest PIN has. It isn't checked, so it uses no try.
export const PASSCODE_TOO_SHORT = `The caller pressed the pound key after fewer than ${CONTACT_PASSCODE_MIN_LENGTH} digits, and every PIN is at least that long, so it wasn't checked and used none of their tries. In the language of the conversation, ask them briefly to type their whole PIN again, then press the pound key.`;
export const PASSCODE_STOPPED_RESULT = { ok: false, reason: "The keypad stopped taking the PIN after a minute without a key press. If the caller wants to try again, verify the appointment again, then start the check again with requestKeypadPasscode." };
