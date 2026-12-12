import { assertCertificationOperationAllowed, assertCertificationRecipient } from "@lobbystack/shared";

import { hexHmac, jsonOf, sameHex, schedulerFailure, schedulerFetch, text, utcIso } from "./http";
import { SchedulerError, type SchedulerAccount, type SchedulerAttendee, type SchedulerBooking, type SchedulerBookingDetails, type SchedulerClient, type SchedulerEventType, type SchedulerTokens, type SchedulerUnsupportedReason, type SchedulerWebhookNotice } from "./types";

export type CalcomConfig = { clientId: string; clientSecret: string; redirectUri: string };

const API = "https://api.cal.com/v2";
const AUTHORIZE = "https://app.cal.com/auth/oauth2/authorize";
const LABEL = "Cal.com";
/**
 * The account's profile and event types, its bookings, and its webhooks. Cal.com
 * shows them to the owner when they connect.
 */
export const CALCOM_SCOPES = ["PROFILE_READ", "EVENT_TYPE_READ", "BOOKING_READ", "BOOKING_WRITE", "WEBHOOK_READ", "WEBHOOK_WRITE"] as const;
/**
 * Each endpoint's version. Without its own, Cal.com answers with an older
 * version of the endpoint, whose fields differ.
 */
const VERSION = { bookings: "2026-02-25", bookingList: "2026-05-01", slots: "2024-09-04", eventTypes: "2026-06-12" } as const;
/** Cancellations and moves made in Cal.com, which LobbyStack's copies follow. */
const WEBHOOK_TRIGGERS = ["BOOKING_CANCELLED", "BOOKING_RESCHEDULED", "BOOKING_REJECTED"] as const;
/** Booking fields LobbyStack fills, and the reason only asked when moving. Any other required one makes the event type unbookable. */
const FILLED_FIELDS = new Set(["name", "email", "attendeePhoneNumber", "location", "rescheduleReason"]);
/** Locations the host sets, which a booking only names. */
const HOST_LOCATIONS = new Set(["address", "link", "phone", "organizersDefaultApp"]);

type Json = Record<string, unknown>;

const record = (value: unknown): Json => value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};

function bookingStatus(value: unknown): SchedulerBooking["status"] {
  if (value === "accepted") return "confirmed";
  if (value === "cancelled" || value === "rejected") return "cancelled";
  return "pending";
}

function bookingOf(value: unknown): SchedulerBooking {
  // A recurring booking comes as its occurrences; LobbyStack books none, so the first stands for it.
  const data = record(Array.isArray(value) ? value[0] : value);
  const id = text(data.uid);
  const startsAt = utcIso(data.start);
  const endsAt = utcIso(data.end);
  if (!id || !startsAt || !endsAt) throw new SchedulerError("unavailable", "Cal.com returned a booking without its uid or times.");
  const movedTo = text(data.rescheduledToUid);
  const person = record(Array.isArray(data.attendees) ? data.attendees[0] : undefined);
  const attendee = { ...(text(person.name) ? { name: text(person.name)! } : {}), ...(text(person.email) ? { email: text(person.email)! } : {}) };
  return { id, startsAt, endsAt, status: bookingStatus(data.status), ...(movedTo ? { movedTo: { id: movedTo } } : {}), ...(Object.keys(attendee).length ? { attendee } : {}) };
}

/** The first location LobbyStack can name for a booking, or the reason it can't. */
function locationOf(locations: unknown): { location?: SchedulerBookingDetails["location"]; unsupported?: true } {
  if (!Array.isArray(locations) || !locations.length) return {};
  for (const item of locations.map(record)) {
    const type = text(item.type);
    if (!type) continue;
    if (HOST_LOCATIONS.has(type)) return { location: { kind: type } };
    if (type === "integration" && text(item.integration)) return { location: { kind: type, integration: text(item.integration)! } };
    if (type === "attendeePhone") return { location: { kind: type, callerPhone: true } };
  }
  // Only places the person describes, or ones Cal.com didn't name: with nothing to send, let Cal.com pick unless the person must answer.
  return locations.map(record).some((item) => item.type === "attendeeAddress" || item.type === "attendeeDefined") ? { unsupported: true } : {};
}

