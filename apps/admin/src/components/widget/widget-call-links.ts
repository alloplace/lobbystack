"use client";

import { useEffect, useRef, useState } from "react";
import type { WebVoiceTranscriptTurn } from "@lobbystack/web-voice";

import { readCallWebLinks, type CallWebLink } from "@/lib/widget-call-web-links";
import { readCallPackageLinks, type ChatPackageLink } from "@/lib/widget-package-links";

// A call from the website chat's call button can show links in the chat
// window, under the call's captions: an info package's download link
// (docs/features/info-packages.md#show-a-link-during-a-website-call) and a
// web address the business gave
// (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
// The worker keeps them while the call goes on, so the window reads the
// call's links from the server with the start response's token: when the
// call connects, as the receptionist speaks, after each answer the backend
// adds to the call that the window hears of, every 10 seconds in case one
// went unseen, and once after the call ends, as the receptionist may share
// one just before it hangs up.
//
// The receptionist's words are what the window can count on. GPT-Live
// acknowledges an answer the worker adds (session.commentary.appended) to
// the worker, and on a 12-19 call on a test deployment the window showed a
// link only on a later read, after the caller had asked for it three times.
// The worker keeps a link before it answers, and the receptionist says it's
// there only after the answer, so a read made while the receptionist speaks
// finds it: at most every 1.5 seconds while the receptionist's captions
// grow, and once 1.5 seconds after the last read when more words came
// meanwhile.

/** Where the chat window reads a call's links (app/api/voice/live/session/links/route.ts). */
export const CALL_LINKS_ENDPOINT = "/api/voice/live/session/links";
export const CALL_LINKS_POLL_MS = 10_000;
/** While the receptionist speaks, the window reads the call's links at most this often. */
export const CALL_LINKS_SPEECH_MS = 1_500;
/** A read the network holds up longer than this is given up, so the reads asked for after it run. */
export const CALL_LINKS_TIMEOUT_MS = 5_000;

/** What a call showed in the chat window: its package links, as cards, and its web links. */
export type CallWindowLinks = { links: ChatPackageLink[]; webLinks: CallWebLink[] };

const NONE: CallWindowLinks = { links: [], webLinks: [] };

/**
 * How much the receptionist has said on the call so far, as its captions
 * show it: the window reads the call's links as this grows. The greeting's
 * recording, whose words come at once from the start response, doesn't
 * count, nor do the caller's words, spoken or typed.
 */
export function receptionistSpeech(turns: readonly WebVoiceTranscriptTurn[]): number {
  return turns.reduce((count, turn) => (turn.speaker === "assistant" && !turn.recorded ? count + turn.text.length : count), 0);
}

type CallLinkReads = { now: () => void; soon: () => void; stop: () => void };

/**
 * One call's reads of its links, one at a time, so their answers show in the
 * order they were asked: a read asked for while one is under way follows it,
 * and one under way for 5 seconds is given up. `soon` reads now, unless the
 * last read began under 1.5 seconds ago, and then once those 1.5 seconds
 * pass, however the device's clock moves meanwhile. Nothing shows once it
 * stopped, and stopping drops the read under way.
 */
function callLinkReads(token: string, show: (update: (current: CallWindowLinks) => CallWindowLinks) => void): CallLinkReads {
  let stopped = false;
  let reading = false;
  let again = false;
  let lastRead = Number.NEGATIVE_INFINITY;
  let later: number | undefined;
  let inFlight: AbortController | undefined;
  const read = async () => {
    if (stopped) return;
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    lastRead = Date.now();
    const controller = new AbortController();
    inFlight = controller;
    const giveUp = window.setTimeout(() => controller.abort(), CALL_LINKS_TIMEOUT_MS);
    try {
      const response = await fetch(CALL_LINKS_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }), cache: "no-store", signal: controller.signal });
      if (response.ok && !stopped) {
        const body: unknown = await response.json();
        const links = readCallPackageLinks(body, window.location.origin);
        const webLinks = readCallWebLinks(body);
        // An answer without one of the lists keeps what the window shows of it.
        if (!stopped && (links || webLinks)) show((current) => ({ links: links ?? current.links, webLinks: webLinks ?? current.webLinks }));
      }
    } catch {
      // Failed or given up: the next read tries again, and the links shown stay.
    } finally {
      window.clearTimeout(giveUp);
      inFlight = undefined;
      reading = false;
      if (again) {
        again = false;
        void read();
      }
    }
  };
  return {
    now: () => void read(),
    soon: () => {
      if (stopped || later !== undefined) return;
      // A clock set back never makes the wait longer than 1.5 seconds.
      const wait = Math.min(CALL_LINKS_SPEECH_MS, lastRead + CALL_LINKS_SPEECH_MS - Date.now());
      if (wait <= 0) return void read();
      later = window.setTimeout(() => {
        later = undefined;
        void read();
      }, wait);
    },
    stop: () => {
      stopped = true;
      if (later !== undefined) window.clearTimeout(later);
      inFlight?.abort();
    },
  };
}

/** The links a call showed: none until it shows one, and a new call's replace the last call's. */
export function useCallWindowLinks({ linksToken, live, backendAnswers, receptionistSpeech: spoken }: { linksToken: string | null; live: boolean; backendAnswers: number; receptionistSpeech: number }): CallWindowLinks {
  const [shown, setShown] = useState<CallWindowLinks>(NONE);
  // Whether the call with this token has connected: until it does, it has no link to read.
  const connectedRef = useRef(false);
  // The live call's reads, which its backend's answers and the receptionist's words ask for.
  const readsRef = useRef<CallLinkReads | null>(null);
  const answersRef = useRef(backendAnswers);
  const spokenRef = useRef(spoken);

  useEffect(() => {
    connectedRef.current = false;
    setShown(NONE);
  }, [linksToken]);

  useEffect(() => {
    if (!linksToken) return;
    if (live) connectedRef.current = true;
    else if (!connectedRef.current) return;
    const reads = callLinkReads(linksToken, setShown);
    reads.now();
    if (!live) return () => reads.stop();
    readsRef.current = reads;
    const timer = window.setInterval(reads.now, CALL_LINKS_POLL_MS);
    return () => {
      readsRef.current = null;
      window.clearInterval(timer);
      reads.stop();
    };
  }, [linksToken, live]);

  useEffect(() => {
    if (backendAnswers === answersRef.current) return;
    answersRef.current = backendAnswers;
    readsRef.current?.now();
  }, [backendAnswers]);

  useEffect(() => {
    const more = spoken > spokenRef.current;
    spokenRef.current = spoken;
    if (more) readsRef.current?.soon();
  }, [spoken]);

  return shown;
}
