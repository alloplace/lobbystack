"use client";

import { useEffect, useRef, useState } from "react";

import { readCallPackageLinks, type ChatPackageLink } from "@/lib/widget-package-links";

// A call from the website chat's call button can show an info package's
// download link in the chat window, under the call's captions
// (docs/features/info-packages.md#show-a-link-during-a-website-call). The
// worker saves the link while the call goes on, so the window reads the
// call's links from the server with the start response's token: when the
// call connects, after each answer the backend adds to the call (one may be
// a link), every 10 seconds in case one went unseen, and once after the call
// ends, as the receptionist may share one just before it hangs up.

/** Where the chat window reads a call's links (app/api/voice/live/session/links/route.ts). */
export const CALL_LINKS_ENDPOINT = "/api/voice/live/session/links";
export const CALL_LINKS_POLL_MS = 10_000;

/** The links a call showed: none until it shows one, and a new call's replace the last call's. */
export function useCallPackageLinks({ linksToken, live, backendAnswers }: { linksToken: string | null; live: boolean; backendAnswers: number }): ChatPackageLink[] {
  const [links, setLinks] = useState<ChatPackageLink[]>([]);
  // Whether the call with this token has connected: until it does, it has no link to read.
  const connectedRef = useRef(false);

  useEffect(() => {
    connectedRef.current = false;
    setLinks([]);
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
        const next = readCallPackageLinks(await response.json(), window.location.origin);
        if (next && !stopped) setLinks(next);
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

  return links;
}
