// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { closeSurveyPages, openSurveyPage, surveyPageQueries } from "@/components/surveys/survey-page-testing";
import { surveyResponsesQueryKey, type SurveyResponsePageData, type SurveyResultsData } from "@/components/surveys/survey-results-queries";
import { fewVisitResults, FRONT_DESK, surveyResults, visitResponse, visitResponsePage, visitResults, WAITING_ROOM_SIGN } from "@/components/surveys/survey-results-testing";
import { fakeSurveyApi, surveyId, visitDraft } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../../../layout";
import AgentSurveyResultsPage from "./page";

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
// The chart is drawn by a library that measures a real browser. Its numbers follow it as a table, which these tests read.
vi.mock("next/dynamic", () => ({ default: () => () => null }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const saveFile = vi.hoisted(() => vi.fn<(blob: Blob, fileName: string) => void>());
vi.mock("@/lib/qr-code-files", async (original) => ({ ...(await original<typeof import("@/lib/qr-code-files")>()), saveFile }));

afterEach(() => {
  cleanup();
  closeSurveyPages();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const ID = surveyId("b1");
const PATH = `/api/surveys/${ID}`;

type Refusal = { status: number; body: unknown };
type Answers = {
  /** The results for a view, or a refusal. The visit survey's unless a test says. */
  results?: (query: URLSearchParams) => SurveyResultsData | Refusal | Promise<SurveyResultsData | Refusal>;
  /** A page of the list for a view and a cursor. Empty unless a test says. */
  responses?: (query: URLSearchParams) => SurveyResponsePageData | Refusal;
};

/** A stand-in for the routes the page reads, which keeps what it was asked. The survey has no cohorts here: page.cohorts.test.tsx is about them. */
function resultsApi({ results = () => visitResults(), responses = () => visitResponsePage([]) }: Answers = {}) {
  const api = fakeSurveyApi({
    reply: async (call) => {
      if (call.path === `${PATH}/results`) {
        const made = await results(call.query);
        return "status" in made ? made : { status: 200, body: { results: made } };
      }
      if (call.path === `${PATH}/responses`) {
        const made = responses(call.query);
        return "status" in made ? made : { status: 200, body: made };
      }
      if (call.path === `${PATH}/cohorts`) return { status: 200, body: { cohorts: [], questions: visitDraft().questions } };
      return undefined;
    },
  });
  /** What each request for this part named, oldest first, without the business. */
  const asked = (part: "results" | "responses") => api.requests("GET", `${PATH}/${part}`).map((call) => {
    const { businessId: _business, ...view } = Object.fromEntries(call.query);
    return view;
  });
  return { ...api, asked };
}

async function openResults(options: Parameters<typeof openSurveyPage>[1] = {}) {
  testNavigation.reset(`/agent/surveys/${ID}/results`);
  return openSurveyPage(<AgentLayout>{await AgentSurveyResultsPage({ params: Promise.resolve({ surveyId: ID }) })}</AgentLayout>, options);
}
const opened = () => screen.findByRole("heading", { level: 2, name: "Results: Visit survey" });

/** Intl puts a narrow space before AM and PM; a test reads a plain one. */
const plain = (text: string | null | undefined) => (text ?? "").replace(/\s/g, " ");
const select = (name: string) => screen.getByRole("combobox", { name }) as HTMLSelectElement;
const options = (name: string) => [...select(name).options].map((option) => option.textContent);
const choose = (name: string, option: string) => userEvent.selectOptions(select(name), option);
/** A tile of the summary: its number and the line under it. */
const tile = (name: string) => [...screen.getAllByRole("heading", { name })[0]!.parentElement!.querySelectorAll("p")].map((line) => line.textContent);
/** A table's rows, each as the text of its cells. */
const rowsOf = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("row").map((row) => [...row.querySelectorAll("th, td")].map((cell) => plain(cell.textContent)));
/** One list of "Where responses came from": each name with its count. */
function source(name: string) {
  const card = screen.getByText("Where responses came from").closest('[data-slot="card"]') as HTMLElement;
  return within(within(card).getByRole("heading", { name }).parentElement as HTMLElement).getAllByRole("listitem").map((row) => [row.querySelector("[title]")?.textContent, row.lastElementChild?.textContent]);
}
/** The list's rows, each as its response's id. */
const listed = () => [...document.querySelectorAll("[data-response]")].map((row) => row.getAttribute("data-response"));
const rowOf = (suffix: string) => within(document.querySelector(`[data-response="${surveyId(suffix)}"]`) as HTMLElement);
/** Opens a response from the list and gives the panel that shows it. */
async function openResponse(suffix: string) {
  await userEvent.click(rowOf(suffix).getByRole("button"));
  return within(await screen.findByRole("dialog", { name: "Response" }));
}

describe("a survey's results at /agent/surveys/<id>/results", () => {
  it("show how many responses came in and how far they got", async () => {
    const api = resultsApi();
    await openResults();
    await opened();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Surveys");
    expect(screen.getByRole("link", { name: "Surveys" }).getAttribute("href")).toBe("/agent/surveys");
    expect(screen.getByRole("link", { name: "Edit survey" }).getAttribute("href")).toBe(`/agent/surveys/${ID}`);
    expect(screen.getByText(/these numbers describe the ones who did, not everyone you serve/)).toBeTruthy();

    expect(tile("Responses")).toEqual(["58", "46 spoken, 12 typed"]);
    // 50 of the 56 that are over took part, and 44 of those 50 reached the end.
    expect(tile("Took part")).toEqual(["50", "89% of the responses that are over"]);
    expect(tile("Finished")).toEqual(["44", "88% of those who took part"]);
    expect(tile("Declined")).toEqual(["6", "Answered no question"]);
    expect(screen.getByText("2 responses are still under way or haven't been read yet.")).toBeTruthy();

    // Everything is asked for once, for every response, and the page names no day of its own.
    expect(api.asked("results")).toEqual([{}]);
    expect(api.asked("responses")).toEqual([{}]);
  });

  it("show the responses over time as a table too, a day at a time from the first response to today at the business", async () => {
    resultsApi();
    await openResults();
    await opened();
    expect(screen.getByText("By day, counted in the business's time zone (America/Regina).")).toBeTruthy();
    expect(rowsOf("Responses over time")).toEqual([
      ["Day", "Spoken", "Typed"],
      ["Monday, November 23, 2026", "10", "2"],
      ["Tuesday, November 24, 2026", "20", "6"],
      ["Wednesday, November 25, 2026", "0", "0"],
      ["Thursday, November 26, 2026", "0", "0"],
      ["Friday, November 27, 2026", "0", "0"],
      ["Saturday, November 28, 2026", "0", "0"],
      ["Sunday, November 29, 2026", "0", "0"],
      ["Monday, November 30, 2026", "16", "4"],
    ]);
  });

  it("show where the responses came from, by everything they differ in", async () => {
    resultsApi();
    await openResults();
    await opened();
    expect(source("Channel")).toEqual([["Phone call", "38"], ["Website chat", "12"], ["Web call", "8"]]);
    expect(source("QR sign")).toEqual([["Waiting room", "18"], ["No sign", "40"]]);
    expect(source("Receptionist")).toEqual([["Survey line", "50"], ["Front desk", "8"]]);
    expect(source("Language")).toEqual([["English", "50"], ["French", "6"], ["Not known", "2"]]);
  });

  it("show each question's answers", async () => {
    resultsApi();
    await openResults();
    await opened();
    const cards = [...document.querySelectorAll<HTMLElement>("[data-question]")];
    expect(cards.map((card) => card.getAttribute("data-question"))).toEqual(["recommend", "what_went_wrong", "visit_type"]);
    expect(within(cards[0]!).getByText("+16")).toBeTruthy();
    expect(within(cards[1]!).getByText("The wait was forty minutes.")).toBeTruthy();
    expect(within(cards[2]!).getByText("23 · 50%")).toBeTruthy();
  });

  it("show counts alone, and say why, while a survey has few responses", async () => {
    resultsApi({ results: () => fewVisitResults() });
    await openResults();
    await opened();
    expect(tile("Responses")).toEqual(["13", "13 spoken, 0 typed"]);
    expect(tile("Took part")).toEqual(["12", "Answered at least one question"]);
    expect(tile("Finished")).toEqual(["10", "Reached the end of the survey"]);
    expect(screen.getAllByText("Fewer than 30 answers, so only counts are shown.")).toHaveLength(2);
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.queryByText(/still under way/)).toBeNull();
    // Every response came the same way, so there is nothing to tell apart.
    expect(screen.queryByText("Where responses came from")).toBeNull();
  });

  it("are read by everyone on the team", async () => {
    resultsApi({ responses: () => visitResponsePage([visitResponse("a3")]) });
    await openResults({ role: "viewer" });
    await opened();
    expect(tile("Responses")).toEqual(["58", "46 spoken, 12 typed"]);
    await waitFor(() => expect(listed()).toEqual([surveyId("a3")]));
    expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("choosing which responses are in view", () => {
  it("counts a named period back from today at the business, not from the browser's clock", async () => {
    const api = resultsApi();
    await openResults();
    await opened();
    expect(options("Period")).toEqual(["All time", "Today", "Last 7 days", "Last 30 days", "Last 90 days", "This month", "Last month", "This year"]);

    await choose("Period", "last7");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-24", to: "2026-11-30" }));
    await waitFor(() => expect(api.asked("responses").at(-1)).toEqual({ from: "2026-11-24", to: "2026-11-30" }));

    await choose("Period", "lastMonth");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-10-01", to: "2026-10-31" }));

    await choose("Period", "today");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-30", to: "2026-11-30" }));
  });

  it("draws a period from its first day to its last, also where no response came in", async () => {
    resultsApi({ results: (query) => visitResults(query.get("from") ? { days: [{ day: "2026-11-30", spoken: 16, typed: 4 }] } : {}) });
    await openResults();
    await opened();
    await choose("Period", "last7");
    await waitFor(() => expect(rowsOf("Responses over time")).toHaveLength(8));
    expect(rowsOf("Responses over time")[1]).toEqual(["Tuesday, November 24, 2026", "0", "0"]);
    expect(rowsOf("Responses over time").at(-1)).toEqual(["Monday, November 30, 2026", "16", "4"]);
  });

  it("takes two days picked on the calendar as a period of their own", async () => {
    const api = resultsApi();
    await openResults();
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Choose the days" }));
    const day = (date: number) => document.querySelector(`[data-day="${new Date(2026, 10, date).toLocaleDateString()}"]`) as HTMLElement;
    await waitFor(() => expect(day(23)).toBeTruthy());
    // The calendar stops at today at the business.
    expect((document.querySelector(`[data-day="${new Date(2026, 11, 1).toLocaleDateString()}"]`) as HTMLButtonElement | null)?.disabled ?? true).toBe(true);

    await userEvent.click(day(23));
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-23", to: "2026-11-23" }));
    await userEvent.click(day(27));
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-23", to: "2026-11-27" }));
    expect(plain(select("Period").selectedOptions[0]!.textContent).replace(/[^\w ,]/g, "-")).toBe("Nov 23 - 27, 2026");
  });

  it("narrows to a channel, a receptionist, a sign and a language, and clears them all at once", async () => {
    const api = resultsApi();
    await openResults();
    await opened();
    expect(options("Channel")).toEqual(["All channels", "Phone call", "Website chat", "Web call"]);
    expect(options("Receptionist")).toEqual(["All receptionists", "Survey line", "Front desk"]);
    expect(options("QR sign")).toEqual(["All signs", "Waiting room", "No sign"]);
    expect(options("Language")).toEqual(["All languages", "English", "French", "Not known"]);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    await choose("Channel", "web_chat");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ channel: "web_chat" }));
    await choose("Receptionist", FRONT_DESK.id);
    await choose("QR sign", "none");
    await choose("Language", "none");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ channel: "web_chat", receptionist: FRONT_DESK.id, sign: "none", language: "none" }));
    await waitFor(() => expect(api.asked("responses").at(-1)).toEqual({ channel: "web_chat", receptionist: FRONT_DESK.id, sign: "none", language: "none" }));

    await choose("QR sign", WAITING_ROOM_SIGN.id);
    await choose("Language", "fr");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ channel: "web_chat", receptionist: FRONT_DESK.id, sign: WAITING_ROOM_SIGN.id, language: "fr" }));

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull());
    expect([select("Channel").value, select("Receptionist").value, select("QR sign").value, select("Language").value]).toEqual(["", "", "", ""]);
  });

  it("offers a choice only where the responses differ", async () => {
    resultsApi({ results: () => fewVisitResults() });
    await openResults();
    await opened();
    expect(screen.getAllByRole("combobox").map((box) => box.getAttribute("aria-label"))).toEqual(["Period"]);
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("keeps what is chosen on its list when another period has no response with it, so it can be undone", async () => {
    // Only last week's responses came by chat.
    const api = resultsApi({ results: (query) => (query.get("from") ? visitResults({ channels: [{ channel: "voice", responses: 38 }] }) : visitResults()) });
    await openResults();
    await opened();
    await choose("Channel", "web_chat");
    await choose("Period", "today");
    await waitFor(() => expect(options("Channel")).toEqual(["All channels", "Phone call", "Not in this period"]));
    expect(select("Channel").value).toBe("web_chat");

    await choose("Channel", "");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-30", to: "2026-11-30" }));
    // One channel is left, which is nothing to choose between.
    await waitFor(() => expect(screen.queryByRole("combobox", { name: "Channel" })).toBeNull());
  });

  it("counts the team's test conversations only when asked to, and keeps counting them when the rest is cleared", async () => {
    const api = resultsApi();
    await openResults();
    await opened();
    const tests = screen.getByRole("switch", { name: "Count 3 test conversations" });
    expect(tests.getAttribute("aria-checked")).toBe("false");

    await userEvent.click(tests);
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ tests: "1" }));
    // The tests are no narrowing: there is nothing to clear.
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    await choose("Period", "last30");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-01", to: "2026-11-30", tests: "1" }));
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(select("Period").value).toBe("all"));
    expect(screen.getByRole("switch", { name: "Count 3 test conversations" }).getAttribute("aria-checked")).toBe("true");
    // Every response with the tests was read a moment ago, and is shown from what was kept.
    expect(api.asked("results").filter((view) => !view.from)).toEqual([{}, { tests: "1" }]);
  });

  it("keeps the figures on the page, marked as loading, while another view of them is read", async () => {
    let finish: (results: SurveyResultsData) => void = () => undefined;
    resultsApi({ results: (query) => (query.get("channel") ? new Promise<SurveyResultsData>((resolve) => { finish = resolve; }) : visitResults()) });
    await openResults();
    await opened();
    const figures = () => screen.getAllByRole("heading", { name: "Responses" })[0]!.closest("[aria-busy]") as HTMLElement;
    expect(figures().getAttribute("aria-busy")).toBe("false");

    await choose("Channel", "web_chat");
    await waitFor(() => expect(figures().getAttribute("aria-busy")).toBe("true"));
    expect(tile("Responses")).toEqual(["58", "46 spoken, 12 typed"]);
    // A file's columns come from the figures on the page, so the new view isn't exported until they are its own.
    const exporting = () => screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement;
    expect(exporting().disabled).toBe(true);

    finish(surveyResults({ counts: { completed: 10, partial: 1, declined: 1, started: 0, spoken: 0, typed: 12 }, channels: [{ channel: "web_chat", responses: 12 }] }));
    await waitFor(() => expect(tile("Responses")).toEqual(["12", "0 spoken, 12 typed"]));
    expect(figures().getAttribute("aria-busy")).toBe("false");
    expect(exporting().disabled).toBe(false);
  });
});

