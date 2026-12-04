import { describe, expect, it } from "vitest";

import { surveyConditionText, type SurveyCohortRule, type SurveyCondition, type SurveyQuestion } from "@lobbystack/shared";

import { createI18nInstance } from "@/i18n";
import { localeResources } from "@/lib/i18n-resources";
import type { SupportedLocale } from "@/lib/locale";
import { surveyConditionWords, surveyReasonWords, surveyRuleWords, type SurveyCohortWords } from "./survey-cohort-format";
import { formatSurveyDay } from "./survey-results-format";

// The survey's questions as its results list them, one of each type a rule can name.
const questions: SurveyQuestion[] = [
  { key: "recommend", label: "Recommend", ask: "How likely are you to recommend us?", type: "nps", required: true },
  { key: "stars", label: "Stars", ask: "From 1 to 5, how was it?", type: "rating", required: false },
  { key: "wait", label: "Wait", ask: "How many minutes did you wait?", type: "number", required: false },
  { key: "first", label: "First visit", ask: "Was this your first visit?", type: "yes_no", required: false },
  { key: "visit_type", label: "Visit type", ask: "What kind of visit was it?", type: "single_choice", required: false, choices: [{ key: "checkup", label: "Check-up", synonyms: [] }, { key: "urgent", label: "Urgent care", synonyms: [] }] },
  { key: "liked", label: "Liked", ask: "What did you like?", type: "multiple_choice", required: false, choices: [{ key: "staff", label: "The staff", synonyms: [] }, { key: "price", label: "The price", synonyms: [] }] },
  { key: "next", label: "Next visit", ask: "When is your next visit?", type: "date", required: false },
  { key: "comments", label: "Comments", ask: "Anything to add?", type: "text", required: false },
];

/** The words in one of the dashboard's languages, through the app's own setup. */
function wordsIn(locale: SupportedLocale): SurveyCohortWords {
  const i18n = createI18nInstance({ locale, resources: { surveys: localeResources[locale].surveys! } });
  return { t: (key, options) => i18n.t(`surveys:${key}`, options), locale, questions };
}

const en = wordsIn("en");
const on = (question: string, operator: SurveyCondition["operator"], value?: SurveyCondition["value"]): SurveyCondition => (value === undefined ? { question, operator } : { question, operator, value });

describe("a condition in words", () => {
  it("names the question by its short name and writes a number as the results do", () => {
    expect(surveyConditionWords(on("recommend", "at_most", 6), en)).toBe("Recommend is at most 6");
    expect(surveyConditionWords(on("stars", "at_least", 4), en)).toBe("Stars is at least 4");
    expect(surveyConditionWords(on("wait", "equals", 1234.5), en)).toBe("Wait is 1,234.5");
    expect(surveyConditionWords(on("wait", "not_equals", 0), en)).toBe("Wait is not 0");
  });

  it("writes a yes or no, and a choice by its name", () => {
    expect(surveyConditionWords(on("first", "equals", true), en)).toBe("First visit is Yes");
    expect(surveyConditionWords(on("first", "not_equals", false), en)).toBe("First visit is not No");
    expect(surveyConditionWords(on("visit_type", "equals", "urgent"), en)).toBe("Visit type is Urgent care");
    expect(surveyConditionWords(on("visit_type", "not_equals", "checkup"), en)).toBe("Visit type is not Check-up");
    expect(surveyConditionWords(on("liked", "includes", "staff"), en)).toBe("Liked includes The staff");
    expect(surveyConditionWords(on("liked", "excludes", "price"), en)).toBe("Liked doesn't include The price");
  });

  it("writes a day as a day, and a number of days as one", () => {
    expect(surveyConditionWords(on("next", "at_least", "2027-02-14"), en)).toBe("Next visit is on or after Feb 14, 2027");
    expect(surveyConditionWords(on("next", "at_most", "2027-02-14"), en)).toBe("Next visit is on or before Feb 14, 2027");
    expect(surveyConditionWords(on("next", "within_days", 1), en)).toBe("Next visit is within the next 1 day");
    expect(surveyConditionWords(on("next", "within_days", 7), en)).toBe("Next visit is within the next 7 days");
    expect(surveyConditionWords(on("next", "within_days", 0), en)).toBe("Next visit is within the next 0 days");
  });

  it("says whether a question was answered", () => {
    expect(surveyConditionWords(on("comments", "answered"), en)).toBe("Comments was answered");
    expect(surveyConditionWords(on("comments", "not_answered"), en)).toBe("Comments wasn't answered");
  });

  it("still reads when the survey no longer has the question or the choice", () => {
    expect(surveyConditionWords(on("gone", "at_most", 6), en)).toBe("A question that was removed is at most 6");
    expect(surveyConditionWords(on("gone", "answered"), en)).toBe("A question that was removed was answered");
    // A choice the question no longer offers keeps the name it was saved under.
    expect(surveyConditionWords(on("visit_type", "equals", "virtual"), en)).toBe("Visit type is virtual");
    // A rule whose question became another type reads by what it holds, never as something it doesn't say.
    expect(surveyConditionWords(on("comments", "at_least", "2027-02-14"), en)).toBe("Comments is at least 2027-02-14");
    expect(surveyConditionWords(on("next", "within_days", "soon"), en)).toBe("Next visit is within the next 0 days");
  });

  it("leaves no placeholder or key for any comparison a question's type allows", () => {
    const every: SurveyCondition[] = [
      ...(["equals", "not_equals", "at_least", "at_most"] as const).map((operator) => on("recommend", operator, 6)),
      on("liked", "includes", "staff"), on("liked", "excludes", "staff"),
      on("next", "at_least", "2027-02-14"), on("next", "at_most", "2027-02-14"), on("next", "within_days", 3),
      on("comments", "answered"), on("comments", "not_answered"),
    ];
    for (const locale of ["en", "fr", "es", "sr"] as const) {
      const words = wordsIn(locale);
      const written = every.map((condition) => surveyConditionWords(condition, words));
      expect(new Set(written).size, locale).toBe(every.length);
      for (const text of written) expect(text, locale).not.toMatch(/\{\{|\}\}|cohorts\.|condition\./);
    }
  });
});

