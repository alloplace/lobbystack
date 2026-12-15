/**
 * The schedulers a service can book in instead of LobbyStack: the business
 * keeps its hours, hosts and rules there, and LobbyStack asks it for open
 * times, books, moves and cancels, keeping a copy of each booking it made
 * (docs/features/calendar-integrations.md). A scheduler connection's
 * `provider` column holds one of these names.
 */
export const SCHEDULER_PROVIDER_NAMES = ["calcom", "calendly"] as const;
export type SchedulerProviderName = (typeof SCHEDULER_PROVIDER_NAMES)[number];

export function isSchedulerProviderName(value: unknown): value is SchedulerProviderName {
  return typeof value === "string" && (SCHEDULER_PROVIDER_NAMES as readonly string[]).includes(value);
}

/** How messages and the dashboard name each scheduler. */
export const SCHEDULER_LABELS: Record<SchedulerProviderName, string> = { calcom: "Cal.com", calendly: "Calendly" };

export type SchedulerTokens = { accessToken: string; refreshToken?: string; expiresIn: number };

/** The connected account. `organizationId` is Calendly's organization, which its webhooks need. */
export type SchedulerAccount = { id: string; name?: string; email?: string; timezone?: string; organizationId?: string };

/**
 * What a booking of an event type sends besides the person, read from the
 * event type when the owner links it and kept on the link.
 *   location: where the meeting happens, as the scheduler takes it. With
 *     `callerPhone`, the caller's own number is the place, as for a call the
 *     host makes to them.
 *   phoneField: Cal.com asks for the attendee's phone number, so the caller's
 *     number goes with the booking.
 *   phoneQuestion: Calendly asks a required phone number question, answered
 *     with the caller's number.
 */
export type SchedulerBookingDetails = {
  location?: { kind: string; value?: string; integration?: string; callerPhone?: true };
  phoneField?: true;
  phoneQuestion?: { question: string; position: number };
};

/**
 * Why LobbyStack can't book an event type, shown beside it in the picker:
 *   paid: it takes a payment
 *   seats: several people share each time
 *   recurring: one booking makes a series
 *   confirmation: the host confirms each booking first
 *   questions: it asks a required question LobbyStack can't answer
 *   location: the person must say where the meeting happens
 *   poll: a meeting poll, not a bookable time
 */
export type SchedulerUnsupportedReason = "paid" | "seats" | "recurring" | "confirmation" | "questions" | "location" | "poll";

export type SchedulerEventType = {
  /** Cal.com's numeric id, as text, or Calendly's event type URI. */
  id: string;
  name: string;
  durationMinutes: number;
  /** The scheduler's own booking page for it. */
  bookingUrl?: string;
  /** Whether a booking needs the person's email address. */
  needsEmail: boolean;
  /** Set when LobbyStack can't book it. */
  unsupported?: SchedulerUnsupportedReason;
  details: SchedulerBookingDetails;
};

/**
 * A booking as the scheduler has it. `id` is Cal.com's booking uid or
 * Calendly's scheduled event URI; Calendly also names the invitee, the
 * person's place in the event. A booking moved in the scheduler is cancelled
 * there with `movedTo` naming the booking that took its place.
 */
export type SchedulerBooking = {
  id: string;
  inviteeId?: string;
  startsAt: string;
  endsAt: string;
  status: "confirmed" | "pending" | "cancelled";
  movedTo?: { id: string; inviteeId?: string };
  cancelUrl?: string;
  rescheduleUrl?: string;
  /** The person booked, as the scheduler has them: a move that books anew books them again. */
  attendee?: { name?: string; email?: string };
};

export type SchedulerAttendee = { name: string; email?: string; phone?: string; timezone: string };

/**
 * Why a scheduler call failed:
 *   reconnect: the grant is gone or refused, so only connecting again helps
 *   limit: the scheduler's rate or plan limit, such as Calendly Free's five API bookings a day
 *   rejected: the scheduler refused the request, as for a time no longer open
 *   unavailable: the scheduler didn't answer, or failed on its side
 */
