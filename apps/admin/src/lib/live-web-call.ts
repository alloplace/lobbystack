import { createHmac, timingSafeEqual } from "node:crypto";

import { eq } from "drizzle-orm";

import { businessPublicProfiles, widgetKeys, withBusinessTransaction } from "@lobbystack/db";
import { bearerToken } from "@lobbystack/domain";
import { DASHBOARD_TEST_CALL_WIDGET_ID, isUuid, PROSPECT_DEMO_WIDGET_ID } from "@lobbystack/shared";

import { getWorkerDatabase, withOperatorTransaction } from "./api-helpers";
import { configuredAppOrigins } from "./app-origins";
import { resolveWebVoiceAccess } from "./prospect-demo";
import { isAllowedWidgetOrigin, isPublicProfileWidgetOrigin, normalizeOrigin, verifyWidgetSessionToken } from "./widget-keys";

function callTokenSecret(): string {
  const secret = process.env.INTERNAL_SERVICE_SECRET;
  if (!secret) throw new Error("INTERNAL_SERVICE_SECRET is required to sign a browser call's end, links and typing tokens.");
  return secret;
}

/**
 * Lets the browser that started a call end it before its audio channel opens.
 * Only the start response carries it, so knowing a session ID isn't enough.
 */
export function liveSessionEndToken(sessionId: string): string {
  return createHmac("sha256", callTokenSecret()).update(`live-session-end:${sessionId}`).digest("base64url");
}

export function verifyLiveSessionEndToken(sessionId: string, token: string): boolean {
  const expected = Buffer.from(liveSessionEndToken(sessionId));
  const presented = Buffer.from(token);
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

/**
 * Lets the chat window that started a call read the package links the call
 * shows (docs/features/info-packages.md#show-a-link-during-a-website-call).
 * Only the start response carries it, and it names the business and the call,
 * so reading the links needs no other lookup.
 */
export function callLinksToken({ businessId, callId }: { businessId: string; callId: string }): string {
  return `${businessId}.${callId}.${callLinksSignature(businessId, callId)}`;
}

/** The call a links token names, or undefined when this deployment didn't sign it. */
export function readCallLinksToken(token: string): { businessId: string; callId: string } | undefined {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) return undefined;
  const [businessId, callId, signature] = parts as [string, string, string];
  const expected = Buffer.from(callLinksSignature(businessId, callId));
  const presented = Buffer.from(signature);
  return presented.length === expected.length && timingSafeEqual(presented, expected) ? { businessId, callId } : undefined;
}

function callLinksSignature(businessId: string, callId: string): string {
  return createHmac("sha256", callTokenSecret()).update(`live-call-links:${businessId}:${callId}`).digest("base64url");
}

/**
 * Lets the chat window that started a call send the call what its caller
 * types in the window's box (docs/features/website-widget.md#type-into-a-call-from-the-chat).
 * Only the start response of a call from the chat carries it, and it names the
 * session, whose worker copy takes the text.
 */
export function callTypingToken(sessionId: string): string {
  return `${sessionId}.${callTypingSignature(sessionId)}`;
}

/** The session a typing token names, or undefined when this deployment didn't sign it. */
export function readCallTypingToken(token: string): string | undefined {
  // A signature holds no dot, so the session's ID is everything before the last one.
  const dot = token.lastIndexOf(".");
  if (dot < 1) return undefined;
  const sessionId = token.slice(0, dot);
  const expected = Buffer.from(callTypingSignature(sessionId));
  const presented = Buffer.from(token.slice(dot + 1));
  return presented.length === expected.length && timingSafeEqual(presented, expected) ? sessionId : undefined;
}

function callTypingSignature(sessionId: string): string {
  return createHmac("sha256", callTokenSecret()).update(`live-call-typing:${sessionId}`).digest("base64url");
}

/** Everything a browser can send to start a GPT-Live call. */
export type LiveWebCallRequest = {
  sdp: string;
  widgetId: string;
  businessSlug?: string;
  visitorId?: string;
  pageUrl?: string;
  prospectDemoToken?: string;
  /** Dashboard test calls only: the receptionist to test. Any other caller's comes from its widget or page. */
  receptionistId?: string;
  /**
   * The website chat's call button: the chat window can show the call's
   * package links under its captions, and its caller can type into the call.
   */
  links?: "chat";
};

/** Who is calling, and on whose behalf. Decides billing, limits and tools. */
export type LiveWebCallAccess = {
  businessId: string;
  /** The page the call starts from; rate limits count per origin. */
  origin: string;
  widgetId: string;
  visitorId?: string;
  dashboardTestCall: boolean;
  prospectDemoId?: string;
  /**
   * The receptionist the call is for: the one a test call picks or the
   * widget names. It answers unless it is paused or archived, when the
   * default receptionist does (snapshotForReceptionist); none means the default.
   */
  receptionistId?: string;
  /** The QR link whose sign brought the caller to the page the call starts from, when the widget's session names one: a survey's response names it (docs/features/surveys.md). */
  entryLinkId?: string;
  /** Where receptionists are listings: the paused or archived listing the widget's session names, which the call says isn't taking questions. */
  cameFromReceptionistId?: string;
  /** The call came with the website widget's session: only then may its chat window show the call's package links. */
  widgetSession?: true;
};

export type LiveWebCallDenied = { status: number; code: string };

const WIDGET_VOICE_ID = "lobbystack-widget";

export const LIVE_WEB_CALL_WIDGET_IDS = [DASHBOARD_TEST_CALL_WIDGET_ID, PROSPECT_DEMO_WIDGET_ID, WIDGET_VOICE_ID, "lobbystack-landing"] as const;