function eventTypeOf(value: unknown): SchedulerEventType | null {
  const item = record(value);
  const id = typeof item.id === "number" || typeof item.id === "string" ? String(item.id) : undefined;
  const name = text(item.title);
  const durationMinutes = typeof item.lengthInMinutes === "number" ? item.lengthInMinutes : NaN;
  if (!id || !name || !Number.isInteger(durationMinutes) || durationMinutes <= 0) return null;
  const fields = Array.isArray(item.bookingFields) ? item.bookingFields.map(record) : [];
  const asked = (field: Json) => field.hidden !== true;
  const required = (field: Json) => asked(field) && field.required === true;
  const email = fields.find((field) => field.field === "email" || field.slug === "email");
  const phone = fields.find((field) => field.field === "attendeePhoneNumber" || field.slug === "attendeePhoneNumber");
  const seats = record(item.seats);
  const recurrence = record(item.recurrence);
  const confirmation = record(item.confirmationPolicy);
  const { location, unsupported: locationUnsupported } = locationOf(item.locations);
  const unsupported: SchedulerUnsupportedReason | undefined =
    typeof item.price === "number" && item.price > 0 ? "paid"
      : Object.keys(seats).length && seats.disabled !== true ? "seats"
        : Object.keys(recurrence).length && recurrence.disabled !== true ? "recurring"
          : Object.keys(confirmation).length && confirmation.disabled !== true ? "confirmation"
            : fields.some((field) => required(field) && !FILLED_FIELDS.has(String(field.field ?? field.slug))) ? "questions"
              : locationUnsupported ? "location"
                : undefined;
  return {
    id,
    name,
    durationMinutes,
    ...(text(item.bookingUrl) ? { bookingUrl: text(item.bookingUrl)! } : {}),
    // Cal.com asks for an email unless the owner made it optional.
    needsEmail: !email || required(email) || (email.required === undefined && asked(email)),
    ...(unsupported ? { unsupported } : {}),
    details: { ...(location ? { location } : {}), ...(phone && required(phone) ? { phoneField: true as const } : {}) },
  };
}

function locationInput(details: SchedulerBookingDetails, attendee: SchedulerAttendee): Json | undefined {
  const location = details.location;
  if (!location) return undefined;
  if (location.callerPhone) {
    if (!attendee.phone) throw new SchedulerError("rejected", "Cal.com needs the caller's phone number as the meeting place.");
    return { type: "attendeePhone", phone: attendee.phone };
  }
  return location.kind === "integration" ? { type: "integration", integration: location.integration } : { type: location.kind };
}

/**
 * Cal.com through its v2 API and an OAuth client Cal.com approved. Every
 * call sends the business's own token, so Cal.com's limit of 120 requests a
 * minute applies to each account rather than to the deployment.
 */
export class CalcomSchedulerClient implements SchedulerClient {
  readonly provider = "calcom" as const;
  readonly usesPkce = false;

  constructor(private readonly config: CalcomConfig) {}

