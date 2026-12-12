import { createHmac } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { CalendlySchedulerClient } from "./calendly";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

const config = { clientId: "client", clientSecret: "secret", redirectUri: "https://app.example/api/calendar/calendly/callback" };
const api = "https://api.calendly.com";
const user = `${api}/users/U1`;
const organization = `${api}/organizations/O1`;
const eventType = `${api}/event_types/E1`;
const event = `${api}/scheduled_events/S1`;
const invitee = `${event}/invitees/I1`;
const client = () => new CalendlySchedulerClient(config);
const sent = (request: ReturnType<typeof vi.fn>, index = 0) => {
  const [url, init] = request.mock.calls[index] as [string, RequestInit];
  return { url: String(url), init, headers: new Headers(init.headers), body: init.body };
};
const json = (request: ReturnType<typeof vi.fn>, index = 0) => JSON.parse(String(sent(request, index).body)) as Record<string, unknown>;

describe("CalendlySchedulerClient", () => {
  it("signs in with PKCE, which Calendly requires", () => {
    const url = new URL(client().buildAuthorizationUrl({ state: "state-1", codeChallenge: "challenge" }));
    expect(url.origin + url.pathname).toBe("https://auth.calendly.com/oauth/authorize");
    expect(url.searchParams.get("code_challenge")).toBe("challenge");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")!.split(" ")).toEqual(["users:read", "event_types:read", "scheduled_events:write", "webhooks:write"]);
    expect(client().usesPkce).toBe(true);
    expect(() => client().buildAuthorizationUrl({ state: "state-1" })).toThrow("PKCE");
  });

  it("exchanges the code with its verifier and the app's credentials", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 7200 }));
    vi.stubGlobal("fetch", request);
    await expect(client().exchangeCode({ code: "code", codeVerifier: "verifier" })).resolves.toEqual({ accessToken: "access", refreshToken: "refresh", expiresIn: 7200 });
    const body = new URLSearchParams(String(sent(request).body));
    expect(Object.fromEntries(body)).toEqual({ grant_type: "authorization_code", code: "code", redirect_uri: config.redirectUri, code_verifier: "verifier" });
    expect(sent(request).headers.get("authorization")).toBe(`Basic ${Buffer.from("client:secret").toString("base64")}`);
    await expect(client().exchangeCode({ code: "code" })).rejects.toMatchObject({ kind: "rejected" });
  });

  it("reads the account with its organization, which webhooks need", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ resource: { uri: user, name: "Ana Studio", email: "owner@example.invalid", timezone: "Europe/Belgrade", current_organization: organization } })));
    await expect(client().getAccount({ accessToken: "access" })).resolves.toEqual({ id: user, name: "Ana Studio", email: "owner@example.invalid", timezone: "Europe/Belgrade", organizationId: organization });
  });

  it("lists active event types across pages and marks the ones LobbyStack can't book", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ collection: [
        { uri: eventType, name: "Consultation", duration: 30, scheduling_url: "https://calendly.com/ana/consult", locations: [{ kind: "outbound_call" }], custom_questions: [{ name: "Phone number", type: "phone_number", required: true, enabled: true, position: 0 }] },
        { uri: `${api}/event_types/E2`, name: "Team poll", duration: 30, booking_method: "poll" },
        { uri: `${api}/event_types/E3`, name: "Class", duration: 60, kind: "group" },
      ], pagination: { next_page: `${api}/event_types?page_token=2` } }))
      .mockResolvedValueOnce(Response.json({ collection: [
        { uri: `${api}/event_types/E4`, name: "Intake", duration: 45, custom_questions: [{ name: "Company", type: "string", required: true, enabled: true }] },
        { uri: `${api}/event_types/E5`, name: "Visit", duration: 30, locations: [{ kind: "ask_invitee" }] },
        { uri: "https://elsewhere.example/event_types/E6", name: "Elsewhere", duration: 30 },
      ], pagination: { next_page: null } }));
    vi.stubGlobal("fetch", request);
    const types = await client().listEventTypes({ accessToken: "access", account: { id: user, organizationId: organization } });
    expect(types.map((type) => [type.name, type.unsupported ?? null])).toEqual([["Consultation", null], ["Team poll", "poll"], ["Class", "seats"], ["Intake", "questions"], ["Visit", "location"]]);
    expect(types[0]).toMatchObject({ id: eventType, needsEmail: true, bookingUrl: "https://calendly.com/ana/consult", details: { location: { kind: "outbound_call", callerPhone: true }, phoneQuestion: { question: "Phone number", position: 0 } } });
    const first = new URL(sent(request).url);
    expect(Object.fromEntries(first.searchParams)).toEqual({ user, active: "true", count: "100" });
    expect(sent(request, 1).url).toBe(`${api}/event_types?page_token=2`);
  });

  it("asks for open times a week at a time, never in the past", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-10T08:00:00Z"), toFake: ["Date"] });
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ collection: [{ status: "available", start_time: "2026-12-10T17:00:00Z" }, { status: "unavailable", start_time: "2026-12-10T18:00:00Z" }] }))
      .mockResolvedValueOnce(Response.json({ collection: [{ status: "available", start_time: "2026-12-18T17:00:00Z" }] }));
    vi.stubGlobal("fetch", request);
    await expect(client().listOpenTimes({ accessToken: "access", eventTypeId: eventType, startsAt: "2026-12-09T00:00:00Z", endsAt: "2026-12-19T00:00:00Z" })).resolves.toEqual(["2026-12-10T17:00:00.000Z", "2026-12-18T17:00:00.000Z"]);
    const first = new URL(sent(request).url);
    expect(first.searchParams.get("start_time")).toBe("2026-12-10T08:01:00.000Z");
    expect(first.searchParams.get("end_time")).toBe("2026-12-17T08:01:00.000Z");
    expect(new URL(sent(request, 1).url).searchParams.get("end_time")).toBe("2026-12-19T00:00:00.000Z");
    await expect(client().listOpenTimes({ accessToken: "access", eventTypeId: "https://elsewhere.example/x", startsAt: "2026-12-10T00:00:00Z", endsAt: "2026-12-11T00:00:00Z" })).rejects.toMatchObject({ kind: "rejected" });
  });

  it("books the person with the caller's number as the place and the answer to its phone question", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ resource: { uri: invitee, event, cancel_url: "https://calendly.com/cancellations/I1", reschedule_url: "https://calendly.com/reschedulings/I1" } }, { status: 201 }));
    vi.stubGlobal("fetch", request);
    const booking = await client().book({ accessToken: "access", eventTypeId: eventType, startsAt: "2026-12-10T17:00:00.000Z", durationMinutes: 30, attendee: { name: "Ana", email: "ana@example.invalid", phone: "+381601234567", timezone: "Europe/Belgrade" }, details: { location: { kind: "outbound_call", callerPhone: true }, phoneQuestion: { question: "Phone number", position: 0 } } });
    expect(booking).toEqual({ id: event, inviteeId: invitee, startsAt: "2026-12-10T17:00:00.000Z", endsAt: "2026-12-10T17:30:00.000Z", status: "confirmed", cancelUrl: "https://calendly.com/cancellations/I1", rescheduleUrl: "https://calendly.com/reschedulings/I1" });
    expect(sent(request).url).toBe(`${api}/invitees`);
    expect(json(request)).toEqual({
      event_type: eventType,
      start_time: "2026-12-10T17:00:00Z",
      invitee: { name: "Ana", email: "ana@example.invalid", timezone: "Europe/Belgrade" },
      location: { kind: "outbound_call", location: "+381601234567" },
      questions_and_answers: [{ question: "Phone number", answer: "+381601234567", position: 0 }],
    });
  });

  it("needs an email, and reads Calendly Free's daily limit as a limit", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ title: "Permission Denied", message: "You have reached the daily limit of API bookings." }, { status: 403 })));
    const input = { accessToken: "access", eventTypeId: eventType, startsAt: "2026-12-10T17:00:00Z", durationMinutes: 30, details: {} };
    await expect(client().book({ ...input, attendee: { name: "Ana", timezone: "UTC" } })).rejects.toMatchObject({ kind: "rejected", message: "Calendly needs the person's email address." });
    await expect(client().book({ ...input, attendee: { name: "Ana", email: "ana@example.invalid", timezone: "UTC" } })).rejects.toMatchObject({ kind: "limit" });
  });

  it("follows a booking the person moved in Calendly to the event that replaced it", async () => {
    const newInvitee = `${api}/scheduled_events/S2/invitees/I2`;
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ resource: { uri: invitee, status: "canceled", rescheduled: true, new_invitee: newInvitee, name: "Ana", email: "ana@example.invalid" } }))
      .mockResolvedValueOnce(Response.json({ resource: { uri: event, status: "canceled", start_time: "2026-12-10T17:00:00Z", end_time: "2026-12-10T17:30:00Z" } })));
    await expect(client().getBooking({ accessToken: "access", bookingId: event, inviteeId: invitee })).resolves.toEqual({
      id: event, inviteeId: invitee, startsAt: "2026-12-10T17:00:00.000Z", endsAt: "2026-12-10T17:30:00.000Z", status: "cancelled",
      movedTo: { id: `${api}/scheduled_events/S2`, inviteeId: newInvitee }, attendee: { name: "Ana", email: "ana@example.invalid" },
    });
  });

  it("finds the user's active event at that time for the person, and their place in it", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ collection: [
        { uri: `${api}/scheduled_events/S0`, event_type: `${api}/event_types/E2`, start_time: "2026-12-10T17:00:00Z", end_time: "2026-12-10T17:30:00Z" },
        { uri: event, event_type: eventType, start_time: "2026-12-10T17:00:00.000000Z", end_time: "2026-12-10T17:30:00.000000Z" },
      ] }))
      .mockResolvedValueOnce(Response.json({ collection: [{ uri: invitee, cancel_url: "https://calendly.com/cancellations/I1", reschedule_url: "https://calendly.com/reschedulings/I1" }] }));
    vi.stubGlobal("fetch", request);
    const search = { accessToken: "access", account: { id: user }, eventTypeId: eventType, startsAt: "2026-12-10T17:00:00Z", endsAt: "2026-12-10T17:30:00Z" };
    await expect(client().findBooking({ ...search, attendee: { name: "Ana", email: "ana@example.invalid" } })).resolves.toEqual({
      id: event, inviteeId: invitee, startsAt: "2026-12-10T17:00:00.000Z", endsAt: "2026-12-10T17:30:00.000Z", status: "confirmed",
      cancelUrl: "https://calendly.com/cancellations/I1", rescheduleUrl: "https://calendly.com/reschedulings/I1",
    });
    const events = new URL(sent(request).url);
    expect(events.origin + events.pathname).toBe(`${api}/scheduled_events`);
    expect(Object.fromEntries(events.searchParams)).toEqual({ user, invitee_email: "ana@example.invalid", min_start_time: "2026-12-10T16:59:00.000Z", max_start_time: "2026-12-10T17:01:00.000Z", status: "active", count: "20" });
    const invitees = new URL(sent(request, 1).url);
    expect(invitees.origin + invitees.pathname).toBe(`${event}/invitees`);
    expect(invitees.searchParams.get("email")).toBe("ana@example.invalid");
    // Calendly books by email, so without one there's nothing to find.
    await expect(client().findBooking({ ...search, attendee: { name: "Ana" } })).resolves.toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("never sends the token outside Calendly's API", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(client().getBooking({ accessToken: "access", bookingId: "https://evil.example/scheduled_events/S1" })).resolves.toBeNull();
    await expect(client().cancel({ accessToken: "access", bookingId: "https://evil.example/scheduled_events/S1", reason: "x" })).rejects.toMatchObject({ kind: "rejected" });
    await expect(client().deleteWebhook({ accessToken: "access", webhookId: `${api}/../evil` })).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });

  it("cancels the event, and counts one already cancelled as cancelled", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ resource: {} }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ title: "Already canceled" }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ resource: { uri: event, status: "canceled" } }));
    vi.stubGlobal("fetch", request);
    await client().cancel({ accessToken: "access", bookingId: event, reason: "Cancelled through LobbyStack." });
    expect(sent(request).url).toBe(`${event}/cancellation`);
    expect(json(request)).toEqual({ reason: "Cancelled through LobbyStack." });
    await expect(client().cancel({ accessToken: "access", bookingId: event, reason: "Again." })).resolves.toBeUndefined();
  });

  it("subscribes the user to new and cancelled bookings, replacing a subscription left for the same address", async () => {
    const hook = `${api}/webhook_subscriptions/W1`;
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ title: "Already Exists" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ collection: [{ uri: hook, callback_url: "https://app.example/api/webhooks/calendly/b/c" }] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ resource: { uri: `${api}/webhook_subscriptions/W2` } }, { status: 201 }));
    vi.stubGlobal("fetch", request);
    await expect(client().createWebhook({ accessToken: "access", account: { id: user, organizationId: organization }, url: "https://app.example/api/webhooks/calendly/b/c", secret: "hook-secret" })).resolves.toEqual({ id: `${api}/webhook_subscriptions/W2` });
    expect(json(request)).toEqual({ url: "https://app.example/api/webhooks/calendly/b/c", events: ["invitee.created", "invitee.canceled"], organization, user, scope: "user", signing_key: "hook-secret" });
    expect(sent(request, 2)).toMatchObject({ url: hook, init: { method: "DELETE" } });
    await expect(client().createWebhook({ accessToken: "access", account: { id: user }, url: "https://app.example/x", secret: "s" })).rejects.toMatchObject({ kind: "rejected" });
  });

  it("reads a delivery only with a current signature from the connection's key", () => {
    const now = new Date("2026-12-10T17:00:00Z");
    const rawBody = JSON.stringify({ event: "invitee.canceled", payload: { uri: invitee, event, rescheduled: false } });
    const signed = (secret: string, at: Date) => {
      const t = Math.floor(at.getTime() / 1000);
      return new Headers({ "calendly-webhook-signature": `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex")}` });
    };
    expect(client().readWebhook({ rawBody, headers: signed("hook-secret", now), secret: "hook-secret", now })).toEqual({ event: "invitee.canceled", bookingIds: [invitee, event] });
    expect(client().readWebhook({ rawBody, headers: signed("other", now), secret: "hook-secret", now })).toBeNull();
    expect(client().readWebhook({ rawBody, headers: signed("hook-secret", new Date(now.getTime() - 11 * 60_000)), secret: "hook-secret", now })).toBeNull();
    expect(client().readWebhook({ rawBody, headers: new Headers(), secret: "hook-secret", now })).toBeNull();
  });
});
