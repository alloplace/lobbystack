import { afterEach, describe, expect, it, vi } from "vitest";

import { MicrosoftCalendarProvider } from "./calendar";

afterEach(() => vi.unstubAllGlobals());

const config = { clientId: "client", clientSecret: "secret", redirectUri: "https://app.example/api/calendar/microsoft/callback" };
const graph = "https://graph.microsoft.com/v1.0";

describe("MicrosoftCalendarProvider", () => {
  it("asks for the calendar permissions and a refresh token, on the common tenant unless told otherwise", () => {
    const url = new URL(new MicrosoftCalendarProvider(config).buildAuthorizationUrl({ state: "fixture" }));
    expect(url.origin + url.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(url.searchParams.get("scope")!.split(" ")).toEqual(["openid", "email", "offline_access", "User.Read", "Calendars.ReadWrite"]);
    expect(url.searchParams.get("state")).toBe("fixture");
    expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(new URL(new MicrosoftCalendarProvider({ ...config, tenant: "contoso.onmicrosoft.com" }).buildAuthorizationUrl({ state: "s" })).pathname).toBe("/contoso.onmicrosoft.com/oauth2/v2.0/authorize");
    expect(() => new MicrosoftCalendarProvider({ ...config, tenant: "evil.example/path?" })).toThrow("tenant");
  });

  it("exchanges a code and keeps the refresh token Microsoft rotates", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh-1", expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 3599 }));
    vi.stubGlobal("fetch", request);
    const provider = new MicrosoftCalendarProvider(config);
    await expect(provider.exchangeCode("code")).resolves.toEqual({ accessToken: "access", refreshToken: "refresh-1", expiresIn: 3600 });
    await expect(provider.refreshAccessToken({ refreshToken: "refresh-1" })).resolves.toEqual({ accessToken: "access-2", refreshToken: "refresh-2", expiresIn: 3599 });
    expect(String(request.mock.calls[0]?.[0])).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/token");
    expect(String(request.mock.calls[0]?.[1].body)).toContain("grant_type=authorization_code");
    expect(String(request.mock.calls[1]?.[1].body)).toContain("grant_type=refresh_token");
    expect(String(request.mock.calls[1]?.[1].body)).toContain("offline_access");
  });

  it("asks for a reconnection only when Microsoft says the grant is gone, and keeps its details private", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: "invalid_grant", error_description: "AADSTS700082 private-detail" }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: "temporarily_unavailable" }, { status: 503 }))
      // An expired client secret is the deployment's to fix, not the owner's.
      .mockResolvedValueOnce(Response.json({ error: "invalid_client", error_description: "AADSTS7000222 expired" }, { status: 401 }));
    vi.stubGlobal("fetch", request);
    const provider = new MicrosoftCalendarProvider(config);
    await expect(provider.refreshAccessToken({ refreshToken: "refresh" })).rejects.toMatchObject({ reconnectRequired: true, message: "Outlook Calendar authorization requires reconnection." });
    await expect(provider.refreshAccessToken({ refreshToken: "refresh" })).rejects.toMatchObject({ reconnectRequired: false });
    await expect(provider.refreshAccessToken({ refreshToken: "refresh" })).rejects.toMatchObject({ reconnectRequired: false });
  });

  it("names the account by its address, or its sign-in name when it has none", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "account-1", mail: "owner@example.invalid" }))
      .mockResolvedValueOnce(Response.json({ id: "account-2", mail: null, userPrincipalName: "person@example.invalid" })));
    const provider = new MicrosoftCalendarProvider(config);
    await expect(provider.getAccount({ accessToken: "access" })).resolves.toEqual({ id: "account-1", email: "owner@example.invalid" });
    await expect(provider.getAccount({ accessToken: "access" })).resolves.toEqual({ id: "account-2", email: "person@example.invalid" });
  });

  it("lists calendars, marking the default one and the ones the account can't change", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ value: [{ id: "cal-1", name: "Calendar", canEdit: true, isDefaultCalendar: true }], "@odata.nextLink": `${graph}/me/calendars?$skip=1` }))
      .mockResolvedValueOnce(Response.json({ value: [{ id: "cal-2", name: "Holidays", canEdit: false }, { id: "nameless" }] }));
    vi.stubGlobal("fetch", request);
    await expect(new MicrosoftCalendarProvider(config).listCalendars({ accessToken: "access" })).resolves.toEqual([
      { id: "cal-1", summary: "Calendar", primary: true, accessRole: "writer" },
      { id: "cal-2", summary: "Holidays", primary: false, accessRole: "reader" },
    ]);
    expect(String(request.mock.calls[1]?.[0])).toBe(`${graph}/me/calendars?$skip=1`);
  });

  it("says which status Microsoft refused calendar discovery with", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    await expect(new MicrosoftCalendarProvider(config).listCalendars({ accessToken: "revoked" })).rejects.toMatchObject({ message: "Outlook Calendar discovery failed with status 401.", responseStatus: 401 });
  });

  it("reads busy times in UTC from every page, places all-day events on the business's days, and skips free, cancelled and declined events", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ value: [
        { id: "all-day", isAllDay: true, showAs: "oof", start: { dateTime: "2026-11-01T00:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-11-02T00:00:00.0000000", timeZone: "UTC" } },
        { id: "free", showAs: "free", start: { dateTime: "2026-11-01T09:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-11-01T10:00:00.0000000", timeZone: "UTC" } },
        { id: "elsewhere", showAs: "workingElsewhere", start: { dateTime: "2026-11-01T09:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-11-01T10:00:00.0000000", timeZone: "UTC" } },
      ], "@odata.nextLink": `${graph}/me/calendars/selected/calendarView?$skiptoken=page-2` }))
      .mockResolvedValueOnce(Response.json({ value: [
        { id: "meeting", showAs: "busy", start: { dateTime: "2026-11-02T14:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-11-02T15:00:00.0000000", timeZone: "UTC" } },
        { id: "tentative", showAs: "tentative", start: { dateTime: "2026-11-02T16:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-11-02T16:30:00.0000000", timeZone: "UTC" } },
        { id: "cancelled", isCancelled: true, showAs: "busy", start: { dateTime: "2026-11-02T10:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-11-02T11:00:00.0000000", timeZone: "UTC" } },
        { id: "declined", showAs: "busy", responseStatus: { response: "declined" }, start: { dateTime: "2026-11-02T12:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-11-02T13:00:00.0000000", timeZone: "UTC" } },
      ] }));
    vi.stubGlobal("fetch", request);
    await expect(new MicrosoftCalendarProvider(config).getBusyBlocks({ accessToken: "access", calendarId: "selected", startsAt: "2026-10-31T00:00:00Z", endsAt: "2026-11-04T00:00:00Z", timezone: "America/Toronto" })).resolves.toEqual([
      { startsAt: "2026-11-01T04:00:00.000Z", endsAt: "2026-11-02T05:00:00.000Z", externalEventId: "all-day" },
      { startsAt: "2026-11-02T14:00:00.000Z", endsAt: "2026-11-02T15:00:00.000Z", externalEventId: "meeting" },
      { startsAt: "2026-11-02T16:00:00.000Z", endsAt: "2026-11-02T16:30:00.000Z", externalEventId: "tentative" },
    ]);
    const first = new URL(String(request.mock.calls[0]?.[0]));
    expect(first.pathname).toBe("/v1.0/me/calendars/selected/calendarView");
    expect(first.searchParams.get("startDateTime")).toBe("2026-10-31T00:00:00Z");
    expect(first.searchParams.get("$select")).toContain("showAs");
    expect(request.mock.calls[0]?.[1].headers).toMatchObject({ prefer: expect.stringContaining('outlook.timezone="UTC"') });
    expect(request.mock.calls[0]?.[1].headers.prefer).toContain('IdType="ImmutableId"');
  });

  it("fails closed on refusals, broken events, links that leave Graph and links that repeat", async () => {
    const input = { accessToken: "access", calendarId: "selected", startsAt: "2026-09-14T10:00:00Z", endsAt: "2026-09-14T11:00:00Z" };
    const provider = new MicrosoftCalendarProvider(config);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 })));
    await expect(provider.getBusyBlocks(input)).rejects.toMatchObject({ responseStatus: 429 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ value: [{ id: "broken", showAs: "busy", start: {} }] })));
    await expect(provider.getBusyBlocks(input)).rejects.toThrow("invalid busy interval");
    const leaving = vi.fn().mockResolvedValueOnce(Response.json({ value: [], "@odata.nextLink": "https://attacker.example/steal" }));
    vi.stubGlobal("fetch", leaving);
    await expect(provider.getBusyBlocks(input)).rejects.toThrow("outside Microsoft Graph");
    expect(leaving).toHaveBeenCalledTimes(1);
    const same = `${graph}/me/calendars/selected/calendarView?$skiptoken=same`;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json({ value: [], "@odata.nextLink": same })));
    await expect(provider.getBusyBlocks(input)).rejects.toThrow("pagination did not advance");
  });

  it("writes a new event once per appointment, tagged and named by a transaction, and updates it by its stored id", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "event-1" }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ id: "event-1" }));
    vi.stubGlobal("fetch", request);
    const provider = new MicrosoftCalendarProvider(config);
    const event = { accessToken: "access", calendarId: "selected", clientEventId: "a1234567890abcdef", title: "Haircut", startsAt: "2026-08-12T10:00:00.000Z", endsAt: "2026-08-12T10:30:00.000Z", description: "Appointment for Sam" };
    await expect(provider.upsertEvent(event)).resolves.toEqual({ externalEventId: "event-1" });
    const created = JSON.parse(String(request.mock.calls[0]?.[1].body));
    expect(String(request.mock.calls[0]?.[0])).toBe(`${graph}/me/calendars/selected/events`);
    expect(created).toMatchObject({ subject: "Haircut", transactionId: "a1234567890abcdef", start: { dateTime: "2026-08-12T10:00:00", timeZone: "UTC" }, end: { dateTime: "2026-08-12T10:30:00", timeZone: "UTC" }, body: { contentType: "text", content: "Appointment for Sam" } });
    expect(created.singleValueExtendedProperties).toEqual([{ id: expect.stringContaining("LobbyStackAppointment"), value: "a1234567890abcdef" }]);
    await expect(provider.upsertEvent({ ...event, eventId: "event-1" })).resolves.toEqual({ externalEventId: "event-1" });
    expect(request.mock.calls[1]?.[0]).toBe(`${graph}/me/calendars/selected/events/event-1`);
    expect(request.mock.calls[1]?.[1]).toMatchObject({ method: "PATCH" });
  });

  it("writes an event someone deleted in Outlook again, finding a copy from an earlier try first", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ value: [] }))
      .mockResolvedValueOnce(Response.json({ id: "event-2" }, { status: 201 }));
    vi.stubGlobal("fetch", request);
    const provider = new MicrosoftCalendarProvider(config);
    await expect(provider.upsertEvent({ accessToken: "access", calendarId: "selected", eventId: "gone", clientEventId: "a1234567890abcdef", title: "Haircut", startsAt: "2026-08-12T10:00:00.000Z", endsAt: "2026-08-12T10:30:00.000Z" })).resolves.toEqual({ externalEventId: "event-2" });
    const lookup = new URL(String(request.mock.calls[1]?.[0]));
    expect(lookup.searchParams.get("$filter")).toContain("ep/value eq 'a1234567890abcdef'");
    // The deleted event's transaction can't name the new one.
    expect(JSON.parse(String(request.mock.calls[2]?.[1].body)).transactionId).toBeUndefined();
  });

  it("tries the event carrying the tag once when the stored one is gone, then writes a new one, without looping", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      // The lookup still names the missing event, as a calendar Graph can't change by that id would.
      .mockResolvedValueOnce(Response.json({ value: [{ id: "gone" }, { id: "tagged" }] }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ id: "event-3" }, { status: 201 }));
    vi.stubGlobal("fetch", request);
    const provider = new MicrosoftCalendarProvider(config);
    await expect(provider.upsertEvent({ accessToken: "access", calendarId: "selected", eventId: "gone", clientEventId: "a1234567890abcdef", title: "Haircut", startsAt: "2026-08-12T10:00:00.000Z", endsAt: "2026-08-12T10:30:00.000Z" })).resolves.toEqual({ externalEventId: "event-3" });
    expect(request).toHaveBeenCalledTimes(4);
    expect(request.mock.calls[0]?.[0]).toBe(`${graph}/me/calendars/selected/events/gone`);
    expect(request.mock.calls[2]?.[0]).toBe(`${graph}/me/calendars/selected/events/tagged`);
    expect(request.mock.calls[3]?.[0]).toBe(`${graph}/me/calendars/selected/events`);
  });

  it("deletes by the stored id, or finds the event by its tag when no id was stored, and counts a missing event as deleted", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ value: [{ id: "tagged" }] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", request);
    const provider = new MicrosoftCalendarProvider(config);
    await provider.deleteEvent({ accessToken: "access", calendarId: "selected", eventId: "event-1" });
    await provider.deleteEvent({ accessToken: "access", calendarId: "selected", eventId: "event-1" });
    await provider.deleteEvent({ accessToken: "access", calendarId: "selected", eventId: "a1234567890abcdef", clientEventId: "a1234567890abcdef" });
    expect(request.mock.calls[3]?.[0]).toBe(`${graph}/me/calendars/selected/events/tagged`);
    await expect(provider.deleteEvent({ accessToken: "access", calendarId: "selected", eventId: "event-1" })).rejects.toThrow("503");
  });

  it("gives every call to Microsoft 15 seconds", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    const fetchMock = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json({ access_token: "access", expires_in: 3600, id: "event-1", value: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new MicrosoftCalendarProvider(config);
    const event = { accessToken: "access", calendarId: "selected" };
    await provider.exchangeCode("code");
    await provider.refreshAccessToken({ refreshToken: "refresh" });
    await provider.getAccount({ accessToken: "access" });
    await provider.listCalendars({ accessToken: "access" });
    await provider.getBusyBlocks({ ...event, startsAt: "2026-08-12T00:00:00.000Z", endsAt: "2026-08-13T00:00:00.000Z" });
    await provider.upsertEvent({ ...event, title: "Appointment", startsAt: "2026-08-12T10:00:00.000Z", endsAt: "2026-08-12T10:30:00.000Z" });
    await provider.deleteEvent({ ...event, eventId: "event-1" });
    expect(fetchMock).toHaveBeenCalledTimes(7);
    for (const [, init] of fetchMock.mock.calls) expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(limit.mock.calls).toEqual(Array.from({ length: 7 }, () => [15_000]));
    limit.mockRestore();
  });
});
