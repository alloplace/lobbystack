import { createHmac } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { CalcomSchedulerClient } from "./calcom";
import { SchedulerError } from "./types";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

const config = { clientId: "client", clientSecret: "secret", redirectUri: "https://app.example/api/calendar/calcom/callback" };
const api = "https://api.cal.com/v2";
const client = () => new CalcomSchedulerClient(config);
const sent = (request: ReturnType<typeof vi.fn>, index = 0) => {
  const [url, init] = request.mock.calls[index] as [string, RequestInit];
  return { url: String(url), init, headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined };
};

describe("CalcomSchedulerClient", () => {
  it("asks for the profile, event types, bookings and webhooks, without PKCE", () => {
    const url = new URL(client().buildAuthorizationUrl({ state: "state-1" }));
    expect(url.origin + url.pathname).toBe("https://app.cal.com/auth/oauth2/authorize");
    expect(url.searchParams.get("scope")!.split(" ")).toEqual(["PROFILE_READ", "EVENT_TYPE_READ", "BOOKING_READ", "BOOKING_WRITE", "WEBHOOK_READ", "WEBHOOK_WRITE"]);
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(url.searchParams.has("code_challenge")).toBe(false);
    expect(client().usesPkce).toBe(false);
  });

  it("exchanges a code and keeps the refresh token each refresh replaces", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh-1", expires_in: 1800 }))
      .mockResolvedValueOnce(Response.json({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 1800 }));
    vi.stubGlobal("fetch", request);
    await expect(client().exchangeCode({ code: "code" })).resolves.toEqual({ accessToken: "access", refreshToken: "refresh-1", expiresIn: 1800 });
    await expect(client().refreshAccessToken({ refreshToken: "refresh-1" })).resolves.toEqual({ accessToken: "access-2", refreshToken: "refresh-2", expiresIn: 1800 });
    expect(sent(request).url).toBe(`${api}/auth/oauth2/token`);
    expect(sent(request).body).toMatchObject({ grant_type: "authorization_code", code: "code", client_id: "client", client_secret: "secret", redirect_uri: config.redirectUri });
    expect(sent(request, 1).body).toMatchObject({ grant_type: "refresh_token", refresh_token: "refresh-1" });
  });

  it("asks for a new connection when Cal.com refuses the grant, and names only the call and status", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ error: "invalid_grant", detail: "private" }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockRejectedValueOnce(new TypeError("fetch failed")));
    await expect(client().refreshAccessToken({ refreshToken: "refresh" })).rejects.toMatchObject({ kind: "reconnect", reconnectRequired: true, message: "Cal.com token refresh failed with status 400." });
    await expect(client().refreshAccessToken({ refreshToken: "refresh" })).rejects.toMatchObject({ kind: "unavailable" });
    await expect(client().refreshAccessToken({ refreshToken: "refresh" })).rejects.toMatchObject({ kind: "unavailable", message: "Cal.com didn't answer." });
  });

  it("reads the account and sends each endpoint's own API version", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: { id: 42, username: "studio", email: "owner@example.invalid", timeZone: "America/Vancouver" } }))
      .mockResolvedValueOnce(Response.json({ data: [] }));
    vi.stubGlobal("fetch", request);
    await expect(client().getAccount({ accessToken: "access" })).resolves.toEqual({ id: "42", name: "studio", email: "owner@example.invalid", timezone: "America/Vancouver" });
    expect(sent(request).headers.get("authorization")).toBe("Bearer access");
    await client().listEventTypes({ accessToken: "access" });
    expect(sent(request, 1).url).toBe(`${api}/event-types`);
    expect(sent(request, 1).headers.get("cal-api-version")).toBe("2026-06-12");
  });

  it("marks the event types LobbyStack can't book and reads what a booking must send", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data: [
      { id: 1, title: "Consultation", lengthInMinutes: 30, bookingUrl: "https://cal.com/studio/consult", bookingFields: [{ slug: "email", type: "email", required: true }, { slug: "attendeePhoneNumber", type: "phone", required: true }], locations: [{ type: "attendeePhone" }] },
      { id: 2, title: "Paid session", lengthInMinutes: 60, price: 5000 },
      { id: 3, title: "Workshop", lengthInMinutes: 90, seats: { seatsPerTimeSlot: 10 } },
      { id: 4, title: "Weekly", lengthInMinutes: 30, recurrence: { interval: 1, occurrences: 4, frequency: "weekly" } },
      { id: 5, title: "Vetted", lengthInMinutes: 30, confirmationPolicy: { type: "always" } },
      { id: 6, title: "Intake", lengthInMinutes: 30, bookingFields: [{ slug: "company", type: "text", required: true }] },
      { id: 7, title: "House call", lengthInMinutes: 30, locations: [{ type: "attendeeAddress" }] },
      { id: 8, title: "Video", lengthInMinutes: 15, bookingFields: [{ slug: "email", type: "email", required: false }], locations: [{ type: "integration", integration: "cal-video" }] },
      { id: 9, title: "", lengthInMinutes: 15 },
    ] })));
    const types = await client().listEventTypes({ accessToken: "access" });
    expect(types.map((type) => [type.id, type.unsupported ?? null])).toEqual([["1", null], ["2", "paid"], ["3", "seats"], ["4", "recurring"], ["5", "confirmation"], ["6", "questions"], ["7", "location"], ["8", null]]);
    expect(types[0]).toMatchObject({ name: "Consultation", durationMinutes: 30, bookingUrl: "https://cal.com/studio/consult", needsEmail: true, details: { location: { kind: "attendeePhone", callerPhone: true }, phoneField: true } });
    expect(types[7]).toMatchObject({ needsEmail: false, details: { location: { kind: "integration", integration: "cal-video" } } });
  });

  it("lists open start times in UTC, inside the window and still ahead", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-10T08:00:00Z"), toFake: ["Date"] });
    const request = vi.fn().mockResolvedValue(Response.json({ data: { "2026-12-10": [{ start: "2026-12-10T07:00:00.000Z" }, { start: "2026-12-10T09:00:00.000-08:00" }, { start: "2026-12-10T17:30:00Z" }], "2026-12-11": [{ start: "2026-12-11T17:00:00Z" }] } }));
    vi.stubGlobal("fetch", request);
    await expect(client().listOpenTimes({ accessToken: "access", eventTypeId: "1", startsAt: "2026-12-10T08:00:00Z", endsAt: "2026-12-11T08:00:00Z" })).resolves.toEqual(["2026-12-10T17:00:00.000Z", "2026-12-10T17:30:00.000Z"]);
    const url = new URL(sent(request).url);
    expect(url.pathname).toBe("/v2/slots");
    expect(Object.fromEntries(url.searchParams)).toEqual({ eventTypeId: "1", start: "2026-12-10T08:00:00.000Z", end: "2026-12-11T08:00:00.000Z", timeZone: "UTC", format: "range" });
    expect(sent(request).headers.get("cal-api-version")).toBe("2024-09-04");
  });

  it("counts a booking's own time as open when it is the one being moved", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ data: {} }));
    vi.stubGlobal("fetch", request);
    await client().listOpenTimes({ accessToken: "access", eventTypeId: "1", startsAt: "2026-12-10T08:00:00Z", endsAt: "2026-12-11T08:00:00Z", rescheduleBookingId: "uid-1" });
    expect(new URL(sent(request).url).searchParams.get("bookingUidToReschedule")).toBe("uid-1");
  });

  it("finds the booking LobbyStack made for the person at that time, among Cal.com's bookings of the event type", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [
        { uid: "other", start: "2026-12-10T17:00:00Z", end: "2026-12-10T17:30:00Z", status: "accepted", metadata: {} },
        { uid: "cancelled", start: "2026-12-10T17:00:00Z", end: "2026-12-10T17:30:00Z", status: "cancelled", metadata: { source: "lobbystack" } },
        { uid: "ours", start: "2026-12-10T17:00:00.000Z", end: "2026-12-10T17:30:00Z", status: "accepted", metadata: { source: "lobbystack" }, attendees: [{ name: "Ana", email: "ana@example.invalid" }] },
      ] }))
      .mockResolvedValueOnce(Response.json({ data: [] }));
    vi.stubGlobal("fetch", request);
    const search = { accessToken: "access", account: { id: "7" }, eventTypeId: "1", startsAt: "2026-12-10T17:00:00Z", endsAt: "2026-12-10T17:30:00Z" };
    await expect(client().findBooking({ ...search, attendee: { name: "Ana", email: "ana@example.invalid" } })).resolves.toMatchObject({ id: "ours", startsAt: "2026-12-10T17:00:00.000Z", status: "confirmed" });
    const url = new URL(sent(request).url);
    expect(url.pathname).toBe("/v2/bookings");
    expect(Object.fromEntries(url.searchParams)).toEqual({ eventTypeId: "1", afterStart: "2026-12-10T16:59:00.000Z", beforeEnd: "2026-12-10T17:31:00.000Z", attendeeEmail: "ana@example.invalid", limit: "20" });
    expect(sent(request).headers.get("cal-api-version")).toBe("2026-05-01");
    // Without an email, the person's name narrows it.
    await expect(client().findBooking({ ...search, attendee: { name: "Ana" } })).resolves.toBeNull();
    expect(new URL(sent(request, 1).url).searchParams.get("attendeeName")).toBe("Ana");
  });

  it("books with the person, their number where the event type asks, and the place it names", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ data: { uid: "booking-1", start: "2026-12-10T17:00:00.000Z", end: "2026-12-10T17:30:00.000Z", status: "accepted", attendees: [{ name: "Ana", email: "ana@example.invalid" }] } }, { status: 201 }));
    vi.stubGlobal("fetch", request);
    const booking = await client().book({ accessToken: "access", eventTypeId: "1", startsAt: "2026-12-10T17:00:00Z", attendee: { name: "Ana", email: "ana@example.invalid", phone: "+16045550100", timezone: "America/Vancouver" }, details: { location: { kind: "attendeePhone", callerPhone: true }, phoneField: true } });
    expect(booking).toEqual({ id: "booking-1", startsAt: "2026-12-10T17:00:00.000Z", endsAt: "2026-12-10T17:30:00.000Z", status: "confirmed", attendee: { name: "Ana", email: "ana@example.invalid" } });
    expect(sent(request).body).toEqual({ start: "2026-12-10T17:00:00.000Z", eventTypeId: 1, attendee: { name: "Ana", timeZone: "America/Vancouver", email: "ana@example.invalid", phoneNumber: "+16045550100" }, location: { type: "attendeePhone", phone: "+16045550100" }, metadata: { source: "lobbystack" } });
    expect(sent(request).headers.get("cal-api-version")).toBe("2026-02-25");
  });

  it("refuses a time Cal.com no longer offers as rejected, and a limit as a limit", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { message: "slot taken" } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({}, { status: 429 })));
    const input = { accessToken: "access", eventTypeId: "1", startsAt: "2026-12-10T17:00:00Z", durationMinutes: 30, attendee: { name: "Ana", email: "ana@example.invalid", timezone: "UTC" }, details: {} };
    await expect(client().book(input)).rejects.toMatchObject({ kind: "rejected", responseStatus: 400 });
    await expect(client().book(input)).rejects.toMatchObject({ kind: "limit" });
  });

  it("follows a booking moved in Cal.com, and reads a missing one as gone", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ data: { uid: "old", start: "2026-12-10T17:00:00Z", end: "2026-12-10T17:30:00Z", status: "cancelled", rescheduledToUid: "new" } }))
      .mockResolvedValueOnce(Response.json({}, { status: 404 })));
    await expect(client().getBooking({ accessToken: "access", bookingId: "old" })).resolves.toMatchObject({ id: "old", status: "cancelled", movedTo: { id: "new" } });
    await expect(client().getBooking({ accessToken: "access", bookingId: "gone" })).resolves.toBeNull();
  });

  it("counts a booking already cancelled as cancelled, and anything else Cal.com refuses as a refusal", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({}, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ data: { uid: "b", start: "2026-12-10T17:00:00Z", end: "2026-12-10T17:30:00Z", status: "cancelled" } }))
      .mockResolvedValueOnce(Response.json({}, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ data: { uid: "b", start: "2026-12-10T17:00:00Z", end: "2026-12-10T17:30:00Z", status: "accepted" } })));
    await expect(client().cancel({ accessToken: "access", bookingId: "b", reason: "Cancelled through LobbyStack." })).resolves.toBeUndefined();
    await expect(client().cancel({ accessToken: "access", bookingId: "b", reason: "Cancelled through LobbyStack." })).rejects.toBeInstanceOf(SchedulerError);
  });

  it("moves a booking in place", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ data: { uid: "moved", start: "2026-12-11T17:00:00Z", end: "2026-12-11T17:30:00Z", status: "accepted" } }));
    vi.stubGlobal("fetch", request);
    await expect(client().reschedule({ accessToken: "access", bookingId: "b", startsAt: "2026-12-11T17:00:00Z", reason: "Moved by the caller." })).resolves.toMatchObject({ id: "moved", startsAt: "2026-12-11T17:00:00.000Z" });
    expect(sent(request).url).toBe(`${api}/bookings/b/reschedule`);
    expect(sent(request).body).toEqual({ start: "2026-12-11T17:00:00.000Z", reschedulingReason: "Moved by the caller." });
  });

  it("subscribes to cancellations and moves with the connection's own secret, and removes a subscription already gone quietly", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: { id: 77 } }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({}, { status: 404 }));
    vi.stubGlobal("fetch", request);
    await expect(client().createWebhook({ accessToken: "access", url: "https://app.example/api/webhooks/calcom/b/c", secret: "hook-secret" })).resolves.toEqual({ id: "77" });
    expect(sent(request).body).toEqual({ active: true, subscriberUrl: "https://app.example/api/webhooks/calcom/b/c", triggers: ["BOOKING_CANCELLED", "BOOKING_RESCHEDULED", "BOOKING_REJECTED"], secret: "hook-secret" });
    await expect(client().deleteWebhook({ accessToken: "access", webhookId: "77" })).resolves.toBeUndefined();
  });

  it("reads a delivery only with the connection's signature, naming the booking and the one it replaced", () => {
    const rawBody = JSON.stringify({ triggerEvent: "BOOKING_RESCHEDULED", payload: { uid: "new", rescheduleUid: "old", attendees: [{ email: "ana@example.invalid" }] } });
    const signature = createHmac("sha256", "hook-secret").update(rawBody).digest("hex");
    expect(client().readWebhook({ rawBody, headers: new Headers({ "x-cal-signature-256": signature }), secret: "hook-secret" })).toEqual({ event: "BOOKING_RESCHEDULED", bookingIds: ["new", "old"] });
    expect(client().readWebhook({ rawBody, headers: new Headers({ "x-cal-signature-256": signature }), secret: "another-secret" })).toBeNull();
    expect(client().readWebhook({ rawBody: `${rawBody} `, headers: new Headers({ "x-cal-signature-256": signature }), secret: "hook-secret" })).toBeNull();
    expect(client().readWebhook({ rawBody, headers: new Headers(), secret: "hook-secret" })).toBeNull();
  });

  it("books only for a release test's own addresses", async () => {
    vi.stubEnv("LOBBYSTACK_CERTIFICATION_MODE", "true");
    vi.stubEnv("LOBBYSTACK_CERTIFICATION_EMAILS", "tester@example.invalid");
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    const input = { accessToken: "access", eventTypeId: "1", startsAt: "2026-12-10T17:00:00Z", durationMinutes: 30, details: {} };
    await expect(client().book({ ...input, attendee: { name: "Ana", email: "ana@example.invalid", timezone: "UTC" } })).rejects.toThrow("CERTIFICATION_RECIPIENT_BLOCKED");
    await expect(client().book({ ...input, attendee: { name: "Ana", timezone: "UTC" } })).rejects.toThrow("CERTIFICATION_OPERATION_BLOCKED");
    expect(request).not.toHaveBeenCalled();
  });
});