describe("the responses behind the results", () => {
  const first = [
    visitResponse("a3"),
    visitResponse("a2", { channel: "web_chat", status: "partial", startedAt: "2026-11-24T16:05:00.000Z", receptionist: FRONT_DESK, sign: WAITING_ROOM_SIGN, test: true, answers: [{ questionKey: "recommend", status: "answered", value: 4, quote: null, source: "chat" }] }),
  ];

  it("are listed newest first as the server sends them, with what tells them apart", async () => {
    resultsApi({ responses: () => visitResponsePage(first) });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toEqual([surveyId("a3"), surveyId("a2")]));
    expect(rowsOf("Responses")).toEqual([
      ["Started", "Channel", "Status", "Answers", "QR sign", "Receptionist"],
      ["Nov 30, 2026, 3:15 PM", "Phone call", "Finished", "2", "", "Survey line"],
      ["Nov 24, 2026, 10:05 AM", "Website chat", "Stopped part-wayTest", "1", "Waiting room", "Front desk"],
    ]);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("leave out the columns in which every response is the same", async () => {
    resultsApi({ results: () => fewVisitResults(), responses: () => visitResponsePage([visitResponse("a3")]) });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toEqual([surveyId("a3")]));
    expect(rowsOf("Responses")[0]).toEqual(["Started", "Channel", "Status", "Answers"]);
  });

  it("are read a page at a time, from where the page before ended", async () => {
    const api = resultsApi({ responses: (query) => (query.get("cursor") === "after-a2" ? visitResponsePage([visitResponse("a1")]) : visitResponsePage(first, "after-a2")) });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(2));

    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(listed()).toEqual([surveyId("a3"), surveyId("a2"), surveyId("a1")]));
    expect(api.asked("responses")).toEqual([{}, { cursor: "after-a2" }]);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("say so when the list can't be read, without taking the figures away", async () => {
    resultsApi({ responses: () => ({ status: 500, body: { error: "Boom." } }) });
    await openResults();
    await opened();
    expect(await screen.findByText("The responses couldn't be loaded. Try again in a moment.")).toBeTruthy();
    expect(tile("Responses")).toEqual(["58", "46 spoken, 12 typed"]);
  });

  it("open beside the list with what became of each question the response was asked", async () => {
    resultsApi({ responses: () => visitResponsePage(first) });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(2));
    const panel = await openResponse("a3");
    expect(plain(panel.getByText(/Nov 30, 2026/).textContent)).toBe("Nov 30, 2026, 3:15 PM");
    expect(panel.getByText("Finished")).toBeTruthy();
    const fields = [...document.querySelectorAll('[role="dialog"] .type-meta')].map((label) => [label.textContent, label.nextElementSibling?.textContent]).filter(([, value]) => value);
    expect(fields.slice(0, 4)).toEqual([["Channel", "Phone call"], ["Receptionist", "Survey line"], ["Language", "English"], ["Version", "2"]]);

    const answers = [...document.querySelectorAll<HTMLElement>('[role="dialog"] [data-question]')].map((line) => [...line.querySelectorAll("p, blockquote")].map((part) => part.textContent));
    expect(answers).toEqual([
      ["Recommend", "From 0 to 10, how likely are you to recommend us?", "9", "“I'd say a nine”", "Said aloud"],
      ["What went wrong", "What could we have done better?", "Not asked"],
      ["Visit type", "Was your visit a check-up, a treatment or something else?", "Check-up", "“Just my yearly exam”", "Said aloud"],
    ]);
  });

  it("keep an open response's questions when the list is read again and no longer holds it", async () => {
    let gone = false;
    resultsApi({ responses: () => (gone ? { responses: [], versions: [], nextCursor: null } : visitResponsePage(first)) });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(2));
    const panel = await openResponse("a3");
    const questions = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] [data-question]')].map((line) => line.querySelector("p")?.textContent);
    expect(questions()).toEqual(["Recommend", "What went wrong", "Visit type"]);

    // The response is removed meanwhile, as when it has been kept its thirteen months, and the list is read again.
    gone = true;
    await surveyPageQueries().invalidateQueries({ queryKey: surveyResponsesQueryKey("business", ID, new URLSearchParams()) });
    await waitFor(() => expect(listed()).toEqual([]));
    expect(panel.getByText("Finished")).toBeTruthy();
    expect(questions()).toEqual(["Recommend", "What went wrong", "Visit type"]);
  });

  it("say what a question came to when it wasn't answered, and leave out words that only repeat the answer", async () => {
    resultsApi({
      responses: () => visitResponsePage([visitResponse("a3", {
        status: "partial",
        answers: [
          { questionKey: "recommend", status: "unclear", value: null, quote: "Depends on the day", source: "voice" },
          { questionKey: "what_went_wrong", status: "declined", value: null, quote: null, source: "voice" },
          { questionKey: "visit_type", status: "answered", value: "treatment", quote: "Treatment", source: "keypad" },
        ],
      })]),
    });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(1));
    await openResponse("a3");
    const answers = [...document.querySelectorAll<HTMLElement>('[role="dialog"] [data-question]')].map((line) => [...line.querySelectorAll("p, blockquote")].slice(2).map((part) => part.textContent));
    expect(answers).toEqual([["Unclear answer", "“Depends on the day”"], ["Skipped"], ["Treatment", "Pressed on the keypad"]]);
  });

  it("show the respondent's contact details only when they agreed to a follow-up", async () => {
    resultsApi({
      responses: () => visitResponsePage([
        visitResponse("a4", { followUp: true, contact: { id: "contact-1", name: "Ada Park", phone: "+13065550100", email: "ada@example.com" } }),
        visitResponse("a3", { followUp: false }),
        visitResponse("a2", { followUp: true }),
        visitResponse("a1"),
      ]),
    });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(4));

    const agreed = await openResponse("a4");
    expect(agreed.getByRole("heading", { name: "Agreed to a follow-up" })).toBeTruthy();
    const details = agreed.getByText("Ada Park").parentElement as HTMLElement;
    // The phone number is written the way the dashboard writes one.
    expect([...details.children].map((detail) => detail.textContent)).toEqual(["Ada Park", expect.stringMatching(/306\D*555\D*0100$/), "ada@example.com"]);
    expect(agreed.getByRole("link", { name: "Open the contact" }).getAttribute("href")).toBe("/contacts/contact-1");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const refused = await openResponse("a3");
    expect(refused.getByText("Didn't agree to a follow-up, so no contact details are shown.")).toBeTruthy();
    expect(refused.queryByRole("link", { name: "Open the contact" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const unknown = await openResponse("a2");
    expect(unknown.getByText("Agreed to a follow-up, but left no contact details.")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // A survey without a follow-up question says nothing about one.
    const unasked = await openResponse("a1");
    expect(unasked.queryByText(/follow-up/)).toBeNull();
  });

  it("show a contact's name and email as two lines when they read the same", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    resultsApi({ responses: () => visitResponsePage([visitResponse("a4", { followUp: true, contact: { id: "contact-2", name: "lee@example.com", phone: null, email: "lee@example.com" } })]) });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(1));
    const agreed = await openResponse("a4");
    const details = agreed.getAllByText("lee@example.com")[0]!.parentElement as HTMLElement;
    expect([...details.children].map((detail) => detail.textContent)).toEqual(["lee@example.com", "lee@example.com"]);
    // The lines are told apart by what they are, so the page never has two it can't tell apart.
    expect(errors.mock.calls.map((call) => call.map(String).join(" ")).join("\n")).not.toMatch(/same key/);
    errors.mockRestore();
  });

  it("link a call's response to its call, with the recording and the transcript", async () => {
    resultsApi({ responses: () => visitResponsePage([visitResponse("a3", { callId: "call/1" }), visitResponse("a2", { channel: "web_chat", conversationId: "conversation-1" })]) });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(2));
    expect((await openResponse("a3")).getByRole("link", { name: "Open the call" }).getAttribute("href")).toBe("/calls/call%2F1");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await openResponse("a2")).queryByRole("link", { name: "Open the call" })).toBeNull();
  });

  it("keep answers, the respondent's words and contact details out of session replays", async () => {
    resultsApi({ responses: () => visitResponsePage([visitResponse("a4", { followUp: true, contact: { id: "contact-1", name: "Ada Park", phone: "+13065550100", email: "ada@example.com" }, answers: [{ questionKey: "what_went_wrong", status: "answered", value: "I waited an hour.", quote: "Honestly, I waited a whole hour", source: "voice" }] })]) });
    await openResults();
    await opened();
    await waitFor(() => expect(listed()).toHaveLength(1));
    const panel = await openResponse("a4");
    expect(panel.getByText("I waited an hour.").className).toContain("ph-mask");
    expect(panel.getByText("“Honestly, I waited a whole hour”").className).toContain("ph-mask");
    expect(panel.getByText("Ada Park").closest(".ph-no-capture")).toBeTruthy();
    expect(panel.getByText("ada@example.com").closest(".ph-no-capture")).toBeTruthy();
    // An open question's latest answers, on the page itself.
    expect(screen.getByText("The wait was forty minutes.").className).toContain("ph-mask");
  });
});