describe("a condition in the dashboard's other languages", () => {
  it("is written in French, with the form each number takes", () => {
    const fr = wordsIn("fr");
    expect(surveyConditionWords(on("recommend", "at_most", 6), fr)).toBe("Recommend est au plus 6");
    expect(surveyConditionWords(on("first", "equals", true), fr)).toBe("First visit est Oui");
    expect(surveyConditionWords(on("next", "at_least", "2027-02-14"), fr)).toBe(`Next visit est le ${formatSurveyDay("2027-02-14", "fr")} ou après`);
    // French counts none and one alike.
    expect(surveyConditionWords(on("next", "within_days", 0), fr)).toBe("Next visit est dans 0 jour au plus");
    expect(surveyConditionWords(on("next", "within_days", 1), fr)).toBe("Next visit est dans 1 jour au plus");
    expect(surveyConditionWords(on("next", "within_days", 3), fr)).toBe("Next visit est dans les 3 prochains jours");
    expect(surveyConditionWords(on("gone", "not_answered"), fr)).toBe("Une question qui a été retirée n'a pas reçu de réponse");
  });

  it("is written in Spanish", () => {
    const es = wordsIn("es");
    expect(surveyConditionWords(on("recommend", "at_least", 9), es)).toBe("Recommend es al menos 9");
    expect(surveyConditionWords(on("liked", "excludes", "price"), es)).toBe("Liked no incluye The price");
    expect(surveyConditionWords(on("next", "at_most", "2027-02-14"), es)).toBe(`Next visit es el ${formatSurveyDay("2027-02-14", "es")} o antes`);
    expect(surveyConditionWords(on("next", "within_days", 1), es)).toBe("Next visit es dentro de 1 día como máximo");
    expect(surveyConditionWords(on("next", "within_days", 30), es)).toBe("Next visit es dentro de los próximos 30 días");
  });

  it("is written in Serbian, in Latin script, whatever the number of days", () => {
    const sr = wordsIn("sr");
    expect(surveyConditionWords(on("recommend", "at_most", 6), sr)).toBe("Recommend je najviše 6");
    expect(surveyConditionWords(on("first", "not_equals", true), sr)).toBe("First visit nije Da");
    const day = formatSurveyDay("2027-02-14", "sr");
    expect(day).not.toMatch(/[Ѐ-ӿ]/);
    expect(surveyConditionWords(on("next", "at_least", "2027-02-14"), sr)).toBe(`Next visit je ${day} ili kasnije`);
    for (const days of [1, 3, 5, 21, 22]) expect(surveyConditionWords(on("next", "within_days", days), sr)).toBe(`Next visit je u roku od ${days} dana`);
  });
});

const low = on("recommend", "at_most", 6);
const likedStaff = on("liked", "includes", "staff");
const firstVisit = on("first", "equals", true);

