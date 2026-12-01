import { enforceFixedWindow, fixedWindowLimit } from "./fixed-window-limit";

const hour = 60 * 60;

/**
 * Each first draft of a survey is a request to a text model, which the
 * deployment pays for and no plan counts. So a person can ask for 10 an
 * hour, across businesses, and a business for 60 a day, from everyone on its
 * team together: more than writing a survey takes, and few enough that
 * asking over and over costs next to nothing.
 */
export const surveyFirstDraftLimits = { personAnHour: 10, businessADay: 60 } as const;

/**
 * Counts one first draft against the person's hour and the business's day,
 * and refuses one over either with a 429. A refused request counts against
 * neither. Without the limiter's Redis it's a logged 503.
 */
export async function assertSurveyFirstDraftAllowed(input: { businessId: string; userId: string }): Promise<void> {
  const result = await enforceFixedWindow([
    fixedWindowLimit("survey-first-draft", "user-hour", input.userId, surveyFirstDraftLimits.personAnHour, hour, "rate_limit_user_hour"),
    fixedWindowLimit("survey-first-draft", "business-day", input.businessId, surveyFirstDraftLimits.businessADay, 24 * hour, "rate_limit_business_day"),
  ]);
  if (result.allowed) return;
  if (result.status === 503) throw Object.assign(new Error("First drafts are unavailable while their limit can't be checked."), { status: 503, code: "survey_first_draft_limit_unavailable" });
  throw Object.assign(new Error("Too many first drafts were asked for. Try again later."), { status: 429, code: "survey_first_draft_rate_limited" });
}
