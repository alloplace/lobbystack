import { describe, expect, it } from "vitest";

import { findStarterIndustry, offeredStarterIndustries, resolveStarterIndustryOffer, starterIndustrySummary, starterTemplateLocale, STARTER_INDUSTRIES, STARTER_INDUSTRY_GROUPS, STARTER_INTERFACE_LOCALES } from "./catalog";
import { resolveStarterTemplate } from "./index";
import { formatStarterHours, formatStarterPhone, invalidStarterPlaceholders, renderStarterText, starterPlaceholders } from "./render";

describe("renderStarterText", () => {
  const template = "{{#business.phone}}Call {{business.name}} at {{business.phone}}.{{/business.phone}}{{^business.phone}}Leave a message for {{business.name}}.{{/business.phone}} {{business.name}} is {{industry.phrase}}.";

  it("writes each fact the business has", () => {
    expect(renderStarterText(template, { name: "Harbour Strata", phone: "+1 604-555-0100" }, "a strata management company")).toBe("Call Harbour Strata at +1 604-555-0100. Harbour Strata is a strata management company.");
  });

  it("writes the other case when a fact is missing or blank", () => {
    expect(renderStarterText(template, { name: "Harbour Strata", phone: "  " }, "a strata management company")).toBe("Leave a message for Harbour Strata. Harbour Strata is a strata management company.");
  });

  it("inserts a value once, as plain text, so braces or Markdown in a name stay as typed", () => {
    expect(renderStarterText("{{business.name}} at {{business.phone}}", { name: "{{business.phone}} **Bold**\n# Heading", phone: "555" }, "")).toBe("{{business.phone}} **Bold** # Heading at 555");
  });

  it("leaves no double space or space before punctuation where a section dropped out", () => {
    expect(renderStarterText("Hello {{#business.city}}from {{business.city}}{{/business.city}} .", { name: "A" }, "")).toBe("Hello.");
  });

  it("keeps the space French sets before : ; ! and ?, and drops one before a full stop or comma", () => {
    const french = "Comment joindre {{business.name}} ? Heures : {{business.hours}} Bureau{{#business.city}} à {{business.city}}{{/business.city}} .";
    expect(renderStarterText(french, { name: "Harbour", hours: "du lundi au vendredi, de 9 h à 17 h. Fermé : samedi et dimanche." }, "", "fr"))
      .toBe("Comment joindre Harbour ? Heures : du lundi au vendredi, de 9 h à 17 h. Fermé : samedi et dimanche. Bureau.");
    expect(renderStarterText("Where is {{business.name}} ?", { name: "Harbour" }, "")).toBe("Where is Harbour?");
  });

  it("tidies the template's own spaces only, and leaves a fact's as the business has them", () => {
    const facts = { name: "Wait ! Salon : Spa", city: "Trois-Rivières , QC" };
    expect(renderStarterText("How can I reach {{business.name}} ?", facts, "")).toBe("How can I reach Wait ! Salon : Spa?");
    expect(renderStarterText("{{business.name}} is in {{business.city}}{{#business.phone}} ({{business.phone}}){{/business.phone}} .", facts, "")).toBe("Wait ! Salon : Spa is in Trois-Rivières , QC.");
    // A fact the business doesn't have leaves no gap where it stood.
    expect(renderStarterText("Office in {{business.city}} .", { name: "A" }, "")).toBe("Office in.");
  });

  it("reads a section's tags with spaces inside the braces, as the build's check does", () => {
    const spaced = "{{ #business.phone }}Call {{ business.phone }}.{{ /business.phone }}{{ ^business.phone }}Leave a message.{{ /business.phone }}";
    expect(invalidStarterPlaceholders(spaced)).toEqual([]);
    expect(renderStarterText(spaced, { name: "A", phone: "555" }, "")).toBe("Call 555.");
    expect(renderStarterText(spaced, { name: "A" }, "")).toBe("Leave a message.");
  });

  it("leaves a section that never ends as written, in time that grows with the text's length alone", () => {
    // Searching for an end from every opening tag took seconds at these sizes, growing with the square of the length.
    const unended = "{{#business.city}}a".repeat(20_000);
    expect(renderStarterText(unended, { name: "A", city: "Vancouver" }, "")).toBe(unended);
    const braces = "{{".repeat(100_000);
    expect(renderStarterText(braces, { name: "A" }, "")).toBe(braces);
    expect(starterPlaceholders(braces)).toEqual([]);
  });
});

describe("invalidStarterPlaceholders", () => {
  it("accepts the known facts, sections and the industry phrase", () => {
    expect(invalidStarterPlaceholders("{{#business.email}}{{business.email}}{{/business.email}}{{^business.hours}}x{{/business.hours}} {{industry.phrase}}")).toEqual([]);
  });

  it("names unknown facts, nested sections and sections left open", () => {
    expect(invalidStarterPlaceholders("{{business.price}} {{#business.phone}}{{#business.email}}{{/business.email}}{{/business.phone}} {{^business.city}}")).toEqual(["business.price", "#business.email inside #business.phone", "^business.city"]);
  });
});

