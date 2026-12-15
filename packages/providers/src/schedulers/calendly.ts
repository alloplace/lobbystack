import { assertCertificationRecipient } from "@lobbystack/shared";

import { hexHmac, jsonOf, sameHex, schedulerFailure, schedulerFetch, text, utcIso } from "./http";
import { SchedulerError, type SchedulerAccount, type SchedulerAttendee, type SchedulerBooking, type SchedulerBookingDetails, type SchedulerClient, type SchedulerEventType, type SchedulerTokens, type SchedulerUnsupportedReason, type SchedulerWebhookNotice } from "./types";

export type CalendlyConfig = { clientId: string; clientSecret: string; redirectUri: string };

const API = "https://api.calendly.com";
const AUTH = "https://auth.calendly.com";
const LABEL = "Calendly";
/** Its profile and event types, booking and cancelling, and webhooks. scheduled_events:write includes reading them. */
export const CALENDLY_SCOPES = ["users:read", "event_types:read", "scheduled_events:write", "webhooks:write"] as const;
/** New bookings carry the one they replaced when the person moved it in Calendly; cancellations end the rest. */
const WEBHOOK_EVENTS = ["invitee.created", "invitee.canceled"] as const;
/** Calendly signs a delivery with its time. Deliveries only start a fresh read of the booking, so a late one is still safe. */
const SIGNATURE_TOLERANCE_MS = 10 * 60_000;
/** Calendly's available times come at most a week at a time on older accounts. */
const OPEN_TIMES_WINDOW_MS = 7 * 24 * 60 * 60_000;
const CONFERENCES = new Set(["zoom_conference", "google_conference", "microsoft_teams_conference", "webex_conference", "gotomeeting_conference"]);

type Json = Record<string, unknown>;

const record = (value: unknown): Json => value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};

/** A link Calendly gave, used only when it points at Calendly's API: the token never goes anywhere else. */
function apiUri(value: unknown): string | undefined {
  const uri = text(value);
  return uri && uri.startsWith(`${API}/`) && !uri.includes("..") ? uri : undefined;
}

/** An invitee's URI holds its event's: .../scheduled_events/{event}/invitees/{invitee}. */
function eventOfInvitee(inviteeUri: string): string | undefined {
  const index = inviteeUri.indexOf("/invitees/");
  return index > 0 ? inviteeUri.slice(0, index) : undefined;
}

function locationOf(locations: unknown): { location?: SchedulerBookingDetails["location"]; unsupported?: true } {
  if (!Array.isArray(locations) || !locations.length) return {};
  for (const item of locations.map(record)) {
    const kind = text(item.kind);
    if (!kind) continue;
    if (kind === "outbound_call") return { location: { kind, callerPhone: true } };
    if (CONFERENCES.has(kind)) return { location: { kind } };
    const value = kind === "inbound_call" ? text(item.phone_number) : kind === "physical" || kind === "custom" ? text(item.location) : undefined;
    if (value) return { location: { kind, value } };
  }
  // Only places the person must describe.
  return { unsupported: true };
}

function eventTypeOf(value: unknown): SchedulerEventType | null {
  const item = record(value);
  const id = apiUri(item.uri);
  const name = text(item.name);
  const durationMinutes = typeof item.duration === "number" ? item.duration : NaN;
  if (!id || !name || !Number.isInteger(durationMinutes) || durationMinutes <= 0 || item.active === false) return null;
  const questions = (Array.isArray(item.custom_questions) ? item.custom_questions.map(record) : []).filter((question) => question.enabled !== false);
  const phoneQuestion = questions.find((question) => question.required === true && question.type === "phone_number");
  const { location, unsupported: locationUnsupported } = locationOf(item.locations);
  const unsupported: SchedulerUnsupportedReason | undefined =
    item.booking_method === "poll" ? "poll"
      // Calendly cancels a whole event, so a time several people share can't be cancelled for one of them.
      : item.kind === "group" ? "seats"
        : questions.some((question) => question.required === true && question.type !== "phone_number") ? "questions"
          : locationUnsupported ? "location"
            : undefined;
  return {
    id,
    name,
    durationMinutes,
    ...(text(item.scheduling_url) ? { bookingUrl: text(item.scheduling_url)! } : {}),
    needsEmail: true,
    ...(unsupported ? { unsupported } : {}),
    details: {
      ...(location ? { location } : {}),
      ...(phoneQuestion && text(phoneQuestion.name) ? { phoneQuestion: { question: text(phoneQuestion.name)!, position: typeof phoneQuestion.position === "number" ? phoneQuestion.position : 0 } } : {}),
    },
  };
}

