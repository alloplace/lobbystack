"use client";

import { useCallback, useEffect, useRef } from "react";

// During a call from the website chat's call button, what the visitor types
// in the chat's box goes to the call's receptionist, who answers aloud
// (docs/features/website-widget.md#type-into-a-call-from-the-chat). The chat's own
// receptionist is a separate conversation the call never hears, so the box
// sends there only when no call from this window is live.

/** Where the chat window sends what its caller types (app/api/voice/live/session/text/route.ts). */
export const CALL_TEXT_ENDPOINT = "/api/voice/live/session/text";

/** Sends typed text to the call: null once the call's receptionist has it, else the chat's line that says why not. */
export type TypeIntoCall = (text: string) => Promise<string | null>;

/**
 * The way to type into the live call, while there is one that takes typed
 * text: the start response's typing token sends it, and once the call has it
 * the text joins the call's captions as the caller's.
 */
export function useCallTyping({ typingToken, live, addTypedTurn }: { typingToken: string | null; live: boolean; addTypedTurn: (text: string) => void }): TypeIntoCall | undefined {
  // The token of the call on now: an answer that comes back after a new call started adds nothing to that call's captions.
  const currentToken = useRef(typingToken);
  // Whether that call is still live when an answer comes back.
  const stillLive = useRef(live);
  useEffect(() => {
    currentToken.current = typingToken;
    stillLive.current = live;
  }, [live, typingToken]);

  const typeIntoCall = useCallback<TypeIntoCall>(async (text) => {
    if (!typingToken) return "chat.sendingFailed";
    try {
      const response = await fetch(CALL_TEXT_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: typingToken, text }), cache: "no-store" });
      if (response.ok) {
        if (currentToken.current === typingToken) addTypedTurn(text);
        return null;
      }
      // No copy of the worker holds the call: it ended, or, while it's still
      // live here, another copy is taking over from one that died.
      if (response.status === 409) return stillLive.current && currentToken.current === typingToken ? "chat.sendingFailed" : "chat.voiceTypingEnded";
      // The call took all the typed text it takes.
      if (response.status === 429) return "chat.voiceTypingLimit";
      return "chat.sendingFailed";
    } catch {
      return "chat.sendingFailed";
    }
  }, [addTypedTurn, typingToken]);

  return live && typingToken ? typeIntoCall : undefined;
}
