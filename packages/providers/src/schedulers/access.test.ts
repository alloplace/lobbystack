import { describe, expect, it } from "vitest";

import { createSchedulerAccess, createSchedulerClients } from "./access";

const calcom = { CALCOM_CLIENT_ID: "client", CALCOM_CLIENT_SECRET: "secret", CALCOM_REDIRECT_URI: "https://app.example/api/calendar/calcom/callback" };
const calendly = { CALENDLY_CLIENT_ID: "client", CALENDLY_CLIENT_SECRET: "secret", CALENDLY_REDIRECT_URI: "https://app.example/api/calendar/calendly/callback" };

describe("scheduler access", () => {
  it("makes a client only for a scheduler with all three of its variables", () => {
    expect(Object.keys(createSchedulerClients({}))).toEqual([]);
    expect(Object.keys(createSchedulerClients({ ...calcom, CALENDLY_CLIENT_ID: "client" }))).toEqual(["calcom"]);
    expect(Object.keys(createSchedulerClients({ ...calcom, ...calendly, CALCOM_REDIRECT_URI: "  " }))).toEqual(["calendly"]);
    expect(Object.keys(createSchedulerClients({ ...calcom, ...calendly }))).toEqual(["calcom", "calendly"]);
  });

  it("never keeps tokens without ENCRYPTION_KEY, and seals with it", () => {
    expect(createSchedulerAccess({ ...calcom })).toBeUndefined();
    const access = createSchedulerAccess({ ...calcom, ENCRYPTION_KEY: "a-test-encryption-key", APP_BASE_URL: "https://app.example/" })!;
    expect(access.appUrl).toBe("https://app.example");
    const sealed = access.seal("token");
    expect(sealed).not.toContain("token");
    expect(access.open(sealed)).toBe("token");
    expect(Object.keys(access.clients)).toEqual(["calcom"]);
  });
});
