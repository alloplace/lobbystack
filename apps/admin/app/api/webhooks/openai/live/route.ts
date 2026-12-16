import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { InvalidWebhookSignatureError } from "openai";
import type { LiveTransportIncomingWebhookEvent } from "openai/resources/webhooks";

import { buildPhoneSessionConfig } from "@lobbystack/agent-core/live/session";
import { finishLiveCall, getCachedBusinessSnapshot, phoneNumberOwnReceptionist, recordAiTrace, snapshotForReceptionist, startLivePhoneCall } from "@lobbystack/domain";
import { addToCallContext, logEvent, withCallContext } from "@lobbystack/telemetry/node";
import { runAfterResponse } from "@/lib/after-response";
import { getAppDatabase } from "@/lib/api-helpers";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";
import { recordedGreetingFor, type RecordedGreeting } from "@/lib/live-greeting";
import { attachWorkerToLiveSession, getLiveClient } from "@/lib/live-prototype";
import { startCallSurveyResponse } from "@/lib/survey-response";
import { envFlag, receptionistsAreListings, withLiveModelFallback } from "@lobbystack/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/webhooks/openai/live";

// SIP "To"/"From" headers look like `<sip:+15551234567@host>`, `"Name" <sip:...>`
// or `tel:+1555...`, and one header can list several, comma-separated. Carriers
// sometimes drop the "+", so restore it.
function phonesFromSipHeader(value: string | undefined): string[] {
  return [...(value ?? "").matchAll(/(?:sip|tel):(\+?\d{6,15})\b/g)].map(([, digits = ""]) => digits.startsWith("+") ? digits : `+${digits.length === 10 ? `1${digits}` : digits}`);
}

// Twilio's trunk names the call in an X-Twilio-CallSid header on the INVITE.
// It's saved with the call, so the call can be found in Twilio's console and
// logs.
function twilioCallSidFromSipHeaders(headers: Array<{ name: string; value: string }>): string | undefined {
  const value = headers.find((item) => item.name.toLowerCase() === "x-twilio-callsid")?.value.trim();
  return value && /^CA[0-9a-f]{32}$/i.test(value) ? value : undefined;
}

// OpenAI calls this when Twilio routes a call to our project's SIP endpoint.
// We pick the business from the dialled number, accept with client delegation,
// and hand the session to the worker.
export async function POST(request: Request) {
  if (!envFlag(process.env, "LIVE_PROTOTYPE_ENABLED")) return new NextResponse(null, { status: 404 });
  const timing = createTiming();
  const client = getLiveClient();
  let event;
  try {
    event = await client.webhooks.unwrap(await request.text(), request.headers);
  } catch (error) {
    return refusedLiveWebhook(error, request.headers);
  }
  if (event.type !== "live.transport.incoming") return new NextResponse(null, { status: 200 });
  // created_at has second precision, so this is only a rough delivery delay.
  timing.eventAgeMs = Math.max(0, Date.now() - event.created_at * 1000);
  const twilioCallSid = twilioCallSidFromSipHeaders(event.data.sip_headers);
  // Every log line, error report and span from here on carries the call's IDs.
  return await withCallContext({ sessionId: event.data.session_id, ...(twilioCallSid ? { twilioCallSid } : {}) }, async () => await routeIncomingCall(client, event, timing, twilioCallSid));
}

/**
 * A delivery that unwrap refused. A missing header, a bad signature or a body
 * that isn't JSON answers 400 with a warning: the sender is wrong, or this
 * server's OPENAI_WEBHOOK_SECRET is stale. Anything else, such as no secret at
 * all, is this server's fault: reported as an error and answered 500. Each
 * answer carries an error ID, and neither ever holds the body.
 */
