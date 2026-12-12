/**
 * The calendars LobbyStack mirrors: it copies their busy times every 15
 * minutes and writes its own appointments into them, while it keeps the
 * services, staff, hours and bookings itself
 * (docs/features/timezone-and-calendar.md). A connection's `provider` column
 * holds one of these names.
 */
export const CALENDAR_PROVIDER_NAMES = ["google", "microsoft"] as const;
export type CalendarProviderName = (typeof CALENDAR_PROVIDER_NAMES)[number];

export function isCalendarProviderName(value: unknown): value is CalendarProviderName {
  return typeof value === "string" && (CALENDAR_PROVIDER_NAMES as readonly string[]).includes(value);
}

/** One of the account's calendars. accessRole "owner" or "writer" is one LobbyStack may write appointments to. */
export type CalendarSummary = { id: string; summary: string; primary: boolean; accessRole?: string };

/** Busy time in UTC. externalEventId lets booking tell LobbyStack's own appointment events apart from the rest. */
export type CalendarBusyBlock = { startsAt: string; endsAt: string; externalEventId?: string };

/**
 * What the dashboard and the worker ask of a mirrored calendar. Each call
 * gets fetchWithTimeout's 15 seconds, so a stalled provider ends a request or
 * a job instead of holding it.
 */
export interface CalendarProvider {
  /** The provider's sign-in page, which sends the owner back with a code and this state. */
  buildAuthorizationUrl(input: { state: string }): string;
  exchangeCode(code: string): Promise<{ accessToken: string; refreshToken?: string; expiresIn: number }>;
  /** Throws an error with reconnectRequired true when only connecting again can help. */
  refreshAccessToken(input: { refreshToken: string }): Promise<{ accessToken: string; expiresIn: number; refreshToken?: string }>;
  getAccount(input: { accessToken: string }): Promise<{ id: string; email?: string }>;
  listCalendars(input: { accessToken: string }): Promise<CalendarSummary[]>;
  /**
   * Busy times between startsAt and endsAt. Fails rather than return a partial
   * list, so an incomplete mirror never shows open time. `timezone`, an IANA
   * zone, places all-day events where the provider gives only their dates.
   */
  getBusyBlocks(input: { accessToken: string; calendarId: string; startsAt: string; endsAt: string; timezone?: string }): Promise<CalendarBusyBlock[]>;
  /**
   * Writes an appointment's event. `eventId` is the id stored from an earlier
   * write; `clientEventId`, made from the appointment's id, keeps a retried
   * first write from adding a second event.
   */
  upsertEvent(input: { accessToken: string; calendarId: string; eventId?: string; clientEventId?: string; title: string; startsAt: string; endsAt: string; description?: string }): Promise<{ externalEventId: string }>;
  /**
   * Removes an appointment's event; one already gone counts as removed.
   * `clientEventId` is set when no id was stored, and `eventId` is then the
   * same value.
   */
  deleteEvent(input: { accessToken: string; calendarId: string; eventId: string; clientEventId?: string }): Promise<void>;
}
