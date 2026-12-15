import { describe, expect, it } from "vitest";

import { countryOfTimeZone } from "./time-zone-country";

describe("countryOfTimeZone", () => {
  it("names the country of a zone, Canada apart from the United States", () => {
    expect(countryOfTimeZone("America/Vancouver")).toBe("CA");
    expect(countryOfTimeZone("America/Toronto")).toBe("CA");
    expect(countryOfTimeZone("America/St_Johns")).toBe("CA");
    expect(countryOfTimeZone("America/Los_Angeles")).toBe("US");
    expect(countryOfTimeZone("America/New_York")).toBe("US");
    expect(countryOfTimeZone("Europe/London")).toBe("GB");
    expect(countryOfTimeZone("Europe/Belgrade")).toBe("RS");
    expect(countryOfTimeZone("Europe/Paris")).toBe("FR");
    expect(countryOfTimeZone("America/Mexico_City")).toBe("MX");
  });

  it("knows the old names some browsers still report", () => {
    expect(countryOfTimeZone("America/Montreal")).toBe("CA");
    expect(countryOfTimeZone("Canada/Pacific")).toBe("CA");
    expect(countryOfTimeZone("America/Indianapolis")).toBe("US");
    expect(countryOfTimeZone("Asia/Calcutta")).toBe("IN");
    expect(countryOfTimeZone("Asia/Kolkata")).toBe("IN");
    expect(countryOfTimeZone("Europe/Kiev")).toBe("UA");
    expect(countryOfTimeZone("Europe/Kyiv")).toBe("UA");
  });

  it("names no country for a zone in none, or for no zone", () => {
    for (const zone of ["UTC", "Etc/UTC", "Etc/GMT+8", "GMT", "", "Mars/Olympus_Mons", null, undefined]) {
      expect(countryOfTimeZone(zone)).toBeUndefined();
    }
  });

  it("has a country for every zone this Node.js knows, in the name its Intl reports", () => {
    const missing = Intl.supportedValuesOf("timeZone").filter((zone) => !countryOfTimeZone(zone));
    expect(missing).toEqual([]);
    const reported = ["America/Vancouver", "Asia/Kolkata", "Europe/Kyiv", "America/Nuuk", "Asia/Yangon"]
      .map((zone) => new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone);
    expect(reported.filter((zone) => !countryOfTimeZone(zone))).toEqual([]);
  });

  it("gives every country a two-letter code", () => {
    for (const zone of Intl.supportedValuesOf("timeZone")) expect(countryOfTimeZone(zone)).toMatch(/^[A-Z]{2}$/);
  });
});
