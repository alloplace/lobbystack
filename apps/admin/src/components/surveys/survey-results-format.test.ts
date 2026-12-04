import { describe, expect, it } from "vitest";

import { formatSurveyDay, formatSurveyDayRange, formatSurveyMoment, formatSurveyMonth, formatSurveyNumber, formatSurveyScore, surveyDayFromDate, surveyDayToDate, surveyLanguageName } from "./survey-results-format";

// Intl writes narrow and non-breaking spaces and several dashes; a test reads them as plain ones.
const plain = (text: string) => text.replace(/[\u00a0\u2009\u202f]/g, " ").replace(/[\u2013\u2014]/g, "-");

describe("a day at the business", () => {
  it("is written as that date, whatever the browser's time zone", () => {
    expect(formatSurveyDay("2026-11-06", "en")).toBe("Nov 6, 2026");
    expect(formatSurveyDay("2026-01-01", "en")).toBe("Jan 1, 2026");
    expect(formatSurveyDay("2026-12-31", "en")).toBe("Dec 31, 2026");
  });

  it("is written in the dashboard's language, Serbian in Latin script", () => {
    expect(plain(formatSurveyDay("2026-11-06", "fr"))).toBe("6 nov. 2026");
    expect(plain(formatSurveyDay("2026-11-06", "es"))).toBe("6 nov 2026");
    expect(plain(formatSurveyDay("2026-11-06", "sr"))).toBe("6. 11. 2026.");
  });

  it("takes the parts a chart's axis needs", () => {
    expect(formatSurveyDay("2026-11-06", "en", { month: "short", day: "numeric" })).toBe("Nov 6");
    expect(formatSurveyDay("2026-11-01", "en", { month: "short", year: "numeric" })).toBe("Nov 2026");
  });
});

describe("two days as one stretch", () => {
  it("names what the days share once", () => {
    expect(plain(formatSurveyDayRange({ from: "2026-11-01", to: "2026-11-30" }, "en"))).toBe("Nov 1 - 30, 2026");
    expect(plain(formatSurveyDayRange({ from: "2026-10-28", to: "2026-11-03" }, "en"))).toBe("Oct 28 - Nov 3, 2026");
    expect(plain(formatSurveyDayRange({ from: "2026-11-30", to: "2026-11-30" }, "en"))).toBe("Nov 30, 2026");
  });
});

describe("a month", () => {
  it("is written with its year", () => {
    expect(formatSurveyMonth("2026-11", "en")).toBe("November 2026");
    expect(formatSurveyMonth("2026-11", "fr")).toBe("novembre 2026");
    // Serbian is written in Latin script: a bare "sr" would come out in Cyrillic.
    expect(formatSurveyMonth("2026-11", "sr")).toBe("novembar 2026.");
  });
});

describe("a moment", () => {
  it("is written as the clock at the business shows it", () => {
    // 23:30 in London is 17:30 the same day in Regina, which never moves its clock, and the day after in Tokyo.
    expect(plain(formatSurveyMoment("2026-11-06T23:30:00Z", "en", "America/Regina"))).toBe("Nov 6, 2026, 5:30 PM");
    expect(plain(formatSurveyMoment("2026-11-06T23:30:00Z", "en", "Asia/Tokyo"))).toBe("Nov 7, 2026, 8:30 AM");
  });

  it("is still written when the browser doesn't know the zone", () => {
    expect(formatSurveyMoment("2026-11-06T23:30:00Z", "en", "Mars/Olympus_Mons")).toMatch(/2026/);
  });
});

describe("a number", () => {
  it("is grouped as the language groups it", () => {
    expect(formatSurveyNumber(20000, "en")).toBe("20,000");
    expect(plain(formatSurveyNumber(20000, "fr"))).toBe("20 000");
    expect(formatSurveyNumber(4.25, "en", { minimumFractionDigits: 1, maximumFractionDigits: 1 })).toBe("4.3");
  });
});

describe("a recommend score", () => {
  it("carries its sign, except at zero", () => {
    expect(formatSurveyScore(34, "en")).toBe("+34");
    expect(formatSurveyScore(-12, "en")).toBe("-12");
    expect(formatSurveyScore(0, "en")).toBe("0");
  });
});

describe("a language's name", () => {
  it("is in the dashboard's language, with a capital", () => {
    expect(surveyLanguageName("fr", "en")).toBe("French");
    expect(surveyLanguageName("en", "fr")).toBe("Anglais");
    expect(surveyLanguageName("es", "es")).toBe("Español");
    expect(surveyLanguageName("en", "sr")).toBe("Engleski");
  });

  it("is the code when the browser has no name for it", () => {
    expect(surveyLanguageName("not a language", "en")).toBe("not a language");
  });
});

describe("a day on the calendar", () => {
  it("is the same date going in and coming out", () => {
    for (const day of ["2026-11-30", "2026-01-01", "2028-02-29", "2025-03-09", "2025-11-02"]) {
      const date = surveyDayToDate(day);
      expect([date.getFullYear(), date.getMonth() + 1, date.getDate()]).toEqual(day.split("-").map(Number));
      expect(surveyDayFromDate(date)).toBe(day);
    }
  });

  it("is the date the calendar shows, at any hour of it", () => {
    expect(surveyDayFromDate(new Date(2026, 10, 30, 23, 59))).toBe("2026-11-30");
    expect(surveyDayFromDate(new Date(2026, 0, 5, 0, 0))).toBe("2026-01-05");
  });
});
