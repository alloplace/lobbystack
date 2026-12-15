import { assertCertificationCalendar, fetchWithTimeout } from "@lobbystack/shared";
import { DateTime } from "luxon";

import type { CalendarBusyBlock, CalendarProvider, CalendarSummary } from "../calendars/types";

export class MicrosoftOAuthRefreshError extends Error {
  constructor(readonly reconnectRequired: boolean) {
    super(reconnectRequired ? "Outlook Calendar authorization requires reconnection." : "Outlook Calendar token refresh is temporarily unavailable.");
    this.name = "MicrosoftOAuthRefreshError";
  }
}

export type MicrosoftCalendarConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** The Microsoft Entra tenant that signs owners in: "common" (the default) takes work, school and personal accounts. */
  tenant?: string;
};

const GRAPH = "https://graph.microsoft.com/v1.0";
/**
 * Delegated permissions: offline_access for a refresh token, User.Read for
 * the account's id and address, Calendars.ReadWrite to read busy times and
 * write appointments. openid and email come with the sign-in.
 */
export const MICROSOFT_CALENDAR_SCOPES = ["openid", "email", "offline_access", "User.Read", "Calendars.ReadWrite"] as const;
/**
 * LobbyStack's tag on the events it writes, holding the appointment's client
 * id, so an event whose id never came back can still be found and removed.
 */
const APPOINTMENT_PROPERTY = "String {4f6e0c1a-9d3b-4e27-8a51-2c7b9e0d3f64} Name LobbyStackAppointment";
/**
 * Times in UTC, and ids that stay the same when an event moves to another
 * folder, so a stored id keeps finding its event.
 */
const PREFER = 'outlook.timezone="UTC", IdType="ImmutableId"';
// Graph refuses these when the grant is gone, so only connecting again helps.
// invalid_client isn't one: it means the deployment's own client secret is
// wrong or expired, which no owner can fix by connecting again.
const RECONNECT_ERRORS = new Set(["invalid_grant", "interaction_required", "consent_required", "unauthorized_client"]);
// An event shown as free, or as working elsewhere, leaves the time open.
const FREE_STATES = new Set(["free", "workingElsewhere"]);

type GraphEvent = {
  id?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  showAs?: string;
  isCancelled?: boolean;
  isAllDay?: boolean;
  responseStatus?: { response?: string };
};

function graphError(message: string, status: number): Error {
  return Object.assign(new Error(`${message} with status ${status}.`), { responseStatus: status });
}

/** Graph's date and time as UTC ISO without the zone, which it takes with timeZone "UTC". */
function graphDateTime(value: string): { dateTime: string; timeZone: "UTC" } {
  const parsed = DateTime.fromISO(value, { zone: "utc" });
  if (!parsed.isValid) throw new Error("A valid event time is required.");
  return { dateTime: parsed.toUTC().toFormat("yyyy-LL-dd'T'HH:mm:ss"), timeZone: "UTC" };
}

/**
 * Outlook and Microsoft 365 calendars through Microsoft Graph, the same eight
 * calls as Google Calendar. Every call gets fetchWithTimeout's 15 seconds.
 */
export class MicrosoftCalendarProvider implements CalendarProvider {
  private readonly tenant: string;

  constructor(private readonly config: MicrosoftCalendarConfig) {
    const tenant = config.tenant?.trim() || "common";
    if (!/^[A-Za-z0-9.-]{1,100}$/.test(tenant)) throw new Error("The Microsoft tenant must be a tenant id, a domain, common or organizations.");
    this.tenant = tenant;
  }

  private tokenUrl(): string {
    return `https://login.microsoftonline.com/${this.tenant}/oauth2/v2.0/token`;
  }