describe("saving the responses as a file", () => {
  /** The file the page saved last: its name, and its text read as a spreadsheet's import reads it. */
  const saved = async () => {
    const [blob, name] = saveFile.mock.calls.at(-1)!;
    return { name, type: blob.type, start: [...new Uint8Array(await blob.arrayBuffer()).slice(0, 3)], text: await blob.text() };
  };

  it("reads the list to its end and saves the responses in view as a CSV file named for the survey and the day", async () => {
    const api = resultsApi({ responses: (query) => (query.get("cursor") === "after-a3" ? visitResponsePage([visitResponse("a2", { channel: "web_chat", language: "fr", followUp: true, contact: { id: "contact-1", name: "Ada Park", phone: "+13065550100", email: "ada@example.com" }, answers: [{ questionKey: "what_went_wrong", status: "answered", value: "Too slow, too dear", quote: null, source: "chat" }] })]) : visitResponsePage([visitResponse("a3")], "after-a3")) });
    await openResults();
    await opened();
    await choose("Channel", "voice");
    await waitFor(() => expect(api.asked("responses").at(-1)).toEqual({ channel: "voice" }));

    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
    // The export reads its own pages, the most a request may ask for at a time, of the same view.
    expect(api.asked("responses").slice(-2)).toEqual([{ channel: "voice", limit: "200" }, { channel: "voice", limit: "200", cursor: "after-a3" }]);

    const file = await saved();
    expect(file.name).toBe("visit-survey-responses-2026-11-30.csv");
    expect(file.type).toBe("text/csv;charset=utf-8");
    // The mark that tells Excel the file is UTF-8, which reading it as text takes off.
    expect(file.start).toEqual([0xef, 0xbb, 0xbf]);
    expect(file.text.split("\r\n").map(plain)).toEqual([
      "Response,Started (America/Regina),Started (UTC),Status,Channel,Language,Version,Receptionist,QR sign,Test,Repeat,May follow up,Contact name,Contact phone,Contact email,Recommend,What went wrong,Visit type",
      `${surveyId("a3")},"Nov 30, 2026, 3:15 PM",2026-11-30T21:15:00.000Z,Finished,Phone call,English,2,Survey line,,No,No,,,,,9,,Check-up`,
      `${surveyId("a2")},"Nov 30, 2026, 3:15 PM",2026-11-30T21:15:00.000Z,Finished,Website chat,French,2,Survey line,,No,No,Yes,Ada Park,'+13065550100,ada@example.com,,"Too slow, too dear",`,
      "",
    ]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    await waitFor(() => expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("says so, and saves nothing, when a page of the list can't be read", async () => {
    resultsApi({ responses: (query) => (query.get("limit") ? { status: 500, body: { error: "Boom." } } : visitResponsePage([visitResponse("a3")])) });
    await openResults();
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The export didn't finish. Try again in a moment."));
    expect(saveFile).not.toHaveBeenCalled();
    await waitFor(() => expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("has nothing to save without responses", async () => {
    resultsApi({ results: () => surveyResults() });
    await openResults();
    await opened();
    expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("results with nothing to show", () => {
  it("say that a survey that was never published has asked nobody", async () => {
    const api = resultsApi({ results: () => surveyResults({ survey: { id: ID, name: "Visit survey", kind: "survey", status: "draft", currentVersionId: null } }) });
    await openResults();
    await opened();
    expect(screen.getByText("This survey hasn't been published, so nobody has been asked yet.")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
    // Without responses there is no list to read.
    expect(api.asked("responses")).toEqual([]);
  });

  it("say that a published survey has no responses yet, and still offer the period", async () => {
    resultsApi({ results: () => surveyResults() });
    await openResults();
    await opened();
    expect(screen.getByText("No responses yet. A response shows here as soon as someone calls or writes to one of the survey's receptionists.")).toBeTruthy();
    expect(select("Period").value).toBe("all");
    expect(screen.queryByText(/test conversation/)).toBeNull();
  });

  it("say how many test conversations are left out when they are all there is, and count them on request", async () => {
    const api = resultsApi({ results: (query) => (query.get("tests") ? surveyResults({ tests: 2, counts: { completed: 2, partial: 0, declined: 0, started: 0, spoken: 2, typed: 0 } }) : surveyResults({ tests: 2 })) });
    await openResults();
    await opened();
    expect(screen.getByText("2 test conversations are left out. Turn on the switch above to count them.")).toBeTruthy();

    await userEvent.click(screen.getByRole("switch", { name: "Count 2 test conversations" }));
    await waitFor(() => expect(tile("Responses")).toEqual(["2", "2 spoken, 0 typed"]));
    expect(api.asked("results").at(-1)).toEqual({ tests: "1" });
    expect(screen.queryByText(/are left out/)).toBeNull();
  });

  it("say that nothing matches a choice that leaves every response out, and let it be undone", async () => {
    resultsApi({ results: (query) => (query.get("from") ? surveyResults({ tests: 3 }) : visitResults()) });
    await openResults();
    await opened();
    await choose("Period", "today");
    expect(await screen.findByText("No responses match what you chose.")).toBeTruthy();
    expect(screen.getByText("3 test conversations are left out. Turn on the switch above to count them.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(tile("Responses")).toEqual(["58", "46 spoken, 12 typed"]));
  });

  it("say that a survey isn't there any more, without asking for it again", async () => {
    const api = resultsApi({ results: () => ({ status: 404, body: { error: "Survey not found.", code: "survey_not_found" } }) });
    await openResults();
    expect(await screen.findByText("This survey isn't there any more.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Surveys" }).getAttribute("href")).toBe("/agent/surveys");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(api.asked("results")).toHaveLength(1);
  });

  it("say that the results couldn't be loaded when the server keeps failing, and read them again on request", async () => {
    let working = false;
    const api = resultsApi({ results: () => (working ? visitResults() : { status: 500, body: { error: "Boom." } }) });
    await openResults();
    expect(await screen.findByText("The results couldn't be loaded. Try again in a moment.")).toBeTruthy();
    expect(api.asked("results")).toHaveLength(3);
    // Nothing was chosen, so there is nothing to clear.
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    working = true;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await opened();
    expect(tile("Responses")).toEqual(["58", "46 spoken, 12 typed"]);
  });

  it("let a choice the server refuses be cleared", async () => {
    resultsApi({ results: (query) => (query.get("channel") ? { status: 400, body: { error: "channel must be one of voice, web_voice, web_chat.", code: "invalid_channel" } } : visitResults()) });
    await openResults();
    await opened();
    await choose("Channel", "web_chat");
    expect(await screen.findByText("The results couldn't be loaded. Try again in a moment.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await opened();
    expect(select("Channel").value).toBe("");
  });

  it("ask for a business first when there is none", async () => {
    const api = resultsApi();
    await openResults({ businesses: [] });
    expect(await screen.findByText("Create a business first, then return here to configure your AI receptionist.")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(api.asked("results")).toEqual([]);
  });
});
