"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Phone, PhoneOff, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AuraVoiceOrb, useWebVoiceCall, type WebVoiceCall, type WebVoiceErrorKey, type WebVoiceTranscriptTurn, type WebVoiceWidgetStatus } from "@lobbystack/web-voice";

import { cn } from "@/lib/utils";

import { useTalkSession, type TalkCommand } from "./widget-talk-session";
import { captionTurns, readableOn } from "./widget-voice";

export type TalkLayout = "float" | "inline" | "card";
export type TalkPosition = "bottom-left" | "bottom-center" | "bottom-right";

const DEFAULT_COLOR = "#0f766e";
// The call's card at its widest, and the room it leaves around it in the page's
// corner: the loader keeps the frame 24 pixels from the window's edges.
const CARD_WIDTH = 360;
const CARD_MARGIN = 48;

// The frame shows nothing of its own: around the button and the card, the
// website, or the page's own element, shows through. It stays light, since a
// frame whose colour scheme differs from its page's gets an opaque backdrop,
// and it never scrolls or keeps room for a scroll bar, which would push the
// button out of its corner.
const FRAME_STYLE = ":root{color-scheme:light!important;background:transparent!important;overflow:hidden!important;scrollbar-gutter:auto!important}body{background:transparent!important;min-height:0!important}";

/** The words for a call that failed or was cut off. */
export function talkErrorKey(errorKey: WebVoiceErrorKey | null): string {
  switch (errorKey) {
    case "microphoneBlocked":
    case "microphoneNotFound":
    case "microphoneInUse":
      return `talk.errors.${errorKey}`;
    case "browserNoMicrophone":
    case "browserNoWebRtc":
      return "talk.errors.browser";
    case "rateLimited":
      return "talk.errors.rateLimited";
    case "connectionDropped":
      return "talk.errors.dropped";
    default:
      return "talk.errors.unavailable";
  }
}

function statusKey(status: WebVoiceWidgetStatus): string | null {
  if (status === "requesting_microphone") return "talk.waitingForMicrophone";
  if (status === "connecting") return "talk.connecting";
  if (status === "connected") return "talk.live";
  if (status === "ending") return "talk.ending";
  return null;
}

/**
 * The Talk button's frame, `/embed/<key>?mode=talk`: a button that starts a
 * call with the receptionist in the browser, as the dashboard's Test call
 * does, and the call's card in its place while the call is on. In a corner of
 * a website (`float`) the loader sizes the frame to what it shows; in the
 * page's own element (`inline`) it follows the height. There, `card` shows
 * the call's card from the start, ready for a call, as a business's public
 * page does.
 */
