import { calendarIntegrationConfigured, calendarIntegrationUnavailable, calendarIntegrationUnavailableCode } from "@/lib/calendar-integration-config";
import { storeMirrorCalendarConnection } from "@/lib/calendar-mirror-connect";
import type { CalendarOAuthRoutes } from "@/lib/calendar-oauth-routes";
import { microsoftCalendarProvider } from "@/lib/microsoft-calendar-provider";

/** Outlook Calendar's sign-in, for /api/calendar/microsoft/{start,connect,callback}. */
export const microsoftCalendarRoutes: CalendarOAuthRoutes = {
  provider: "microsoft",
  oauthName: "Microsoft",
  configured: () => calendarIntegrationConfigured("microsoft"),
  unavailable: { message: calendarIntegrationUnavailable("microsoft"), code: calendarIntegrationUnavailableCode("microsoft") },
  authorizationUrl: (state) => microsoftCalendarProvider().buildAuthorizationUrl({ state }),
  async complete({ code, userId, businessId }) {
    const provider = microsoftCalendarProvider();
    const tokens = await provider.exchangeCode(code);
    const account = await provider.getAccount({ accessToken: tokens.accessToken });
    await storeMirrorCalendarConnection({ provider: "microsoft", userId, businessId, tokens, account });
  },
};