/**
 * Calendly through its v2 API and an OAuth app, which Calendly requires to
 * use PKCE. Calendly Free takes five bookings a day per user through the
 * API; past that it refuses, and LobbyStack takes the request as a message.
 */
export class CalendlySchedulerClient implements SchedulerClient {
  readonly provider = "calendly" as const;
  readonly usesPkce = true;

  constructor(private readonly config: CalendlyConfig) {}

  buildAuthorizationUrl(input: { state: string; codeChallenge?: string }): string {
    if (!input.codeChallenge) throw new Error("Calendly sign-in needs a PKCE code challenge.");
    const url = new URL(`${AUTH}/oauth/authorize`);
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", this.config.redirectUri);
    url.searchParams.set("scope", CALENDLY_SCOPES.join(" "));
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("code_challenge", input.codeChallenge);
    url.searchParams.set("state", input.state);
    return url.toString();
  }

  private async token(body: Record<string, string>, action: string): Promise<SchedulerTokens> {
    const response = await schedulerFetch(LABEL, `${AUTH}/oauth/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
        authorization: `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams(body),
    });
    const payload = await jsonOf(response);
    if (!response.ok) throw schedulerFailure(LABEL, action, response.status, response.status === 400 || response.status === 401 ? "reconnect" : undefined);
    const accessToken = text(payload.access_token);
    const expiresIn = payload.expires_in;
    if (!accessToken || typeof expiresIn !== "number" || !Number.isFinite(expiresIn) || expiresIn <= 0) throw new SchedulerError("unavailable", `Calendly returned an invalid ${action} response.`);
    return { accessToken, expiresIn, ...(text(payload.refresh_token) ? { refreshToken: text(payload.refresh_token)! } : {}) };
  }

  async exchangeCode(input: { code: string; codeVerifier?: string }): Promise<SchedulerTokens> {
    if (!input.codeVerifier) throw new SchedulerError("rejected", "Calendly sign-in needs its PKCE code verifier.");
    return await this.token({ grant_type: "authorization_code", code: input.code, redirect_uri: this.config.redirectUri, code_verifier: input.codeVerifier }, "token exchange");
  }

  async refreshAccessToken(input: { refreshToken: string }): Promise<SchedulerTokens> {
    return await this.token({ grant_type: "refresh_token", refresh_token: input.refreshToken }, "token refresh");
  }

  private async call(accessToken: string, url: string, action: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; payload: Json }> {
    if (!url.startsWith(`${API}/`)) throw new SchedulerError("rejected", `Calendly ${action} named an address outside Calendly's API.`);
    const response = await schedulerFetch(LABEL, url, {
      method: init.method ?? "GET",
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json", ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const payload = await jsonOf(response);
    if (!response.ok) {
      // Calendly refuses a booking past the plan's daily limit as forbidden; its message says so.
      const said = `${text(payload.title) ?? ""} ${text(payload.message) ?? ""}`;
      throw schedulerFailure(LABEL, action, response.status, response.status === 403 && /limit/i.test(said) ? "limit" : undefined);
    }
    return { status: response.status, payload };
  }

  async getAccount(input: { accessToken: string }): Promise<SchedulerAccount> {
    const { payload } = await this.call(input.accessToken, `${API}/users/me`, "account lookup");
    const resource = record(payload.resource);
    const id = apiUri(resource.uri);
    if (!id) throw new SchedulerError("unavailable", "Calendly account lookup did not return an account.");
    const organizationId = apiUri(resource.current_organization);
    return {
      id,
      ...(text(resource.name) ? { name: text(resource.name)! } : {}),
      ...(text(resource.email) ? { email: text(resource.email)! } : {}),
      ...(text(resource.timezone) ? { timezone: text(resource.timezone)! } : {}),
      ...(organizationId ? { organizationId } : {}),
    };
  }

  async listEventTypes(input: { accessToken: string; account: SchedulerAccount }): Promise<SchedulerEventType[]> {
    const first = new URL(`${API}/event_types`);
    first.searchParams.set("user", input.account.id);
    first.searchParams.set("active", "true");
    first.searchParams.set("count", "100");
    const types: SchedulerEventType[] = [];
    let next: string | undefined = first.toString();
    for (let page = 0; page < 5 && next; page++) {
      const { payload } = await this.call(input.accessToken, next, "event type list");
      for (const item of Array.isArray(payload.collection) ? payload.collection : []) {
        const type = eventTypeOf(item);
        if (type) types.push(type);
      }
      const following = apiUri(record(payload.pagination).next_page);
      next = following && following !== next ? following : undefined;
    }
    return types;
  }

  /** Calendly has no move, so a booking being moved still holds its time: `rescheduleBookingId` changes nothing here. */
  async listOpenTimes(input: { accessToken: string; eventTypeId: string; startsAt: string; endsAt: string; rescheduleBookingId?: string }): Promise<string[]> {
    const eventType = apiUri(input.eventTypeId);
    if (!eventType) throw new SchedulerError("rejected", "The Calendly event type is not one of Calendly's.");
    // Calendly refuses a start in the past.
    const from = Math.max(Date.parse(input.startsAt), Date.now() + 60_000);
    const to = Date.parse(input.endsAt);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
    const starts = new Set<string>();
    for (let windowStart = from; windowStart < to; windowStart += OPEN_TIMES_WINDOW_MS) {
      const url = new URL(`${API}/event_type_available_times`);
      url.searchParams.set("event_type", eventType);
      url.searchParams.set("start_time", new Date(windowStart).toISOString());
      url.searchParams.set("end_time", new Date(Math.min(windowStart + OPEN_TIMES_WINDOW_MS, to)).toISOString());
      const { payload } = await this.call(input.accessToken, url.toString(), "open time lookup");
      for (const item of Array.isArray(payload.collection) ? payload.collection.map(record) : []) {
        const start = utcIso(item.start_time);
        if (start && item.status !== "unavailable" && Date.parse(start) >= from && Date.parse(start) < to) starts.add(start);
      }
    }
    return [...starts].sort();
  }

  async book(input: { accessToken: string; eventTypeId: string; startsAt: string; durationMinutes: number; attendee: SchedulerAttendee; details: SchedulerBookingDetails }): Promise<SchedulerBooking> {
    const eventType = apiUri(input.eventTypeId);
    if (!eventType) throw new SchedulerError("rejected", "The Calendly event type is not one of Calendly's.");
    if (!input.attendee.email) throw new SchedulerError("rejected", "Calendly needs the person's email address.");
    assertCertificationRecipient("email", input.attendee.email);
    const location = input.details.location;
    if (location?.callerPhone && !input.attendee.phone) throw new SchedulerError("rejected", "Calendly needs the caller's phone number for the host to call.");
    const question = input.details.phoneQuestion;
    if (question && !input.attendee.phone) throw new SchedulerError("rejected", "Calendly asks for the caller's phone number.");
    const start = new Date(input.startsAt);
    const { payload } = await this.call(input.accessToken, `${API}/invitees`, "booking", {
      method: "POST",
      body: {
        event_type: eventType,
        start_time: start.toISOString().replace(/\.\d{3}Z$/, "Z"),
        invitee: { name: input.attendee.name, email: input.attendee.email, timezone: input.attendee.timezone },
        ...(location ? { location: { kind: location.kind, ...(location.callerPhone ? { location: input.attendee.phone } : location.value ? { location: location.value } : {}) } } : {}),
        ...(question ? { questions_and_answers: [{ question: question.question, answer: input.attendee.phone, position: question.position }] } : {}),
      },
    });
    const resource = record(payload.resource);
    const inviteeId = apiUri(resource.uri);
    const id = apiUri(resource.event) ?? (inviteeId ? eventOfInvitee(inviteeId) : undefined);
    if (!id || !inviteeId) throw new SchedulerError("unavailable", "Calendly returned a booking without its event.");
    return {
      id,
      inviteeId,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + input.durationMinutes * 60_000).toISOString(),
      status: "confirmed",
      ...(text(resource.cancel_url) ? { cancelUrl: text(resource.cancel_url)! } : {}),
      ...(text(resource.reschedule_url) ? { rescheduleUrl: text(resource.reschedule_url)! } : {}),
    };
  }

  /** The account's active event at that time with that person among its invitees, and their place in it. */
  async findBooking(input: { accessToken: string; account: SchedulerAccount; eventTypeId: string; startsAt: string; endsAt: string; attendee: { name: string; email?: string } }): Promise<SchedulerBooking | null> {
    const eventType = apiUri(input.eventTypeId);
    const start = Date.parse(input.startsAt);
    if (!eventType || !input.attendee.email || !Number.isFinite(start)) return null;
    const events = new URL(`${API}/scheduled_events`);
    events.searchParams.set("user", input.account.id);
    events.searchParams.set("invitee_email", input.attendee.email);
    events.searchParams.set("min_start_time", new Date(start - 60_000).toISOString());
    events.searchParams.set("max_start_time", new Date(start + 60_000).toISOString());
    events.searchParams.set("status", "active");
    events.searchParams.set("count", "20");
    const startsAt = new Date(start).toISOString();
    const { payload } = await this.call(input.accessToken, events.toString(), "booking search");
    const event = (Array.isArray(payload.collection) ? payload.collection.map(record) : []).find((item) => item.event_type === eventType && utcIso(item.start_time) === startsAt);
    const eventUri = event ? apiUri(event.uri) : undefined;
    const endsAt = event ? utcIso(event.end_time) : undefined;
    if (!eventUri || !endsAt) return null;
    const invitees = new URL(`${eventUri}/invitees`);
    invitees.searchParams.set("email", input.attendee.email);
    invitees.searchParams.set("status", "active");
    const { payload: found } = await this.call(input.accessToken, invitees.toString(), "booking search");
    const invitee = (Array.isArray(found.collection) ? found.collection.map(record) : [])[0];
    const inviteeId = invitee ? apiUri(invitee.uri) : undefined;
    if (!invitee || !inviteeId) return null;
    return {
      id: eventUri,
      inviteeId,
      startsAt,
      endsAt,
      status: "confirmed",
      ...(text(invitee.cancel_url) ? { cancelUrl: text(invitee.cancel_url)! } : {}),
      ...(text(invitee.reschedule_url) ? { rescheduleUrl: text(invitee.reschedule_url)! } : {}),
    };
  }

  private async resource(accessToken: string, uri: string, action: string): Promise<Json | null> {
    try {
      return record((await this.call(accessToken, uri, action)).payload.resource);
    } catch (error) {
      if (error instanceof SchedulerError && error.responseStatus === 404) return null;
      throw error;
    }
  }

  async getBooking(input: { accessToken: string; bookingId: string; inviteeId?: string }): Promise<SchedulerBooking | null> {
    const eventUri = apiUri(input.bookingId);
    if (!eventUri) return null;
    const invitee = input.inviteeId && apiUri(input.inviteeId) ? await this.resource(input.accessToken, input.inviteeId, "booking lookup") : undefined;
    if (invitee === null) return null;
    const event = await this.resource(input.accessToken, eventUri, "booking lookup");
    if (!event) return null;
    const startsAt = utcIso(event.start_time);
    const endsAt = utcIso(event.end_time);
    if (!startsAt || !endsAt) throw new SchedulerError("unavailable", "Calendly returned an event without its times.");
    const cancelled = event.status === "canceled" || invitee?.status === "canceled";
    const newInvitee = invitee?.rescheduled === true ? apiUri(invitee.new_invitee) : undefined;
    const newEvent = newInvitee ? eventOfInvitee(newInvitee) : undefined;
    return {
      id: eventUri,
      ...(input.inviteeId ? { inviteeId: input.inviteeId } : {}),
      startsAt,
      endsAt,
      status: cancelled ? "cancelled" : "confirmed",
      ...(cancelled && newInvitee && newEvent ? { movedTo: { id: newEvent, inviteeId: newInvitee } } : {}),
      ...(text(invitee?.cancel_url) ? { cancelUrl: text(invitee?.cancel_url)! } : {}),
      ...(text(invitee?.reschedule_url) ? { rescheduleUrl: text(invitee?.reschedule_url)! } : {}),
      ...(invitee && (text(invitee.name) || text(invitee.email)) ? { attendee: { ...(text(invitee.name) ? { name: text(invitee.name)! } : {}), ...(text(invitee.email) ? { email: text(invitee.email)! } : {}) } } : {}),
    };
  }

  async cancel(input: { accessToken: string; bookingId: string; reason: string }): Promise<void> {
    const eventUri = apiUri(input.bookingId);
    if (!eventUri) throw new SchedulerError("rejected", "The Calendly event is not one of Calendly's.");
    try {
      await this.call(input.accessToken, `${eventUri}/cancellation`, "cancellation", { method: "POST", body: { reason: input.reason.slice(0, 500) } });
    } catch (error) {
      // Calendly refuses to cancel twice; an event already gone or cancelled is what was asked for.
      if (!(error instanceof SchedulerError) || error.kind !== "rejected") throw error;
      const current = await this.resource(input.accessToken, eventUri, "booking lookup");
      if (current && current.status !== "canceled") throw error;
    }
  }

  private async subscribe(input: { accessToken: string; account: SchedulerAccount; url: string; secret: string }): Promise<string> {
    const { payload } = await this.call(input.accessToken, `${API}/webhook_subscriptions`, "webhook setup", {
      method: "POST",
      body: { url: input.url, events: WEBHOOK_EVENTS, organization: input.account.organizationId, user: input.account.id, scope: "user", signing_key: input.secret },
    });
    const uri = apiUri(record(payload.resource).uri);
    if (!uri) throw new SchedulerError("unavailable", "Calendly webhook setup did not return its subscription.");
    return uri;
  }

  async createWebhook(input: { accessToken: string; account: SchedulerAccount; url: string; secret: string }): Promise<{ id: string }> {
    if (!input.account.organizationId) throw new SchedulerError("rejected", "Calendly webhooks need the account's organization.");
    try {
      return { id: await this.subscribe(input) };
    } catch (error) {
      // One for this address is left from an earlier connection, with another key: replace it.
      if (!(error instanceof SchedulerError) || error.responseStatus !== 409) throw error;
      const list = new URL(`${API}/webhook_subscriptions`);
      list.searchParams.set("organization", input.account.organizationId);
      list.searchParams.set("user", input.account.id);
      list.searchParams.set("scope", "user");
      list.searchParams.set("count", "100");
      const { payload } = await this.call(input.accessToken, list.toString(), "webhook list");
      const existing = (Array.isArray(payload.collection) ? payload.collection.map(record) : []).find((item) => item.callback_url === input.url);
      const uri = apiUri(existing?.uri);
      if (!uri) throw error;
      await this.deleteWebhook({ accessToken: input.accessToken, webhookId: uri });
      return { id: await this.subscribe(input) };
    }
  }

  async deleteWebhook(input: { accessToken: string; webhookId: string }): Promise<void> {
    const uri = apiUri(input.webhookId);
    if (!uri) return;
    try {
      await this.call(input.accessToken, uri, "webhook removal", { method: "DELETE" });
    } catch (error) {
      if (!(error instanceof SchedulerError) || error.responseStatus !== 404) throw error;
    }
  }

  /** Calendly-Webhook-Signature is t=<seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">. */
  readWebhook(input: { rawBody: string; headers: Headers; secret: string; now?: Date }): SchedulerWebhookNotice | null {
    const parts = Object.fromEntries((input.headers.get("calendly-webhook-signature") ?? "").split(",").map((part) => {
      const at = part.indexOf("=");
      return at > 0 ? [part.slice(0, at).trim(), part.slice(at + 1).trim()] : ["", ""];
    }));
    const timestamp = Number(parts.t);
    if (!input.secret || !parts.v1 || !Number.isSafeInteger(timestamp)) return null;
    if (Math.abs((input.now ?? new Date()).getTime() - timestamp * 1000) > SIGNATURE_TOLERANCE_MS) return null;
    if (!sameHex(hexHmac(input.secret, `${parts.t}.${input.rawBody}`), parts.v1)) return null;
    let body: Json;
    try {
      body = record(JSON.parse(input.rawBody));
    } catch {
      return null;
    }
    const payload = record(body.payload);
    const invitees = [payload.uri, payload.old_invitee, payload.new_invitee].map(apiUri).filter((uri): uri is string => Boolean(uri));
    const events = [apiUri(payload.event), apiUri(record(payload.scheduled_event).uri), ...invitees.map(eventOfInvitee)].filter((uri): uri is string => Boolean(uri));
    return { event: text(body.event) ?? "unknown", bookingIds: [...new Set([...invitees, ...events])] };
  }
}