describe("a rule in words", () => {
  it("joins the conditions by and for a rule that needs them all, and by or for one that needs any", () => {
    expect(surveyRuleWords({ match: "all", conditions: [low] }, en)).toBe("Recommend is at most 6");
    expect(surveyRuleWords({ match: "any", conditions: [low] }, en)).toBe("Recommend is at most 6");
    expect(surveyRuleWords({ match: "all", conditions: [low, likedStaff] }, en)).toBe("Recommend is at most 6 and Liked includes The staff");
    expect(surveyRuleWords({ match: "any", conditions: [low, likedStaff] }, en)).toBe("Recommend is at most 6 or Liked includes The staff");
    expect(surveyRuleWords({ match: "all", conditions: [low, likedStaff, firstVisit] }, en)).toBe("Recommend is at most 6, Liked includes The staff, and First visit is Yes");
  });

  it("joins them the way each language writes a list", () => {
    const rule = (match: SurveyCohortRule["match"]): SurveyCohortRule => ({ match, conditions: [low, firstVisit] });
    expect(surveyRuleWords(rule("all"), wordsIn("fr"))).toBe("Recommend est au plus 6 et First visit est Oui");
    expect(surveyRuleWords(rule("any"), wordsIn("fr"))).toBe("Recommend est au plus 6 ou First visit est Oui");
    expect(surveyRuleWords(rule("all"), wordsIn("es"))).toBe("Recommend es como máximo 6 y First visit es Sí");
    expect(surveyRuleWords(rule("any"), wordsIn("es"))).toBe("Recommend es como máximo 6 o First visit es Sí");
    expect(surveyRuleWords(rule("all"), wordsIn("sr"))).toBe("Recommend je najviše 6 i First visit je Da");
    expect(surveyRuleWords(rule("any"), wordsIn("sr"))).toBe("Recommend je najviše 6 ili First visit je Da");
  });

  it("is empty for a rule without conditions", () => {
    expect(surveyRuleWords({ match: "all", conditions: [] }, en)).toBe("");
  });
});

describe("why a response is in a cohort, in words", () => {
  // A place keeps the comparisons that held as the server wrote them.
  const kept = (rule: SurveyCohortRule, held: SurveyCondition[]) => held.map(surveyConditionText).join(rule.match === "all" ? " and " : " or ");

  it("writes what the place kept as the rule is written", () => {
    const all: SurveyCohortRule = { match: "all", conditions: [low, likedStaff] };
    expect(kept(all, all.conditions)).toBe("recommend ≤ 6 and liked includes staff");
    expect(surveyReasonWords(kept(all, all.conditions), all, en)).toBe("Recommend is at most 6 and Liked includes The staff");
  });

  it("names only the conditions that held for a rule that needs any, and joins them by and: each of them held", () => {
    const any: SurveyCohortRule = { match: "any", conditions: [low, likedStaff, firstVisit] };
    expect(surveyReasonWords(kept(any, [likedStaff]), any, en)).toBe("Liked includes The staff");
    expect(kept(any, [low, firstVisit])).toBe("recommend ≤ 6 or first = true");
    expect(surveyReasonWords(kept(any, [low, firstVisit]), any, en)).toBe("Recommend is at most 6 and First visit is Yes");
  });

  it("reads every comparison a place can keep", () => {
    const conditions = [on("stars", "at_least", 4), on("wait", "not_equals", 0), on("visit_type", "equals", "urgent"), on("liked", "excludes", "price"), on("next", "within_days", 7), on("next", "at_most", "2027-02-14"), on("comments", "answered"), on("comments", "not_answered")];
    for (const condition of conditions) {
      const rule: SurveyCohortRule = { match: "all", conditions: [condition] };
      expect(surveyReasonWords(surveyConditionText(condition), rule, en)).toBe(surveyConditionWords(condition, en));
    }
  });

  it("shows what the place kept as it is where the rule has changed since, or couldn't be read", () => {
    const now: SurveyCohortRule = { match: "all", conditions: [on("recommend", "at_most", 5), likedStaff] };
    // One of the two comparisons is no longer the rule's.
    expect(surveyReasonWords("recommend ≤ 6 and liked includes staff", now, en)).toBe("recommend ≤ 6 and liked includes staff");
    // The rule joined its conditions another way when the place was made.
    expect(surveyReasonWords("recommend ≤ 5 or liked includes staff", now, en)).toBe("recommend ≤ 5 or liked includes staff");
    expect(surveyReasonWords("recommend ≤ 6", undefined, en)).toBe("recommend ≤ 6");
    expect(surveyReasonWords("", now, en)).toBe("");
  });
});