  buildAuthorizationUrl(input: { state: string }): string {
    const url = new URL(AUTHORIZE);
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("redirect_uri", this.config.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", CALCOM_SCOPES.join(" "));
    url.searchParams.set("state", input.state);
    return url.toString();
  }

  private async token(body: Record<string, string>, action: string): Promise<SchedulerTokens> {
    const response = await schedulerFetch(LABEL, `${API}/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ client_id: this.config.clientId, client_secret: this.config.clientSecret, ...body }),
    });
    const payload = await jsonOf(response);
    // A refused code or refresh token (400 or 401) can only be fixed by connecting again.
    if (!response.ok) throw schedulerFailure(LABEL, action, response.status, response.status === 400 || response.status === 401 ? "reconnect" : undefined);
    const accessToken = text(payload.access_token);
    const expiresIn = payload.expires_in;
    if (!accessToken || typeof expiresIn !== "number" || !Number.isFinite(expiresIn) || expiresIn <= 0) throw new SchedulerError("unavailable", `Cal.com returned an invalid ${action} response.`);
    return { accessToken, expiresIn, ...(text(payload.refresh_token) ? { refreshToken: text(payload.refresh_token)! } : {}) };
  }

  async exchangeCode(input: { code: string }): Promise<SchedulerTokens> {
    return await this.token({ grant_type: "authorization_code", code: input.code, redirect_uri: this.config.redirectUri }, "token exchange");
  }

  async refreshAccessToken(input: { refreshToken: string }): Promise<SchedulerTokens> {
    return await this.token({ grant_type: "refresh_token", refresh_token: input.refreshToken }, "token refresh");
  }

  private async call(accessToken: string, path: string, action: string, init: { method?: string; version?: string; body?: unknown; query?: Record<string, string> } = {}): Promise<{ response: Response; payload: Json }> {
    const url = new URL(`${API}${path}`);
    for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, value);
    const response = await schedulerFetch(LABEL, url.toString(), {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: "application/json",
        ...(init.version ? { "cal-api-version": init.version } : {}),
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const payload = await jsonOf(response);
    if (!response.ok) throw schedulerFailure(LABEL, action, response.status);
    return { response, payload };
  }

  async getAccount(input: { accessToken: string }): Promise<SchedulerAccount> {
    const { payload } = await this.call(input.accessToken, "/me", "account lookup");
    const data = record(payload.data);
    const id = typeof data.id === "number" || typeof data.id === "string" ? String(data.id) : undefined;
    if (!id) throw new SchedulerError("unavailable", "Cal.com account lookup did not return an account id.");
    const name = text(data.name) ?? text(data.username);
    return { id, ...(name ? { name } : {}), ...(text(data.email) ? { email: text(data.email)! } : {}), ...(text(data.timeZone) ? { timezone: text(data.timeZone)! } : {}) };
  }

  async listEventTypes(input: { accessToken: string }): Promise<SchedulerEventType[]> {
    const { payload } = await this.call(input.accessToken, "/event-types", "event type list", { version: VERSION.eventTypes });
    const items = Array.isArray(payload.data) ? payload.data : [];
    return items.map(eventTypeOf).filter((item): item is SchedulerEventType => item !== null);
  }

  async listOpenTimes(input: { accessToken: string; eventTypeId: string; startsAt: string; endsAt: string; rescheduleBookingId?: string }): Promise<string[]> {
    const from = Date.parse(input.startsAt);
    const to = Date.parse(input.endsAt);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
    const { payload } = await this.call(input.accessToken, "/slots", "open time lookup", {
      version: VERSION.slots,
      query: {
        eventTypeId: input.eventTypeId, start: new Date(from).toISOString(), end: new Date(to).toISOString(), timeZone: "UTC", format: "range",
        // The booking being moved: Cal.com counts its own time as open.
        ...(input.rescheduleBookingId ? { bookingUidToReschedule: input.rescheduleBookingId } : {}),
      },
    });
    const days = record(payload.data);
    const starts = Object.values(days).flatMap((slots) => Array.isArray(slots) ? slots.map((slot) => utcIso(typeof slot === "string" ? slot : record(slot).start)) : []);
    const now = Date.now();
    return [...new Set(starts.filter((start): start is string => Boolean(start) && Date.parse(start!) >= from && Date.parse(start!) < to && Date.parse(start!) > now))].sort();
  }

  async book(input: { accessToken: string; eventTypeId: string; startsAt: string; attendee: SchedulerAttendee; details: SchedulerBookingDetails }): Promise<SchedulerBooking> {
    // A certification run books only for its own addresses, and never without one.
    if (input.attendee.email) assertCertificationRecipient("email", input.attendee.email);
    else assertCertificationOperationAllowed();
    const eventTypeId = Number(input.eventTypeId);
    if (!Number.isSafeInteger(eventTypeId)) throw new SchedulerError("rejected", "The Cal.com event type id is not a number.");
    const location = locationInput(input.details, input.attendee);
    const { payload } = await this.call(input.accessToken, "/bookings", "booking", {
      method: "POST",
      version: VERSION.bookings,
      body: {
        start: new Date(input.startsAt).toISOString(),
        eventTypeId,
        attendee: {
          name: input.attendee.name,
          timeZone: input.attendee.timezone,
          ...(input.attendee.email ? { email: input.attendee.email } : {}),
          ...(input.details.phoneField && input.attendee.phone ? { phoneNumber: input.attendee.phone } : {}),
        },
        ...(location ? { location } : {}),
        metadata: { source: "lobbystack" },
      },
    });
    return bookingOf(payload.data);
  }

  /** Cal.com's bookings of the event type around that time for that person, and the one LobbyStack's metadata marks. */
  async findBooking(input: { accessToken: string; eventTypeId: string; startsAt: string; endsAt: string; attendee: { name: string; email?: string } }): Promise<SchedulerBooking | null> {
    const start = Date.parse(input.startsAt);
    const end = Date.parse(input.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    const { payload } = await this.call(input.accessToken, "/bookings", "booking search", {
      version: VERSION.bookingList,
      query: {
        eventTypeId: input.eventTypeId,
        afterStart: new Date(start - 60_000).toISOString(),
        beforeEnd: new Date(end + 60_000).toISOString(),
        ...(input.attendee.email ? { attendeeEmail: input.attendee.email } : { attendeeName: input.attendee.name }),
        limit: "20",
      },
    });
    const startsAt = new Date(start).toISOString();
    const found = (Array.isArray(payload.data) ? payload.data.map(record) : []).find((item) =>
      utcIso(item.start) === startsAt && record(item.metadata).source === "lobbystack" && item.status !== "cancelled" && item.status !== "rejected");
    return found ? bookingOf(found) : null;
  }

  async getBooking(input: { accessToken: string; bookingId: string }): Promise<SchedulerBooking | null> {
    try {
      const { payload } = await this.call(input.accessToken, `/bookings/${encodeURIComponent(input.bookingId)}`, "booking lookup", { version: VERSION.bookings });
      return bookingOf(payload.data);
    } catch (error) {
      if (error instanceof SchedulerError && error.responseStatus === 404) return null;
      throw error;
    }
  }

  async cancel(input: { accessToken: string; bookingId: string; reason: string }): Promise<void> {
    try {
      await this.call(input.accessToken, `/bookings/${encodeURIComponent(input.bookingId)}/cancel`, "cancellation", { method: "POST", version: VERSION.bookings, body: { cancellationReason: input.reason } });
    } catch (error) {
      // Cal.com refuses to cancel twice; a booking already gone or cancelled is what was asked for.
      if (!(error instanceof SchedulerError) || error.kind !== "rejected") throw error;
      const current = await this.getBooking(input);
      if (current && current.status !== "cancelled") throw error;
    }
  }

  async reschedule(input: { accessToken: string; bookingId: string; startsAt: string; reason: string }): Promise<SchedulerBooking> {
    const { payload } = await this.call(input.accessToken, `/bookings/${encodeURIComponent(input.bookingId)}/reschedule`, "move", {
      method: "POST",
      version: VERSION.bookings,
      body: { start: new Date(input.startsAt).toISOString(), reschedulingReason: input.reason },
    });
    return bookingOf(payload.data);
  }

  async createWebhook(input: { accessToken: string; url: string; secret: string }): Promise<{ id: string }> {
    const { payload } = await this.call(input.accessToken, "/webhooks", "webhook setup", { method: "POST", body: { active: true, subscriberUrl: input.url, triggers: WEBHOOK_TRIGGERS, secret: input.secret } });
    const id = record(payload.data).id;
    if (typeof id !== "number" && typeof id !== "string") throw new SchedulerError("unavailable", "Cal.com webhook setup did not return its id.");
    return { id: String(id) };
  }

  async deleteWebhook(input: { accessToken: string; webhookId: string }): Promise<void> {
    try {
      await this.call(input.accessToken, `/webhooks/${encodeURIComponent(input.webhookId)}`, "webhook removal", { method: "DELETE" });
    } catch (error) {
      if (!(error instanceof SchedulerError) || error.responseStatus !== 404) throw error;
    }
  }

  /** X-Cal-Signature-256 is the hex HMAC-SHA256 of the raw body, keyed with the webhook's secret. */
  readWebhook(input: { rawBody: string; headers: Headers; secret: string }): SchedulerWebhookNotice | null {
    const signature = input.headers.get("x-cal-signature-256") ?? "";
    if (!input.secret || !sameHex(hexHmac(input.secret, input.rawBody), signature)) return null;
    let body: Json;
    try {
      body = record(JSON.parse(input.rawBody));
    } catch {
      return null;
    }
    // Moves name the booking they replaced as well as the new one.
    const payload = record(body.payload);
    const ids = ["uid", "rescheduleUid", "rescheduledFromUid", "rescheduledToUid", "bookingUid"].map((key) => text(payload[key])).filter((id): id is string => Boolean(id));
    return { event: text(body.triggerEvent) ?? "unknown", bookingIds: [...new Set(ids)] };
  }
}
