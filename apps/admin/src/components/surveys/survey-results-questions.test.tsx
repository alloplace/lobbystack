// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import type { SurveyQuestion } from "@lobbystack/shared";

import en from "../../../public/locales/en/surveys.json";
import type { SurveyResultsQuestionData } from "./survey-results-queries";
import { SurveyQuestionResults } from "./survey-results-questions";
import { fewVisitResults, questionResults, visitResults } from "./survey-results-testing";
import { surveyId, visitDraft } from "./survey-testing";

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: "en", defaultNS: "surveys", interpolation: { escapeValue: false }, resources: { en: { surveys: en } } });
});
afterEach(cleanup);

function show(questions: SurveyResultsQuestionData[]) {
  render(<I18nextProvider i18n={i18n}><SurveyQuestionResults questions={questions} timezone="America/Regina" /></I18nextProvider>);
}
/** The card of the question with this key. */
const card = (key: string) => within(document.querySelector(`[data-question="${key}"]`) as HTMLElement);
/** A scale's numbers with their counts, as a screen reader hears them. */
const scale = (key: string, name: string) => within(card(key).getByRole("list", { name })).getAllByRole("listitem").map((item) => item.getAttribute("aria-label"));
/** The named counts of a card, each as its label and what is written beside its bar. */
const rows = (key: string, list = 0) => within(card(key).getAllByRole("list")[list]!).getAllByRole("listitem").map((row) => [row.querySelector("[title]")?.textContent, row.lastElementChild?.textContent]);

/** One question of this type with these answers, all given aloud unless a row says otherwise. */
function one(question: Partial<SurveyQuestion> & Pick<SurveyQuestion, "type">, values: Array<[value: string | number | boolean, count: number, mode?: "spoken" | "typed"]>, answered?: number): SurveyResultsQuestionData[] {
  const asked: SurveyQuestion = { key: "asked", label: "Asked", ask: "What do you say?", required: false, ...question };
  const total = answered ?? values.reduce((sum, [, count]) => sum + count, 0);
  return questionResults({ ...visitDraft(), closings: [], questions: [asked] }, total ? [["asked", "spoken", "answered", total]] : [], values.map(([value, count, mode]) => ["asked", mode ?? "spoken", value, count]));
}

describe("a survey's questions in its results", () => {
  it("come one card to a question, in the survey's order, each with its wording and how many answered", () => {
    show(visitResults().questions);
    expect([...document.querySelectorAll("[data-question]")].map((element) => element.getAttribute("data-question"))).toEqual(["recommend", "what_went_wrong", "visit_type"]);
    expect(card("recommend").getByText("Recommend")).toBeTruthy();
    expect(card("recommend").getByText("Score from 0 to 10")).toBeTruthy();
    expect(card("recommend").getByText("From 0 to 10, how likely are you to recommend us?")).toBeTruthy();
    expect(card("recommend").getByText("Answered: 50 · Unclear: 2 · Skipped: 0")).toBeTruthy();
    expect(card("visit_type").getByText("Answered: 46 · Unclear: 2 · Skipped: 2")).toBeTruthy();
    expect(screen.getByText("A question with fewer than 30 answers shows its counts only. A share or an average of so few swings on a single answer.")).toBeTruthy();
  });

  it("say so when a question has no answers", () => {
    show(one({ type: "nps" }, []));
    expect(card("asked").getByText("No answers yet.")).toBeTruthy();
    expect(card("asked").queryByText("Recommend score")).toBeNull();
    expect(card("asked").queryByRole("list")).toBeNull();
  });

  it("mark a question the survey no longer asks, and count the answers left out for their type", () => {
    const [question] = visitResults().questions;
    show([{ ...question!, current: false, otherType: 3 }]);
    expect(card("recommend").getByText("No longer asked")).toBeTruthy();
    expect(card("recommend").getByText("3 responses from when this question took another type of answer are left out.")).toBeTruthy();
    cleanup();
    show([{ ...question!, otherType: 1 }]);
    expect(card("recommend").queryByText("No longer asked")).toBeNull();
    expect(card("recommend").getByText("1 response from when this question took another type of answer is left out.")).toBeTruthy();
  });
});

