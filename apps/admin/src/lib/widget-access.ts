import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { businesses, businessPublicProfiles, widgetKeys, withBusinessTransaction } from "@lobbystack/db";
import { bearerToken } from "@lobbystack/domain";
import { normalizeRuntimeLocale, type RuntimeLocale, type WidgetConfig, type WidgetKeyConfig } from "@lobbystack/shared";

import { getWorkerDatabase, jsonError } from "./api-helpers";
import { hashWidgetKey, isAllowedWidgetOrigin, isPublicProfileWidgetOrigin, normalizeOrigin, requestWidgetOrigin, resolveWidgetKeyByHash, serializeWidgetKeyConfig, verifyWidgetSessionToken } from "./widget-keys";

export type WidgetSession = {
  businessId: string;
  widgetKeyId: string;
  keyHash: string;
  origin: string | null;
  key: WidgetKeyConfig;
  businessName: string;
  businessSlug: string;
  /** The business's default customer language, which "Say Allo!" opens in. */
  defaultLocale: RuntimeLocale;
  config: WidgetConfig;
  visitorId?: string;
  /**
   * The receptionist that answers the widget's chats and calls: the one the
   * page named with its signed token when the session started, else the one
   * the key names. A paused or archived one's chats go to the default
   * receptionist; null means the default receptionist.
   */
  receptionistId: string | null;
  /** The receptionist the key names, null for the default one: the key's greeting is written for it. */
  keyReceptionistId: string | null;
  /** When the session's visitor passed the chat's Turnstile check, in seconds since the epoch; absent when they haven't. */
  verifiedAt?: number;
  /** The QR link whose sign brought the visitor to the page the session started on, when the page's token named one: a survey's response names it (docs/features/surveys.md). */
  entryLinkId?: string;
  /** Where receptionists are listings: the paused or archived listing the page's token named, whose chats the receptionist says it isn't taking questions for. */
  cameFromReceptionistId?: string;
};

export type WidgetAccessSuccess = { ok: true; session: WidgetSession };
export type WidgetAccessFailure = { ok: false; response: NextResponse };
export type WidgetAccessResult = WidgetAccessSuccess | WidgetAccessFailure;

async function loadWidgetSession(businessId: string, widgetKeyId: string) {
  return await withBusinessTransaction(getWorkerDatabase().db, { businessId, actorType: "worker" }, async (tx) => {
    // The business's profile page comes with the key, in the same query.
    const [keyRow] = await tx.select({ key: widgetKeys, profilePublished: businessPublicProfiles.published, profileWidgetKeyId: businessPublicProfiles.widgetKeyId })
      .from(widgetKeys)
      .leftJoin(businessPublicProfiles, eq(businessPublicProfiles.businessId, widgetKeys.businessId))
      .where(and(eq(widgetKeys.id, widgetKeyId), eq(widgetKeys.businessId, businessId))).limit(1);
    if (!keyRow) return null;
    const [business] = await tx.select({ name: businesses.name, slug: businesses.slug, defaultLocale: businesses.defaultLocale }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    const key = serializeWidgetKeyConfig(keyRow.key as unknown as Parameters<typeof serializeWidgetKeyConfig>[0]);
    return {
      session: {
        businessId,
        widgetKeyId,
        key,
        config: key.config as WidgetConfig,
        businessName: business?.name ?? "",
        businessSlug: business?.slug ?? "",
        defaultLocale: normalizeRuntimeLocale(business?.defaultLocale) ?? "en",
        receptionistId: keyRow.key.receptionistId ?? null,
        keyReceptionistId: keyRow.key.receptionistId ?? null,
      },
      profile: { published: keyRow.profilePublished, widgetKeyId: keyRow.profileWidgetKeyId },
    };
  });
}

type LoadedWidget = NonNullable<Awaited<ReturnType<typeof loadWidgetSession>>>;

/** Whether the page may run the widget: one of the key's websites, or its business's published profile page. */
function isAllowedOrigin(origin: string, loaded: LoadedWidget, options: { strictOrigin?: boolean } = {}): boolean {
  return isAllowedWidgetOrigin(origin, loaded.session.key.allowedOrigins, options.strictOrigin ? { allowAdminOrigin: false, allowLocalhost: false } : {})
    || isPublicProfileWidgetOrigin(origin, loaded.profile, loaded.session.widgetKeyId);
}

export async function resolveWidgetAccess(request: Request, key: string | null | undefined, options: { requireOrigin?: boolean; strictOrigin?: boolean } = {}): Promise<WidgetAccessResult> {
  if (!key) return { ok: false, response: jsonError("A widget key is required.", 401, "widget_key_required") };
  const keyHash = hashWidgetKey(key);
  const resolved = await resolveWidgetKeyByHash(keyHash);
  if (!resolved) return { ok: false, response: jsonError("The widget key is invalid or inactive.", 404, "widget_key_invalid") };
  const origin = requestWidgetOrigin(request);
  const loaded = await loadWidgetSession(resolved.businessId, resolved.widgetKeyId);
  if (!loaded) return { ok: false, response: jsonError("The widget key is invalid or inactive.", 404, "widget_key_invalid") };
  const session = { ...loaded.session, keyHash, origin };
  if (session.key.status !== "active") return { ok: false, response: jsonError("The widget is disabled.", 403, "widget_disabled") };
  if (options.requireOrigin && origin === null) {
    return { ok: false, response: jsonError("A browser origin is required to load this widget.", 403, "widget_origin_required") };
  }
  if (origin !== null && !isAllowedOrigin(origin, loaded, options)) {
    return { ok: false, response: jsonError("This website is not authorized to load this widget.", 403, "widget_origin_denied") };
  }
  return { ok: true, session };
}

export async function resolveWidgetSessionAccess(request: Request): Promise<WidgetAccessResult> {
  const payload = verifyWidgetSessionToken(bearerToken(request.headers.get("authorization")) ?? "");
  if (!payload) return { ok: false, response: jsonError("The widget session is invalid or expired.", 401, "widget_session_invalid") };
  const parentOrigin = request.headers.get("x-widget-parent-origin");
  if (!parentOrigin || normalizeOrigin(parentOrigin) !== payload.origin) {
    return { ok: false, response: jsonError("The widget session origin is invalid.", 403, "widget_origin_denied") };
  }
  const loaded = await loadWidgetSession(payload.businessId, payload.widgetKeyId);
  if (!loaded) return { ok: false, response: jsonError("The widget session is invalid.", 401, "widget_session_invalid") };
  // The receptionist the page named when the session started wins over the key's.
  const session = { ...loaded.session, keyHash: "", origin: payload.origin, visitorId: payload.visitorId, receptionistId: payload.receptionistId ?? loaded.session.receptionistId, ...(payload.entryLinkId ? { entryLinkId: payload.entryLinkId } : {}), ...(payload.cameFromReceptionistId ? { cameFromReceptionistId: payload.cameFromReceptionistId } : {}), ...(payload.verifiedAt !== undefined ? { verifiedAt: payload.verifiedAt } : {}) };
  if (session.key.status !== "active") return { ok: false, response: jsonError("The widget is disabled.", 403, "widget_disabled") };
  if (!isAllowedOrigin(payload.origin, loaded, { strictOrigin: true })) {
    return { ok: false, response: jsonError("This website is not authorized to load this widget.", 403, "widget_origin_denied") };
  }
  return { ok: true, session };
}
