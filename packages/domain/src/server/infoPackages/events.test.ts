import { describe, expect, it } from "vitest";

import { infoPackageEmailEventChange } from "./events";

// What Resend's events change on a package email, before any database reads
// them (the changes themselves are in guards.integration.test.ts).

describe("what a Resend event changes on a package email", () => {
  const reason = (failedReason?: string) => infoPackageEmailEventChange("email.failed", { failedReason })?.reason;

  it("keeps Resend's failure reason as a short code of its words", () => {
    expect(reason("Reached daily quota")).toBe("reached_daily_quota");
    expect(reason("reached_daily_quota")).toBe("reached_daily_quota");
    expect(reason("  __Invalid--API key!! ")).toBe("invalid_api_key");
    expect(reason("word ".repeat(40))).toHaveLength(64);
  });

  it("names a reason with no words provider_failed", () => {
    expect(reason(undefined)).toBe("provider_failed");
    expect(reason("___ !!")).toBe("provider_failed");
  });

  it("reads a long reason in one pass", () => {
    const started = performance.now();
    expect(reason(`${"_".repeat(100_000)}x${"_".repeat(100_000)}`)).toBe("x");
    expect(performance.now() - started).toBeLessThan(250);
  });
});
