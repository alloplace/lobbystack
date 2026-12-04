import { DateTime } from "luxon";

/** The day of a moment at the business, as YYYY-MM-DD, or in UTC when its time zone can't be read: what a condition that counts days counts from. */
export function surveyDayAt(moment: Date, timezone: string | null | undefined): string {
  const local = DateTime.fromJSDate(moment, { zone: timezone || "utc" });
  return (local.isValid ? local.toISODate() : null) ?? moment.toISOString().slice(0, 10);
}
