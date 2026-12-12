import { describe, expect, it } from "vitest";

import { calendarIntegrationConfigured, calendarIntegrationStartupNotice, calendarIntegrationUnavailable, calendarIntegrationUnavailableCode, missingCalendarIntegrationVariables } from "./calendar-integration-config";

const microsoft = { MICROSOFT_CLIENT_ID: "11111111-2222-3333-4444-555555555555", MICROSOFT_CLIENT_SECRET: "secret", MICROSOFT_REDIRECT_URI: "https://app.example.test/api/calendar/microsoft/callback" };
const calcom = { CALCOM_CLIENT_ID: "client", CALCOM_CLIENT_SECRET: "secret", CALCOM_REDIRECT_URI: "https://app.example.test/api/calendar/calcom/callback" };
const calendly = { CALENDLY_CLIENT_ID: "client", CALENDLY_CLIENT_SECRET: "secret", CALENDLY_REDIRECT_URI: "https://app.example.test/api/calendar/calendly/callback" };

describe("the calendar integrations' variables", () => {
  it("offers each integration only with all of its own", () => {
    expect(calendarIntegrationConfigured("microsoft", microsoft)).toBe(true);
    expect(calendarIntegrationConfigured("calcom", calcom)).toBe(true);
    expect(calendarIntegrationConfigured("calendly", calendly)).toBe(true);
    for (const [integration, all] of [["microsoft", microsoft], ["calcom", calcom], ["calendly", calendly]] as const) {
      expect(calendarIntegrationConfigured(integration, {}), integration).toBe(false);
      for (const name of Object.keys(all)) expect(calendarIntegrationConfigured(integration, { ...all, [name]: " " }), name).toBe(false);
    }
    // One integration's variables never turn on another.
    expect(calendarIntegrationConfigured("calcom", { ...microsoft, ...calendly })).toBe(false);
  });

  it("leaves the Microsoft tenant optional", () => {
    expect(missingCalendarIntegrationVariables("microsoft", microsoft)).toEqual([]);
    expect(missingCalendarIntegrationVariables("calendly", { ...calendly, CALENDLY_REDIRECT_URI: "" })).toEqual(["CALENDLY_REDIRECT_URI"]);
  });

  it("refuses in each integration's own words and code", () => {
    expect([calendarIntegrationUnavailable("microsoft"), calendarIntegrationUnavailableCode("microsoft")]).toEqual(["Outlook Calendar isn't available on this deployment.", "outlook_calendar_unavailable"]);
    expect([calendarIntegrationUnavailable("calcom"), calendarIntegrationUnavailableCode("calcom")]).toEqual(["Cal.com isn't available on this deployment.", "calcom_unavailable"]);
    expect([calendarIntegrationUnavailable("calendly"), calendarIntegrationUnavailableCode("calendly")]).toEqual(["Calendly isn't available on this deployment.", "calendly_unavailable"]);
  });

  it("says at startup what is missing, and nothing when all are there or during a build", () => {
    expect(calendarIntegrationStartupNotice("microsoft", microsoft)).toBeNull();
    expect(calendarIntegrationStartupNotice("microsoft", { MICROSOFT_REDIRECT_URI: microsoft.MICROSOFT_REDIRECT_URI })).toEqual({
      missing: ["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"],
      detail: expect.stringMatching(/^MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET are missing, so Outlook Calendar is off: .* set all three on the admin and the worker, and deploy\.$/),
    });
    expect(calendarIntegrationStartupNotice("calendly", {})?.detail).toMatch(/^CALENDLY_CLIENT_ID, CALENDLY_CLIENT_SECRET and CALENDLY_REDIRECT_URI are missing, so Calendly is off: .* set all three/);
    expect(calendarIntegrationStartupNotice("calcom", { NEXT_PHASE: "phase-production-build" })).toBeNull();
  });
});
