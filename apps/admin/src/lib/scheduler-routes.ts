import { connectScheduler } from "@lobbystack/domain";
import { createSchedulerClients } from "@lobbystack/providers/schedulers/access";
import type { SchedulerClient } from "@lobbystack/providers/schedulers/types";

import { calendarIntegrationConfigured, calendarIntegrationUnavailable, calendarIntegrationUnavailableCode } from "@/lib/calendar-integration-config";
import type { CalendarOAuthRoutes } from "@/lib/calendar-oauth-routes";
import { createSchedulerDomainContext } from "@/lib/domain-context";
import { calendarPkceChallenge, calendarPkceVerifier } from "@/lib/google-calendar-oauth";

type Scheduler = "calcom" | "calendly";

function client(provider: Scheduler): SchedulerClient {
  const found = createSchedulerClients()[provider];
  if (!found) throw new Error(calendarIntegrationUnavailable(provider));
  return found;
}

/**
 * A scheduler's sign-in, for /api/calendar/{calcom,calendly}/{start,callback}.
 * Calendly requires PKCE: its verifier is made from the state, so the
 * callback finds it again without storing it. Completing it keeps the
 * tokens, makes the staff entry the scheduler's bookings carry, and
 * subscribes to the account's cancellations and moves.
 */
function schedulerRoutes(provider: Scheduler, oauthName: string): CalendarOAuthRoutes {
  return {
    provider,
    oauthName,
    configured: () => calendarIntegrationConfigured(provider),
    unavailable: { message: calendarIntegrationUnavailable(provider), code: calendarIntegrationUnavailableCode(provider) },
    authorizationUrl(state) {
      const scheduler = client(provider);
      return scheduler.buildAuthorizationUrl({ state, ...(scheduler.usesPkce ? { codeChallenge: calendarPkceChallenge(state) } : {}) });
    },
    async complete({ code, state, userId, businessId }) {
      const scheduler = client(provider);
      const tokens = await scheduler.exchangeCode({ code, ...(scheduler.usesPkce ? { codeVerifier: calendarPkceVerifier(state) } : {}) });
      await connectScheduler(createSchedulerDomainContext(), { userId, businessId, provider, tokens });
    },
  };
}

export const calcomRoutes = schedulerRoutes("calcom", "Cal.com");
export const calendlyRoutes = schedulerRoutes("calendly", "Calendly");
