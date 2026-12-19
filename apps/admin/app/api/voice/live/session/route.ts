import { NextResponse } from "next/server";
import { APIError } from "openai";

import { websiteCallShowsPackageLinks } from "@lobbystack/agent-core/infoPackages";
import { buildBrowserSessionConfig } from "@lobbystack/agent-core/live/session";
import { finishLiveCall, getWebVoiceBillingAllowance, recordAiTrace, recordProspectDemoCallError, recordProspectDemoCallStarted, recordVoiceSnapshotLoaded, startLiveWebCall } from "@lobbystack/domain";
import { withLiveModelFallback } from "@lobbystack/shared";
import { addToCallContext, logEvent, withCallContext } from "@lobbystack/telemetry/node";
import { asApiResponse, readJson } from "@/lib/api-helpers";
import { loadValidReceptionistSnapshot } from "@/lib/business-snapshot";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { recordedGreetingFor } from "@/lib/live-greeting";
import { attachWorkerToLiveSession, endLiveBrowserSession, getLiveClient, requireLivePrototype } from "@/lib/live-prototype";
import { callLinksToken, callTypingToken, LIVE_WEB_CALL_WIDGET_IDS, liveSessionEndToken, publicCallCorsHeaders, resolveLiveWebCallAccess, type LiveWebCallRequest } from "@/lib/live-web-call";
import { startCallSurveyResponse } from "@/lib/survey-response";
import { requestIpHash } from "@/lib/widget-keys";
import { enforceWebVoiceRateLimits } from "@/lib/web-voice-policy";


const WEBRTC_CREATION_SECONDS = 15;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SDP_BYTES = 64 * 1024;

function parse(body: unknown): LiveWebCallRequest | undefined {
  if (!body || typeof body !== "object") return undefined;
  const value = body as Record<string, unknown>;
  const text = (key: string, max = 2_048) => typeof value[key] === "string" && value[key].length <= max && value[key].trim() ? value[key].trim() : undefined;
  // An SDP must keep its trailing line break, so it is never trimmed.
  const sdp = typeof value.sdp === "string" && value.sdp.trim() && value.sdp.length <= MAX_SDP_BYTES ? value.sdp : undefined;
  const widgetId = text("widgetId", 128);
  if (!sdp || !widgetId || !(LIVE_WEB_CALL_WIDGET_IDS as readonly string[]).includes(widgetId)) return undefined;
  const optional = { businessSlug: text("businessSlug", 128), visitorId: text("visitorId", 128), pageUrl: text("pageUrl"), prospectDemoToken: text("prospectDemoToken", 512), receptionistId: text("receptionistId", 64), links: value.links === "chat" ? "chat" as const : undefined };
  return { sdp, widgetId, ...Object.fromEntries(Object.entries(optional).filter(([, entry]) => entry !== undefined)) };
}

/**
 * Times each stage of the call start for the Server-Timing header, so the
 * browser's network panel shows where the wait before the greeting goes.
 */
function createServerTiming() {
  const entries: Array<[string, number]> = [];
  let last = performance.now();
  return {
    mark(name: string) {
      const now = performance.now();
      entries.push([name, now - last]);
      last = now;
    },
    header: () => entries.map(([name, ms]) => `${name};dur=${ms.toFixed(1)}`).join(", "),
    /** The same stages for the log line, in whole milliseconds. */
    stages: () => Object.fromEntries(entries.map(([name, ms]) => [`${name}Ms`, Math.round(ms)])),
  };
}

// The browser only gets the code, so the log line is where an operator sees
// why a call didn't start. A rate limit's `reason` names the count that ran out.
function denied(status: number, code: string, headers: Record<string, string>, fields: { widgetId?: string; reason?: string } = {}) {
  logEvent("warn", "live.browser_refused", { status, code, ...fields });
  return NextResponse.json({ code, error: "The call couldn't start." }, { status, headers });
}

/**
 * OpenAI refusing the session, such as with 429 when its account is out of
 * credit, is our failure to start the call, not the caller's. It reaches the
 * logs and error tracking with OpenAI's code, and the browser gets 502: passing
 * OpenAI's own status on would read as one of our limits.
 */
class LiveSessionRefusedError extends Error {
  readonly status = 502;

  constructor(cause: APIError) {
    super(`OpenAI refused to create the live session${cause.code ? ` (${cause.code})` : ""}: ${cause.message}`, { cause });
    this.name = "LiveSessionRefusedError";
  }
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: publicCallCorsHeaders(request.headers.get("origin")) });
}

/**
 * Starts a browser call on GPT-Live: dashboard test calls, the website
 * widget, prospect demos and the landing site demo. The browser sends its
 * WebRTC offer; we check access, limits and minutes, record the call, create
 * the session with client delegation, hand it to the worker, and return
 * OpenAI's answer.
 */
export async function POST(request: Request) {
  // Logs and the error report carry the call's IDs as they become known.
  return await withCallContext({}, () => startBrowserCall(request));
}

