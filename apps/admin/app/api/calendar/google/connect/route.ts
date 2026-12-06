import { NextResponse } from "next/server";

import { asApiResponse, withOperatorTransaction } from "@/lib/api-helpers";
import { buildAuthPathWithReturnTo } from "@/lib/auth-return-to";
import { googleCalendarConfigured } from "@/lib/google-calendar-config";
import { createCalendarOAuthState, verifyCalendarConnectLinkToken } from "@/lib/google-calendar-oauth";
import { enforceCalendarOAuthRateLimits } from "@/lib/google-calendar-oauth-limit";
import { storeCalendarOAuthState } from "@/lib/google-calendar-oauth-store";
import { googleCalendarProvider } from "@/lib/google-calendar-provider";
import { trustedClientIp } from "@/lib/trusted-client-ip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Opens the link POST /v1/calendars/google/connect returns: it asks a
 * signed-out visitor to sign in first, checks they are an owner or admin of
 * the link's business, and sends them to Google as the integrations page's
 * Connect button does. Nothing changes until they agree there; the callback
 * then connects the calendar and opens that business. Without the Google
 * variables it sends them to the integrations page, which says Google
 * Calendar isn't available, before anything else.
 */
export async function GET(request: Request) {
  const appUrl = (path: string) => new URL(path, process.env.APP_BASE_URL ?? request.url);
  const failed = () => NextResponse.redirect(appUrl("/integrations?calendar=google&status=error"));
  if (!googleCalendarConfigured()) return NextResponse.redirect(appUrl("/integrations?calendar=google&status=unavailable"));
  try {
    const url = new URL(request.url);
    const link = verifyCalendarConnectLinkToken(url.searchParams.get("token") ?? "");
    // The membership check reads businessId from the query, so it must be the business the link was signed for.
    if (!link || link.businessId !== url.searchParams.get("businessId")) return failed();
    let operator: { userId: string; businessId: string };
    try {
      operator = await withOperatorTransaction(request, async ({ session, businessId }) => ({ userId: session.user.id, businessId }), { minimumRole: "business_admin" });
    } catch (error) {
      if (error instanceof Response && error.status === 401) return NextResponse.redirect(appUrl(buildAuthPathWithReturnTo("/login", `${url.pathname}${url.search}`)));
      throw error;
    }
    const rate = await enforceCalendarOAuthRateLimits({ operation: "start", userId: operator.userId, businessId: operator.businessId, ip: trustedClientIp(request) });
    if (!rate.allowed) return failed();
    const state = createCalendarOAuthState(operator);
    await storeCalendarOAuthState(state);
    return NextResponse.redirect(googleCalendarProvider().buildAuthorizationUrl({ state }));
  } catch (error) {
    asApiResponse(error); // Reports unexpected failures, as the callback does.
    return failed();
  }
}
