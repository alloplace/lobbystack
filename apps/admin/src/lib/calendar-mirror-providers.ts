import type { CalendarProvider } from "@lobbystack/providers";

import { calendarIntegrationConfigured, calendarIntegrationUnavailable, calendarIntegrationUnavailableCode } from "./calendar-integration-config";
import { GOOGLE_CALENDAR_UNAVAILABLE, googleCalendarConfigured } from "./google-calendar-config";
import { googleCalendarProvider } from "./google-calendar-provider";
import { microsoftCalendarProvider } from "./microsoft-calendar-provider";

/**
 * The calendars LobbyStack mirrors: Google Calendar and Outlook. A connection's
 * provider column names one; the dashboard and the API ask its client for the
 * account's calendars, and the worker copies busy times and writes appointments.
 */
export const MIRROR_CALENDAR_PROVIDERS = ["google", "microsoft"] as const;
export type MirrorCalendarProviderName = (typeof MIRROR_CALENDAR_PROVIDERS)[number];

export function isMirrorCalendarProvider(value: string): value is MirrorCalendarProviderName {
  return (MIRROR_CALENDAR_PROVIDERS as readonly string[]).includes(value);
}

/** Whether the deployment has the provider's variables. An unknown provider never is. */
export function mirrorCalendarConfigured(provider: string): boolean {
  if (provider === "google") return googleCalendarConfigured();
  if (provider === "microsoft") return calendarIntegrationConfigured("microsoft");
  return false;
}

/** The refusal when it hasn't: the same words and code as the start route's. */
export function mirrorCalendarUnavailable(provider: string): { message: string; code: string } {
  if (provider === "microsoft") return { message: calendarIntegrationUnavailable("microsoft"), code: calendarIntegrationUnavailableCode("microsoft") };
  return { message: GOOGLE_CALENDAR_UNAVAILABLE, code: "google_calendar_unavailable" };
}

/** The provider's client. Throws when the deployment lacks its variables, so check mirrorCalendarConfigured first. */
export function mirrorCalendarClient(provider: string): CalendarProvider {
  if (provider === "microsoft") return microsoftCalendarProvider();
  if (provider === "google") return googleCalendarProvider();
  throw new Error("This calendar connection has no mirrored calendar provider.");
}