describe("formatStarterPhone", () => {
  it("writes a North American number as people read it, and any other as stored", () => {
    expect(formatStarterPhone("+16045550100")).toBe("+1 604-555-0100");
    expect(formatStarterPhone("+381111234567")).toBe("+381111234567");
  });
});

describe("formatStarterHours", () => {
  const weekdays = [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, openMinutes: 9 * 60, closeMinutes: 17 * 60 }));

  it("says nothing when no hours are set, which isn't the same as closed", () => {
    expect(formatStarterHours([], "en")).toBeUndefined();
  });

  it("runs days with the same hours together, Monday first, and names the closed days", () => {
    expect(formatStarterHours([...weekdays, { dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }], "en")).toBe("Monday to Friday, 9:00 AM to 5:00 PM; Saturday, 10:00 AM to 2:00 PM. Closed Sunday.");
  });

  it("writes French hours the French way", () => {
    expect(formatStarterHours([...weekdays, { dayOfWeek: 6, openMinutes: 570, closeMinutes: 720 }], "fr")).toBe("du lundi au vendredi, de 9 h à 17 h ; samedi, de 9 h 30 à 12 h. Fermé : dimanche.");
  });

  it("keeps a lunch break and a day open around the clock", () => {
    expect(formatStarterHours([
      { dayOfWeek: 1, openMinutes: 480, closeMinutes: 720 },
      { dayOfWeek: 1, openMinutes: 780, closeMinutes: 1020 },
      ...[0, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openMinutes: 0, closeMinutes: 1440 })),
    ], "en")).toBe("Monday, 8:00 AM to 12:00 PM and 1:00 PM to 5:00 PM; Tuesday to Sunday, open 24 hours.");
  });
});