function refusedLiveWebhook(error: unknown, headers: Headers): NextResponse {
  const errorId = crypto.randomUUID();
  const header = headers.get("webhook-id");
  const webhookId = header && /^[\w-]{1,128}$/.test(header) ? header : undefined;
  const missing = ["webhook-id", "webhook-timestamp", "webhook-signature"].filter((name) => !headers.get(name));
  const reason = missing.length ? "headers" : error instanceof InvalidWebhookSignatureError ? "signature" : error instanceof SyntaxError ? "payload" : undefined;
  if (reason) {
    // The signature errors are the SDK's own fixed sentences, such as "Webhook timestamp is too old".
    logEvent("warn", "ops.live.webhook_refused", { route: ROUTE, errorId, reason, ...(missing.length ? { missing } : {}), ...(reason === "signature" && error instanceof Error ? { detail: error.message } : {}), ...(webhookId ? { webhookId } : {}) });
    return NextResponse.json({ error: reason === "payload" ? "Invalid payload." : "Invalid signature.", errorId }, { status: 400, headers: { "x-error-id": errorId } });
  }
  runAfterResponse(async () => await reportServerError(error, { operation: "live.webhook", errorId, route: ROUTE, ...(webhookId ? { webhookId } : {}) }));
  return NextResponse.json({ error: "Webhook processing failed.", errorId }, { status: 500, headers: { "x-error-id": errorId } });
}

async function routeIncomingCall(client: LiveClient, event: LiveTransportIncomingWebhookEvent, timing: Timing, twilioCallSid: string | undefined) {
  const sessionId = event.data.session_id;
  // Twilio trunks rewrite "To" to our OpenAI SIP URI and keep the dialled
  // number in "Diversion". A forwarded call can carry several Diversions, the
  // first of which may be the business's old line, so every number is a
  // candidate, in this order.
  const dialledHeaders = ["diversion", "to", "p-called-party-id"];
  const candidates = dialledHeaders.flatMap((name) => event.data.sip_headers.filter((item) => item.name.toLowerCase() === name).flatMap((item) => phonesFromSipHeader(item.value).map((phone) => ({ header: item.name, phone }))));
  // Undefined when the caller withheld their number.
  const from = phonesFromSipHeader(event.data.sip_headers.find((item) => item.name.toLowerCase() === "from")?.value)[0];
  // Only the dialled-number headers: "From" is the caller's own number.
  const routing = event.data.sip_headers.filter((item) => dialledHeaders.includes(item.name.toLowerCase()));
  if (!candidates.length) {
    // No deployment can route a call without a dialled number.
    logEvent("warn", "live.incoming_without_dialled_number", { routing });
    await client.live.sessions.reject(sessionId, { status_code: 404 }).catch(() => undefined);
    return new NextResponse(null, { status: 200 });
  }

  // Staging and production share one OpenAI project, so OpenAI sends every
  // incoming call to both. Only the deployment that owns the number may accept
  // or reject it; until ownership is known, this deployment leaves the call alone.
  let businessId: string | null | undefined;
  // The receptionist that answers the number: its own, or the default one when that is paused or archived.
  let receptionistId: string | null | undefined;
  let routed: (typeof candidates)[number] | undefined;
  let closed = false;
  try {
    const phones = sql.join(candidates.map(({ phone }) => sql`${phone}`), sql`, `);
    const resolved = await getAppDatabase().db.execute<{ business_id: string | null; receptionist_id: string | null; closed: boolean | null; position: number }>(sql`select app.resolve_business_by_phone(phone) as business_id, app.resolve_receptionist_by_phone(phone) as receptionist_id, app.is_closed_business_phone(phone) as closed, position::int from unnest(array[${phones}]::text[]) with ordinality as candidate(phone, position) order by position`);
    const match = resolved.rows.find((row) => row.business_id);
    businessId = match?.business_id;
    receptionistId = match?.receptionist_id;
    routed = match && candidates[match.position - 1];
    closed = resolved.rows.some((row) => row.closed);
    timing.mark("lookup");
  } catch (error) {
    // Ownership is unknown: don't reject a call that may belong to the other
    // deployment. A 503 makes OpenAI deliver the event again.
    void reportServerError(error, { operation: "live.incoming.lookup" });
    return new NextResponse(null, { status: 503 });
  }
  if (!businessId || !routed) {
    if (closed) {
      // The number is still this deployment's, but its business was canceled:
      // turn the call away rather than leave it ringing.
      logEvent("info", "live.incoming_closed_business", { routing });
      await client.live.sessions.reject(sessionId, { status_code: 404 }).catch(() => undefined);
      return new NextResponse(null, { status: 200 });
    }
    logEvent("info", "live.incoming_not_served", { routing });
    return new NextResponse(null, { status: 200 });
  }
  timing.routedBy = routed.header;
  addToCallContext({ businessId });

  try {
    return await answerCall(client, { sessionId, businessId, from, to: routed.phone, timing, ...(twilioCallSid ? { twilioCallSid } : {}), ...(receptionistId ? { receptionistId } : {}) });
  } catch (error) {
    // Reported in the background: the caller is still waiting.
    void reportServerError(error, { operation: "live.incoming" });
    await client.live.sessions.reject(sessionId, { status_code: 503 }).catch(() => undefined);
    return new NextResponse(null, { status: 200 });
  } finally {
    timing.log();
  }
}

