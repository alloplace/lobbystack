// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { closeSurveyPages, openSurveyPage } from "@/components/surveys/survey-page-testing";
import type { SurveyResponseData } from "@/components/surveys/survey-results-queries";
import { surveyResults, visitResponse, visitResponsePage } from "@/components/surveys/survey-results-testing";
import { fakeSurveyApi, surveyId, visitDraft } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../../../layout";
import AgentSurveyResultsPage from "./page";

// The results page of a survey that people answered more than once within the
// days it counts them once. Such a person counts by one response, and the
// others they gave are repeats: the page leaves them out, as the server does
// (packages/domain/src/server/surveys/surveyRepeats.ts and surveyResults.ts),
// until its switch counts them.

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
// The chart is drawn by a library that measures a real browser.
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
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

/** A response that started at this moment and counts. */
const counted = (suffix: string, startedAt: string, values: Partial<SurveyResponseData> = {}) => visitResponse(suffix, { startedAt, ...values });
/** A response the same person gave after one that counts, within the survey's days. */
const repeatOf = (first: SurveyResponseData, suffix: string, startedAt: string, values: Partial<SurveyResponseData> = {}) => counted(suffix, startedAt, { repeatOf: { id: first.id, startedAt: first.startedAt }, ...values });

// Today at the clinic is Monday, November 30. One person called last Tuesday
// and wrote in the chat this morning; another called this afternoon, and again
// an hour and a half later. The team also tried the survey in a test call.
const TUESDAY = counted("a1", "2026-11-24T16:05:00.000Z");
const TUESDAY_AGAIN = repeatOf(TUESDAY, "a2", "2026-11-30T15:00:00.000Z", { channel: "web_chat" });
const AFTERNOON = counted("a3", "2026-11-30T21:15:00.000Z");
const AFTERNOON_AGAIN = repeatOf(AFTERNOON, "a4", "2026-11-30T22:45:00.000Z");
const TEST_CALL = counted("a9", "2026-11-30T23:00:00.000Z", { test: true, channel: "web_voice" });
const WEEK = [TUESDAY, TUESDAY_AGAIN, AFTERNOON, AFTERNOON_AGAIN];

/** The day a response started on at the clinic, which is six hours behind UTC all year. */
const dayOf = (response: SurveyResponseData) => new Date(Date.parse(response.startedAt) - 6 * 3_600_000).toISOString().slice(0, 10);

/**
 * A stand-in for the routes the page reads, for a survey with these
 * responses. Like the server, it counts the period's tests and repeats
 * whatever the view, and leaves each out of the figures and the list unless
 * the view asks for it.
 */