describe("a 0 to 10 score", () => {
  it("shows the recommend score with how far off it could be, and the three groups it is made of", () => {
    show(visitResults().questions);
    // 22 promoters and 14 detractors of 50: (22 - 14) / 50.
    expect(card("recommend").getByText("Recommend score")).toBeTruthy();
    expect(card("recommend").getByText("+16")).toBeTruthy();
    expect(card("recommend").getByText("Give or take 23 points.")).toBeTruthy();
    expect(rows("recommend")).toEqual([["Promoters (9 and 10)", "22 · 44%"], ["Passives (7 and 8)", "14 · 28%"], ["Detractors (0 to 6)", "14 · 28%"]]);
  });

  it("shows how many gave each number, by name for a screen reader", () => {
    show(visitResults().questions);
    expect(scale("recommend", "Answers from 0 to 10")).toEqual(["0: 0", "1: 0", "2: 2", "3: 4", "4: 0", "5: 4", "6: 4", "7: 4", "8: 10", "9: 9", "10: 13"]);
  });

  it("draws the groups apart: detractors in the warning colour, passives muted, promoters as data", () => {
    show(visitResults().questions);
    const columns = [...card("recommend").getByRole("list", { name: "Answers from 0 to 10" }).querySelectorAll("li > div > div")].map((bar) => bar.className);
    expect(columns.slice(0, 7).every((name) => name.includes("bg-destructive"))).toBe(true);
    expect(columns.slice(7, 9).every((name) => name.includes("bg-muted-foreground/60"))).toBe(true);
    expect(columns.slice(9).every((name) => name.includes("bg-chart-2"))).toBe(true);
  });

  it("shows spoken and typed answers apart, without a score for the side that has too few", () => {
    show(visitResults().questions);
    const apart = within(card("recommend").getByText("People tend to rate more kindly aloud than in writing, so compare spoken answers with spoken ones.").parentElement as HTMLElement);
    // Aloud: 20 promoters and 8 detractors of 40.
    expect(apart.getByText("+30")).toBeTruthy();
    expect(apart.getByText("from 40 answers")).toBeTruthy();
    expect(apart.getByText("10 answers, too few to compute from")).toBeTruthy();
    expect(apart.getAllByRole("definition")).toHaveLength(3);
  });

  it("shows counts and no score while it has fewer answers than a score needs", () => {
    show(fewVisitResults().questions);
    expect(card("recommend").queryByText("Recommend score")).toBeNull();
    expect(rows("recommend")).toEqual([["Promoters (9 and 10)", "5"], ["Passives (7 and 8)", "4"], ["Detractors (0 to 6)", "3"]]);
    expect(scale("recommend", "Answers from 0 to 10")).toEqual(["0: 0", "1: 0", "2: 0", "3: 0", "4: 3", "5: 0", "6: 0", "7: 0", "8: 4", "9: 0", "10: 5"]);
    expect(card("recommend").getByText("Fewer than 30 answers, so only counts are shown.")).toBeTruthy();
    expect(card("recommend").queryByText(/rate more kindly/)).toBeNull();
    expect(card("recommend").queryByText(/%/)).toBeNull();
  });

  it("shows nothing apart when every answer was given the same way", () => {
    show(one({ type: "nps" }, [[10, 20], [5, 20]]));
    // As many promoters as detractors: a score of zero, which carries no sign.
    expect(card("asked").getByText("Recommend score").nextElementSibling?.textContent).toBe("0");
    expect(card("asked").queryByText(/rate more kindly/)).toBeNull();
  });

  it("shows nothing apart when neither side has enough answers, though together they do", () => {
    show(questionResults({ ...visitDraft(), closings: [], questions: [visitDraft().questions[0]!] }, [["recommend", "spoken", "answered", 20], ["recommend", "typed", "answered", 20]], [["recommend", "spoken", 10, 20], ["recommend", "typed", 10, 20]]));
    expect(card("recommend").getByText("+100")).toBeTruthy();
    expect(card("recommend").queryByText(/rate more kindly/)).toBeNull();
  });
});

