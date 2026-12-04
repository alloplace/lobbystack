import { formatDateTime, intlLocale } from "@/lib/locale";
import type { SurveyDayRange } from "./survey-results-queries";

// How the results page writes days, moments, numbers and languages in the
// dashboard's language. A day is a date at the business, as YYYY-MM-DD, and
// is written as that date whatever the browser's time zone.

const utc = (day: string): Date => new Date(`${day}T00:00:00Z`);

/** A business day, such as "Nov 6, 2026". */
export function formatSurveyDay(day: string, locale: string, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { ...options, timeZone: "UTC" }).format(utc(day));
}

/** Two business days as one stretch, such as "Nov 1 – 30, 2026". */
export function formatSurveyDayRange(range: SurveyDayRange, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium", timeZone: "UTC" }).formatRange(utc(range.from), utc(range.to));
}

/** A month given as YYYY-MM, such as "November 2026". */
export function formatSurveyMonth(month: string, locale: string): string {
  return formatSurveyDay(`${month}-01`, locale, { month: "long", year: "numeric" });
}

/** A moment as the clock at the business shows it, so that it falls on the day the results count it under. */
export function formatSurveyMoment(value: string, locale: string, timeZone: string): string {
  const options = { dateStyle: "medium", timeStyle: "short" } as const;
  try {
    return formatDateTime(value, locale, { ...options, timeZone });
  } catch {
    // A zone this browser doesn't know: the browser's own is better than no time.
    return formatDateTime(value, locale, options);
  }
}

export function formatSurveyNumber(value: number, locale: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(locale), options).format(value);
}

/** A recommend score with its sign, such as "+34". */
export function formatSurveyScore(score: number, locale: string): string {
  return formatSurveyNumber(score, locale, { signDisplay: "exceptZero" });
}

/** A language's name in the dashboard's language, or its code when the browser has no name for it. */
export function surveyLanguageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([intlLocale(locale)], { type: "language" }).of(code);
    return name ? name.charAt(0).toLocaleUpperCase(intlLocale(locale)) + name.slice(1) : code;
  } catch {
    return code;
  }
}

/** A day as the calendar holds it: that date on the browser's own clock. */
export function surveyDayToDate(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year!, month! - 1, date!);
}

/** The date a calendar day stands for, as YYYY-MM-DD. */
export function surveyDayFromDate(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