// The caller hears ringing until the call is accepted, so each step is logged
// as `live.incoming` with its time since the webhook arrived. The worker's
// attach finishes after the response, and the line waits for it.
function createTiming() {
  const receivedAt = performance.now();
  const steps: Record<string, number> = {};
  let finishing: Promise<void> | undefined;
  return {
    eventAgeMs: undefined as number | undefined,
    // The header whose number picked the business.
    routedBy: undefined as string | undefined,
    // Unless LIVE_RECORDED_GREETING=false, whether the call opened with a recording.
    greetingRecording: undefined as boolean | undefined,
    // Another delivery's decision on the call came before this one's accept.
    decisionAlreadyMade: undefined as true | undefined,
    // The GPT-Live model the call was accepted on: LIVE_MODEL's, or gpt-live-1
    // when OpenAI refused it (`live.model_fallback`).
    model: undefined as string | undefined,
    mark(step: string) {
      steps[`${step}Ms`] = Math.round(performance.now() - receivedAt);
    },
    // Runs `task` once the response is sent, and reports what it throws as
    // the call's failure.
    afterResponse(task: () => Promise<void>) {
      finishing = new Promise((resolve) => runAfterResponse(async () => {
        try {
          await task();
        } catch (error) {
          void reportServerError(error, { operation: "live.incoming" });
        } finally {
          resolve();
        }
      }));
    },
    log() {
      const write = () => logEvent("info", "live.incoming", { eventAgeMs: this.eventAgeMs, routedBy: this.routedBy, greetingRecording: this.greetingRecording, decisionAlreadyMade: this.decisionAlreadyMade, model: this.model, ...steps });
      if (finishing) void finishing.then(write);
      else write();
    },
  };
}

type Timing = ReturnType<typeof createTiming>;

type LiveClient = ReturnType<typeof getLiveClient>;

type PhoneSession = ReturnType<typeof buildPhoneSessionConfig>;

// Accepts the call on LIVE_MODEL's model, and on gpt-live-1 when OpenAI
// refuses that one in a way gpt-live-1 may not share, such as a project that
// doesn't allow gpt-live-1.1 or its own concurrent-session limit being full.
// Answers the session the call was accepted with.
async function acceptCall(client: LiveClient, sessionId: string, session: PhoneSession): Promise<PhoneSession> {
  const accepted = await withLiveModelFallback(session, async (config) => { await client.live.sessions.accept(sessionId, { session: config }); }, (fallback) => logEvent("warn", "live.model_fallback", { channel: "voice", ...fallback }));
  return accepted.config;
}