describe("a 1 to 5 rating", () => {
  it("shows the average with how far off it could be, and how many gave each number", () => {
    // 168 points over 40 answers.
    show(one({ type: "rating" }, [[5, 22], [4, 10], [3, 4], [2, 2], [1, 2]]));
    expect(card("asked").getByText("Average out of 5")).toBeTruthy();
    expect(card("asked").getByText("4.2")).toBeTruthy();
    expect(card("asked").getByText("Give or take 0.35.")).toBeTruthy();
    expect(scale("asked", "Answers from 1 to 5")).toEqual(["1: 2", "2: 2", "3: 4", "4: 10", "5: 22"]);
  });

  it("writes a whole average with its decimal, so 4.0 doesn't read as a count", () => {
    show(one({ type: "rating" }, [[4, 30]]));
    expect(card("asked").getByText("4.0")).toBeTruthy();
  });

  it("shows spoken and typed averages apart", () => {
    show(questionResults({ ...visitDraft(), closings: [], questions: [{ key: "stars", label: "Stars", ask: "From 1 to 5?", type: "rating", required: false }] }, [["stars", "spoken", "answered", 30], ["stars", "typed", "answered", 30]], [["stars", "spoken", 5, 30], ["stars", "typed", 3, 30]]));
    const apart = within(card("stars").getByText(/rate more kindly/).parentElement as HTMLElement);
    expect(apart.getAllByRole("definition").map((entry) => entry.textContent)).toEqual(["5.0", "from 30 answers", "3.0", "from 30 answers"]);
  });

  it("shows counts and no average for a few answers", () => {
    show(one({ type: "rating" }, [[5, 3], [1, 1]]));
    expect(card("asked").queryByText("Average out of 5")).toBeNull();
    expect(scale("asked", "Answers from 1 to 5")).toEqual(["1: 1", "2: 0", "3: 0", "4: 0", "5: 3"]);
    expect(card("asked").getByText("Fewer than 30 answers, so only counts are shown.")).toBeTruthy();
  });
});

describe("a number", () => {
  const facts = () => card("asked").getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]);

  it("shows the average, the middle, the lowest and the highest answer", () => {
    show(one({ type: "number" }, [[5, 10], [10, 10], [30, 10]]));
    expect(facts()).toEqual([["Average", "15"], ["Middle", "10"], ["Lowest", "5"], ["Highest", "30"]]);
  });

  it("rounds to two decimals and groups thousands", () => {
    show(one({ type: "number" }, [[1000, 29], [1001.006, 1]]));
    expect(facts()).toEqual([["Average", "1,000.03"], ["Middle", "1,000"], ["Lowest", "1,000"], ["Highest", "1,001.01"]]);
  });

  it("shows only how many answered while there are too few to compute from", () => {
    show(one({ type: "number" }, [[5, 4]]));
    expect(card("asked").queryByRole("term")).toBeNull();
    expect(card("asked").getByText("Answered: 4 · Unclear: 0 · Skipped: 0")).toBeTruthy();
    expect(card("asked").getByText("Fewer than 30 answers, so only counts are shown.")).toBeTruthy();
  });
});

describe("a yes or no", () => {
  it("shows both counts with their shares", () => {
    show(one({ type: "yes_no" }, [[true, 24], [false, 16]]));
    expect(rows("asked")).toEqual([["Yes", "24 · 60%"], ["No", "16 · 40%"]]);
  });

  it("shows the counts alone for a few answers", () => {
    show(one({ type: "yes_no" }, [[true, 2], [false, 1]]));
    expect(rows("asked")).toEqual([["Yes", "2"], ["No", "1"]]);
  });
});

