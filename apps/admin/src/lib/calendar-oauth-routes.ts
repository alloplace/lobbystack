import { NextResponse } from "next/server";

import { switchWorkspace } from "@lobbystack/domain";
import { asApiResponse, jsonError, requireApiSession, withOperatorTransaction } from "@/lib/api-helpers";
import { buildAuthPathWithReturnTo } from "@/lib/auth-return-to";
import { createDomainContext } from "@/lib/domain-context";
import { createCalendarOAuthState, verifyCalendarConnectLinkToken, verifyCalendarOAuthState, type CalendarOAuthProvider } from "@/lib/google-calendar-oauth";
import { enforceCalendarOAuthRateLimits } from "@/lib/google-calendar-oauth-limit";
import { consumeCalendarOAuthState, storeCalendarOAuthState } from "@/lib/google-calendar-oauth-store";
import { trustedClientIp } from "@/lib/trusted-client-ip";

/**
 * One calendar integration's sign-in, as its start, connect and callback
 * routes run it. Google Calendar, Outlook, Cal.com and Calendly each give one
 * of these; the routes are the same for all four.
 */
export type CalendarOAuthRoutes = {
  provider: CalendarOAuthProvider;
  /** How refusals name the provider's sign-in: "Google OAuth state is required." */
  oauthName: string;
  /** Whether the deployment has the integration's variables. Without them every route refuses. */
  configured(): boolean;
  unavailable: { message: string; code: string };
  /** The provider's sign-in page for a stored state. */
  authorizationUrl(state: string): string;
  /** Exchanges the code the provider sent back and stores the connection. `origin` is the dashboard's public address. */
  complete(input: { code: string; state: string; userId: string; businessId: string; origin: string }): Promise<void>;
};

const appUrl = (request: Request, path: string) => new URL(path, process.env.APP_BASE_URL ?? request.url);
const integrations = (request: Request, provider: string, status: "success" | "error" | "unavailable") => NextResponse.redirect(appUrl(request, `/integrations?calendar=${provider}&status=${status}`));

// Google's states and links name no provider, as before the others came; the rest name theirs.
function newState(routes: CalendarOAuthRoutes, operator: { userId: string; businessId: string }): string {
  return createCalendarOAuthState(routes.provider === "google" ? operator : { ...operator, provider: routes.provider });
}

function linkToken(routes: CalendarOAuthRoutes, token: string) {
  return routes.provider === "google" ? verifyCalendarConnectLinkToken(token) : verifyCalendarConnectLinkToken(token, routes.provider);
}

/** GET /api/calendar/{provider}/start: the integrations page's Connect button asks for the sign-in page here. */
export function calendarOAuthStart(routes: CalendarOAuthRoutes) {
  return async function GET(request: Request): Promise<Response> {
    try {
      const { session, businessId } = await withOperatorTransaction(request, async ({ session, businessId }) => ({ session, businessId }), { minimumRole: "business_admin" });
      // Without the variables the page offers no Connect, and a call made anyway could only fail at the provider.
      if (!routes.configured()) return jsonError(routes.unavailable.message, 403, routes.unavailable.code);
      // Authenticate and confirm membership before consuming any rate-limit
      // quota, then bound state creation per operator, business, and trusted IP.
      const rate = await enforceCalendarOAuthRateLimits({ operation: "start", userId: session.user.id, businessId, ip: trustedClientIp(request) });
      if (!rate.allowed) return jsonError("Too many calendar authorization attempts. Please try again later.", rate.status, rate.code);
      const state = newState(routes, { userId: session.user.id, businessId });
      await storeCalendarOAuthState(state);
      return NextResponse.json({ url: routes.authorizationUrl(state) });
    } catch (error) {
      return asApiResponse(error);
    }
  };
}

/**
 * GET /api/calendar/{provider}/connect: opens the link POST
 * /v1/calendars/{provider}/connect returns. It asks a signed-out visitor to
 * sign in first, checks they are an owner or admin of the link's business,
 * and sends them to the provider as the Connect button does. Nothing changes
 * until they agree there; the callback then connects and opens that business.
 * Without the variables it sends them to the integrations page, which says
 * the integration isn't available, before anything else.
 */
