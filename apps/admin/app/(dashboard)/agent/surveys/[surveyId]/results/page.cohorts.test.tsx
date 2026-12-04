// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MAX_COHORTS_PER_SURVEY, surveyCohortMembership, type SurveyAnswerMap, type SurveyCohortAlert, type SurveyCohortRule, type SurveyQuestion } from "@lobbystack/shared";

import type { SurveyCohortData } from "@/components/surveys/survey-cohort-queries";
import { closeSurveyPages, openSurveyPage } from "@/components/surveys/survey-page-testing";
import type { SurveyResponseData } from "@/components/surveys/survey-results-queries";
import { surveyResults, visitResponse, visitResponsePage, visitResults } from "@/components/surveys/survey-results-testing";
import { fakeSurveyApi, surveyId, visitDraft, type SurveyApiCall } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../../../layout";
import AgentSurveyResultsPage from "./page";

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
// The chart is drawn by a library that measures a real browser.
vi.mock("next/dynamic", () => ({ default: () => () => null }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const saveFile = vi.hoisted(() => vi.fn<(blob: Blob, fileName: string) => void>());
vi.mock("@/lib/qr-code-files", async (original) => ({ ...(await original<typeof import("@/lib/qr-code-files")>()), saveFile }));
// While a rule is being applied the page reads the cohorts again every few seconds (survey-cohort-queries.test.ts). A test doesn't wait that long.
vi.mock("@/components/surveys/survey-cohort-queries", async (original) => ({ ...(await original<typeof import("@/components/surveys/survey-cohort-queries")>()), surveyCohortPollMs: () => 20 }));

afterEach(() => {
  cleanup();
  closeSurveyPages();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const ID = surveyId("b1");
const PATH = `/api/surveys/${ID}`;

const detractorsRule: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };
const promotersRule: SurveyCohortRule = { match: "all", conditions: [{ question: "recommend", operator: "at_least", value: 9 }] };
const treatmentRule: SurveyCohortRule = { match: "all", conditions: [{ question: "visit_type", operator: "equals", value: "treatment" }] };

function cohort(suffix: string, name: string, rule: SurveyCohortRule, values: Partial<SurveyCohortData> = {}): SurveyCohortData {
  return { id: surveyId(suffix), name, description: "", rule, alert: "none", fits: true, sorting: false, createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z", ...values };
}
const DETRACTORS = cohort("c1", "Detractors", detractorsRule, { description: "Gave 0 to 6" });
const PROMOTERS = cohort("c2", "Promoters", promotersRule);
const TREATMENTS = cohort("c3", "Treatments", treatmentRule);

const scored = (suffix: string, score: number, visit: string, values: Partial<SurveyResponseData> = {}) => visitResponse(suffix, {
  answers: [
    { questionKey: "recommend", status: "answered", value: score, quote: null, source: "voice" },
    { questionKey: "visit_type", status: "answered", value: visit, quote: null, source: "voice" },
  ],
  ...values,
});
// Four responses: two low scores, one of them after a treatment, and two high ones, one after a treatment.
const RESPONSES = [scored("a4", 3, "treatment"), scored("a3", 5, "check_up"), scored("a2", 9, "treatment"), scored("a1", 10, "check_up")];

type Refusal = { status: number; body: unknown };
type Options = {
  cohorts?: SurveyCohortData[];
  responses?: SurveyResponseData[];
  /** The questions a rule may name. The visit survey's unless a test says. */
  questions?: SurveyQuestion[];
  /** How many readings of the cohorts find a new or changed rule still being applied to earlier responses. */
  sortReads?: number;
  /** Whether the survey was ever published. */
  published?: boolean;
  /** Answers a request itself, for the refusals a test is about. */
  refuse?: (call: SurveyApiCall) => Refusal | undefined;
};

/**
 * A stand-in for the routes the page reads and the four that change a
 * survey's cohorts. It keeps the cohorts between requests and sorts its
 * responses by their rules with the server's own check, so what the page
 * shows after a change is what these answers came to. A rule that is still
 * being applied has sorted nothing yet.
 */
function cohortsApi(options: Options = {}) {
  const cohorts = [...(options.cohorts ?? [])];
  const responses = options.responses ?? RESPONSES;
  const questions = options.questions ?? visitDraft().questions;
  /** The readings of the cohorts each sorting still lasts, by cohort. */
  const sorting = new Map<string, number>(cohorts.filter((entry) => entry.sorting).map((entry) => [entry.id, Infinity]));
  let added = 0;

  const answersOf = (response: SurveyResponseData) => Object.fromEntries(response.answers.map((answer) => [answer.questionKey, answer])) as unknown as SurveyAnswerMap;
  const place = (entry: SurveyCohortData, response: SurveyResponseData) => (sorting.has(entry.id) ? { member: false, reason: "" } : surveyCohortMembership(entry.rule, answersOf(response)));
  const inView = (query: URLSearchParams) => {
    const chosen = query.get("cohort");
    if (!chosen) return responses;
    const entry = cohorts.find((candidate) => candidate.id === chosen);
    return entry ? responses.filter((response) => place(entry, response).member) : [];
  };
  const placed = (response: SurveyResponseData): SurveyResponseData => ({ ...response, cohorts: cohorts.flatMap((entry) => { const { member, reason } = place(entry, response); return member ? [{ id: entry.id, name: entry.name, reason }] : []; }) });
  const taken = (name: string, but?: string) => cohorts.some((entry) => entry.id !== but && entry.name.toLowerCase() === name.toLowerCase());
  const sameRule = (one: SurveyCohortRule, other: SurveyCohortRule) => JSON.stringify(one) === JSON.stringify(other);

  const api = fakeSurveyApi({
    reply: async (call) => {
      const refused = options.refuse?.(call);
      if (refused) return refused;
      if (call.path === `${PATH}/results`) {
        const view = inView(call.query);
        const counted = cohorts.map((entry) => ({ id: entry.id, name: entry.name, responses: view.filter((response) => place(entry, response).member).length }));
        const survey = { ...visitResults().survey, currentVersionId: options.published === false ? null : visitResults().survey.currentVersionId };
        return { status: 200, body: { results: view.length ? visitResults({ survey, cohorts: counted }) : surveyResults({ survey, cohorts: counted }) } };
      }
      if (call.path === `${PATH}/responses`) return { status: 200, body: visitResponsePage(inView(call.query).map(placed)) };
      if (call.path === `${PATH}/cohorts` && call.method === "GET") {
        const listed = cohorts.map((entry) => {
          const left = sorting.get(entry.id);
          if (left === undefined) return { ...entry, sorting: false };
          if (left <= 0) { sorting.delete(entry.id); return { ...entry, sorting: false }; }
          sorting.set(entry.id, left - 1);
          return { ...entry, sorting: true };
        });
        return { status: 200, body: { cohorts: listed, questions } };
      }
      if (call.path === `${PATH}/cohorts` && call.method === "POST") {
        const body = call.body as { name: string; description: string; rule: SurveyCohortRule; alert?: SurveyCohortAlert };
        if (taken(body.name)) return { status: 409, body: { error: "Another cohort of this survey has that name.", code: "cohort_name_taken" } };
        added += 1;
        const created = cohort(`d${added}`, body.name, body.rule, { description: body.description, alert: body.alert ?? "none", sorting: true });
        cohorts.push(created);
        sorting.set(created.id, options.sortReads ?? 0);
        return { status: 201, body: { cohort: created } };
      }
      const [, cohortId] = call.path.match(new RegExp(`^${PATH}/cohorts/([^/]+)$`)) ?? [];
      const at = cohorts.findIndex((entry) => entry.id === cohortId);
      if (cohortId && at < 0) return { status: 404, body: { error: "Cohort not found.", code: "cohort_not_found" } };
      if (cohortId && call.method === "PATCH") {
        const body = call.body as Partial<{ name: string; description: string; rule: SurveyCohortRule; alert: SurveyCohortAlert }>;
        const current = cohorts[at]!;
        if (body.name !== undefined && taken(body.name, current.id)) return { status: 409, body: { error: "Another cohort of this survey has that name.", code: "cohort_name_taken" } };
        // Only a rule that changed is applied again.
        const resort = body.rule !== undefined && !sameRule(body.rule, current.rule);
        if (resort) sorting.set(current.id, options.sortReads ?? 0);
        cohorts[at] = { ...current, ...body, sorting: sorting.has(current.id) };
        return { status: 200, body: { cohort: cohorts[at] } };
      }
      if (cohortId && call.method === "DELETE") {
        cohorts.splice(at, 1);
        sorting.delete(cohortId);
        return { status: 200, body: { ok: true } };
      }
      return undefined;
    },
  });
  /** What each request for this part named, oldest first, without the business. */
  const asked = (part: "results" | "responses") => api.requests("GET", `${PATH}/${part}`).map((call) => {
    const { businessId: _business, ...view } = Object.fromEntries(call.query);
    return view;
  });
  /** What the page sent to change the cohorts, oldest first. */
  const changes = () => api.calls.filter((call) => call.method !== "GET" && call.path.startsWith(`${PATH}/cohorts`)).map((call) => ({ method: call.method, path: call.path.slice(PATH.length), body: call.body }));
  return { ...api, asked, changes, cohorts, reads: () => api.requests("GET", `${PATH}/cohorts`).length };
}

async function openResults(options: Parameters<typeof openSurveyPage>[1] = {}) {
  testNavigation.reset(`/agent/surveys/${ID}/results`);
  await openSurveyPage(<AgentLayout>{await AgentSurveyResultsPage({ params: Promise.resolve({ surveyId: ID }) })}</AgentLayout>, options);
  await screen.findByRole("heading", { level: 2, name: "Results: Visit survey" });
}

const select = (name: string) => screen.getByRole("combobox", { name }) as HTMLSelectElement;
const optionsOf = (box: HTMLSelectElement) => [...box.options].map((option) => option.textContent);
/** The Cohorts card, or nothing when the page shows none. */
const card = () => (screen.queryAllByText("Cohorts").find((node) => node.getAttribute("data-slot") === "card-title")?.closest('[data-slot="card"]') ?? null) as HTMLElement | null;
const rows = () => [...(card()?.querySelectorAll<HTMLElement>("[data-cohort]") ?? [])];
const rowOf = (name: string) => rows().find((row) => within(row).queryByRole("button", { name })) as HTMLElement;
/** The card's rows as a reader takes them in: each cohort's name, its rule, how many responses, and what it is marked with. */
const shown = () => rows().map((row) => [row.querySelector("button")?.textContent, row.querySelector("[data-rule]")?.textContent ?? null, row.querySelector("[data-count]")?.textContent, ...["Sorting earlier responses", "Rule needs a look", "Alerts the team"].filter((mark) => within(row).queryByText(mark))]);
const addButton = () => within(card()!).queryByRole("button", { name: "Add cohort" }) as HTMLButtonElement | null;
async function openMenu(name: string) {
  await userEvent.click(screen.getByRole("button", { name: `More options for ${name}` }));
  return within(await screen.findByRole("menu"));
}
/** Opens the dialog that adds a cohort, once the rules are read. */
async function openAdd() {
  await waitFor(() => expect(addButton()?.disabled).toBe(false));
  await userEvent.click(addButton()!);
  return within(await screen.findByRole("dialog", { name: "New cohort" }));
}
type Dialog = ReturnType<typeof within>;
/** The three fields of one of the rule's conditions. */
const condition = (dialog: Dialog, number: number) => {
  const group = within(dialog.getByRole("group", { name: `Condition ${number}` }));
  return { question: group.getByRole("combobox", { name: "Question" }) as HTMLSelectElement, comparison: () => group.getByRole("combobox", { name: "Comparison" }) as HTMLSelectElement, group };
};
const listed = () => [...document.querySelectorAll("[data-response]")].map((row) => row.getAttribute("data-response"));

describe("a survey's cohorts on its results page", () => {
  it("are listed with their rules in words, what they are for, and how many of the responses in view are in each", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS, TREATMENTS] });
    await openResults();
    await waitFor(() => expect(shown()).toEqual([
      ["Detractors", "Recommend is at most 6", "2"],
      ["Promoters", "Recommend is at least 9", "2"],
      ["Treatments", "Visit type is Treatment", "2"],
    ]));
    expect(within(rowOf("Detractors")).getByText("Gave 0 to 6")).toBeTruthy();
    expect(within(card()!).getByText(/A response can be in more than one\./)).toBeTruthy();
    // The rules are read once, beside the figures.
    expect(api.reads()).toBe(1);
    expect(api.asked("results")).toEqual([{}]);
  });

  it("join a rule's conditions the way the rule does", async () => {
    cohortsApi({ cohorts: [
      cohort("c1", "Unhappy after treatment", { match: "all", conditions: [...detractorsRule.conditions, ...treatmentRule.conditions] }),
      cohort("c2", "Worth a call", { match: "any", conditions: [...detractorsRule.conditions, { question: "what_went_wrong", operator: "answered" }] }),
    ] });
    await openResults();
    await waitFor(() => expect(shown()).toEqual([
      ["Unhappy after treatment", "Recommend is at most 6 and Visit type is Treatment", "1"],
      ["Worth a call", "Recommend is at most 6 or What went wrong was answered", "2"],
    ]));
  });

  it("are read by everyone on the team, with nothing that changes them", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, cohort("c2", "Old rule", promotersRule, { fits: false })] });
    await openResults({ role: "viewer" });
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 6", "2"], ["Old rule", "Recommend is at least 9", "2", "Rule needs a look"]]));
    expect(addButton()).toBeNull();
    expect(screen.queryByRole("button", { name: /More options/ })).toBeNull();
    // What to do about a rule is said to those who can do it.
    expect(screen.queryByText(/Edit the cohort and save its rule again/)).toBeNull();
    expect(api.changes()).toEqual([]);
  });

  it("show nothing to someone who can't add one while the survey has none, and read no rules for them", async () => {
    const api = cohortsApi();
    await openResults({ role: "scheduler" });
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(card()).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Cohort" })).toBeNull();
    expect(api.reads()).toBe(0);
  });

  it("invite an owner or an admin to add the first", async () => {
    for (const role of ["business_owner", "business_admin"]) {
      cohortsApi();
      await openResults({ role });
      await waitFor(() => expect(addButton()?.disabled).toBe(false));
      expect(within(card()!).getByText("No cohorts yet. Add one to follow a group of responses, such as everyone who gave 0 to 6.")).toBeTruthy();
      expect(rows()).toEqual([]);
      cleanup();
      closeSurveyPages();
    }
  });

  it("can be set up before the first response comes in", async () => {
    cohortsApi({ responses: [] });
    await openResults();
    expect(screen.getByText(/No responses yet\./)).toBeTruthy();
    await waitFor(() => expect(addButton()?.disabled).toBe(false));
  });

  it("have no place on a survey that was never published, which has no questions for a rule to name", async () => {
    const api = cohortsApi({ responses: [], published: false });
    await openResults();
    expect(screen.getByText("This survey hasn't been published, so nobody has been asked yet.")).toBeTruthy();
    expect(card()).toBeNull();
    expect(api.reads()).toBe(0);
  });

  it("say when a rule is still being applied to earlier responses, and when one no longer fits the survey", async () => {
    cohortsApi({ cohorts: [cohort("c1", "Detractors", detractorsRule, { sorting: true }), cohort("c2", "Old rule", promotersRule, { fits: false })] });
    await openResults();
    await waitFor(() => expect(shown()).toEqual([
      ["Detractors", "Recommend is at most 6", "0", "Sorting earlier responses"],
      ["Old rule", "Recommend is at least 9", "2", "Rule needs a look"],
    ]));
    expect(within(rowOf("Old rule")).getByText("A question this rule names was changed or removed. Edit the cohort and save its rule again.")).toBeTruthy();
    expect(within(rowOf("Detractors")).queryByText(/Edit the cohort/)).toBeNull();
  });

  it("names a question a rule still names after the survey dropped it", async () => {
    cohortsApi({ cohorts: [cohort("c1", "Old rule", { match: "all", conditions: [{ question: "parking", operator: "equals", value: true }] }, { fits: false })] });
    await openResults();
    await waitFor(() => expect(shown()).toEqual([["Old rule", "A question that was removed is Yes", "0", "Rule needs a look"]]));
  });

  it("keep their names and counts, and say so, when their rules can't be read", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS], refuse: (call) => (call.path === `${PATH}/cohorts` ? { status: 500, body: { error: "Boom." } } : undefined) });
    await openResults();
    await waitFor(() => expect(within(card()!).getByText("The cohorts' rules couldn't be loaded. Reload the page to see them.")).toBeTruthy());
    // The results name the cohorts and count them.
    expect(shown()).toEqual([["Detractors", null, "2"], ["Promoters", null, "2"]]);
    // Nothing is offered that needs the rules: a rule to start from, or the questions a new one may name.
    expect(addButton()?.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /More options/ })).toBeNull();
    // The names still narrow the view.
    await userEvent.click(within(rowOf("Promoters")).getByRole("button", { name: "Promoters" }));
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ cohort: PROMOTERS.id }));
  });

  it("say when the survey has all the cohorts it can have", async () => {
    cohortsApi({ cohorts: Array.from({ length: MAX_COHORTS_PER_SURVEY }, (_, index) => cohort(`e${index}`, `Cohort ${index + 1}`, detractorsRule)) });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(MAX_COHORTS_PER_SURVEY));
    expect(within(card()!).getByText(`This survey has all ${MAX_COHORTS_PER_SURVEY} cohorts it can have.`)).toBeTruthy();
    expect(addButton()?.disabled).toBe(true);
  });
});