// Reserves minutes and records the call before accepting it, the same way the
// Twilio media path does, so billing and limits behave identically. The
// snapshot loads at the same time, and then the check for the opening's
// recording, since the caller is still hearing it ring.
async function answerCall(client: LiveClient, input: { sessionId: string; businessId: string; from: string | undefined; to: string; timing: Timing; twilioCallSid?: string; receptionistId?: string }) {
  const domain = createWorkerDomainContext();
  // Where receptionists are listings, the number's own listing, read beside the
  // snapshot: the default answering for a paused or archived one names it. A
  // call goes on without it when it can't be read.
  const owning = receptionistsAreListings()
    ? phoneNumberOwnReceptionist(domain, { businessId: input.businessId, e164: input.to }).catch((error: unknown) => {
      logEvent("warn", "live.number_receptionist_unread", { errorType: error instanceof Error ? error.name : typeof error });
      return null;
    })
    : Promise.resolve(null);
  // The number's receptionist answers with its own view of the business's snapshot.
  const loading = Promise.all([getCachedBusinessSnapshot(domain, { businessId: input.businessId }), owning])
    .then(([stored, cameFromReceptionistId]) => (stored ? snapshotForReceptionist(stored, input.receptionistId, { cameFromReceptionistId }) : null));
  // The call's record names the receptionist the caller hears: the snapshot's
  // view, which answers as the default for one paused a moment ago, before
  // the snapshot knew. Without a view, the number's receptionist.
  const recording = loading.catch(() => null).then((snapshot) => {
    const receptionistId = snapshot?.receptionist?.id ?? input.receptionistId;
    return startLivePhoneCall(domain, { businessId: input.businessId, sessionId: input.sessionId, from: input.from, to: input.to, ...(input.twilioCallSid ? { twilioCallSid: input.twilioCallSid } : {}), ...(receptionistId ? { receptionistId } : {}) });
  });
  const [loaded, started, greeting] = await Promise.allSettled([
    loading,
    recording,
    loading.then(async (snapshot) => (snapshot ? await recordedGreetingFor(snapshot, { phone: true }) : undefined)),
  ]);
  input.timing.mark("record");
  if (started.status === "rejected") {
    const error: unknown = started.reason;
    if (error !== null && typeof error === "object" && "code" in error && error.code === "voice_limit_reached") {
      // 486 Busy Here: the caller hears a busy signal rather than an answer
      // the business can't pay for.
      await client.live.sessions.reject(input.sessionId, { status_code: 486 });
      return new NextResponse(null, { status: 200 });
    }
    throw error;
  }
  const call = started.value;
  addToCallContext({ callId: call.callId });
  if (call.blocked) {
    await client.live.sessions.reject(input.sessionId, { status_code: 603 });
    // Closes the record at 0 seconds. A blocked caller reserved no minutes
    // (startCall), so a plan with none left still declines rather than says busy.
    await finishLiveCall(domain, { businessId: input.businessId, callId: call.callId, seconds: 0, end: "blocked_contact" });
    return new NextResponse(null, { status: 200 });
  }
  const snapshot = loaded.status === "fulfilled" ? loaded.value : null;
  if (!snapshot) {
    if (loaded.status === "rejected") void reportServerError(loaded.reason, { operation: "live.incoming.snapshot" });
    else logEvent("warn", "live.incoming_without_snapshot");
    // A retried delivery may belong to a call the first delivery already
    // answered, so only a first delivery rejects.
    if (call.duplicate) return new NextResponse(null, { status: 503 });
    await client.live.sessions.reject(input.sessionId, { status_code: 503 });
    await finishLiveCall(domain, { businessId: input.businessId, callId: call.callId, seconds: 0, end: "setup_failed" });
    return new NextResponse(null, { status: 200 });
  }
  // A retried delivery's limit is read back from the call's reservation, which
  // top-ups may have grown. Its call may be under way, so it attaches as a resume:
  // the worker numbers turns after the saved ones and skips the greeting.
  const answeredBy = snapshot.receptionist?.id ?? input.receptionistId;
  // The listing the view names, for the worker's agent to cut the same view; owning settled with the snapshot.
  const cameFrom = snapshot.inactiveListing ? await owning : null;
  const attach = (options: { resume?: boolean; recordedGreeting?: RecordedGreeting; model?: string } = {}) => attachWorkerToLiveSession({ sessionId: input.sessionId, businessId: input.businessId, callId: call.callId, conversationId: call.conversationId, channel: "voice", ...(input.from ? { callerPhone: input.from } : {}), ...(call.maxDurationMs !== undefined ? { maxDurationMs: call.maxDurationMs } : {}), ...(answeredBy ? { receptionistId: answeredBy } : {}), ...(cameFrom ? { cameFromReceptionistId: cameFrom } : {}), ...options });
  // A retried delivery. The first one may have died before accepting or before
  // the worker attached, so finish the job without touching the call record:
  // accepting an accepted session just fails, and attaching is idempotent.
  if (call.duplicate) {
    // Known only when this delivery's accept is the one that took the call.
    const model = await acceptCall(client, input.sessionId, buildPhoneSessionConfig(snapshot)).then((session) => session.model, () => undefined);
    input.timing.model = model;
    // This delivery's accept took the call, so a survey's response starts here, as below.
    if (model) startCallSurveyResponse(domain, { businessId: input.businessId, snapshot, callId: call.callId, channel: "voice" });
    input.timing.afterResponse(async () => { await attach({ resume: true, ...(model ? { model } : {}) }).catch(() => undefined); });
    return new NextResponse(null, { status: 200 });
  }
  // With a recording of the opening, the session starts with it as already
  // said and the worker plays it. Without one, the worker records it for the
  // next call. A failed check opens the call as before.
  const recordedGreeting = greeting.status === "fulfilled" ? greeting.value : undefined;
  if (recordedGreeting) input.timing.greetingRecording = recordedGreeting.play;
  let model: string | undefined;
  try {
    const sessionConfig = await acceptCall(client, input.sessionId, buildPhoneSessionConfig(snapshot, { greetingRecorded: recordedGreeting?.play === true }));
    model = sessionConfig.model;
    input.timing.model = model;
    input.timing.mark("accept");
    // The instructions the call's voice model starts with, for its AI debug trace (ADR 0009). The call doesn't wait for it.
    void recordAiTrace(domain, { businessId: input.businessId, kind: "voice_session", channel: "voice", callId: call.callId, ...(call.conversationId ? { conversationId: call.conversationId } : {}), model: sessionConfig.model, snapshot, instructions: sessionConfig.instructions ?? undefined }).catch((error: unknown) => logEvent("warn", "live.ai_trace_unsaved", { errorType: error instanceof Error ? error.name : typeof error }));
    // A call that runs a survey starts its response, which names the version the caller is asked. The call doesn't wait for it either.
    startCallSurveyResponse(domain, { businessId: input.businessId, snapshot, callId: call.callId, channel: "voice" });
  } catch (error) {
    // OpenAI's answer when another decision on the call came first, in
    // practice a retried delivery's accept. The call goes on as that
    // delivery's, which opened it with the greeting command, so this one
    // attaches the same way and leaves the record open for the worker to finish.
    if (error !== null && typeof error === "object" && "code" in error && error.code === "decision_already_made") {
      input.timing.decisionAlreadyMade = true;
      if (recordedGreeting) input.timing.greetingRecording = false;
      input.timing.afterResponse(async () => { await attach({ resume: true }).catch(() => undefined); });
      return new NextResponse(null, { status: 200 });
    }
    await finishLiveCall(domain, { businessId: input.businessId, callId: call.callId, seconds: 0, end: "setup_failed" });
    throw error;
  }
  // OpenAI delivers the webhook again when it isn't answered within a few
  // seconds, and the worker answers the attach once it has loaded the
  // business, so the attach finishes after the response.
  input.timing.afterResponse(async () => {
    try {
      await attach({ ...(recordedGreeting ? { recordedGreeting } : {}), ...(model ? { model } : {}) });
      input.timing.mark("attach");
    } catch (error) {
      // Without the worker nobody answers delegations, so end the call cleanly.
      await client.live.sessions.hangup(input.sessionId).catch(() => undefined);
      await finishLiveCall(domain, { businessId: input.businessId, callId: call.callId, seconds: 0, end: "setup_failed", ...(model ? { model } : {}) });
      throw error;
    }
  });
  return new NextResponse(null, { status: 200 });
}