describe("a choice", () => {
  it("shows each choice in the survey's order with its count and its share of the answers", () => {
    show(visitResults().questions);
    expect(rows("visit_type")).toEqual([["Check-up", "23 · 50%"], ["Treatment", "18 · 39%"], ["Something else", "5 · 11%"]]);
    expect(card("visit_type").queryByText(/pick several/)).toBeNull();
  });

  it("draws a bar as long as the choice's share of the answers", () => {
    show(visitResults().questions);
    const bars = [...document.querySelectorAll<HTMLElement>('[data-question="visit_type"] ul li .bg-chart-2')].map((bar) => bar.style.width);
    expect(bars).toEqual(["50%", `${(18 / 46) * 100}%`, `${(5 / 46) * 100}%`]);
  });

  it("says that shares pass 100% where several could be picked, and marks a choice that is no longer offered", () => {
    const choices = [{ key: "staff", label: "The staff", synonyms: [] }, { key: "price", label: "The price", synonyms: [] }];
    show(one({ type: "multiple_choice", choices }, [["staff", 30], ["price", 20], ["parking", 4]], 40));
    expect(rows("asked")).toEqual([["The staff", "30 · 75%"], ["The price", "20 · 50%"], ["parking (no longer offered)", "4 · 10%"]]);
    expect(card("asked").getByText("People could pick several, so the shares add up to more than 100%.")).toBeTruthy();
  });
});

describe("a date", () => {
  it("counts the answers by month, in order", () => {
    show(one({ type: "date" }, [["2027-03-02", 1], ["2027-02-14", 2], ["2027-02-20", 1]]));
    expect(rows("asked")).toEqual([["February 2027", "3"], ["March 2027", "1"]]);
    // Counts by month are no share or average, so a few of them need no note.
    expect(card("asked").queryByText(/Fewer than 30/)).toBeNull();
  });
});

describe("an open question", () => {
  it("shows its latest answers in the respondents' words, with when each response started at the business", () => {
    show(visitResults().questions);
    const answers = within(card("what_went_wrong").getByRole("list")).getAllByRole("listitem").map((item) => [...item.querySelectorAll("p")].map((line) => line.textContent?.replace(/\u202f/g, " ")));
    expect(answers).toEqual([["The wait was forty minutes.", "Nov 30, 2026, 3:15 PM"], ["Nobody told me the price first.", "Nov 24, 2026, 10:05 AM"]]);
    expect(card("what_went_wrong").getByText("The latest answers. Every answer is in the responses below.")).toBeTruthy();
    expect(card("what_went_wrong").queryByText(/Fewer than 30/)).toBeNull();
  });

  it("keeps the respondents' words out of session replays", () => {
    show(visitResults().questions);
    expect(screen.getByText("The wait was forty minutes.").className).toContain("ph-mask");
    expect(screen.getByText("Nobody told me the price first.").className).toContain("ph-mask");
  });

  it("shows nothing to read when the answers aren't kept any more", () => {
    const [, open] = visitResults().questions;
    show([{ ...open!, latest: [] }]);
    expect(card("what_went_wrong").getByText("Answered: 12 · Unclear: 0 · Skipped: 2")).toBeTruthy();
    expect(card("what_went_wrong").queryByRole("list")).toBeNull();
    expect(card("what_went_wrong").queryByText(/latest answers/)).toBeNull();
  });

  it("names its answers by their responses, so two that say the same are both shown", () => {
    const [, open] = visitResults().questions;
    show([{ ...open!, latest: [{ responseId: surveyId("a1"), text: "Too slow.", startedAt: "2026-11-30T21:15:00.000Z" }, { responseId: surveyId("a2"), text: "Too slow.", startedAt: "2026-11-30T20:15:00.000Z" }] }]);
    expect(card("what_went_wrong").getAllByText("Too slow.")).toHaveLength(2);
  });
});
