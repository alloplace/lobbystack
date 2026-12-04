import { afterEach, describe, expect, it, vi } from "vitest";

import { surveyResponsesKeptMonths } from "./surveyRetention";

afterEach(() => { vi.unstubAllEnvs(); });

// What the sweep deletes is checked against PostgreSQL (surveyRetention.integration.test.ts), and that the sweep
// skips it where content retention is off in contentRetention.test.ts. This is what a survey's notice says of it.
describe("how long a deployment says a survey's responses are kept", () => {
  it.each([undefined, "true", "1", ""])("is thirteen months where content retention is on, as by default (%s)", (gate) => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", gate);
    expect(surveyResponsesKeptMonths()).toBe(13);
  });

  it.each(["false", "0", "off"])("is nothing where content retention is off (%s), since nothing is deleted there", (gate) => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", gate);
    expect(surveyResponsesKeptMonths()).toBeNull();
  });
});
