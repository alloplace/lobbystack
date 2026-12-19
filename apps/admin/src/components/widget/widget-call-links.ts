"use client";

import { useEffect, useRef, useState } from "react";

import { readCallWebLinks, type CallWebLink } from "@/lib/widget-call-web-links";
import { readCallPackageLinks, type ChatPackageLink } from "@/lib/widget-package-links";

// A call from the website chat's call button can show links in the chat
// window, under the call's captions: an info package's download link
// (docs/features/info-packages.md#show-a-link-during-a-website-call) and a
// web address the business gave
// (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
// The worker keeps them while the call goes on, so the window reads the
// call's links from the server with the start response's token: when the
// call connects, after each answer the backend adds to the call (one may be
// a link), every 10 seconds in case one went unseen, and once after the call
// ends, as the receptionist may share one just before it hangs up.

/** Where the chat window reads a call's links (app/api/voice/live/session/links/route.ts). */
export const CALL_LINKS_ENDPOINT = "/api/voice/live/session/links";
export const CALL_LINKS_POLL_MS = 10_000;

/** What a call showed in the chat window: its package links, as cards, and its web links. */
export type CallWindowLinks = { links: ChatPackageLink[]; webLinks: CallWebLink[] };

const NONE: CallWindowLinks = { links: [], webLinks: [] };

/** The links a call showed: none until it shows one, and a new call's replace the last call's. */
export function useCallWindowLinks({ linksToken, live, backendAnswers }: { linksToken: string | null; live: boolean; backendAnswers: number }): CallWindowLinks {
  const [shown, setShown] = useState<CallWindowLinks>(NONE);
  // Whether the call with this token has connected: until it does, it has no link to read.
  const connectedRef = useRef(false);

  useEffect(() => {
    connectedRef.current = false;
    setShown(NONE);
  }, [linksToken]);

  useEffect(() => {
    if (!linksToken) return;
    if (live) connectedRef.current = true;
    else if (!connectedRef.current) return;
    let stopped = false;
    const read = async () => {
      try {
        const response = await fetch(CALL_LINKS_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: linksToken }), cache: "no-store" });
        if (!response.ok || stopped) return;
        const body: unknown = await response.json();
        const links = readCallPackageLinks(body, window.location.origin);
        const webLinks = readCallWebLinks(body);
        // An answer without one of the lists keeps what the window shows of it.
        if (!stopped && (links || webLinks)) setShown((current) => ({ links: links ?? current.links, webLinks: webLinks ?? current.webLinks }));
      } catch {
        // The next read tries again; the links shown stay.
      }
    };
    void read();
    if (!live) return () => { stopped = true; };
    const timer = window.setInterval(() => void read(), CALL_LINKS_POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [linksToken, live, backendAnswers]);

  return shown;
}
