"use client";

import { useEffect } from "react";
import { Link as LinkIcon, Phone, PhoneOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useWebVoiceCall, type WebVoiceErrorKey, type WebVoiceTranscriptTurn } from "@lobbystack/web-voice";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CallWebLink } from "@/lib/widget-call-web-links";
import type { ChatPackageLink } from "@/lib/widget-package-links";

import { receptionistSpeech, useCallWindowLinks } from "./widget-call-links";
import { useCallTyping, type TypeIntoCall } from "./widget-call-typing";
import { PackageLinkCards } from "./widget-message-body";
import { captionTurns } from "./widget-voice";

// The website chat's call: the button under the business name that starts
// and ends it, and its captions in the chat thread, with the package links
// and web links the call showed and what the caller typed into it. The Talk
// button has its own (widget-talk-client.tsx).

/**
 * What the voice button shares with the chat: whether a call is live, its
 * captions, the package links and web links it showed, and, while it takes
 * typed text, the way to type into it (widget-call-typing.ts).
 */
export type VoiceCaptions = { live: boolean; turns: WebVoiceTranscriptTurn[]; links: ChatPackageLink[]; webLinks: CallWebLink[]; typeIntoCall?: TypeIntoCall };

export const NO_VOICE_CAPTIONS: VoiceCaptions = { live: false, turns: [], links: [], webLinks: [] };

// The chat's line when a call fails or drops. A start the call limits refused
// says so, since only waiting fixes it.
function voiceErrorMessage(errorKey: WebVoiceErrorKey | null): string {
  if (errorKey === "connectionDropped") return "chat.voiceEnded";
  if (errorKey === "rateLimited") return "chat.voiceRateLimited";
  return "chat.voiceUnavailable";
}

export function VoiceButton({ className, businessSlug, visitorId, sessionToken, parentOrigin, onStatusChange, onCaptions }: { className?: string; businessSlug: string; visitorId: string; sessionToken: string | null; parentOrigin: string | null; onStatusChange: (message: string | null) => void; onCaptions: (captions: VoiceCaptions) => void }) {
  const { t } = useTranslation("widget");
  // The iframe runs on the app's own origin, so the call starts here with the
  // widget session token and the embedding page's origin as proof of access.
  // The chat window can show the call's package links and web links under
  // its captions, and its caller can type into the call, which the Talk
  // button, on the same widget, can't.
  const { status, errorKey, remoteAudioRef, transcript, linksToken, backendAnswers, typingToken, addTypedTurn, startCall, endCall } = useWebVoiceCall({
    businessSlug,
    widgetId: "lobbystack-widget",
    getStartPayload: async () => ({ visitorId, links: "chat" }),
    getHeaders: () => ({ ...(sessionToken ? { authorization: `Bearer ${sessionToken}` } : {}), ...(parentOrigin ? { "x-widget-parent-origin": parentOrigin } : {}) }),
  });

  useEffect(() => {
    if (status === "connected") onStatusChange(null);
    if (status === "error") onStatusChange(voiceErrorMessage(errorKey));
  }, [errorKey, onStatusChange, status]);

  const { links, webLinks } = useCallWindowLinks({ linksToken, live: status === "connected", backendAnswers, receptionistSpeech: receptionistSpeech(transcript) });
  const typeIntoCall = useCallTyping({ typingToken, live: status === "connected", addTypedTurn });

  useEffect(() => {
    onCaptions({ live: status === "connected", turns: transcript, links, webLinks, ...(typeIntoCall ? { typeIntoCall } : {}) });
  }, [links, onCaptions, status, transcript, typeIntoCall, webLinks]);

  const active = status === "requesting_microphone" || status === "connecting" || status === "connected";
  // A labelled button the width of the chat, under the business name, so calling is as easy to find as typing.
  return (
    <>
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      {active ? (
        <Button variant="destructive" size="lg" className={className} onClick={() => void endCall()}><PhoneOff />{t("chat.voiceEnd")}</Button>
      ) : (
        <Button size="lg" className={className} title={t("chat.voiceButton")} onClick={() => void startCall()} disabled={status === "ending"}><Phone />{t("chat.voiceStart")}</Button>
      )}
    </>
  );
}

// Live captions of a widget voice call, in the chat thread, with the package
// links the call showed as cards under them, then its web links, each with
// its whole address. They stay after the call ends, until the next call
// starts, and aren't kept on reload.
export function VoiceTranscript({ captions, color, onColor, t }: { captions: VoiceCaptions; color: string; onColor: string; t: (key: string) => string }) {
  const turns = captionTurns(captions.turns);
  return (
    <section className="flex flex-col gap-3" aria-label={t("chat.voiceTranscript")}>
      <p className="flex items-center justify-center gap-2 text-xs font-medium text-zinc-500">
        {t("chat.voiceTranscript")}
        {captions.live ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-red-600">
            <span className="size-1.5 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
            {t("chat.voiceLive")}
          </span>
        ) : null}
      </p>
      {captions.live && turns.length === 0 ? <p className="text-center text-xs text-zinc-400">{t("chat.voiceConnected")}</p> : null}
      {turns.map((turn, index) => (
        <div key={index} className={cn("flex", turn.speaker === "caller" ? "justify-end" : "justify-start")}>
          <p dir="auto" className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap", turn.speaker === "caller" ? "rounded-br-sm" : "rounded-bl-sm bg-zinc-100")} style={turn.speaker === "caller" ? { backgroundColor: color, color: onColor } : undefined}>
            {turn.text.trim()}
          </p>
        </div>
      ))}
      {captions.links.length ? (
        <div className="flex justify-start">
          <div className="max-w-[85%] rounded-2xl rounded-bl-sm bg-zinc-100 p-2 text-sm">
            <PackageLinkCards links={captions.links} className="" />
          </div>
        </div>
      ) : null}
      {captions.webLinks.length ? (
        <div className="flex justify-start">
          <CallWebLinks links={captions.webLinks} t={t} />
        </div>
      ) : null}
    </section>
  );
}

// The web links a call showed, each with what the page is and its whole
// address, which a long one wraps, opening in a new tab as a chat's links do
// (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
function CallWebLinks({ links, t }: { links: CallWebLink[]; t: (key: string) => string }) {
  return (
    <ul className="flex max-w-[85%] flex-col gap-2 rounded-2xl rounded-bl-sm bg-zinc-100 px-3 py-2 text-sm wrap-anywhere" aria-label={t("chat.callWebLinks")}>
      {links.map((link) => (
        <li key={link.url} className="flex items-start gap-2">
          <LinkIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-zinc-600" />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">{link.label}</span>
            <a className="underline underline-offset-2" href={link.url} rel="noreferrer noopener" target="_blank">
              {link.url}<span className="sr-only"> ({t("chat.opensInNewTab")})</span>
            </a>
          </span>
        </li>
      ))}
    </ul>
  );
}