function repeatsApi(responses: SurveyResponseData[]) {
  const read = (query: URLSearchParams) => {
    const [from, to] = [query.get("from"), query.get("to")];
    const period = responses.filter((response) => (!from || dayOf(response) >= from) && (!to || dayOf(response) <= to));
    const shown = period
      .filter((response) => (query.get("tests") === "1" || !response.test) && (query.get("repeats") === "1" || !response.repeatOf))
      .sort((one, other) => other.startedAt.localeCompare(one.startedAt));
    return { period, shown };
  };
  const api = fakeSurveyApi({
    reply: async (call) => {
      if (call.path === `${PATH}/results`) {
        const { period, shown } = read(call.query);
        const typed = shown.filter((response) => response.channel === "web_chat").length;
        return {
          status: 200,
          body: {
            results: surveyResults({
              counts: { completed: shown.length, partial: 0, declined: 0, started: 0, spoken: shown.length - typed, typed },
              tests: period.filter((response) => response.test).length,
              repeats: period.filter((response) => response.repeatOf).length,
            }),
          },
        };
      }
      if (call.path === `${PATH}/responses`) return { status: 200, body: visitResponsePage(read(call.query).shown) };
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

async function openResults() {
  testNavigation.reset(`/agent/surveys/${ID}/results`);
  await openSurveyPage(<AgentLayout>{await AgentSurveyResultsPage({ params: Promise.resolve({ surveyId: ID }) })}</AgentLayout>);
  await screen.findByRole("heading", { level: 2, name: "Results: Visit survey" });
}

/** Intl puts a narrow space before AM and PM; a test reads a plain one. */
const plain = (text: string | null | undefined) => (text ?? "").replace(/\s/g, " ");
const choosePeriod = (period: string) => userEvent.selectOptions(screen.getByRole("combobox", { name: "Period" }), period);
/** The summary's first tile: how many responses are in view, and how they were given. */
const responsesTile = () => [...screen.getAllByRole("heading", { name: "Responses" })[0]!.parentElement!.querySelectorAll("p")].map((line) => line.textContent);
/** The list's rows, each as its response's id. */
const listed = () => [...document.querySelectorAll("[data-response]")].map((row) => row.getAttribute("data-response"));
const rowOf = (response: SurveyResponseData) => within(document.querySelector(`[data-response="${response.id}"]`) as HTMLElement);
const repeatsSwitch = (count: number) => screen.getByRole("switch", { name: count === 1 ? "Count 1 repeat response" : `Count ${count} repeat responses` });
const isOn = (control: HTMLElement) => control.getAttribute("aria-checked") === "true";
/** Opens a response from the list and gives the panel that shows it. */
async function openResponse(response: SurveyResponseData) {
  await userEvent.click(rowOf(response).getByRole("button"));
  return within(await screen.findByRole("dialog", { name: "Response" }));
}
async function closeResponse() {
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

describe("the results of a survey that people answered more than once", () => {
  it("count each person once, and count their repeats too when the switch says so", async () => {
    const api = repeatsApi(WEEK);
    await openResults();
    expect(responsesTile()).toEqual(["2", "2 spoken, 0 typed"]);
    await waitFor(() => expect(listed()).toEqual([AFTERNOON.id, TUESDAY.id]));
    expect(screen.queryByText("Repeat")).toBeNull();
    expect(isOn(repeatsSwitch(2))).toBe(false);
    // Nothing asks for the repeats until the switch does.
    expect(api.asked("results")).toEqual([{}]);
    expect(api.asked("responses")).toEqual([{}]);

    await userEvent.click(repeatsSwitch(2));
    await waitFor(() => expect(responsesTile()).toEqual(["4", "3 spoken, 1 typed"]));
    await waitFor(() => expect(listed()).toEqual([AFTERNOON_AGAIN.id, AFTERNOON.id, TUESDAY_AGAIN.id, TUESDAY.id]));
    expect(api.asked("results").at(-1)).toEqual({ repeats: "1" });
    expect(api.asked("responses").at(-1)).toEqual({ repeats: "1" });
    // The list marks each repeat, and only those.
    expect(WEEK.map((response) => rowOf(response).queryByText("Repeat") !== null)).toEqual([false, true, false, true]);
    // The repeats are no narrowing: there is nothing to clear.
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    await userEvent.click(repeatsSwitch(2));
    await waitFor(() => expect(listed()).toEqual([AFTERNOON.id, TUESDAY.id]));
    expect(responsesTile()).toEqual(["2", "2 spoken, 0 typed"]);
    expect(isOn(repeatsSwitch(2))).toBe(false);
  });

  it("keep counting the repeats when the rest is cleared, and ask for them apart from the team's tests", async () => {
    const api = repeatsApi([...WEEK, TEST_CALL]);
    await openResults();
    await userEvent.click(repeatsSwitch(2));
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ repeats: "1" }));

    await choosePeriod("last30");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-01", to: "2026-11-30", repeats: "1" }));
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Period" }) as HTMLSelectElement).value).toBe("all"));
    expect(isOn(repeatsSwitch(2))).toBe(true);
    expect(isOn(screen.getByRole("switch", { name: "Count 1 test conversation" }))).toBe(false);

    await userEvent.click(screen.getByRole("switch", { name: "Count 1 test conversation" }));
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ tests: "1", repeats: "1" }));
    await waitFor(() => expect(responsesTile()).toEqual(["5", "4 spoken, 1 typed"]));
    await waitFor(() => expect(listed()).toHaveLength(5));
    // A test conversation is never a repeat, and a repeat never a test.
    expect([rowOf(TEST_CALL).queryByText("Test") !== null, rowOf(TEST_CALL).queryByText("Repeat") !== null]).toEqual([true, false]);
    expect([rowOf(AFTERNOON_AGAIN).queryByText("Test") !== null, rowOf(AFTERNOON_AGAIN).queryByText("Repeat") !== null]).toEqual([false, true]);

    await userEvent.click(repeatsSwitch(2));
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ tests: "1" }));
    await waitFor(() => expect(responsesTile()).toEqual(["3", "3 spoken, 0 typed"]));
  });

  it("offer the switch only while the period has a repeat, or while it is on, so that it can be turned off", async () => {
    // The only repeat came last Wednesday.
    const api = repeatsApi([TUESDAY, repeatOf(TUESDAY, "a2", "2026-11-25T16:05:00.000Z"), AFTERNOON]);
    await openResults();
    expect(isOn(repeatsSwitch(1))).toBe(false);
    // The team made no test conversation, so there is one switch.
    expect(screen.getAllByRole("switch")).toHaveLength(1);

    await choosePeriod("today");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-30", to: "2026-11-30" }));
    await waitFor(() => expect(screen.queryByRole("switch")).toBeNull());

    await choosePeriod("all");
    await userEvent.click(await screen.findByRole("switch", { name: "Count 1 repeat response" }));
    await waitFor(() => expect(responsesTile()).toEqual(["3", "3 spoken, 0 typed"]));
    await choosePeriod("today");
    await waitFor(() => expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-30", to: "2026-11-30", repeats: "1" }));
    await waitFor(() => expect(responsesTile()).toEqual(["1", "1 spoken, 0 typed"]));
    expect(isOn(repeatsSwitch(0))).toBe(true);
  });

  it("have no switch for a survey without repeats", async () => {
    repeatsApi([TUESDAY, AFTERNOON]);
    await openResults();
    await waitFor(() => expect(listed()).toHaveLength(2));
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByText(/repeat/i)).toBeNull();
  });

  it("say how many repeats a period leaves out when they are all it has, and count them on request", async () => {
    const api = repeatsApi([TUESDAY, TUESDAY_AGAIN]);
    await openResults();
    await choosePeriod("today");
    expect(await screen.findByText("No responses match what you chose.")).toBeTruthy();
    expect(screen.getByText("1 repeat response is left out. Turn on the switch above to count it.")).toBeTruthy();
    expect(screen.queryByText(/test conversation/)).toBeNull();

    await userEvent.click(repeatsSwitch(1));
    await waitFor(() => expect(responsesTile()).toEqual(["1", "0 spoken, 1 typed"]));
    expect(api.asked("results").at(-1)).toEqual({ from: "2026-11-30", to: "2026-11-30", repeats: "1" });
    await waitFor(() => expect(listed()).toEqual([TUESDAY_AGAIN.id]));
    expect(screen.queryByText(/left out/)).toBeNull();
  });

  it("say so for several repeats, beside the team's tests", async () => {
    repeatsApi([TUESDAY, TUESDAY_AGAIN, repeatOf(TUESDAY, "a5", "2026-11-30T17:30:00.000Z"), TEST_CALL]);
    await openResults();
    await choosePeriod("today");
    expect(await screen.findByText("No responses match what you chose.")).toBeTruthy();
    const lines = [...(screen.getByText("No responses match what you chose.").parentElement as HTMLElement).querySelectorAll("p")].map((line) => line.textContent);
    expect(lines).toEqual([
      "No responses match what you chose.",
      "1 test conversation is left out. Turn on the switch above to count it.",
      "2 repeat responses are left out. Turn on the switch above to count them.",
    ]);
  });

  it("mark a repeat's panel, and say when the response that counts in its place started", async () => {
    repeatsApi(WEEK);
    await openResults();
    await userEvent.click(repeatsSwitch(2));
    await waitFor(() => expect(listed()).toHaveLength(4));

    const repeat = await openResponse(AFTERNOON_AGAIN);
    expect(plain(repeat.getByText(/Nov 30, 2026, 4:45/).textContent)).toBe("Nov 30, 2026, 4:45 PM");
    expect(repeat.getByText("Repeat")).toBeTruthy();
    expect(plain(repeat.getByText(/is the one that counts/).textContent)).toBe("The same person's response of Nov 30, 2026, 3:15 PM is the one that counts. This one is a repeat.");
    // A repeat is read like any response: its answers are all there.
    expect(document.querySelectorAll('[role="dialog"] [data-question]')).toHaveLength(3);
    await closeResponse();

    // A repeat of a response from another day names that day.
    expect(plain((await openResponse(TUESDAY_AGAIN)).getByText(/is the one that counts/).textContent)).toBe("The same person's response of Nov 24, 2026, 10:05 AM is the one that counts. This one is a repeat.");
    await closeResponse();

    const first = await openResponse(AFTERNOON);
    expect(first.queryByText("Repeat")).toBeNull();
    expect(first.queryByText(/is the one that counts/)).toBeNull();
  });

  it("save the repeats in the file only while they are counted, each marked in its own column", async () => {
    const api = repeatsApi(WEEK);
    await openResults();
    await waitFor(() => expect(listed()).toHaveLength(2));
    /** The file saved last, as the ids of its responses with what its "Repeat" column says of each. */
    const savedRepeats = async () => {
      // A response's time is written with commas, in quotes: it is read here as one cell, like the others.
      const [headings, ...lines] = (await saveFile.mock.calls.at(-1)![0].text()).split("\r\n").filter(Boolean).map((line) => line.replace(/"[^"]*"/g, "quoted").split(","));
      const column = headings!.indexOf("Repeat");
      return { headings: headings!.slice(9, 12), rows: lines.map((cells) => [cells[0], cells[column]]) };
    };

    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
    expect(api.asked("responses").at(-1)).toEqual({ limit: "200" });
    expect(await savedRepeats()).toEqual({ headings: ["Test", "Repeat", "May follow up"], rows: [[AFTERNOON.id, "No"], [TUESDAY.id, "No"]] });
    await waitFor(() => expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(false));

    await userEvent.click(repeatsSwitch(2));
    await waitFor(() => expect(listed()).toHaveLength(4));
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(2));
    expect(api.asked("responses").at(-1)).toEqual({ repeats: "1", limit: "200" });
    expect((await savedRepeats()).rows).toEqual([[AFTERNOON_AGAIN.id, "Yes"], [AFTERNOON.id, "No"], [TUESDAY_AGAIN.id, "Yes"], [TUESDAY.id, "No"]]);
  });
});
