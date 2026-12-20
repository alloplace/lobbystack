import type { AgentChannel } from "@lobbystack/agent-core";
import type { OpenLiveCall } from "@lobbystack/domain";
import { isLiveModel, isUuid, type LiveModel } from "@lobbystack/shared";

// What the admin's request to join a GPT-Live call carries
// (POST /internal/live/attach, liveCalls.ts), and how the worker reads it.

/** Where the call came from: a phone number (SIP) or a browser (WebRTC). */
export type LiveChannel = Extract<AgentChannel, "voice" | "web_voice">;

export type AttachRequest = {
  sessionId: string;
  businessId: string;
  callId: string;
  channel: LiveChannel;
  /** The call's own conversation, where messages taken on the call are filed. */
  conversationId?: string;
  callerPhone?: string;
  /**
   * The minutes the call reserved so far, absent on an unlimited plan. The
   * call ends by then unless a phone call's top-up grows them, and never runs
   * past MAX_PHONE_CALL_MS.
   */
  maxDurationMs?: number;
  /** Prospect demos only answer questions and take messages. */
  intakeOnly?: boolean;
  /** A website call's visitor and IP address digest, whose hourly package-email limits it counts (infoPackageGate.ts). */
  visitorId?: string;
  ipHash?: string;
  /**
   * A call from the website chat, whose chat window shows a package's
   * download link, so the receptionist may share one
   * (docs/features/info-packages.md#show-a-link-during-a-website-call).
   */
  links?: boolean;
  /**
   * A call from the website chat whose window also reads the web addresses
   * the receptionist shows there (callWindow.ts,
   * docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
   * Its own field, as an admin from before them sends `links` for a window
   * that shows only package links.
   */
  webLinks?: boolean;
  /**
   * A call from the website chat, whose caller may type in its window: the
   * admin hands each text to this worker (POST /internal/live/text, liveCalls.ts),
   * which tells GPT-Live (agent-core's live/typedMessages.ts).
   */
  typing?: boolean;
  /**
   * A retried webhook delivery's re-attach: the call may be under way, so
   * turns are numbered after the saved ones and a call with a transcript gets
   * no greeting.
   */
  resume?: boolean;
  /**
   * The greeting a call opened with, unless LIVE_RECORDED_GREETING is false
   * (or, for a phone call, LIVE_RECORDED_GREETING_PHONE). `play`: the
   * session's starting history has it as already said, and the worker plays
   * its recording as the call connects. Otherwise the call opened as before,
   * and the worker records it for the next one.
   */
  recordedGreeting?: { text: string; play: boolean };
  /**
   * The receptionist answering, whose view of the business's snapshot the
   * agent uses (snapshotForReceptionist): the default one when it is absent,
   * paused or archived.
   */
  receptionistId?: string;
  /**
   * Where receptionists are listings: the paused or archived listing the
   * number, sign or page belongs to, which the default answers for, so the
   * agent's view says it isn't taking questions (snapshotForReceptionist). A
   * call the worker recovers after a restart goes without it.
   */
  cameFromReceptionistId?: string;
  /**
   * The GPT-Live model the admin started the session on: LIVE_MODEL's, or
   * gpt-live-1 when OpenAI refused that one. It goes on the call's cost record
   * and in its logs. Without it, as for a recovered call, LIVE_MODEL stands in.
   */
  model?: LiveModel;
  /** Set when this worker took the call over after its owner died. Never parsed from HTTP. */
  recovery?: OpenLiveCall;
};

export function parseAttachRequest(raw: string): AttachRequest | undefined {
  const body = JSON.parse(raw) as Partial<AttachRequest>;
  if (typeof body.sessionId !== "string" || typeof body.businessId !== "string" || typeof body.callId !== "string") return undefined;
  if (body.channel !== "voice" && body.channel !== "web_voice") return undefined;
  return {
    sessionId: body.sessionId,
    businessId: body.businessId,
    callId: body.callId,
    channel: body.channel,
    ...(typeof body.conversationId === "string" ? { conversationId: body.conversationId } : {}),
    ...(typeof body.callerPhone === "string" ? { callerPhone: body.callerPhone } : {}),
    ...(typeof body.maxDurationMs === "number" && body.maxDurationMs > 0 ? { maxDurationMs: body.maxDurationMs } : {}),
    ...(body.intakeOnly === true ? { intakeOnly: true } : {}),
    ...(typeof body.visitorId === "string" && body.visitorId && body.visitorId.length <= 128 ? { visitorId: body.visitorId } : {}),
    ...(typeof body.ipHash === "string" && /^[0-9a-f]{64}$/.test(body.ipHash) ? { ipHash: body.ipHash } : {}),
    ...(body.links === true && body.channel === "web_voice" ? { links: true } : {}),
    ...(body.webLinks === true && body.channel === "web_voice" ? { webLinks: true } : {}),
    ...(body.typing === true && body.channel === "web_voice" ? { typing: true } : {}),
    ...(body.resume === true ? { resume: true } : {}),
    ...(typeof body.recordedGreeting?.text === "string" && body.recordedGreeting.text.trim() ? { recordedGreeting: { text: body.recordedGreeting.text.trim(), play: body.recordedGreeting.play === true } } : {}),
    ...(typeof body.receptionistId === "string" && isUuid(body.receptionistId) ? { receptionistId: body.receptionistId } : {}),
    ...(typeof body.cameFromReceptionistId === "string" && isUuid(body.cameFromReceptionistId) ? { cameFromReceptionistId: body.cameFromReceptionistId } : {}),
    ...(isLiveModel(body.model) ? { model: body.model } : {}),
  };
}
