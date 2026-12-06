import { describe, expect, it } from "vitest";

import { googleCalendarConfigured, googleCalendarStartupNotice, missingGoogleCalendarVariables } from "./google-calendar-config";

const all = { GOOGLE_CLIENT_ID: "client.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "secret", GOOGLE_REDIRECT_URI: "https://app.example.test/api/calendar/google/callback" };

describe("Google Calendar's variables", () => {
  it("offers Google Calendar only with all three", () => {
    expect(googleCalendarConfigured(all)).toBe(true);
    expect(missingGoogleCalendarVariables(all)).toEqual([]);
    expect(googleCalendarConfigured({})).toBe(false);
    for (const name of Object.keys(all)) expect(googleCalendarConfigured({ ...all, [name]: undefined }), name).toBe(false);
  });

  it("counts an empty or blank value as missing, and names what is missing in order", () => {
    expect(missingGoogleCalendarVariables({ ...all, GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "   " })).toEqual(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]);
    // The Railway template fills in the address by itself, so a deployment that set nothing still has it.
    expect(missingGoogleCalendarVariables({ GOOGLE_REDIRECT_URI: all.GOOGLE_REDIRECT_URI })).toEqual(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]);
  });

  it("says at startup what is missing and what that turns off, and nothing when all three are there", () => {
    expect(googleCalendarStartupNotice(all)).toBeNull();
    expect(googleCalendarStartupNotice({ GOOGLE_REDIRECT_URI: all.GOOGLE_REDIRECT_URI })).toEqual({
      missing: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
      detail: expect.stringMatching(/^GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are missing, so Google Calendar is off: the Integrations page offers no Connect/),
    });
    expect(googleCalendarStartupNotice({})?.detail).toMatch(/^GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI are missing/);
    expect(googleCalendarStartupNotice({ ...all, GOOGLE_CLIENT_SECRET: "" })?.detail).toMatch(/^GOOGLE_CLIENT_SECRET is missing/);
  });

  it("says nothing during a build, which loads the startup file but serves no one", () => {
    expect(googleCalendarStartupNotice({ NEXT_PHASE: "phase-production-build" })).toBeNull();
  });
});