export function calendarOAuthConnect(routes: CalendarOAuthRoutes) {
  return async function GET(request: Request): Promise<Response> {
    const failed = () => integrations(request, routes.provider, "error");
    if (!routes.configured()) return integrations(request, routes.provider, "unavailable");
    try {
      const url = new URL(request.url);
      const link = linkToken(routes, url.searchParams.get("token") ?? "");
      // The membership check reads businessId from the query, so it must be the business the link was signed for.
      if (!link || link.businessId !== url.searchParams.get("businessId")) return failed();
      let operator: { userId: string; businessId: string };
      try {
        operator = await withOperatorTransaction(request, async ({ session, businessId }) => ({ userId: session.user.id, businessId }), { minimumRole: "business_admin" });
      } catch (error) {
        if (error instanceof Response && error.status === 401) return NextResponse.redirect(appUrl(request, buildAuthPathWithReturnTo("/login", `${url.pathname}${url.search}`)));
        throw error;
      }
      const rate = await enforceCalendarOAuthRateLimits({ operation: "start", userId: operator.userId, businessId: operator.businessId, ip: trustedClientIp(request) });
      if (!rate.allowed) return failed();
      const state = newState(routes, operator);
      await storeCalendarOAuthState(state);
      return NextResponse.redirect(routes.authorizationUrl(state));
    } catch (error) {
      asApiResponse(error); // Reports unexpected failures, as the callback does.
      return failed();
    }
  };
}

/** GET /api/calendar/{provider}/callback: where the provider sends the owner back with a code. */
export function calendarOAuthCallback(routes: CalendarOAuthRoutes) {
  return async function GET(request: Request): Promise<Response> {
    // A sign-in started before the variables went away can't be finished without them.
    if (!routes.configured()) return integrations(request, routes.provider, "unavailable");
    try {
      const url = new URL(request.url);
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      // Unauthenticated entry: bound cheap abuse (forged/replayed states) by the
      // trusted client IP before any state, session, or provider work runs.
      const entryRate = await enforceCalendarOAuthRateLimits({ operation: "callback", ip: trustedClientIp(request) });
      if (!entryRate.allowed) return jsonError("Too many calendar authorization requests. Please try again later.", entryRate.status, entryRate.code);
      if (!state) return jsonError(`${routes.oauthName} OAuth state is required.`, 400);
      const verified = routes.provider === "google" ? verifyCalendarOAuthState(state) : verifyCalendarOAuthState(state, routes.provider);
      if (!verified) return jsonError(`${routes.oauthName} OAuth state is invalid or expired.`, 400);
      const session = await requireApiSession(request);
      if (session.user.id !== verified.userId) return jsonError(`${routes.oauthName} OAuth state belongs to another user.`, 403);
      // Authenticated dimensions, counted once per request, before consumption or the provider exchange.
      const identityRate = await enforceCalendarOAuthRateLimits({ operation: "callback", userId: verified.userId, businessId: verified.businessId });
      if (!identityRate.allowed) return jsonError("Too many calendar authorization requests. Please try again later.", identityRate.status, identityRate.code);
      if (!await consumeCalendarOAuthState(state, verified.userId, verified.businessId)) return jsonError(`${routes.oauthName} OAuth state has already been used or expired.`, 400);
      if (!code || url.searchParams.has("error")) return integrations(request, routes.provider, "error");
      if (!process.env.ENCRYPTION_KEY) throw new Error("Calendar token encryption is not configured.");
      await routes.complete({ code, state, userId: verified.userId, businessId: verified.businessId, origin: appUrl(request, "/").origin });
      // The integrations page shows the active business, so open the one just connected: a link from
      // POST /v1/calendars/{provider}/connect may start from another. The connection stands either way.
      await switchWorkspace(createDomainContext(), { userId: verified.userId, businessId: verified.businessId }).catch(() => undefined);
      return integrations(request, routes.provider, "success");
    } catch (error) {
      asApiResponse(error); // Retain the existing sanitized operational reporting.
      return integrations(request, routes.provider, "error");
    }
  };
}
