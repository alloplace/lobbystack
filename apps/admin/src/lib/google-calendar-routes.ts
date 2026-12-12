import { storeMirrorCalendarConnection } from "@/lib/calendar-mirror-connect";
import type { CalendarOAuthRoutes } from "@/lib/calendar-oauth-routes";
import { GOOGLE_CALENDAR_UNAVAILABLE, googleCalendarConfigured } from "@/lib/google-calendar-config";
import { googleCalendarProvider } from "@/lib/google-calendar-provider";

/** Google Calendar's sign-in, for /api/calendar/google/{start,connect,callback}. */
export const googleCalendarRoutes: CalendarOAuthRoutes = {
  provider: "google",
  oauthName: "Google",
  configured: () => googleCalendarConfigured(),
  unavailable: { message: GOOGLE_CALENDAR_UNAVAILABLE, code: "google_calendar_unavailable" },
  authorizationUrl: (state) => googleCalendarProvider().buildAuthorizationUrl({ state }),
  async complete({ code, userId, businessId }) {
    const provider = googleCalendarProvider();
    const tokens = await provider.exchangeCode(code);
    const account = await provider.getAccount({ accessToken: tokens.accessToken });
    await storeMirrorCalendarConnection({ provider: "google", userId, businessId, tokens, account });
  },
};