  buildAuthorizationUrl(input: { state: string }): string {
    const url = new URL(`https://login.microsoftonline.com/${this.tenant}/oauth2/v2.0/authorize`);
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", this.config.redirectUri);
    url.searchParams.set("response_mode", "query");
    url.searchParams.set("scope", MICROSOFT_CALENDAR_SCOPES.join(" "));
    // Lets an owner signed in to several Microsoft accounts pick the one with the calendar.
    url.searchParams.set("prompt", "select_account");
    url.searchParams.set("state", input.state);
    return url.toString();
  }

  async exchangeCode(code: string): Promise<{ accessToken: string; refreshToken?: string; expiresIn: number }> {
    const response = await fetchWithTimeout(this.tokenUrl(), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.config.clientId, client_secret: this.config.clientSecret, code, redirect_uri: this.config.redirectUri, grant_type: "authorization_code", scope: MICROSOFT_CALENDAR_SCOPES.join(" ") }),
    });
    if (!response.ok) throw new Error(`Microsoft OAuth token exchange failed with status ${response.status}.`);
    const payload = (await response.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
    if (!payload.access_token || typeof payload.expires_in !== "number" || !Number.isFinite(payload.expires_in) || payload.expires_in <= 0) throw new Error("Microsoft OAuth returned an invalid token response.");
    return { accessToken: payload.access_token, ...(payload.refresh_token ? { refreshToken: payload.refresh_token } : {}), expiresIn: payload.expires_in };
  }

  /** Microsoft sends a new refresh token with each refresh; the caller stores it in place of the old one. */
  async refreshAccessToken(input: { refreshToken: string }): Promise<{ accessToken: string; expiresIn: number; refreshToken?: string }> {
    const response = await fetchWithTimeout(this.tokenUrl(), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.config.clientId, client_secret: this.config.clientSecret, grant_type: "refresh_token", refresh_token: input.refreshToken, scope: MICROSOFT_CALENDAR_SCOPES.join(" ") }),
    });
    const payload = await response.json().catch(() => ({})) as { access_token?: string; expires_in?: number; refresh_token?: string; error?: string };
    if (!response.ok) throw new MicrosoftOAuthRefreshError(RECONNECT_ERRORS.has(payload.error ?? ""));
    if (!payload.access_token || typeof payload.expires_in !== "number" || !Number.isFinite(payload.expires_in) || payload.expires_in <= 0) throw new MicrosoftOAuthRefreshError(false);
    return { accessToken: payload.access_token, expiresIn: payload.expires_in, ...(payload.refresh_token ? { refreshToken: payload.refresh_token } : {}) };
  }

  async getAccount(input: { accessToken: string }): Promise<{ id: string; email?: string }> {
    const response = await fetchWithTimeout(`${GRAPH}/me?$select=id,mail,userPrincipalName`, { headers: { authorization: `Bearer ${input.accessToken}` } });
    if (!response.ok) throw new Error(`Microsoft account lookup failed with status ${response.status}.`);
    const payload = (await response.json()) as { id?: string; mail?: string | null; userPrincipalName?: string | null };
    if (!payload.id) throw new Error("Microsoft account lookup did not return an account id.");
    // A personal account often has no mail; its sign-in name is its address.
    const email = payload.mail || payload.userPrincipalName;
    return { id: payload.id, ...(email ? { email } : {}) };
  }

  /** Follows Graph's next links, which must stay on Graph: the token never goes anywhere else. */
  private async pages<T>(first: string, accessToken: string, failure: string, limit: number, prefer?: string): Promise<T[]> {
    const items: T[] = [];
    const seen = new Set<string>();
    let next: string | undefined = first;
    for (let page = 0; page < limit && next; page++) {
      if (!next.startsWith(`${GRAPH}/`)) throw new Error(`${failure} returned a link outside Microsoft Graph.`);
      if (seen.has(next)) throw new Error(`${failure} pagination did not advance.`);
      seen.add(next);
      const response = await fetchWithTimeout(next, { headers: { authorization: `Bearer ${accessToken}`, ...(prefer ? { prefer } : {}) } });
      if (!response.ok) throw graphError(failure, response.status);
      const payload = (await response.json()) as { value?: T[]; "@odata.nextLink"?: string };
      if (!Array.isArray(payload.value)) throw new Error(`${failure} returned an unexpected answer.`);
      items.push(...payload.value);
      next = payload["@odata.nextLink"];
    }
    if (next) throw new Error(`${failure} exceeded the page limit.`);
    return items;
  }

  async listCalendars(input: { accessToken: string }): Promise<CalendarSummary[]> {
    const calendars = await this.pages<{ id?: string; name?: string; canEdit?: boolean; isDefaultCalendar?: boolean }>(`${GRAPH}/me/calendars?$select=id,name,canEdit,isDefaultCalendar&$top=100`, input.accessToken, "Outlook Calendar discovery failed", 10, 'IdType="ImmutableId"');
    return calendars.flatMap((calendar) => calendar.id && calendar.name ? [{ id: calendar.id, summary: calendar.name, primary: calendar.isDefaultCalendar === true, accessRole: calendar.canEdit ? "writer" : "reader" }] : []);
  }

  async getBusyBlocks(input: { accessToken: string; calendarId: string; startsAt: string; endsAt: string; timezone?: string }): Promise<CalendarBusyBlock[]> {
    assertCertificationCalendar(input.calendarId);
    const url = new URL(`${GRAPH}/me/calendars/${encodeURIComponent(input.calendarId)}/calendarView`);
    url.searchParams.set("startDateTime", input.startsAt);
    url.searchParams.set("endDateTime", input.endsAt);
    url.searchParams.set("$select", "id,start,end,showAs,isCancelled,isAllDay,responseStatus");
    url.searchParams.set("$top", "500");
    // An incomplete mirror must fail closed rather than advertise open time.
    const events = await this.pages<GraphEvent>(url.toString(), input.accessToken, "Outlook Calendar availability request failed", 100, PREFER);
    const zone = input.timezone && DateTime.now().setZone(input.timezone).isValid ? input.timezone : "UTC";
    const blocks: CalendarBusyBlock[] = [];
    for (const event of events) {
      if (event.isCancelled || FREE_STATES.has(event.showAs ?? "") || event.responseStatus?.response === "declined") continue;
      const time = (value: GraphEvent["start"]) => {
        if (!value?.dateTime) return null;
        // An all-day event comes back as midnight on its dates, whatever zone was asked for: those dates are the business's days.
        if (event.isAllDay) return DateTime.fromISO(value.dateTime.slice(0, 10), { zone });
        const labelled = value.timeZone && value.timeZone !== "UTC" ? value.timeZone : "UTC";
        return DateTime.fromISO(value.dateTime, { zone: labelled });
      };
      const start = time(event.start);
      const end = time(event.end);
      if (!start?.isValid || !end?.isValid || end <= start) throw new Error("Outlook Calendar returned an invalid busy interval.");
      blocks.push({ startsAt: start.toUTC().toISO()!, endsAt: end.toUTC().toISO()!, ...(event.id ? { externalEventId: event.id } : {}) });
    }
    return blocks;
  }

  /** The events in the calendar that carry this appointment's tag. */
  private async taggedEvents(input: { accessToken: string; calendarId: string; clientEventId: string }): Promise<string[]> {
    const url = new URL(`${GRAPH}/me/calendars/${encodeURIComponent(input.calendarId)}/events`);
    url.searchParams.set("$filter", `singleValueExtendedProperties/Any(ep: ep/id eq '${APPOINTMENT_PROPERTY}' and ep/value eq '${input.clientEventId.replace(/'/g, "''")}')`);
    url.searchParams.set("$select", "id");
    const events = await this.pages<{ id?: string }>(url.toString(), input.accessToken, "Outlook Calendar event lookup failed", 5, 'IdType="ImmutableId"');
    return events.flatMap((event) => event.id ? [event.id] : []);
  }

  private eventBody(input: { title: string; startsAt: string; endsAt: string; description?: string }) {
    return { subject: input.title, body: { contentType: "text", content: input.description ?? "" }, start: graphDateTime(input.startsAt), end: graphDateTime(input.endsAt), showAs: "busy" };
  }

  private async createEvent(input: { accessToken: string; calendarId: string; clientEventId?: string; title: string; startsAt: string; endsAt: string; description?: string }, transaction: boolean): Promise<{ externalEventId: string }> {
    const response = await fetchWithTimeout(`${GRAPH}/me/calendars/${encodeURIComponent(input.calendarId)}/events`, {
      method: "POST",
      headers: { authorization: `Bearer ${input.accessToken}`, "content-type": "application/json", prefer: PREFER },
      body: JSON.stringify({
        ...this.eventBody(input),
        // Graph doesn't let LobbyStack choose the id, so a retried first write names the same transaction instead.
        ...(input.clientEventId && transaction ? { transactionId: input.clientEventId } : {}),
        ...(input.clientEventId ? { singleValueExtendedProperties: [{ id: APPOINTMENT_PROPERTY, value: input.clientEventId }] } : {}),
      }),
    });
    if (!response.ok) throw graphError("Outlook Calendar event write failed", response.status);
    const payload = (await response.json()) as { id?: string };
    if (!payload.id) throw new Error("Outlook Calendar event write did not return an event id.");
    return { externalEventId: payload.id };
  }

  /** An event in the chosen calendar, which also reaches a calendar shared with the account. */
  private eventUrl(calendarId: string, eventId: string): string {
    return `${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
  }

  /** Changes an event in place; null when the calendar no longer has it. */
  private async patchEvent(input: { accessToken: string; calendarId: string; title: string; startsAt: string; endsAt: string; description?: string }, eventId: string): Promise<{ externalEventId: string } | null> {
    const response = await fetchWithTimeout(this.eventUrl(input.calendarId, eventId), {
      method: "PATCH",
      headers: { authorization: `Bearer ${input.accessToken}`, "content-type": "application/json", prefer: PREFER },
      body: JSON.stringify(this.eventBody(input)),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw graphError("Outlook Calendar event write failed", response.status);
    const payload = (await response.json()) as { id?: string };
    return { externalEventId: payload.id || eventId };
  }

  async upsertEvent(input: { accessToken: string; calendarId: string; eventId?: string; clientEventId?: string; title: string; startsAt: string; endsAt: string; description?: string }): Promise<{ externalEventId: string }> {
    assertCertificationCalendar(input.calendarId);
    if (!input.eventId) return await this.createEvent(input, true);
    const patched = await this.patchEvent(input, input.eventId);
    if (patched) return patched;
    // The stored event is gone, as when someone deleted it in Outlook while the
    // appointment stands: change the event carrying its tag, or write it again, once.
    const tagged = input.clientEventId ? (await this.taggedEvents({ ...input, clientEventId: input.clientEventId })).filter((id) => id !== input.eventId) : [];
    const retagged = tagged[0] ? await this.patchEvent(input, tagged[0]) : null;
    return retagged ?? await this.createEvent(input, false);
  }

  async deleteEvent(input: { accessToken: string; calendarId: string; eventId: string; clientEventId?: string }): Promise<void> {
    assertCertificationCalendar(input.calendarId);
    // No id was stored, so the event, if a write made one, is the one carrying the appointment's tag.
    const ids = input.clientEventId && input.eventId === input.clientEventId ? await this.taggedEvents({ ...input, clientEventId: input.clientEventId }) : [input.eventId];
    for (const id of ids) {
      const response = await fetchWithTimeout(this.eventUrl(input.calendarId, id), { method: "DELETE", headers: { authorization: `Bearer ${input.accessToken}`, prefer: PREFER } });
      if (!response.ok && response.status !== 404 && response.status !== 410) throw graphError("Outlook Calendar event deletion failed", response.status);
    }
  }
}