describe("narrowing the results to a cohort", () => {
  it("shows only a cohort's responses when its name is chosen, and all of them when it is chosen again", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS, TREATMENTS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(3));
    const name = () => within(rowOf("Detractors")).getByRole("button", { name: "Detractors" });
    expect(name().getAttribute("aria-pressed")).toBe("false");
    expect(name().getAttribute("title")).toBe("Show only these responses");

    await userEvent.click(name());
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ cohort: DETRACTORS.id }));
    await waitFor(() => expect(api.asked("responses").at(-1)).toEqual({ cohort: DETRACTORS.id }));
    // The figures now count the cohort's responses, so the other cohorts show how far they overlap it.
    await waitFor(() => expect(shown()).toEqual([
      ["Detractors", "Recommend is at most 6", "2"],
      ["Promoters", "Recommend is at least 9", "0"],
      ["Treatments", "Visit type is Treatment", "1"],
    ]));
    await waitFor(() => expect(listed()).toEqual([surveyId("a4"), surveyId("a3")]));
    expect(name().getAttribute("aria-pressed")).toBe("true");
    expect(name().getAttribute("title")).toBe("Show all responses again");
    expect(select("Cohort").value).toBe(DETRACTORS.id);
    // The rules were read once: choosing a view reads no rule again.
    expect(api.reads()).toBe(1);

    await userEvent.click(name());
    await waitFor(() => expect(name().getAttribute("aria-pressed")).toBe("false"));
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(select("Cohort").value).toBe("");
  });

  it("offers the cohorts among the choices above the results, and clears one with the rest", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(optionsOf(select("Cohort"))).toEqual(["All cohorts", "Detractors", "Promoters"]);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    await userEvent.selectOptions(select("Cohort"), PROMOTERS.id);
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ cohort: PROMOTERS.id }));
    await waitFor(() => expect(within(rowOf("Promoters")).getByRole("button", { name: "Promoters" }).getAttribute("aria-pressed")).toBe("true"));
    await userEvent.selectOptions(select("Channel"), "voice");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ channel: "voice", cohort: PROMOTERS.id }));

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull());
    expect(select("Cohort").value).toBe("");
    expect(within(rowOf("Promoters")).getByRole("button", { name: "Promoters" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("offers no cohort to choose on a survey without one", async () => {
    cohortsApi();
    await openResults();
    await waitFor(() => expect(addButton()?.disabled).toBe(false));
    expect(screen.queryByRole("combobox", { name: "Cohort" })).toBeNull();
  });

  it("names the cohort, with nothing in it, when it leaves every response out", async () => {
    cohortsApi({ cohorts: [cohort("c1", "Zeroes", { match: "all", conditions: [{ question: "recommend", operator: "equals", value: 0 }] }), PROMOTERS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(2));
    await userEvent.click(within(rowOf("Zeroes")).getByRole("button", { name: "Zeroes" }));
    expect(await screen.findByText("No responses match what you chose.")).toBeTruthy();
    // The card stays, under the notice, with the way back.
    await waitFor(() => expect(shown()).toEqual([["Zeroes", "Recommend is 0", "0"], ["Promoters", "Recommend is at least 9", "0"]]));
    await userEvent.click(within(rowOf("Zeroes")).getByRole("button", { name: "Zeroes" }));
    await waitFor(() => expect(listed()).toHaveLength(4));
  });

  it("goes back to every response when someone else removed the cohort in view", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(2));
    // Removed on another screen, after this page read the cohorts.
    api.cohorts.splice(0, 1);
    await userEvent.click(within(rowOf("Detractors")).getByRole("button", { name: "Detractors" }));
    // The cohort's results come back without it, so the page shows every response again and reads the survey's cohorts afresh.
    await waitFor(() => expect(api.asked("results")).toEqual([{}, { cohort: DETRACTORS.id }, {}]));
    await waitFor(() => expect(shown()).toEqual([["Promoters", "Recommend is at least 9", "2"]]));
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(optionsOf(select("Cohort"))).toEqual(["All cohorts", "Promoters"]);
    expect(api.reads()).toBe(2);
  });
});

/** A table's rows, each as the text of its cells. */
const rowsOf = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("row").map((row) => [...row.querySelectorAll("th, td")].map((cell) => (cell.textContent ?? "").replace(/\s/g, " ")));
const NEXT_VISIT: SurveyQuestion = { key: "next_visit", label: "Next visit", ask: "When is your next visit?", type: "date", required: false };

describe("adding a cohort", () => {
  it("saves a name, a line on what it is for and a rule, then shows the cohort as its rule is applied to earlier responses", async () => {
    const api = cohortsApi({ sortReads: 5 });
    await openResults();
    const dialog = await openAdd();
    expect(dialog.getByText("A cohort holds the responses that meet its rule. When the rule is saved, the survey's earlier responses are sorted by it too.")).toBeTruthy();
    // A rule starts from the survey's first question, with a low score to look for.
    const first = condition(dialog, 1);
    expect([first.question.value, first.comparison().value, (first.group.getByRole("combobox", { name: "Answer" }) as HTMLSelectElement).value]).toEqual(["recommend", "at_most", "6"]);

    await userEvent.type(dialog.getByLabelText("Name"), "  Detractors ");
    await userEvent.type(dialog.getByLabelText("Description"), "Gave  0 to 6");
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Detractors added. Earlier responses are being sorted."));
    expect(api.changes()).toEqual([{ method: "POST", path: "/cohorts", body: { name: "Detractors", description: "Gave 0 to 6", rule: detractorsRule, alert: "none" } }]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Nothing is sorted yet, and the card says the sorting is under way.
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 6", "0", "Sorting earlier responses"]]));
    // When it ends the page counts again by itself, and the list names each response's cohort.
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 6", "2"]]));
    await waitFor(() => expect(rowsOf("Responses").map((row) => row.at(-1))).toEqual(["Cohorts", "Detractors", "Detractors", "", ""]));
    expect(optionsOf(select("Cohort"))).toEqual(["All cohorts", "Detractors"]);
    // Once it is sorted the cohorts aren't read any more.
    const reads = api.reads();
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(api.reads()).toBe(reads);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("tells nobody of a cohort's responses unless its owner asks for the alert, and marks a cohort that alerts the team", async () => {
    const api = cohortsApi();
    await openResults();
    const dialog = await openAdd();
    const alert = dialog.getByRole("switch", { name: "Alert the team" });
    expect(alert.getAttribute("aria-checked")).toBe("false");
    expect(dialog.getByText("Sends an email or a text for each new response that joins, to everyone on the team who has this alert turned on in their notification settings.")).toBeTruthy();
    await userEvent.type(dialog.getByLabelText("Name"), "Detractors");
    await userEvent.click(alert);
    expect(alert.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(api.changes()).toEqual([{ method: "POST", path: "/cohorts", body: { name: "Detractors", description: "", rule: detractorsRule, alert: "team" } }]));
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 6", "2", "Alerts the team"]]));
  });

  it("counts a rule that was applied before the page first looked", async () => {
    // The sorting of a survey with few responses is over by the time the cohorts are read again.
    cohortsApi({ sortReads: 0 });
    await openResults();
    const dialog = await openAdd();
    await userEvent.type(dialog.getByLabelText("Name"), "Detractors");
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 6", "2"]]));
  });

  it("offers each question the comparisons and the answers its type takes", async () => {
    const api = cohortsApi({ questions: [...visitDraft().questions, NEXT_VISIT] });
    await openResults();
    const dialog = await openAdd();
    const fields = condition(dialog, 1);
    expect(optionsOf(fields.question)).toEqual(["Recommend", "What went wrong", "Visit type", "Next visit"]);
    expect(optionsOf(fields.comparison())).toEqual(["is", "is not", "is at least", "is at most", "was answered", "wasn't answered"]);

    await userEvent.selectOptions(fields.question, "visit_type");
    expect(optionsOf(fields.comparison())).toEqual(["is", "is not", "was answered", "wasn't answered"]);
    const answer = () => fields.group.getByRole("combobox", { name: "Answer" }) as HTMLSelectElement;
    expect(optionsOf(answer())).toEqual(["Check-up", "Treatment", "Something else"]);
    await userEvent.selectOptions(answer(), "treatment");

    // An open question can only be asked whether it was answered.
    await userEvent.click(dialog.getByRole("button", { name: "Add condition" }));
    const second = condition(dialog, 2);
    await userEvent.selectOptions(second.question, "what_went_wrong");
    expect(optionsOf(second.comparison())).toEqual(["was answered", "wasn't answered"]);
    expect(second.group.queryByRole("combobox", { name: "Answer" })).toBeNull();

    // A day is compared with a day, or with a number of days from the response's own.
    await userEvent.click(dialog.getByRole("button", { name: "Add condition" }));
    const third = condition(dialog, 3);
    await userEvent.selectOptions(third.question, "next_visit");
    expect(optionsOf(third.comparison())).toEqual(["is on or after", "is on or before", "is within the next (days)", "was answered", "wasn't answered"]);
    await userEvent.selectOptions(third.comparison(), "within_days");
    expect((third.group.getByLabelText("Days") as HTMLInputElement).value).toBe("7");

    await userEvent.type(dialog.getByLabelText("Name"), "Coming back after a treatment");
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(api.changes()).toHaveLength(1));
    expect(api.changes()[0]!.body).toEqual({
      name: "Coming back after a treatment",
      description: "",
      rule: { match: "all", conditions: [{ question: "visit_type", operator: "equals", value: "treatment" }, { question: "what_went_wrong", operator: "answered" }, { question: "next_visit", operator: "within_days", value: 7 }] },
      alert: "none",
    });
    await waitFor(() => expect(shown().map((row) => row[1])).toEqual(["Visit type is Treatment, What went wrong was answered, and Next visit is within the next 7 days"]));
  });

  it("takes up to five conditions, which a response must meet all of, or any of", async () => {
    const api = cohortsApi();
    await openResults();
    const dialog = await openAdd();
    const match = "A response is in the cohort when it meets";
    // One condition has nothing to join, and a rule keeps at least one.
    expect(dialog.queryByLabelText(match)).toBeNull();
    expect((dialog.getByRole("button", { name: "Remove condition 1" }) as HTMLButtonElement).disabled).toBe(true);

    const add = () => dialog.getByRole("button", { name: "Add condition" }) as HTMLButtonElement;
    await userEvent.click(add());
    expect(optionsOf(dialog.getByLabelText(match) as HTMLSelectElement)).toEqual(["all of the conditions", "any of the conditions"]);
    expect((dialog.getByLabelText(match) as HTMLSelectElement).value).toBe("all");
    await userEvent.selectOptions(dialog.getByLabelText(match), "any");
    await userEvent.selectOptions(condition(dialog, 2).question, "visit_type");

    await userEvent.click(add());
    await userEvent.click(add());
    await userEvent.click(add());
    expect(dialog.getAllByRole("group", { name: /^Condition \d$/ })).toHaveLength(5);
    expect(add().disabled).toBe(true);
    expect(dialog.getByText("A rule can have up to 5 conditions.")).toBeTruthy();

    // Taking one out leaves the others as they were, in their order.
    await userEvent.click(dialog.getByRole("button", { name: "Remove condition 1" }));
    await userEvent.click(dialog.getByRole("button", { name: "Remove condition 4" }));
    await userEvent.click(dialog.getByRole("button", { name: "Remove condition 3" }));
    expect(dialog.getAllByRole("group", { name: /^Condition \d$/ })).toHaveLength(2);
    expect(condition(dialog, 1).question.value).toBe("visit_type");
    expect(add().disabled).toBe(false);
    // Another comparison keeps the number it is compared with.
    await userEvent.selectOptions(condition(dialog, 2).comparison(), "at_least");

    await userEvent.type(dialog.getByLabelText("Name"), "Check-ups or fans");
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(api.changes()).toHaveLength(1));
    expect(api.changes()[0]!.body).toMatchObject({ rule: { match: "any", conditions: [{ question: "visit_type", operator: "equals", value: "check_up" }, { question: "recommend", operator: "at_least", value: 6 }] } });
    // Three of the four responses came for a check-up or gave 6 or more.
    await waitFor(() => expect(shown()).toEqual([["Check-ups or fans", "Visit type is Check-up or Recommend is at least 6", "3"]]));
  });

  it("asks for a name, and for what a condition still lacks, before anything is sent", async () => {
    const api = cohortsApi({ questions: [NEXT_VISIT, ...visitDraft().questions] });
    await openResults();
    const dialog = await openAdd();
    // What is still to write isn't said until its owner asks to save.
    expect(dialog.queryByText("Give the cohort a name.")).toBeNull();
    expect(dialog.queryByText("Choose what the answer is compared with.")).toBeNull();

    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    expect(dialog.getByText("Give the cohort a name.")).toBeTruthy();
    expect(dialog.getByText("Choose what the answer is compared with.")).toBeTruthy();
    expect(dialog.getByLabelText("Name").getAttribute("aria-invalid")).toBe("true");
    expect(api.changes()).toEqual([]);

    await userEvent.type(dialog.getByLabelText("Name"), "Booked again");
    expect(dialog.queryByText("Give the cohort a name.")).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    expect(api.changes()).toEqual([]);

    fireEvent.change(condition(dialog, 1).group.getByLabelText("Answer"), { target: { value: "2027-02-14" } });
    expect(dialog.queryByText("Choose what the answer is compared with.")).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(api.changes()).toEqual([{ method: "POST", path: "/cohorts", body: { name: "Booked again", description: "", rule: { match: "all", conditions: [{ question: "next_visit", operator: "at_least", value: "2027-02-14" }] }, alert: "none" } }]));
    await waitFor(() => expect(shown().map((row) => row[1])).toEqual(["Next visit is on or after Feb 14, 2027"]));
  });

  it("says under the name that another cohort has it, and keeps what was written", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS] });
    await openResults();
    const dialog = await openAdd();
    await userEvent.type(dialog.getByLabelText("Name"), "detractors");
    await userEvent.type(dialog.getByLabelText("Description"), "Under five");
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    expect(await dialog.findByText("Another cohort of this survey has that name.")).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
    expect((dialog.getByLabelText("Description") as HTMLInputElement).value).toBe("Under five");

    // Another name is no longer the one that was taken.
    await userEvent.type(dialog.getByLabelText("Name"), " again");
    expect(dialog.queryByText("Another cohort of this survey has that name.")).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("detractors again added. Earlier responses are being sorted."));
    expect(api.changes().map((change) => (change.body as { name: string }).name)).toEqual(["detractors", "detractors again"]);
  });

  it("says when the rule no longer fits the survey, and reads the cohorts and their questions again", async () => {
    const api = cohortsApi({ refuse: (call) => (call.method === "POST" ? { status: 422, body: { error: "The rule doesn't fit the survey's questions.", code: "cohort_rule_invalid" } } : undefined) });
    await openResults();
    const dialog = await openAdd();
    await userEvent.type(dialog.getByLabelText("Name"), "Detractors");
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The rule no longer fits the survey's questions. Check its conditions and save again."));
    // What was written stays, to be fixed.
    expect((dialog.getByLabelText("Name") as HTMLInputElement).value).toBe("Detractors");
    await waitFor(() => expect(api.reads()).toBe(2));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("gives the general sentence, never a survey's own, for a field the server refuses", async () => {
    cohortsApi({ refuse: (call) => (call.method === "POST" ? { status: 400, body: { error: "Names can be up to 60 characters.", code: "invalid_name" } } : undefined) });
    await openResults();
    const dialog = await openAdd();
    await userEvent.type(dialog.getByLabelText("Name"), "Detractors");
    await userEvent.click(dialog.getByRole("button", { name: "Add cohort" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That didn't work. Try again in a moment."));
    expect(screen.getByRole("dialog", { name: "New cohort" })).toBeTruthy();
  });

  it("leaves the survey as it was when the dialog is cancelled", async () => {
    const api = cohortsApi();
    await openResults();
    const dialog = await openAdd();
    await userEvent.type(dialog.getByLabelText("Name"), "Detractors");
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.changes()).toEqual([]);
    // The next one starts empty.
    expect(((await openAdd()).getByLabelText("Name") as HTMLInputElement).value).toBe("");
  });
});

describe("changing and removing a cohort", () => {
  it("opens with what the cohort has, and saves a new name without sorting anything again", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect((await openMenu("Detractors")).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Edit", "Remove"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Edit cohort" }));
    const name = dialog.getByLabelText("Name") as HTMLInputElement;
    expect([name.value, (dialog.getByLabelText("Description") as HTMLInputElement).value]).toEqual(["Detractors", "Gave 0 to 6"]);
    const fields = condition(dialog, 1);
    expect([fields.question.value, fields.comparison().value, (fields.group.getByRole("combobox", { name: "Answer" }) as HTMLSelectElement).value]).toEqual(["recommend", "at_most", "6"]);

    await userEvent.clear(name);
    await userEvent.type(name, "Unhappy");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Unhappy saved."));
    expect(api.changes()).toEqual([{ method: "PATCH", path: `/cohorts/${DETRACTORS.id}`, body: { name: "Unhappy", description: "Gave 0 to 6", rule: detractorsRule, alert: "none" } }]);
    await waitFor(() => expect(shown()).toEqual([["Unhappy", "Recommend is at most 6", "2"], ["Promoters", "Recommend is at least 9", "2"]]));
    expect(optionsOf(select("Cohort"))).toEqual(["All cohorts", "Unhappy", "Promoters"]);
  });

  it("opens with the alert as the cohort has it, and turns it off without sorting anything again", async () => {
    const api = cohortsApi({ cohorts: [cohort("c1", "Detractors", detractorsRule, { alert: "team" }), PROMOTERS] });
    await openResults();
    // Everyone who reads the card sees which cohort alerts the team.
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 6", "2", "Alerts the team"], ["Promoters", "Recommend is at least 9", "2"]]));
    await userEvent.click((await openMenu("Detractors")).getByRole("menuitem", { name: "Edit" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Edit cohort" }));
    const alert = dialog.getByRole("switch", { name: "Alert the team" });
    expect(alert.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(alert);
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Detractors saved."));
    expect(api.changes()).toEqual([{ method: "PATCH", path: `/cohorts/${DETRACTORS.id}`, body: { name: "Detractors", description: "", rule: detractorsRule, alert: "none" } }]);
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 6", "2"], ["Promoters", "Recommend is at least 9", "2"]]));
  });

  it("applies a changed rule to earlier responses again, and says so", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS], sortReads: 3 });
    await openResults();
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 6", "2"]]));
    await userEvent.click((await openMenu("Detractors")).getByRole("menuitem", { name: "Edit" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Edit cohort" }));
    await userEvent.selectOptions(condition(dialog, 1).group.getByRole("combobox", { name: "Answer" }), "4");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Detractors saved. Earlier responses are being sorted."));
    expect(api.changes()[0]!.body).toMatchObject({ rule: { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 4 }] } });
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 4", "0", "Sorting earlier responses"]]));
    // Only the 3 is at most 4.
    await waitFor(() => expect(shown()).toEqual([["Detractors", "Recommend is at most 4", "1"]]));
  });

  it("removes a cohort after its owner confirms, and shows every response again if the view was its", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(2));
    await userEvent.click(within(rowOf("Detractors")).getByRole("button", { name: "Detractors" }));
    await waitFor(() => expect(listed()).toHaveLength(2));

    await userEvent.click((await openMenu("Detractors")).getByRole("menuitem", { name: "Remove" }));
    const question = within(await screen.findByRole("alertdialog"));
    expect(question.getByText("Remove Detractors?")).toBeTruthy();
    expect(question.getByText("The cohort is removed, with the record of which responses were in it. The responses themselves stay.")).toBeTruthy();
    expect(api.changes()).toEqual([]);

    await userEvent.click(question.getByRole("button", { name: "Remove cohort" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Detractors removed."));
    expect(api.changes()).toEqual([{ method: "DELETE", path: `/cohorts/${DETRACTORS.id}`, body: undefined }]);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(shown()).toEqual([["Promoters", "Recommend is at least 9", "2"]]));
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(optionsOf(select("Cohort"))).toEqual(["All cohorts", "Promoters"]);
    expect(select("Cohort").value).toBe("");
    expect(api.asked("results").at(-1)).toEqual({});
  });

  it("keeps the cohort when the question is cancelled", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(1));
    await userEvent.click((await openMenu("Detractors")).getByRole("menuitem", { name: "Remove" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.changes()).toEqual([]);
    expect(rows()).toHaveLength(1);
  });

  it("closes on a cohort that was removed while it was being changed, and reads the cohorts again", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(2));
    await userEvent.click((await openMenu("Detractors")).getByRole("menuitem", { name: "Edit" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Edit cohort" }));
    // Removed on another screen, while this one had it open.
    api.cohorts.splice(0, 1);
    await userEvent.type(dialog.getByLabelText("Name"), " and more");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This cohort isn't there any more."));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit cohort" })).toBeNull());
    await waitFor(() => expect(shown()).toEqual([["Promoters", "Recommend is at least 9", "2"]]));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says so when the cohort is already gone, and reads the cohorts again", async () => {
    const api = cohortsApi({ cohorts: [DETRACTORS, PROMOTERS] });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(2));
    // Removed on another screen, after this page read the cohorts.
    api.cohorts.splice(0, 1);
    await userEvent.click((await openMenu("Detractors")).getByRole("menuitem", { name: "Remove" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove cohort" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This cohort isn't there any more."));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(shown()).toEqual([["Promoters", "Recommend is at least 9", "2"]]));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("the cohorts a response is in", () => {
  const worthACall = cohort("c4", "Worth a call", { match: "any", conditions: [...detractorsRule.conditions, ...treatmentRule.conditions] });
  const panelCohorts = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] [data-cohort]')].map((line) => [...line.querySelectorAll("span")].map((part) => part.textContent));
  async function openResponse(suffix: string) {
    await userEvent.click(within(document.querySelector(`[data-response="${surveyId(suffix)}"]`) as HTMLElement).getByRole("button"));
    return within(await screen.findByRole("dialog", { name: "Response" }));
  }

  it("are named in the list of a survey that has cohorts", async () => {
    cohortsApi({ cohorts: [DETRACTORS, TREATMENTS] });
    await openResults();
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(rowsOf("Responses").map((row) => [row[0], row.at(-1)])).toEqual([
      ["Started", "Cohorts"],
      ["Nov 30, 2026, 3:15 PM", "DetractorsTreatments"],
      ["Nov 30, 2026, 3:15 PM", "Detractors"],
      ["Nov 30, 2026, 3:15 PM", "Treatments"],
      ["Nov 30, 2026, 3:15 PM", ""],
    ]);
  });

  it("take no column in the list of a survey without cohorts", async () => {
    cohortsApi();
    await openResults();
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(rowsOf("Responses")[0]).not.toContain("Cohorts");
  });

  it("are named beside its answers with what put it there, in the rule's words", async () => {
    cohortsApi({ cohorts: [DETRACTORS, PROMOTERS, worthACall] });
    await openResults({ role: "viewer" });
    await waitFor(() => expect(rows()).toHaveLength(3));
    await waitFor(() => expect(listed()).toHaveLength(4));
    const panel = await openResponse("a4");
    expect(panel.getByRole("heading", { name: "Cohorts" })).toBeTruthy();
    // A rule that needs any of its conditions names the ones that held: both, for a 3 after a treatment.
    expect(panelCohorts()).toEqual([["Detractors", "Recommend is at most 6"], ["Worth a call", "Recommend is at most 6 and Visit type is Treatment"]]);
    // What put a response in a cohort is one of its answers, and stays out of session replays as they do.
    expect(panel.getByText("Recommend is at most 6 and Visit type is Treatment").className).toContain("ph-mask");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // A 9 after a treatment met only one of the two.
    await openResponse("a2");
    expect(panelCohorts()).toEqual([["Promoters", "Recommend is at least 9"], ["Worth a call", "Visit type is Treatment"]]);
  });

  it("have no heading in the panel of a response that is in none", async () => {
    cohortsApi({ cohorts: [DETRACTORS] });
    await openResults();
    await waitFor(() => expect(listed()).toHaveLength(4));
    const panel = await openResponse("a1");
    expect(panel.getByRole("heading", { name: "Answers" })).toBeTruthy();
    expect(panel.queryByRole("heading", { name: "Cohorts" })).toBeNull();
  });

  it("show what was kept when it was sorted where the rule has changed since, or can't be read", async () => {
    // The response joined when the rule looked for 4 or less. The rule has changed, and the sorting hasn't reached it yet.
    const page = visitResponsePage([{ ...RESPONSES[0]!, cohorts: [{ id: DETRACTORS.id, name: "Detractors", reason: "recommend ≤ 4" }] }]);
    let rules = true;
    cohortsApi({
      cohorts: [DETRACTORS],
      refuse: (call) => (call.path === `${PATH}/responses` ? { status: 200, body: page } : call.path === `${PATH}/cohorts` && !rules ? { status: 500, body: { error: "Boom." } } : undefined),
    });
    await openResults();
    await waitFor(() => expect(rows()).toHaveLength(1));
    await waitFor(() => expect(listed()).toHaveLength(1));
    await openResponse("a4");
    expect(panelCohorts()).toEqual([["Detractors", "recommend ≤ 4"]]);
    cleanup();
    closeSurveyPages();

    rules = false;
    page.responses[0]!.cohorts = [{ id: DETRACTORS.id, name: "Detractors", reason: "recommend ≤ 6" }];
    await openResults();
    await waitFor(() => expect(listed()).toHaveLength(1));
    await openResponse("a4");
    expect(panelCohorts()).toEqual([["Detractors", "recommend ≤ 6"]]);
  });

  it("go into the file as one column, for a survey that has cohorts", async () => {
    cohortsApi({ cohorts: [DETRACTORS, TREATMENTS] });
    await openResults();
    await waitFor(() => expect(listed()).toHaveLength(4));
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
    const [headings, ...lines] = (await saveFile.mock.calls[0]![0].text()).split("\r\n");
    expect(headings!.split(",").slice(9, 13)).toEqual(["Test", "Repeat", "Cohorts", "May follow up"]);
    // The cell after the test and repeat marks, which are "No" for each of these.
    expect(lines.slice(0, 4).map((line) => /,No,No,([^,]*),/.exec(line)?.[1])).toEqual(["Detractors; Treatments", "Detractors", "Treatments", ""]);
  });
});