export function WidgetTalkClient({ initialColor, layout, position = "bottom-right" }: { initialColor?: string | undefined; layout: TalkLayout; position?: TalkPosition }) {
  const { t } = useTranslation("widget");
  const [expanded, setExpanded] = useState(false);
  const commandRef = useRef<(command: TalkCommand) => void>(() => undefined);
  const onCommand = useCallback((command: TalkCommand) => commandRef.current(command), []);
  const talk = useTalkSession(onCommand);
  const { expire, prepare } = talk;
  // The iframe runs on the app's own origin, so the call starts here with the
  // widget session token and the embedding page's origin as proof of access.
  const call = useWebVoiceCall({
    businessSlug: talk.config?.businessSlug ?? "",
    widgetId: "lobbystack-widget",
    getStartPayload: talk.startPayload,
    getHeaders: talk.headers,
    onEvent: (event, properties) => {
      if (event === "error" && properties.reason === "widget_session_invalid") expire();
    },
  });
  const color = initialColor ?? DEFAULT_COLOR;
  const onColor = readableOn(color);
  const live = call.isCallActive || call.status === "requesting_microphone";
  // The card in a page's own element is always there; elsewhere the button opens it.
  const card = layout === "card";
  const showCard = expanded || card;
  // Until its settings are in, the page's own placeholder covers the card.
  const loading = card && !talk.config && !talk.problem;

  // The press reaches this frame, which lets it use the microphone and play the receptionist's voice.
  const start = async () => {
    setExpanded(true);
    talk.prepare();
    await call.startCall();
  };
  const close = () => {
    void call.forceEndCall();
    setExpanded(false);
  };

  // The site's own buttons, through the loader's LobbyStack.open, close and toggle.
  useEffect(() => {
    commandRef.current = (command) => {
      if (command === "close" || (command === "toggle" && expanded)) close();
      else if (live) setExpanded(true);
      else void start();
    };
  });

  // The card names the business and says whether calls are recorded from the start, so it reads the widget's settings as it loads, as the chat does.
  useEffect(() => {
    if (card) prepare();
  }, [card, prepare]);

  // Back to the button once the call ends, as the dashboard's Test call closes. A call that failed keeps its card, which says why.
  const wasLiveRef = useRef(false);
  useEffect(() => {
    if (wasLiveRef.current && (call.status === "ending" || call.status === "ended")) setExpanded(false);
    wasLiveRef.current = live;
  }, [live, call.status]);

  // Leaving or reloading the page hangs the call up, so the loader asks the visitor first.
  useEffect(() => {
    window.parent?.postMessage({ type: "leave-warning", enabled: call.isCallActive }, "*");
  }, [call.isCallActive]);

  // The loader sizes the frame to what it shows, and follows each change of size.
  const contentRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    const report = () => {
      const { width, height } = element.getBoundingClientRect();
      window.parent?.postMessage({ type: "talk-layout", state: showCard ? (loading ? "loading" : "card") : "button", width: Math.ceil(width), height: Math.ceil(height) }, "*");
    };
    report();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [showCard, loading]);

  const space = talk.space;
  const cardStyle: CSSProperties | undefined = layout === "float"
    ? { width: Math.max(240, Math.min(CARD_WIDTH, (space?.width ?? CARD_WIDTH + CARD_MARGIN) - CARD_MARGIN)), maxHeight: Math.max(320, (space?.height ?? 720) - CARD_MARGIN) }
    : undefined;
  const message = talk.problem ? t(talk.problem) : call.status === "error" ? t(talkErrorKey(call.errorKey)) : statusKey(call.status) ? t(statusKey(call.status)!) : "";
  // The card waiting in a page's element names no one until the settings say who answers.
  const title = talk.config?.config?.title || talk.config?.business?.name || (card ? "" : t("talk.button"));
  const align = position === "bottom-left" ? "justify-start" : position === "bottom-center" ? "justify-center" : "justify-end";

  return (
    <main className={layout === "float" ? cn("flex h-dvh w-full items-end", align) : "flex w-full flex-col items-start"}>
      <style>{FRAME_STYLE}</style>
      {/* In the corner the frame starts at the button's size, so what it shows keeps its own width (flex-none) rather than the frame's, and the loader then sizes the frame to it. */}
      <div ref={contentRef} className={!showCard ? "inline-flex flex-none" : layout === "float" ? "flex flex-none" : card ? "flex w-full" : "flex w-full max-w-[420px]"} style={expanded ? cardStyle : undefined}>
        {showCard ? (
          <TalkCard
            call={{ ...call, startCall: start }}
            title={title}
            message={message}
            failed={Boolean(talk.problem) || call.status === "error"}
            live={live}
            notice={talk.config ? talk.config.recordingNotice !== false : false}
            color={color}
            onColor={onColor}
            onClose={expanded ? close : undefined}
            startLabel={expanded ? t("talk.callAgain") : t("talk.button")}
            turns={expanded ? call.transcript : []}
            edge={card ? "round" : layout === "inline" ? "border" : "none"}
          />
        ) : (
          <button type="button" onClick={() => void start()} className="inline-flex h-[52px] cursor-pointer items-center gap-2.5 rounded-full px-6 text-base font-semibold whitespace-nowrap transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current" style={{ backgroundColor: color, color: onColor }}>
            <Phone aria-hidden="true" className="size-5 flex-none" />
            {t("talk.button")}
          </button>
        )}
      </div>
    </main>
  );
}

