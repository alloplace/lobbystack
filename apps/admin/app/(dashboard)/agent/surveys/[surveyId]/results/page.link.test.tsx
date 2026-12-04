// @vitest-environment jsdom
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { surveyCohortMembership, type SurveyAnswerMap, type SurveyCohortRule } from "@lobbystack/shared";

import type { SurveyCohortData } from "@/components/surveys/survey-cohort-queries";
import { closeSurveyPages, openSurveyPage, surveyPageQueries } from "@/components/surveys/survey-page-testing";
import { surveyCountedQueryKeys, type SurveyResponseData } from "@/components/surveys/survey-results-queries";
import { surveyResults, visitResponse, visitResponsePage, visitResults, WAITING_ROOM_SIGN } from "@/components/surveys/survey-results-testing";
import { fakeSurveyApi, surveyId, visitDraft, type SurveyApiCall } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../../../layout";
import AgentSurveyResultsPage from "./page";

// The results page opened by a link that names a cohort and a response, as the
// button in the email of a cohort's alert does, or a QR sign, as the button in
// the email of an alert for many responses from one sign does
// (surveyResultsPath in the shared package writes such an address; these
// tests spell it out, so the page and the emails agree on its words).

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
// The chart is drawn by a library that measures a real browser.
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

afterEach(() => {
  cleanup();
  closeSurveyPages();
  testNavigation.reset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const ID = surveyId("b1");
const PATH = `/api/surveys/${ID}`;

const cohort = (suffix: string, name: string, rule: SurveyCohortRule): SurveyCohortData => ({ id: surveyId(suffix), name, description: "", rule, alert: "team", fits: true, sorting: false, createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z" });
const DETRACTORS = cohort("c1", "Detractors", { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] });
const PROMOTERS = cohort("c2", "Promoters", { match: "all", conditions: [{ question: "recommend", operator: "at_least", value: 9 }] });

const scored = (suffix: string, score: number, values: Partial<SurveyResponseData> = {}) => visitResponse(suffix, {
  answers: [
    { questionKey: "recommend", status: "answered", value: score, quote: null, source: "voice" },
    { questionKey: "visit_type", status: "answered", value: "check_up", quote: null, source: "voice" },
  ],
  ...values,
});
// Four responses that count: two low scores and two high ones.
const RESPONSES = [scored("a4", 3), scored("a3", 5), scored("a2", 9), scored("a1", 10)];
/** A test call that gave a 2: the survey has it, and no view shows it until the team's tests are asked for. */
const TEST_CALL = scored("a9", 2, { test: true, channel: "web_voice" });
/** The same four, two of which came from the page that the waiting room's sign opens. */
const FROM_SIGN = [scored("a4", 3, { channel: "web_chat", sign: WAITING_ROOM_SIGN }), scored("a3", 5), scored("a2", 9, { channel: "web_voice", sign: WAITING_ROOM_SIGN }), scored("a1", 10)];
/** A second call of the person who gave a 3, an hour later: a repeat, which no view shows until the repeats are asked for. */
const REPEAT_CALL = scored("a8", 1, { startedAt: "2026-11-30T22:15:00.000Z", repeatOf: { id: surveyId("a4"), startedAt: "2026-11-30T21:15:00.000Z" } });

type Refusal = { status: number; body: unknown };
type Options = {
  cohorts?: SurveyCohortData[];
  /** The responses that count, which the list shows. */
  responses?: SurveyResponseData[];
  /** Responses the survey has and the view leaves out, as it does the team's tests and the repeats. */
  leftOut?: SurveyResponseData[];
  /** Answers a request itself, for the refusals a test is about. */
  refuse?: (call: SurveyApiCall) => Refusal | undefined;
};

/**
 * A stand-in for the three routes the page reads. It sorts its responses by
 * the cohorts' rules with the server's own check, and narrows them to the
 * sign a view names. Asked for one response by
 * its id, it gives that one whatever the view leaves out, or none when the
 * survey doesn't have it, as the route does.
 */
function linkApi(options: Options = {}) {
  const cohorts = options.cohorts ?? [DETRACTORS, PROMOTERS];
  const responses = options.responses ?? RESPONSES;
  const leftOut = options.leftOut ?? [];
  const answersOf = (response: SurveyResponseData) => Object.fromEntries(response.answers.map((answer) => [answer.questionKey, answer])) as unknown as SurveyAnswerMap;
  const isIn = (entry: SurveyCohortData, response: SurveyResponseData) => surveyCohortMembership(entry.rule, answersOf(response));
  const inView = (query: URLSearchParams) => {
    const sign = query.get("sign");
    const brought = sign ? responses.filter((response) => response.sign?.id === sign) : responses;
    const chosen = query.get("cohort");
    if (!chosen) return brought;
    const entry = cohorts.find((candidate) => candidate.id === chosen);
    return entry ? brought.filter((response) => isIn(entry, response).member) : [];
  };
  const placed = (response: SurveyResponseData): SurveyResponseData => ({ ...response, cohorts: cohorts.flatMap((entry) => { const { member, reason } = isIn(entry, response); return member ? [{ id: entry.id, name: entry.name, reason }] : []; }) });

  const api = fakeSurveyApi({
    reply: async (call) => {
      const refused = options.refuse?.(call);
      if (refused) return refused;
      if (call.path === `${PATH}/results`) {
        const view = inView(call.query);
        const counted = cohorts.map((entry) => ({ id: entry.id, name: entry.name, responses: view.filter((response) => isIn(entry, response).member).length }));
        const tests = leftOut.filter((response) => response.test).length;
        const repeats = leftOut.filter((response) => response.repeatOf).length;
        return { status: 200, body: { results: view.length ? visitResults({ cohorts: counted, tests, repeats }) : surveyResults({ cohorts: counted, tests, repeats }) } };
      }
      if (call.path === `${PATH}/responses`) {
        const only = call.query.get("response");
        return { status: 200, body: visitResponsePage((only ? [...responses, ...leftOut].filter((response) => response.id === only) : inView(call.query)).map(placed)) };
      }
      if (call.path === `${PATH}/cohorts`) return { status: 200, body: { cohorts, questions: visitDraft().questions } };
      return undefined;
    },
  });
  /** What each request for this part named, oldest first, without the business. */
  const asked = (part: "results" | "responses") => api.requests("GET", `${PATH}/${part}`).map((call) => {
    const { businessId: _business, ...view } = Object.fromEntries(call.query);
    return view;
  });
  return { ...api, asked, linked: () => asked("responses").filter((view) => "response" in view) };
}

/** Opens the results page at an address with this query, as a link to it does. */
async function openAt(query: string, options: Parameters<typeof openSurveyPage>[1] = {}) {
  testNavigation.set(`/agent/surveys/${ID}/results?${query}`);
  await openSurveyPage(<AgentLayout>{await AgentSurveyResultsPage({ params: Promise.resolve({ surveyId: ID }) })}</AgentLayout>, options);
}

const opened = () => screen.findByRole("heading", { level: 2, name: "Results: Visit survey" });
const panel = async () => within(await screen.findByRole("dialog", { name: "Response" }));
const closePanel = async () => {
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
const cohortChoice = () => (screen.getByRole("combobox", { name: "Cohort" }) as HTMLSelectElement).selectedOptions[0]?.textContent;
/** The list's rows, each as its response's id. */
const listed = () => [...document.querySelectorAll("[data-response]")].map((row) => row.getAttribute("data-response"));
const panelCohorts = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] [data-cohort]')].map((line) => [...line.querySelectorAll("span")].map((part) => part.textContent));
/** Has the page read again what it counted, as it does when a rule has been applied to the survey's earlier responses, and waits for those readings. */
const readCountedAgain = () => act(async () => {
  await Promise.all(surveyCountedQueryKeys("business", ID).map((queryKey) => surveyPageQueries().invalidateQueries({ queryKey })));
});

describe("a link to a survey's results that names a cohort and a response", () => {
  it("opens the page at the cohort, with the response beside it", async () => {
    const api = linkApi();
    await openAt(`cohort=${DETRACTORS.id}&response=${surveyId("a4")}`);
    const response = await panel();
    expect(response.getByText("Finished")).toBeTruthy();
    expect(panelCohorts()).toEqual([["Detractors", "Recommend is at most 6"]]);
    // The response was read by its id alone, and the figures only for the cohort: the page never read every response first.
    expect(api.linked()).toEqual([{ response: surveyId("a4") }]);
    expect(api.asked("results")).toEqual([{ cohort: DETRACTORS.id }]);

    await closePanel();
    expect(cohortChoice()).toBe("Detractors");
    await waitFor(() => expect(listed()).toEqual([surveyId("a4"), surveyId("a3")]));
  });

  it("opens a response by itself, on the page with every response", async () => {
    const api = linkApi();
    await openAt(`response=${surveyId("a1")}`);
    await panel();
    expect(panelCohorts()).toEqual([["Promoters", "Recommend is at least 9"]]);
    expect(api.asked("results")).toEqual([{}]);
    await closePanel();
    expect(cohortChoice()).toBe("All cohorts");
    await waitFor(() => expect(listed()).toHaveLength(4));
  });

  it("opens at a cohort alone, with no response beside it", async () => {
    const api = linkApi();
    await openAt(`cohort=${PROMOTERS.id}`);
    await opened();
    await waitFor(() => expect(listed()).toEqual([surveyId("a2"), surveyId("a1")]));
    expect(cohortChoice()).toBe("Promoters");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.linked()).toEqual([]);
  });

  it("opens a test call's response, which the page leaves out until its tests are asked for", async () => {
    const api = linkApi({ leftOut: [TEST_CALL] });
    await openAt(`cohort=${DETRACTORS.id}&response=${TEST_CALL.id}`);
    const response = await panel();
    expect(response.getByText("Test")).toBeTruthy();
    expect(panelCohorts()).toEqual([["Detractors", "Recommend is at most 6"]]);
    await closePanel();
    // The page behind it still counts no tests.
    expect(api.asked("results")).toEqual([{ cohort: DETRACTORS.id }]);
    await waitFor(() => expect(listed()).toEqual([surveyId("a4"), surveyId("a3")]));
  });

  it("opens the response of a team's first test call, while the survey has no others to list", async () => {
    linkApi({ responses: [], leftOut: [TEST_CALL] });
    await openAt(`cohort=${DETRACTORS.id}&response=${TEST_CALL.id}`);
    const response = await panel();
    expect(response.getByText("Test")).toBeTruthy();
    await closePanel();
    expect(screen.getByText("No responses match what you chose.")).toBeTruthy();
    expect(screen.getByText("1 test conversation is left out. Turn on the switch above to count it.")).toBeTruthy();
    expect(listed()).toEqual([]);
  });

  it("opens a repeat's response, which the page leaves out until its repeats are asked for", async () => {
    const api = linkApi({ leftOut: [REPEAT_CALL] });
    await openAt(`cohort=${DETRACTORS.id}&response=${REPEAT_CALL.id}`);
    const response = await panel();
    expect(response.getByText("Repeat")).toBeTruthy();
    expect((response.getByText(/is the one that counts/).textContent ?? "").replace(/\s/g, " ")).toBe("The same person's response of Nov 30, 2026, 3:15 PM is the one that counts. This one is a repeat.");
    // A repeat is sorted into cohorts like any response.
    expect(panelCohorts()).toEqual([["Detractors", "Recommend is at most 6"]]);
    await closePanel();
    // The page behind it still counts no repeats, and offers to.
    expect(api.asked("results")).toEqual([{ cohort: DETRACTORS.id }]);
    await waitFor(() => expect(listed()).toEqual([surveyId("a4"), surveyId("a3")]));
    expect(screen.getByRole("switch", { name: "Count 1 repeat response" }).getAttribute("aria-checked")).toBe("false");
  });

  it("opens for everyone on the team, as the results do", async () => {
    linkApi();
    await openAt(`cohort=${DETRACTORS.id}&response=${surveyId("a3")}`, { role: "viewer" });
    await panel();
    expect(panelCohorts()).toEqual([["Detractors", "Recommend is at most 6"]]);
  });

  it("stays closed once it is closed, and leaves the page to its reader", async () => {
    const api = linkApi();
    await openAt(`cohort=${DETRACTORS.id}&response=${surveyId("a4")}`);
    await panel();
    await closePanel();
    await waitFor(() => expect(listed()).toHaveLength(2));

    // Another view of the page doesn't open it again, or read it again.
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Cohort" }), "All cohorts");
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.linked()).toHaveLength(1);

    // The list opens its own responses as before.
    await userEvent.click(within(document.querySelector(`[data-response="${surveyId("a1")}"]`) as HTMLElement).getByRole("button"));
    await panel();
    expect(panelCohorts()).toEqual([["Promoters", "Recommend is at least 9"]]);
  });

  it("says that a response the survey no longer has is gone, and shows the rest of the page", async () => {
    linkApi();
    await openAt(`cohort=${DETRACTORS.id}&response=${surveyId("ff")}`);
    expect((await screen.findByText("The response this link opens is no longer among this survey's responses.")).getAttribute("role")).toBe("status");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cohortChoice()).toBe("Detractors");
    await waitFor(() => expect(listed()).toHaveLength(2));
  });

  it("says so when the response can't be read, after trying once more, and shows the rest of the page", async () => {
    const api = linkApi({ refuse: (call) => (call.query.has("response") ? { status: 500, body: { error: "Boom." } } : undefined) });
    await openAt(`response=${surveyId("a4")}`);
    expect(await screen.findByText("The response this link opens couldn't be loaded. Reload the page to try again.")).toBeTruthy();
    expect(api.linked()).toHaveLength(2);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(listed()).toHaveLength(4));
  });

  it("is read again with what the page counted, and keeps the response on show when that reading fails", async () => {
    let failing = false;
    const api = linkApi({ refuse: (call) => (failing && call.query.has("response") ? { status: 500, body: { error: "Boom." } } : undefined) });
    await openAt(`response=${surveyId("a4")}`);
    const response = await panel();
    await readCountedAgain();
    expect(api.linked()).toHaveLength(2);

    failing = true;
    await readCountedAgain();
    // Asked twice more, and refused both times.
    expect(api.linked()).toHaveLength(4);
    expect(response.getByText("Finished")).toBeTruthy();
    expect(panelCohorts()).toEqual([["Detractors", "Recommend is at most 6"]]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("isn't read again once it is closed", async () => {
    const api = linkApi();
    await openAt(`response=${surveyId("a4")}`);
    await panel();
    await closePanel();
    await waitFor(() => expect(listed()).toHaveLength(4));
    const figures = api.asked("results").length;
    await readCountedAgain();
    expect(api.asked("results")).toHaveLength(figures + 1);
    expect(api.linked()).toHaveLength(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stays closed when a view of the results couldn't be read and is then read again", async () => {
    let failing = false;
    const api = linkApi({ refuse: (call) => (failing && call.path === `${PATH}/results` ? { status: 500, body: { error: "Boom." } } : undefined) });
    await openAt(`response=${surveyId("a4")}`);
    await panel();
    await closePanel();
    await waitFor(() => expect(listed()).toHaveLength(4));

    // A view the server can't count takes the whole page away, and reading it again draws the page anew.
    failing = true;
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Cohort" }), "Detractors");
    const again = await screen.findByRole("button", { name: "Try again" });
    failing = false;
    await userEvent.click(again);
    await waitFor(() => expect(listed()).toEqual([surveyId("a4"), surveyId("a3")]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.linked()).toHaveLength(1);
  });

  it("goes back to every response when the survey no longer has the cohort, and still opens the response", async () => {
    const api = linkApi();
    await openAt(`cohort=${surveyId("c9")}&response=${surveyId("a4")}`);
    await panel();
    await closePanel();
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(cohortChoice()).toBe("All cohorts");
    expect(api.asked("results")).toEqual([{ cohort: surveyId("c9") }, {}]);
  });

  it("takes nothing from an address that names anything but an id", async () => {
    const api = linkApi();
    await openAt("cohort=detractors&response=12&tests=1");
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(cohortChoice()).toBe("All cohorts");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(api.asked("results")).toEqual([{}]);
    expect(api.linked()).toEqual([]);
  });
});

describe("a link to a survey's results that names a QR sign", () => {
  const signChoice = () => (screen.getByRole("combobox", { name: "QR sign" }) as HTMLSelectElement).selectedOptions[0]?.textContent;

  it("opens the page at the responses the sign brought, as the button in the email of an alert for many of them does", async () => {
    const api = linkApi({ responses: FROM_SIGN });
    await openAt(`sign=${WAITING_ROOM_SIGN.id}`);
    await opened();
    await waitFor(() => expect(listed()).toEqual([surveyId("a4"), surveyId("a2")]));
    expect(signChoice()).toBe("Waiting room");
    expect(cohortChoice()).toBe("All cohorts");
    expect(screen.queryByRole("dialog")).toBeNull();
    // The figures were read for the sign alone: the page never read every response first.
    expect(api.asked("results")).toEqual([{ sign: WAITING_ROOM_SIGN.id }]);
    expect(api.linked()).toEqual([]);

    // The sign is a choice like any the page's reader makes, and clearing it shows every response.
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(listed()).toHaveLength(4));
    expect(signChoice()).toBe("All signs");
    expect(api.asked("results")).toEqual([{ sign: WAITING_ROOM_SIGN.id }, {}]);
  });

  it("opens at the sign within a cohort, with a response beside it, when the address names all three", async () => {
    const api = linkApi({ responses: FROM_SIGN });
    await openAt(`cohort=${DETRACTORS.id}&sign=${WAITING_ROOM_SIGN.id}&response=${surveyId("a4")}`);
    await panel();
    await closePanel();
    await waitFor(() => expect(listed()).toEqual([surveyId("a4")]));
    expect([signChoice(), cohortChoice()]).toEqual(["Waiting room", "Detractors"]);
    expect(api.asked("results")).toEqual([{ cohort: DETRACTORS.id, sign: WAITING_ROOM_SIGN.id }]);
  });

  it("says that nothing matches when the sign brought no response, and keeps it a choice that can be undone", async () => {
    linkApi();
    await openAt(`sign=${WAITING_ROOM_SIGN.id}`);
    await opened();
    expect(await screen.findByText("No responses match what you chose.")).toBeTruthy();
    expect(signChoice()).toBe("Not in this period");
    expect(listed()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(listed()).toHaveLength(4));
  });

  it("takes nothing from an address whose sign is anything but an id", async () => {
    const api = linkApi({ responses: FROM_SIGN });
    // A sign's code, and the page's own word for the responses no sign brought.
    for (const sign of ["wait1", "none"]) {
      await openAt(`sign=${sign}`);
      await opened();
      await waitFor(() => expect(listed()).toHaveLength(4));
      expect(signChoice()).toBe("All signs");
      cleanup();
      closeSurveyPages();
    }
    expect(api.asked("results").every((view) => !("sign" in view))).toBe(true);
  });
});
