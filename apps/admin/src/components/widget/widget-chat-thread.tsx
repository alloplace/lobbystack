"use client";

import { Fragment, useMemo, useState } from "react";
import type { UIMessage } from "ai";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { VoiceTranscript, type VoiceCaptions } from "./widget-chat-call";
import { WidgetMessageBody } from "./widget-message-body";

// The website chat's thread: its messages, and the captions of the call from
// its call button, in the order they happened.

type WidgetMessageMetadata = {
  automationState?: "ai_active" | "human_handoff";
  /** The receptionist asked the team to join, and the chat waits for them. */
  waitingForTeam?: boolean;
  /** A team member wrote this message, with their first name when they have one. */
  fromTeam?: boolean;
  teamMemberName?: string | null;
};
export type WidgetMessage = UIMessage<WidgetMessageMetadata>;

export function messageText(message: WidgetMessage): string {
  return message.parts.filter((part): part is Extract<WidgetMessage["parts"][number], { type: "text" }> => part.type === "text").map((part) => part.text).join("");
}

type ThreadEntry = {
  message: WidgetMessage;
  /** The first name of the team member who wrote the message, when they have one. */
  teamMemberName: string | null;
  /** The first team message after the receptionist's: someone from the team joined the chat. */
  joined: boolean;
  /** Where the speaker changes to a team member, their name goes above the message. */
  showName: boolean;
};

/**
 * The messages the thread shows, with who from the team wrote them. A reply
 * with no text, which is all the chat sends back while the team has it, isn't
 * shown, unless it's still streaming.
 */
export function threadEntries(messages: WidgetMessage[], streamingMessageId: string | null): ThreadEntry[] {
  let teamHasChat = false;
  let previousSpeaker: string | null = null;
  return messages.flatMap((message) => {
    if (message.role === "assistant" && !messageText(message).trim() && message.id !== streamingMessageId) return [];
    const fromTeam = message.role === "assistant" && message.metadata?.fromTeam === true;
    const name = fromTeam ? message.metadata?.teamMemberName ?? null : null;
    const speaker = fromTeam ? `team:${name ?? ""}` : message.role;
    const entry = { message, teamMemberName: name, joined: fromTeam && !teamHasChat, showName: fromTeam && speaker !== previousSpeaker };
    if (message.role === "assistant") teamHasChat = fromTeam;
    previousSpeaker = speaker;
    return [entry];
  });
}

/**
 * The chat's messages and the captions of its last call, in the order they
 * happened: the messages from before the call, the call, then the messages
 * after it, such as what the visitor sends once the call ends
 * (docs/features/website-widget.md#type-into-a-call-from-the-chat). The captions stay
 * until the next call connects, which puts its own below the messages so far.
 * `captions` is null while no call's captions show, and `replyPending` while
 * the chat's receptionist writes its reply to the visitor's last message.
 */
export function ChatThread({ messages, streamingMessageId, captions, replyPending, color, onColor }: { messages: WidgetMessage[]; streamingMessageId: string | null; captions: VoiceCaptions | null; replyPending: boolean; color: string; onColor: string }) {
  const { t } = useTranslation("widget");
  const entries = useMemo(() => threadEntries(messages, streamingMessageId), [messages, streamingMessageId]);
  // How many messages the chat had when the call connected. A chat that
  // started over since, as one does after a day without messages, has had
  // every message it has now after the call.
  const [call, setCall] = useState({ live: false, after: 0 });
  const live = captions?.live === true;
  if (live !== call.live || messages.length < call.after) setCall({ live, after: live && !call.live ? messages.length : Math.min(call.after, messages.length) });
  const later = new Set(messages.slice(call.after));
  const split = captions ? entries.findIndex((entry) => later.has(entry.message)) : -1;

  const shown = (entry: ThreadEntry) => {
    const { message, teamMemberName, joined, showName } = entry;
    return (
      <Fragment key={message.id}>
        {joined ? <p className="text-center text-xs text-zinc-500">{teamMemberName ? t("chat.teamJoined", { name: teamMemberName }) : t("chat.teamJoinedNoName")}</p> : null}
        <div className={cn("flex flex-col gap-1", message.role === "user" ? "items-end" : "items-start")}>
          {showName ? <span className="px-1 text-xs font-medium text-zinc-500">{teamMemberName ?? t("chat.teamLabel")}</span> : null}
          {/* A long web address wraps instead of pushing the thread sideways. */}
          <div className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-sm wrap-anywhere", message.role === "user" ? "rounded-br-sm" : "rounded-bl-sm bg-zinc-100")} style={message.role === "user" ? { backgroundColor: color, color: onColor } : undefined}>
            <WidgetMessageBody content={messageText(message)} pending={streamingMessageId === message.id} reply={message.role === "assistant"} />
          </div>
        </div>
      </Fragment>
    );
  };

  return (
    <>
      {(split < 0 ? entries : entries.slice(0, split)).map(shown)}
      {captions ? <VoiceTranscript captions={captions} color={color} onColor={onColor} t={t} /> : null}
      {split < 0 ? null : entries.slice(split).map(shown)}
      {replyPending ? <div className="flex justify-start"><div className="rounded-2xl rounded-bl-sm bg-zinc-100 px-3 py-2 text-sm text-zinc-400">{t("chat.pendingLabel")}</div></div> : null}
    </>
  );
}