type TalkCardProps = {
  call: WebVoiceCall;
  title: string;
  message: string;
  failed: boolean;
  live: boolean;
  /** Whether to say that calls are answered by an AI and recorded, as the call itself does. */
  notice: boolean;
  color: string;
  onColor: string;
  /** Closes the call's card; none for the card that waits in a page's element, with no call to close. */
  onClose?: (() => void) | undefined;
  /** What the button that starts a call says: Talk to us, or Call again once one has failed. */
  startLabel: string;
  /** The words to caption: the call's own, never the last call's on the card that waits for the next. */
  turns: readonly WebVoiceTranscriptTurn[];
  /**
   * In a corner the loader draws the card's edge. In a page's element the card
   * that opens from the button draws a border beside the page's own content,
   * and the card that is there from the start its own round corners.
   */
  edge: "none" | "border" | "round";
};

/** The call, in the button's place: who answers, the receptionist's aura, what's happening, the captions and the way out. */
function TalkCard({ call, title, message, failed, live, notice, color, onColor, onClose, startLabel, turns, edge }: TalkCardProps) {
  const { t } = useTranslation("widget");
  const busy = call.status === "requesting_microphone" || call.status === "connecting";
  const buttonLabel = live ? t("talk.hangUp") : busy ? t("talk.connecting") : startLabel;
  return (
    <section aria-label={title || t("talk.button")} className={cn("flex w-full flex-col overflow-y-auto bg-white text-zinc-900", edge === "border" && "rounded-[20px] border border-zinc-200", edge === "round" && "rounded-[20px]")}>
      <header className="flex items-center gap-3 px-4 pt-3.5">
        <span aria-hidden="true" className="flex size-8 flex-none items-center justify-center rounded-full" style={{ backgroundColor: color, color: onColor }}>
          <Phone className="size-4" />
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
        {onClose ? (
          <button type="button" onClick={onClose} aria-label={t("talk.close")} className="flex size-8 flex-none cursor-pointer items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-zinc-900">
            <X aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </header>
      <div className="mx-auto w-[200px] flex-none">
        <AuraVoiceOrb call={call} statusLabel={message} buttonLabel={buttonLabel} auraTone="light" />
      </div>
      <p className={cn("min-h-5 px-5 text-center text-sm font-medium", failed ? "text-red-600" : "text-zinc-700")}>{message}</p>
      <TalkCaptions turns={turns} color={color} onColor={onColor} />
      <div className="flex justify-center px-5 pt-3">
        {live || call.status === "ending" ? (
          <button type="button" onClick={() => void call.endCall()} disabled={call.status === "ending"} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-60">
            <PhoneOff aria-hidden="true" className="size-4" />
            {t("talk.hangUp")}
          </button>
        ) : (
          <button type="button" onClick={() => void call.startCall()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full px-5 text-sm font-semibold hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900" style={{ backgroundColor: color, color: onColor }}>
            <Phone aria-hidden="true" className="size-4" />
            {startLabel}
          </button>
        )}
      </div>
      <p className="px-5 pt-3 pb-4 text-center text-xs text-zinc-500">{notice ? t("chat.voiceRecorded") : null}</p>
    </section>
  );
}

/**
 * The call's latest words, as they are spoken. The box keeps one height, the
 * newest words at its foot and the oldest fading out at its top, so the card
 * never changes size while people talk. They aren't kept after the call.
 */
function TalkCaptions({ turns, color, onColor }: { turns: readonly WebVoiceTranscriptTurn[]; color: string; onColor: string }) {
  const { t } = useTranslation("widget");
  const shown = captionTurns(turns).slice(-3);
  return (
    <div role="log" aria-label={t("chat.voiceTranscript")} className="mx-4 mt-3 flex h-[88px] flex-none flex-col justify-end gap-1.5 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_28px)]">
      {shown.map((turn, index) => (
        <p key={index} dir="auto" className={cn("max-w-[85%] flex-none rounded-2xl px-3 py-1.5 text-[13px] leading-5 whitespace-pre-wrap", turn.speaker === "caller" ? "self-end rounded-br-sm" : "self-start rounded-bl-sm bg-zinc-100")} style={turn.speaker === "caller" ? { backgroundColor: color, color: onColor } : undefined}>
          {turn.text.trim()}
        </p>
      ))}
    </div>
  );
}