describe("the catalog", () => {
  it("puts strata property management first and other local business last", () => {
    expect(STARTER_INDUSTRIES[0]?.key).toBe("strata_management");
    expect(STARTER_INDUSTRIES[STARTER_INDUSTRIES.length - 1]?.key).toBe("other");
  });

  it("picks the business's call language where the industry has it, else English", () => {
    const strata = findStarterIndustry("strata_management")!;
    expect(starterTemplateLocale({ ...strata, locales: ["en", "fr"] }, "fr-CA")).toBe("fr");
    expect(starterTemplateLocale({ ...strata, locales: ["en"] }, "fr")).toBe("en");
    expect(starterTemplateLocale(strata, "sr")).toBe("en");
  });

  it("puts the two real estate industries right after property management, each in the real estate group", () => {
    expect(STARTER_INDUSTRIES.slice(0, 4).map((industry) => industry.key)).toEqual(["strata_management", "property_management", "real_estate_brokerage", "real_estate_agent"]);
    expect(STARTER_INDUSTRY_GROUPS.slice(0, 2)).toEqual(["property", "real_estate"]);
    expect(STARTER_INDUSTRIES.filter((industry) => industry.group === "real_estate").map((industry) => industry.key)).toEqual(["real_estate_brokerage", "real_estate_agent"]);
  });

  it("says what each industry's starter knowledge covers, in every interface language", () => {
    for (const industry of STARTER_INDUSTRIES) {
      for (const locale of STARTER_INTERFACE_LOCALES) expect(industry.summaries[locale].length, `${industry.key} ${locale}`).toBeGreaterThanOrEqual(20);
    }
    const strata = findStarterIndustry("strata_management")!;
    expect(starterIndustrySummary(strata, "fr-CA")).toBe(strata.summaries.fr);
    expect(starterIndustrySummary(strata, "de")).toBe(strata.summaries.en);
    expect(starterIndustrySummary(strata, null)).toBe(strata.summaries.en);
  });

  it("offers every industry in the catalog's order when nothing is included or excluded", () => {
    expect(offeredStarterIndustries()).toEqual([...STARTER_INDUSTRIES]);
    expect(offeredStarterIndustries(null)).toHaveLength(STARTER_INDUSTRIES.length);
    expect(offeredStarterIndustries({ include: [], exclude: [] })).toHaveLength(STARTER_INDUSTRIES.length);
    expect(offeredStarterIndustries({ include: null, exclude: null })).toHaveLength(STARTER_INDUSTRIES.length);
  });

  it("offers only the industries included, skipping keys that don't exist and ones named twice", () => {
    expect(offeredStarterIndustries({ include: ["plumbing", "nope", "hvac", "plumbing"] }).map((industry) => industry.key)).toEqual(["plumbing", "hvac"]);
  });

  it("keeps the picker's groups in their order, and within a group the order the industries are named in", () => {
    expect(offeredStarterIndustries({ include: ["real_estate_agent", "real_estate_brokerage"] }).map((industry) => industry.key)).toEqual(["real_estate_agent", "real_estate_brokerage"]);
    expect(offeredStarterIndustries({ include: ["other", "hvac", "strata_management", "plumbing"] }).map((industry) => industry.key)).toEqual(["strata_management", "hvac", "plumbing", "other"]);
  });

  it("leaves out the industries excluded, from the whole catalog or from the ones included", () => {
    const withoutAuto = offeredStarterIndustries({ exclude: ["auto_repair", "nope"] }).map((industry) => industry.key);
    expect(withoutAuto).not.toContain("auto_repair");
    expect(withoutAuto).toHaveLength(STARTER_INDUSTRIES.length - 1);
    expect(offeredStarterIndustries({ include: ["plumbing", "hvac"], exclude: ["hvac"] }).map((industry) => industry.key)).toEqual(["plumbing"]);
    expect(offeredStarterIndustries({ include: ["plumbing"], exclude: ["plumbing"] })).toEqual([]);
  });

  describe("a deployment's settings", () => {
    const keys = (result: { industries: Array<{ key: string }> }) => result.industries.map((industry) => industry.key);
    const realEstate = { include: ["real_estate_agent", "real_estate_brokerage"], exclude: [] };

    it("offer every industry when neither variable is set and the brand names none", () => {
      expect(resolveStarterIndustryOffer({})).toEqual({ industries: [...STARTER_INDUSTRIES], unknown: [], ignored: false });
      expect(resolveStarterIndustryOffer({ include: "", exclude: "  ", brand: null })).toEqual({ industries: [...STARTER_INDUSTRIES], unknown: [], ignored: false });
    });

    it("offer the brand's industries in its order, and leave out the ones it excludes", () => {
      expect(keys(resolveStarterIndustryOffer({ brand: realEstate }))).toEqual(["real_estate_agent", "real_estate_brokerage"]);
      expect(keys(resolveStarterIndustryOffer({ brand: { include: null, exclude: ["other"] } }))).not.toContain("other");
    });

    it("take a variable in place of the brand's list of the same name, with commas, spaces and capitals as they come", () => {
      expect(keys(resolveStarterIndustryOffer({ include: " Hvac, plumbing ,,strata_management ", brand: realEstate }))).toEqual(["strata_management", "hvac", "plumbing"]);
      expect(keys(resolveStarterIndustryOffer({ exclude: "real_estate_brokerage", brand: realEstate }))).toEqual(["real_estate_agent"]);
      expect(keys(resolveStarterIndustryOffer({ include: "plumbing", brand: { include: null, exclude: ["plumbing"] } }))).toEqual([...STARTER_INDUSTRIES.map((industry) => industry.key)]);
      expect(resolveStarterIndustryOffer({ include: "plumbing", brand: { include: null, exclude: ["plumbing"] } }).ignored).toBe(true);
    });

    it("offer every industry for all, and leave none out for none, whatever the brand names", () => {
      expect(resolveStarterIndustryOffer({ include: "all", brand: realEstate })).toEqual({ industries: [...STARTER_INDUSTRIES], unknown: [], ignored: false });
      expect(keys(resolveStarterIndustryOffer({ include: "ALL", exclude: "auto_repair", brand: realEstate }))).toHaveLength(STARTER_INDUSTRIES.length - 1);
      expect(keys(resolveStarterIndustryOffer({ exclude: "none", brand: { include: ["plumbing", "hvac"], exclude: ["hvac"] } }))).toEqual(["plumbing", "hvac"]);
    });

    it("pass over a key no industry has and report it", () => {
      const result = resolveStarterIndustryOffer({ include: "real_estate_agent,real_estate_agnt", exclude: "plumbers" });
      expect(keys(result)).toEqual(["real_estate_agent"]);
      expect(result.unknown).toEqual(["real_estate_agnt", "plumbers"]);
      expect(result.ignored).toBe(false);
    });

    it("never leave the picker empty: settings that offer nothing are ignored", () => {
      expect(resolveStarterIndustryOffer({ include: "real_estate_agnt" })).toEqual({ industries: [...STARTER_INDUSTRIES], unknown: ["real_estate_agnt"], ignored: true });
      expect(resolveStarterIndustryOffer({ exclude: "real_estate_agent,real_estate_brokerage", brand: realEstate })).toMatchObject({ industries: [...STARTER_INDUSTRIES], ignored: true });
      expect(resolveStarterIndustryOffer({ exclude: STARTER_INDUSTRIES.map((industry) => industry.key).join(",") }).ignored).toBe(true);
    });
  });

  it("resolves a template with the shared safety rule and managed answers first", () => {
    const resolved = resolveStarterTemplate("strata_management", "en")!;
    expect(resolved.template.rules[0]?.key).toBe("rule:danger");
    expect(resolved.template.entries.slice(0, 4).every((entry) => entry.managed)).toBe(true);
    expect(resolveStarterTemplate("no_such_industry", "en")).toBeUndefined();
  });
});