export type SchedulerErrorKind = "reconnect" | "limit" | "rejected" | "unavailable";

export class SchedulerError extends Error {
  constructor(readonly kind: SchedulerErrorKind, message: string, readonly responseStatus?: number) {
    super(message);
    this.name = "SchedulerError";
  }

  /** Lets token refreshes share the calendar code's reconnect handling. */
  get reconnectRequired(): boolean {
    return this.kind === "reconnect";
  }
}

/** The booking ids a webhook delivery names, once its signature checks out. */
export type SchedulerWebhookNotice = { event: string; bookingIds: string[] };

/**
 * What LobbyStack asks of a scheduler. Every call gets fetchWithTimeout's 15
 * seconds and throws a SchedulerError, so a stalled scheduler ends a call's
 * tool or a job instead of holding it.
 */
export interface SchedulerClient {
  readonly provider: SchedulerProviderName;
  /** Calendly requires PKCE: the start sends a challenge, the callback its verifier. */
  readonly usesPkce: boolean;
  buildAuthorizationUrl(input: { state: string; codeChallenge?: string }): string;
  exchangeCode(input: { code: string; codeVerifier?: string }): Promise<SchedulerTokens>;
  /** Both schedulers send a new refresh token with each refresh; the caller stores it. */
  refreshAccessToken(input: { refreshToken: string }): Promise<SchedulerTokens>;
  getAccount(input: { accessToken: string }): Promise<SchedulerAccount>;
  /** The account's active event types, each marked when LobbyStack can't book it. */
  listEventTypes(input: { accessToken: string; account: SchedulerAccount }): Promise<SchedulerEventType[]>;
  /**
   * Open start times, in UTC ISO, from startsAt up to endsAt. With
   * `rescheduleBookingId`, the time that booking holds counts as open where
   * the scheduler can say so (Cal.com), as for moving it to an overlapping time.
   */
  listOpenTimes(input: { accessToken: string; eventTypeId: string; startsAt: string; endsAt: string; rescheduleBookingId?: string }): Promise<string[]>;
  book(input: { accessToken: string; eventTypeId: string; startsAt: string; durationMinutes: number; attendee: SchedulerAttendee; details: SchedulerBookingDetails }): Promise<SchedulerBooking>;
  /**
   * The live booking LobbyStack made for this person at this time, or null.
   * A booking call that didn't answer may still have booked, so this asks
   * before LobbyStack says it failed.
   */
  findBooking(input: { accessToken: string; account: SchedulerAccount; eventTypeId: string; startsAt: string; endsAt: string; attendee: { name: string; email?: string } }): Promise<SchedulerBooking | null>;
  /** Cancels a booking; one already cancelled counts as cancelled. */
  cancel(input: { accessToken: string; bookingId: string; reason: string }): Promise<void>;
  /** Moves a booking in place; the result may carry a new id. Calendly has no such call. */
  reschedule?(input: { accessToken: string; bookingId: string; startsAt: string; reason: string }): Promise<SchedulerBooking>;
  /** The booking as the scheduler has it now, or null when it's gone. */
  getBooking(input: { accessToken: string; bookingId: string; inviteeId?: string }): Promise<SchedulerBooking | null>;
  /** Subscribes `url` to the account's cancellations and moves, signed with `secret`. */
  createWebhook(input: { accessToken: string; account: SchedulerAccount; url: string; secret: string }): Promise<{ id: string }>;
  /** Removes a subscription; one already gone counts as removed. */
  deleteWebhook(input: { accessToken: string; webhookId: string }): Promise<void>;
  /** The booking ids a delivery names, or null when its signature doesn't match `secret`. */
  readWebhook(input: { rawBody: string; headers: Headers; secret: string; now?: Date }): SchedulerWebhookNotice | null;
}