function allowedPublicOrigins(): string[] {
  return (process.env.WEB_CALL_ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean).map(normalizeOrigin);
}

/** CORS for the landing site's demo call, which runs on another origin. */
export function publicCallCorsHeaders(origin: string | null): Record<string, string> {
  if (!origin || !allowedPublicOrigins().includes(normalizeOrigin(origin))) return {};
  return {
    "access-control-allow-origin": normalizeOrigin(origin),
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600",
    vary: "origin",
  };
}

/**
 * Works out who may start this call. Four kinds of caller are accepted:
 * an operator's dashboard test call (their login), the website widget (its
 * session token and the embedding page's origin), a prospect demo (its demo
 * token), and the landing site's public demo business (an allowed origin).
 */
export async function resolveLiveWebCallAccess(request: Request, body: LiveWebCallRequest): Promise<LiveWebCallAccess | LiveWebCallDenied> {
  // The dashboard's own origins, from configuration. Behind a proxy the request
  // URL can carry an internal host, and an origin derived from the request would
  // also let a DNS-rebinding page pass, so only configured origins count.
  const trusted = configuredAppOrigins();
  const appOrigin = trusted[0] ?? new URL(request.url).origin;

  if (body.widgetId === DASHBOARD_TEST_CALL_WIDGET_ID) {
    // /api/voice is exempt from the CSRF middleware for the landing demo, so a
    // cookie-authenticated test call checks its origin here.
    const origin = request.headers.get("origin");
    const callerOrigin = origin ? normalizeOrigin(origin) : undefined;
    if (!callerOrigin || !trusted.includes(callerOrigin)) return { status: 403, code: "origin_denied" };
    const businessId = await withOperatorTransaction(request, async ({ businessId }) => businessId, { minimumRole: "business_admin" });
    if (body.receptionistId !== undefined && !isUuid(body.receptionistId)) return { status: 400, code: "invalid_receptionist" };
    // Rate limits count per origin, so record the trusted origin the call came from.
    return { businessId, origin: callerOrigin, widgetId: body.widgetId, dashboardTestCall: true, ...(body.visitorId ? { visitorId: body.visitorId } : {}), ...(body.receptionistId ? { receptionistId: body.receptionistId.toLowerCase() } : {}) };
  }

  const bearer = bearerToken(request.headers.get("authorization"));
  if (bearer) {
    const token = verifyWidgetSessionToken(bearer);
    const parentOrigin = request.headers.get("x-widget-parent-origin");
    if (!token || !parentOrigin || token.origin !== normalizeOrigin(parentOrigin) || (body.visitorId && token.visitorId !== body.visitorId)) return { status: 403, code: "widget_session_invalid" };
    const key = await withBusinessTransaction(getWorkerDatabase().db, { businessId: token.businessId, actorType: "worker" }, async (tx) => (
      await tx.select({ status: widgetKeys.status, allowedOrigins: widgetKeys.allowedOrigins, receptionistId: widgetKeys.receptionistId, profilePublished: businessPublicProfiles.published, profileWidgetKeyId: businessPublicProfiles.widgetKeyId })
        .from(widgetKeys)
        .leftJoin(businessPublicProfiles, eq(businessPublicProfiles.businessId, widgetKeys.businessId))
        .where(eq(widgetKeys.id, token.widgetKeyId)).limit(1)
    )[0]);
    const allowed = key && (isAllowedWidgetOrigin(token.origin, key.allowedOrigins, { allowAdminOrigin: false, allowLocalhost: false })
      // The business's own profile page, on this deployment's domain.
      || isPublicProfileWidgetOrigin(token.origin, { published: key.profilePublished ?? null, widgetKeyId: key.profileWidgetKeyId ?? null }, token.widgetKeyId));
    if (!key || key.status !== "active" || !allowed) return { status: 403, code: "widget_origin_denied" };
    // The receptionist the page named when the chat's session started, else the key's: never one the request names.
    const receptionistId = token.receptionistId ?? key.receptionistId;
    return { businessId: token.businessId, origin: token.origin, widgetId: WIDGET_VOICE_ID, visitorId: token.visitorId, dashboardTestCall: false, widgetSession: true, ...(receptionistId ? { receptionistId } : {}), ...(token.entryLinkId ? { entryLinkId: token.entryLinkId } : {}), ...(token.cameFromReceptionistId ? { cameFromReceptionistId: token.cameFromReceptionistId } : {}) };
  }

  if (body.prospectDemoToken && body.businessSlug) {
    const access = await resolveWebVoiceAccess({ businessSlug: body.businessSlug, prospectDemoToken: body.prospectDemoToken });
    if (!access.allowed) return { status: access.status, code: access.reason };
    if (access.mode !== "prospect_demo") return { status: 403, code: "invalid" };
    return { businessId: access.businessId, origin: appOrigin, widgetId: PROSPECT_DEMO_WIDGET_ID, prospectDemoId: access.prospectDemoId, dashboardTestCall: false, ...(body.visitorId ? { visitorId: body.visitorId } : {}) };
  }

  const publicSlug = process.env.WEB_CALL_PUBLIC_BUSINESS_SLUG;
  const origin = request.headers.get("origin");
  if (publicSlug && body.businessSlug === publicSlug && origin && allowedPublicOrigins().includes(normalizeOrigin(origin))) {
    const access = await resolveWebVoiceAccess({ businessSlug: publicSlug });
    if (!access.allowed) return { status: access.status, code: access.reason };
    return { businessId: access.businessId, origin: normalizeOrigin(origin), widgetId: body.widgetId, dashboardTestCall: false, ...(body.visitorId ? { visitorId: body.visitorId } : {}) };
  }

  return { status: 403, code: "web_voice_authorization_required" };
}