async function startBrowserCall(request: Request) {
  const cors = publicCallCorsHeaders(request.headers.get("origin"));
  try {
    requireLivePrototype();
    const body = parse(await readJson(request));
    if (!body) return denied(400, "invalid_request", cors);
    const timing = createServerTiming();
    const access = await resolveLiveWebCallAccess(request, body);
    timing.mark("access");
    if (!("businessId" in access)) return denied(access.status, access.code, cors);
    addToCallContext({ businessId: access.businessId });

    const domain = createWorkerDomainContext();
    const ipHash = requestIpHash(request);
    const maxDurationMs = Number(process.env.WEB_CALL_MAX_DURATION_MS) || undefined;
    const limit = await enforceWebVoiceRateLimits({
      businessId: access.businessId,
      origin: access.origin,
      ...(ipHash ? { ipHash } : {}),
      ...(access.visitorId ? { visitorId: access.visitorId } : {}),
      ...(access.prospectDemoId ? { prospectDemoId: access.prospectDemoId } : { dashboardTestCall: access.dashboardTestCall }),
    });
    if (!limit.allowed) return denied(limit.status, limit.code, cors, { widgetId: access.widgetId, reason: limit.reason });
    // The rate limit shields the database, so only allowed callers reach it.
    // The caller hears nothing until this request returns, so these two
    // independent reads run together. The receptionist the call is for
    // answers with its own view, or the default one for a paused or archived
    // one. Where receptionists are listings, the default then names that
    // listing: the one the page signed, else the call's own.
    const cameFrom = access.cameFromReceptionistId ?? access.receptionistId;
    const [billing, snapshot] = await Promise.all([
      access.prospectDemoId ? undefined : getWebVoiceBillingAllowance(domain, { businessId: access.businessId, ...(maxDurationMs ? { maxDurationMs } : {}) }),
      loadValidReceptionistSnapshot(access.businessId, { receptionistId: access.receptionistId, cameFromReceptionistId: cameFrom }),
    ]);
    timing.mark("checks");
    if (billing && !billing.allowed) return denied(402, billing.errorCode ?? "voice_limit_reached", cors);
    if (!snapshot) return denied(409, "snapshot_missing", cors);
    const receptionistId = snapshot.receptionist?.id;
    // The worker's agent cuts the same view from the answering receptionist and the listing it names.
    const cameFromReceptionistId = snapshot.inactiveListing ? cameFrom : undefined;
    // A website call needs no phone number, as a test call doesn't: the
    // receptionist answers in the browser.
    // Telemetry only; the call doesn't wait for it.
    void Promise.resolve(recordVoiceSnapshotLoaded(domain, { businessId: access.businessId, channel: "web_voice", provider: "openai_live" })).catch(() => undefined);
    const recordedGreeting = await recordedGreetingFor(snapshot);
    timing.mark("greeting");
    // A call from the website chat's own call button, whose window stays open
    // under the call's captions. Its caller can type into the call there
    // (docs/features/website-widget.md#type-into-a-call-from-the-chat), and it shows
    // a web address the business gave
    // (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat)
    // and a package's download link
    // (docs/features/info-packages.md#show-a-link-during-a-website-call).
    // The worker counts the package links per visitor and IP address, as a
    // chat's, so a call with neither shows no link; one with no package to link only emails.
    const chatCall = body.links === "chat" && access.widgetSession === true && !access.prospectDemoId && !access.dashboardTestCall;
    const links = chatCall && Boolean(access.visitorId || ipHash);

    const client = getLiveClient();
    // On LIVE_MODEL's model, and on gpt-live-1 when OpenAI refuses that one in
    // a way gpt-live-1 may not share, such as a project that doesn't allow
    // gpt-live-1.1 or its own concurrent-session limit being full.
    const { config: sessionConfig, result: live } = await withLiveModelFallback(
      // A prospect demo's receptionist offers no info package, so GPT-Live isn't told of any.
      buildBrowserSessionConfig(snapshot, { greetingRecorded: recordedGreeting?.play === true, ...(access.prospectDemoId ? { intakeOnly: true } : {}), ...(links ? { links: true } : {}), ...(chatCall ? { typing: true } : {}) }),
      async (session) => await client.live.create({ session, transport: { type: "webrtc", sdp: body.sdp } }),
      (fallback) => logEvent("warn", "live.model_fallback", { channel: "web_voice", widgetId: access.widgetId, ...fallback }),
    ).catch((error: unknown) => {
      throw error instanceof APIError && typeof error.status === "number" ? new LiveSessionRefusedError(error) : error;
    });
    timing.mark("openai");
    const sessionId = live.session.id;
    addToCallContext({ sessionId });
    let callId: string | undefined;
    try {
      const call = await startLiveWebCall(domain, {
        businessId: access.businessId,
        sessionId,
        widgetId: access.widgetId,
        billable: !access.prospectDemoId,
        ...(maxDurationMs ? { maxDurationMs } : {}),
        ...(access.prospectDemoId ? { sessionPurpose: "prospect_demo", prospectDemoId: access.prospectDemoId } : {}),
        // Prospect demos keep no page URL.
        ...(body.pageUrl && !access.prospectDemoId ? { originUrl: body.pageUrl } : {}),
        ...(request.headers.get("user-agent") ? { userAgent: request.headers.get("user-agent")!.slice(0, 512) } : {}),
        ...(receptionistId ? { receptionistId } : {}),
      });
      callId = call.callId;
      addToCallContext({ callId });
      timing.mark("record");
      // The instructions the call's voice model starts with, for its AI debug trace (ADR 0009). The call doesn't wait for it.
      void recordAiTrace(domain, { businessId: access.businessId, kind: "voice_session", channel: "web_voice", callId, ...(call.conversationId ? { conversationId: call.conversationId } : {}), model: sessionConfig.model, snapshot, instructions: sessionConfig.instructions ?? undefined }).catch((error: unknown) => logEvent("warn", "live.ai_trace_unsaved", { errorType: error instanceof Error ? error.name : typeof error }));
      await Promise.all([
        access.prospectDemoId ? recordProspectDemoCallStarted(domain, { businessId: access.businessId, prospectDemoId: access.prospectDemoId, callId, channel: "web_voice", provider: "openai_live" }) : undefined,
        attachWorkerToLiveSession({
          sessionId,
          businessId: access.businessId,
          callId,
          ...(call.conversationId ? { conversationId: call.conversationId } : {}),
          channel: "web_voice",
          ...(call.maxDurationMs ? { maxDurationMs: call.maxDurationMs } : {}),
          ...(access.prospectDemoId ? { intakeOnly: true } : {}),
          // A website call counts its package emails against the visitor's and the IP address's hourly limits, as a chat does.
          ...(access.prospectDemoId || access.dashboardTestCall ? {} : { ...(access.visitorId ? { visitorId: access.visitorId } : {}), ...(ipHash ? { ipHash } : {}) }),
          ...(links ? { links: true, webLinks: true } : {}),
          ...(chatCall ? { typing: true } : {}),
          ...(recordedGreeting ? { recordedGreeting } : {}),
          ...(receptionistId ? { receptionistId } : {}),
          ...(cameFromReceptionistId ? { cameFromReceptionistId } : {}),
          model: sessionConfig.model,
        }),
      ]);
      timing.mark("attach");
      // A call that runs a survey starts its response, which names the version the caller is asked. A call from the dashboard is the team trying it.
      startCallSurveyResponse(domain, { businessId: access.businessId, snapshot, callId, channel: "web_voice", test: access.dashboardTestCall, entryLinkId: access.entryLinkId, visitorId: access.visitorId });
      // Where the wait before the call connects went, for the logs.
      logEvent("info", "live.browser_start", { widgetId: access.widgetId, model: sessionConfig.model, ...timing.stages(), ...(recordedGreeting ? { greetingRecording: recordedGreeting.play } : {}), ...(links ? { webLinks: true, ...(websiteCallShowsPackageLinks(snapshot) ? { packageLinks: true } : {}) } : {}), ...(chatCall ? { typing: true } : {}) });
      // GPT-Live writes no transcript for the greeting's recording, so the
      // browser's captions get its words here. The chat window reads the
      // call's links with the links token, and types into the call with the typing token.
      return NextResponse.json({ sessionId, endToken: liveSessionEndToken(sessionId), sdp: live.transport.sdp, ...(call.maxDurationMs ? { maxDurationMs: call.maxDurationMs } : {}), ...(recordedGreeting?.play ? { greeting: recordedGreeting.text } : {}), ...(links ? { linksToken: callLinksToken({ businessId: access.businessId, callId }) } : {}), ...(chatCall ? { typingToken: callTypingToken(sessionId) } : {}) }, { status: 201, headers: { ...cors, "server-timing": timing.header() } });
    } catch (error) {
      // The session exists at OpenAI; end it so nothing talks or bills without us.
      // The worker may be the reason the start failed, so OpenAI's own hangup
      // is the fallback.
      await endLiveBrowserSession(sessionId)
        .catch(() => client.live.sessions.hangup(sessionId))
        .catch((endError: unknown) => logEvent("error", "live.browser_start_cleanup_failed", { error: endError }));
      // OpenAI bills 15 seconds for creating a WebRTC session, even one that never starts.
      if (callId) await finishLiveCall(domain, { businessId: access.businessId, callId, seconds: WEBRTC_CREATION_SECONDS, measuredSeconds: 0, end: "setup_failed", channel: "web_voice", model: sessionConfig.model }).catch(() => undefined);
      if (access.prospectDemoId) await recordProspectDemoCallError(domain, { businessId: access.businessId, prospectDemoId: access.prospectDemoId, ...(callId ? { callId } : {}), reason: "web_call_start_failed" }).catch(() => undefined);
      const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : undefined;
      if (code === "voice_limit_reached") return denied(402, code, cors);
      throw error;
    }
  } catch (error) {
    const response = asApiResponse(error);
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
    return response;
  }
}
