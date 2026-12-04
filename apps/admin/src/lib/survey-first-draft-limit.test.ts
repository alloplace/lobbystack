import { beforeEach, describe, expect, it, vi } from "vitest";

const enforce = vi.hoisted(() => vi.fn());
vi.mock("./fixed-window-limit", async (importOriginal) => ({ ...await importOriginal<typeof import("./fixed-window-limit")>(), enforceFixedWindow: enforce }));

import { assertSurveyFirstDraftAllowed, surveyFirstDraftLimits } from "./survey-first-draft-limit";

describe("the limit on first drafts of a survey", () => {
  beforeEach(() => enforce.mockReset());

  it("counts a draft against the person's hour, across businesses, and the business's day", async () => {
    enforce.mockResolvedValue({ allowed: true });
    await assertSurveyFirstDraftAllowed({ businessId: "business-a", userId: "user-a" });
    const [limits] = enforce.mock.calls[0] as [Array<{ key: string; limit: number; windowSeconds: number; reason: string }>];
    expect(limits.map(({ key, limit, windowSeconds, reason }) => ({ key: key.split(":").slice(1, 4).join(":"), limit, windowSeconds, reason }))).toEqual([
      { key: "survey-first-draft:user-hour:user-a", limit: 10, windowSeconds: 3_600, reason: "rate_limit_user_hour" },
      { key: "survey-first-draft:business-day:business-a", limit: 60, windowSeconds: 86_400, reason: "rate_limit_business_day" },
    ]);
    expect(surveyFirstDraftLimits).toEqual({ personAnHour: 10, businessADay: 60 });
  });

  it("refuses a draft over either limit with a 429 the editor explains", async () => {
    for (const reason of ["rate_limit_user_hour", "rate_limit_business_day"]) {
      enforce.mockResolvedValue({ allowed: false, status: 429, reason });
      await expect(assertSurveyFirstDraftAllowed({ businessId: "business-a", userId: "user-a" })).rejects.toMatchObject({ status: 429, code: "survey_first_draft_rate_limited", message: "Too many first drafts were asked for. Try again later." });
    }
  });

  it("reports a missing limiter as a server failure, and writes nothing meanwhile", async () => {
    enforce.mockResolvedValue({ allowed: false, status: 503, reason: "rate_limit_unavailable" });
    await expect(assertSurveyFirstDraftAllowed({ businessId: "business-a", userId: "user-a" })).rejects.toMatchObject({ status: 503, code: "survey_first_draft_limit_unavailable" });
  });
});
