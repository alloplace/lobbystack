// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import agent from "../../../../../public/locales/en/agent.json";
import surveysCopy from "../../../../../public/locales/en/surveys.json";
import { closeSurveyPages, openSurveyPage } from "@/components/surveys/survey-page-testing";
import type { SurveyDetail } from "@/components/surveys/survey-queries";
import { fakeSurveyApi, receptionist, surveyDetail, surveyId, surveyVersion, visitDraft } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../../layout";
import AgentSurveyEditorPage from "./page";

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
// A link as the app's router runs one: onNavigate first, which may keep the page, then the move. Outside the app, next/link has no router to ask.
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  const { testNavigation: navigation } = await import("@/lib/navigation-testing");
  type LinkProps = { href: string; children?: unknown; onNavigate?: (event: { preventDefault: () => void }) => void; prefetch?: unknown; className?: string };
  return {
    default: ({ href, children, onNavigate, prefetch: _prefetch, ...rest }: LinkProps) => createElement("a", {
      ...rest,
      href,
      onClick: (event: { preventDefault: () => void }) => {
        event.preventDefault();
        let kept = false;
        onNavigate?.({ preventDefault: () => { kept = true; } });
        if (!kept) navigation.router.push(href);
      },
    }, children as never),
  };
});
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => {
  cleanup();
  closeSurveyPages();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const FRONT_DESK = receptionist("Front desk", { isDefault: true });
const SURVEY_LINE = receptionist("Survey line");
const ID = surveyId("b1");
const PATH = `/api/surveys/${ID}`;

/** The clinic's visit survey as a draft that was never published. */
const draftSurvey = (values: Partial<SurveyDetail> = {}) => surveyDetail("b1", "Visit survey", { draft: visitDraft(), ...values });
/** The same survey published and running on the survey line. */
const runningSurvey = (values: Partial<SurveyDetail> = {}) => draftSurvey({ status: "active", currentVersion: surveyVersion(2), receptionistIds: [SURVEY_LINE.id], ...values });

async function openEditor(options: Parameters<typeof openSurveyPage>[1] = {}) {
  testNavigation.reset(`/agent/surveys/${ID}`);
  return openSurveyPage(<AgentLayout>{await AgentSurveyEditorPage({ params: Promise.resolve({ surveyId: ID }) })}</AgentLayout>, options);
}

type Api = ReturnType<typeof fakeSurveyApi>;
const patches = (api: Api) => api.requests("PATCH", PATH).map((call) => call.body);
const posts = (api: Api) => api.requests("POST", PATH).map((call) => call.body);
const changes = (api: Api) => api.calls.filter((call) => call.method !== "GET").map((call) => [call.method, call.body]);

const field = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement;
// The editor's buttons stand twice, in its header and again under its last card: these are the header's.
const button = (name: string) => screen.getAllByRole("button", { name })[0] as HTMLButtonElement;
/** The same button under the last card. */
const lowerButton = (name: string) => screen.getAllByRole("button", { name })[1] as HTMLButtonElement;
/** The link to the results, once the editor shows it: the header's, or the one under the last card. */
const resultsLink = async (row: 0 | 1 = 0) => (await screen.findAllByRole("link", { name: "Results" }))[row]!;
const repeatDays = () => screen.getByRole("spinbutton", { name: "Days before the same person counts again" }) as HTMLInputElement;
const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const alerts = () => screen.queryAllByRole("alert").map((alert) => alert.textContent);
/** The lines of the list above the form of what the draft still needs. */
const toFinish = () => within(screen.getByRole("region")).getAllByRole("listitem").map((line) => line.textContent);
const isOff = (control: HTMLElement) => (control as HTMLButtonElement).disabled === true || control.getAttribute("aria-disabled") === "true" || control.hasAttribute("data-disabled");
async function openMenu(row: 0 | 1 = 0) {
  await userEvent.click((await screen.findAllByRole("button", { name: "More options for Visit survey" }))[row]!);
  return await screen.findByRole("menu");
}
const items = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((item) => item.textContent);
/** Whether the browser would ask before the page is left. */
function asksBeforeLeaving(): boolean {
  const leaving = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
}

describe("the survey editor at /agent/surveys/<id>", () => {
  it("opens a new survey with its fields, what it still needs and nothing to save", async () => {
    const api = fakeSurveyApi({ surveys: [surveyDetail("b1", "Visit survey")], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    expect(await screen.findByRole("heading", { level: 2, name: "Visit survey" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Surveys");
    expect(screen.getByRole("link", { name: "Surveys" }).getAttribute("href")).toBe("/agent/surveys");
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.getByText("Not published yet, so no conversation uses it.")).toBeTruthy();

    expect(screen.getByRole("region", { name: "5 things to finish before publishing" })).toBeTruthy();
    expect(toFinish()).toEqual(["Say what the survey is for.", "Write what the receptionist says first.", "Say who reads the answers.", "Write what the receptionist says last.", "Add at least one question."]);
    // What is still to write isn't a mistake: no field says so before its owner asks to publish.
    expect(alerts()).toEqual([]);

    expect(field("Name").value).toBe("Visit survey");
    expect(field("What the survey is for").value).toBe("");
    expect(screen.getByText("No questions yet.")).toBeTruthy();
    expect(repeatDays().value).toBe("30");
    expect(button("Save").disabled).toBe(true);
    expect(button("Publish").disabled).toBe(false);
    expect(api.requests("GET", PATH).map((call) => call.query.toString())).toEqual(["businessId=business"]);
  });

  it("opens a finished survey with every question and nothing to finish", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    await screen.findByRole("heading", { level: 2, name: "Visit survey" });
    expect(screen.queryByRole("region")).toBeNull();
    expect(field("What the survey is for").value).toBe("To hear how your visit went");
    expect(field("Opening").value).toBe("Thanks for taking our short visit survey.");
    expect((screen.getByRole("combobox", { name: "How long it takes" }) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("About 3 minutes");
    const cards = ["Question 1", "Question 2", "Question 3"].map((name) => within(screen.getByRole("listitem", { name })));
    expect(cards.map((card) => (card.getByRole("textbox", { name: "Short name" }) as HTMLInputElement).value)).toEqual(["Recommend", "What went wrong", "Visit type"]);
    expect(cards.map((card) => (card.getByRole("combobox", { name: "Type of answer" }) as HTMLSelectElement).selectedOptions[0]!.textContent)).toEqual(["Score from 0 to 10", "Open answer", "One choice"]);
    expect(within(screen.getByRole("listitem", { name: "Closing 1" })).getByRole("textbox", { name: "The receptionist says" })).toHaveProperty("value", "I'm sorry we fell short.");
  });

  it("says a survey isn't there any more, without asking for it again", async () => {
    const api = fakeSurveyApi();
    await openEditor();
    expect(await screen.findByText("This survey isn't there any more.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Surveys" }).getAttribute("href")).toBe("/agent/surveys");
    expect(api.requests("GET", PATH)).toHaveLength(1);
  });

  it("says the survey couldn't be loaded when the server keeps failing", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()], reply: (call) => (call.path === PATH ? { status: 500, body: { error: "Boom." } } : undefined) });
    await openEditor();
    expect(await screen.findByText(surveysCopy.page.unavailable)).toBeTruthy();
    expect(api.requests("GET", PATH)).toHaveLength(3);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("asks for a business first when there is none", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor({ businesses: [] });
    expect(screen.getByText(agent.empty.description)).toBeTruthy();
    expect(api.calls).toEqual([]);
  });

  it("shows the rest of the team a survey they can read and not change", async () => {
    for (const role of ["scheduler", "viewer"]) {
      const api = fakeSurveyApi({ surveys: [runningSurvey({ draft: { ...visitDraft(), purpose: "" } })], receptionists: [FRONT_DESK, SURVEY_LINE] });
      await openEditor({ role });
      await screen.findByRole("heading", { level: 2, name: "Visit survey" });
      await screen.findByRole("combobox", { name: /^Receptionists/ });
      expect(screen.getByText("Owners and admins of the business can change a survey.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Publish/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /^More options/ })).toBeNull();
      expect(screen.queryByRole("link", { name: "Add a receptionist" })).toBeNull();
      // What a draft still needs is its editors' business.
      expect(screen.queryByRole("region")).toBeNull();
      const controls = ["textbox", "combobox", "spinbutton", "switch", "button"].flatMap((kind) => screen.getAllByRole(kind));
      expect(controls.length).toBeGreaterThan(30);
      expect(controls.filter((control) => !isOff(control)).map((control) => control.getAttribute("aria-label") ?? control.textContent)).toEqual([]);
      expect(changes(api)).toEqual([]);
      cleanup();
      closeSurveyPages();
      vi.unstubAllGlobals();
    }
  });
});

describe("saving a draft", () => {
  it("sends only what changed, with the revision the draft was read at", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey({ draftRevision: 7 })] });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "To hear how your appointment went");
    expect(button("Save").disabled).toBe(false);
    await userEvent.click(button("Save"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved."));
    expect(patches(api)).toEqual([{ draft: { ...visitDraft(), purpose: "To hear how your appointment went" }, draftRevision: 7 }]);
    expect(api.requests("PATCH", PATH)[0]!.query.toString()).toBe("businessId=business");
    await waitFor(() => expect(button("Save").disabled).toBe(true));

    // The next save names the revision this one made.
    fill(field("Who reads the answers"), "The owner");
    await userEvent.click(button("Save"));
    await waitFor(() => expect(patches(api)).toHaveLength(2));
    expect(patches(api)[1]).toMatchObject({ draftRevision: 8 });
  });

  it("saves the name and the repeat window on their own, as they are kept", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "Name" }), "  Clinic   visit ");
    await userEvent.click(button("Save"));
    await screen.findByRole("heading", { level: 2, name: "Clinic visit" });
    expect(patches(api)).toEqual([{ name: "Clinic visit" }]);
    expect(field("Name").value).toBe("Clinic visit");

    fill(repeatDays(), "0");
    await userEvent.click(button("Save"));
    await waitFor(() => expect(patches(api)).toHaveLength(2));
    expect(patches(api)[1]).toEqual({ repeatDays: 0 });
  });

  it("saves when Enter is pressed in a field", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    await userEvent.type(await screen.findByRole("textbox", { name: "Who reads the answers" }), " and the owner{Enter}");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved."));
    expect(patches(api)).toEqual([{ draft: { ...visitDraft(), audience: "The clinic's manager and the owner" }, draftRevision: 1 }]);
  });

  it("won't save a survey without a name, or with a repeat window it can't keep", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "Name" }), "   ");
    expect(alerts()).toEqual(["Give the survey a name."]);
    expect(field("Name").getAttribute("aria-invalid")).toBe("true");
    expect(button("Save").disabled).toBe(true);

    fill(field("Name"), "Visit survey");
    fill(repeatDays(), "400");
    expect(alerts()).toEqual(["Enter a whole number of days from 0 to 365."]);
    expect(button("Save").disabled).toBe(true);
    // Nor publish it: the fields come first.
    await userEvent.click(button("Publish"));
    expect(toast.error).toHaveBeenCalledWith("Finish what the list at the top names, then publish.");
    expect(changes(api)).toEqual([]);
  });

  it("warns before the page is left with something unsaved, and not otherwise", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    const purpose = await screen.findByRole("textbox", { name: "What the survey is for" });
    expect(asksBeforeLeaving()).toBe(false);
    fill(purpose, "To hear how your appointment went");
    expect(asksBeforeLeaving()).toBe(true);
    await userEvent.click(button("Save"));
    await waitFor(() => expect(asksBeforeLeaving()).toBe(false));
  });

  it("asks before one of its own links leaves something unsaved, and goes on when told to", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "To hear how your appointment went");
    await userEvent.click(screen.getByRole("link", { name: "Surveys" }));
    const question = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    expect(question.textContent).toContain("What you changed since your last save will be lost.");
    expect(testNavigation.router.push).not.toHaveBeenCalled();
    await userEvent.click(within(question).getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // Still on the editor, with what was typed.
    expect(testNavigation.router.push).not.toHaveBeenCalled();
    expect(field("What the survey is for").value).toBe("To hear how your appointment went");

    await userEvent.click(screen.getByRole("link", { name: "Add a receptionist" }));
    await userEvent.click(within(await screen.findByRole("alertdialog", { name: "Leave without saving?" })).getByRole("button", { name: "Leave" }));
    expect(testNavigation.router.push).toHaveBeenCalledWith("/agent/receptionists?add=1");
    expect(testNavigation.router.push).toHaveBeenCalledTimes(1);
  });

  it("leaves at once by its own links when nothing is unsaved", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "To hear how your appointment went");
    await userEvent.click(button("Save"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved."));
    await userEvent.click(screen.getByRole("link", { name: "Surveys" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(testNavigation.router.push).toHaveBeenCalledWith("/agent/surveys");
  });

  it("links a published survey to its results, and asks first when something is unsaved", async () => {
    fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    const results = await resultsLink();
    expect(results.getAttribute("href")).toBe(`/agent/surveys/${ID}/results`);

    fill(field("What the survey is for"), "To hear how your appointment went");
    await userEvent.click(await resultsLink());
    const question = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    expect(testNavigation.router.push).not.toHaveBeenCalled();
    await userEvent.click(within(question).getByRole("button", { name: "Leave" }));
    expect(testNavigation.router.push).toHaveBeenCalledWith(`/agent/surveys/${ID}/results`);
    expect(testNavigation.router.push).toHaveBeenCalledTimes(1);
  });

  it("opens the results at once when nothing is unsaved, also for someone who can't change the survey", async () => {
    for (const role of ["business_owner", "viewer"]) {
      fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
      await openEditor({ role });
      await userEvent.click(await resultsLink());
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(testNavigation.router.push).toHaveBeenCalledWith(`/agent/surveys/${ID}/results`);
      cleanup();
      closeSurveyPages();
      vi.unstubAllGlobals();
      vi.clearAllMocks();
    }
  });

  it("has no results to open for a survey that was never published, and keeps them for an archived one", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    await screen.findByRole("heading", { level: 2, name: "Visit survey" });
    expect(screen.queryByRole("link", { name: "Results" })).toBeNull();
    cleanup();
    closeSurveyPages();
    vi.unstubAllGlobals();

    fakeSurveyApi({ surveys: [runningSurvey({ status: "archived", archivedAt: "2026-11-25T12:00:00Z", receptionistIds: [] })], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    expect((await resultsLink()).getAttribute("href")).toBe(`/agent/surveys/${ID}/results`);
    expect(button("Restore").disabled).toBe(false);
  });

  it("keeps what was typed while a save was under way, for the next save", async () => {
    let answer: (reply: { status: number; body: unknown }) => void = () => undefined;
    const saved = draftSurvey({ draftRevision: 2, draft: { ...visitDraft(), purpose: "First" } });
    const api = fakeSurveyApi({ surveys: [draftSurvey()], reply: (call) => (call.method === "PATCH" && !api.requests("PATCH", PATH).at(1) ? new Promise((resolve) => { answer = resolve; }) : undefined) });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "First");
    await userEvent.click(button("Save"));
    await waitFor(() => expect(patches(api)).toHaveLength(1));
    fill(field("What the survey is for"), "Second");
    answer({ status: 200, body: { survey: saved } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved."));
    expect(field("What the survey is for").value).toBe("Second");
    await waitFor(() => expect(button("Save").disabled).toBe(false));
    await userEvent.click(button("Save"));
    await waitFor(() => expect(patches(api)).toHaveLength(2));
    expect(patches(api)[1]).toEqual({ draft: { ...visitDraft(), purpose: "Second" }, draftRevision: 2 });
  });

  it("offers a reload when someone else saved the survey first, and takes their version", async () => {
    const theirs = draftSurvey({ draftRevision: 2, draft: { ...visitDraft(), purpose: "Their purpose" } });
    let refused = false;
    const api = fakeSurveyApi({
      surveys: [draftSurvey()],
      reply: (call) => {
        if (call.method === "PATCH" && !refused) {
          refused = true;
          return { status: 409, body: { error: "The survey changed.", code: "survey_draft_conflict" } };
        }
        return refused && call.method === "GET" && call.path === PATH ? { status: 200, body: { survey: theirs } } : undefined;
      },
    });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "My purpose");
    await userEvent.click(button("Save"));
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain(surveysCopy.errors.conflict);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    // What was typed stays in view until its owner chooses to reload.
    expect(field("What the survey is for").value).toBe("My purpose");

    await userEvent.click(within(notice).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(field("What the survey is for").value).toBe("Their purpose"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button("Save").disabled).toBe(true);

    fill(field("What the survey is for"), "Ours, after theirs");
    await userEvent.click(button("Save"));
    await waitFor(() => expect(patches(api)).toHaveLength(2));
    expect(patches(api)[1]).toMatchObject({ draftRevision: 2 });
  });

  it("keeps what was typed and the offer when the reload can't read the survey", async () => {
    // The first reading opens the editor, the second one fails, and the third gives the survey again.
    let readings = 0;
    fakeSurveyApi({
      surveys: [draftSurvey()],
      reply: (call) => {
        if (call.method === "PATCH") return { status: 409, body: { error: "The survey changed.", code: "survey_draft_conflict" } };
        if (call.method !== "GET" || call.path !== PATH) return undefined;
        readings += 1;
        return readings === 2 ? { status: 500, body: { error: "Something went wrong." } } : undefined;
      },
    });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "My purpose");
    await userEvent.click(button("Save"));
    const notice = await screen.findByRole("alert");

    await userEvent.click(within(notice).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(surveysCopy.errors.generic));
    expect(screen.getByRole("alert").textContent).toContain(surveysCopy.errors.conflict);
    expect(field("What the survey is for").value).toBe("My purpose");

    // The next try reads it.
    await userEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(field("What the survey is for").value).toBe("To hear how your visit went");
  });

  it("says why a save was refused, in the page's words", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()], reply: (call) => (call.method === "PATCH" ? { status: 413, body: { error: "Too large.", code: "survey_too_large" } } : undefined) });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "Something much longer");
    await userEvent.click(button("Save"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(surveysCopy.errors.tooLarge));
    expect(toast.success).not.toHaveBeenCalled();
    expect(field("What the survey is for").value).toBe("Something much longer");
    expect(button("Save").disabled).toBe(false);
  });
});

describe("publishing", () => {
  it("says what each field lacks once its owner asks to publish, and publishes nothing", async () => {
    const api = fakeSurveyApi({ surveys: [surveyDetail("b1", "Visit survey")] });
    await openEditor();
    await userEvent.click((await screen.findAllByRole("button", { name: "Publish" }))[0]!);
    expect(toast.error).toHaveBeenCalledWith("Finish what the list at the top names, then publish.");
    expect(alerts()).toEqual(["Say what the survey is for.", "Say who reads the answers.", "Write what the receptionist says first.", "Write what the receptionist says last.", "Add at least one question."]);
    expect(field("What the survey is for").getAttribute("aria-invalid")).toBe("true");
    expect(changes(api)).toEqual([]);

    // A field stops saying so as soon as it is filled in.
    fill(field("What the survey is for"), "To hear how your visit went");
    expect(alerts()).toHaveLength(4);
    expect(field("What the survey is for").getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByRole("region", { name: "4 things to finish before publishing" })).toBeTruthy();
  });

  it("saves what is in the editor first, then publishes that revision", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey({ draftRevision: 3, receptionistIds: [SURVEY_LINE.id] })], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "Closing" }), "Thanks, that's all.");
    await userEvent.click(button("Publish"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Published. New conversations get these questions."));
    expect(changes(api)).toEqual([
      ["PATCH", { draft: { ...visitDraft(), closing: "Thanks, that's all." }, draftRevision: 3 }],
      ["POST", { action: "publish", draftRevision: 4 }],
    ]);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Running")).toBeTruthy();
    expect(screen.getByText("Version 1 is running, published Nov 20, 2026.")).toBeTruthy();
    // What runs now is what the editor holds, so there is nothing to publish again.
    expect(button("Publish changes").disabled).toBe(true);
    expect(screen.queryByText("Unpublished changes")).toBeNull();
    expect(button("Save").disabled).toBe(true);
  });

  it("says what a published survey still waits for: a receptionist, or to be resumed", async () => {
    const first = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    await userEvent.click((await screen.findAllByRole("button", { name: "Publish" }))[0]!);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Published. Choose a receptionist to start asking."));
    expect(changes(first)).toEqual([["POST", { action: "publish", draftRevision: 1 }]]);
    expect(screen.getByText("No receptionist")).toBeTruthy();
    expect(screen.getByText("Version 1 was published Nov 20, 2026. It runs once a receptionist is chosen.")).toBeTruthy();
    cleanup();
    closeSurveyPages();
    vi.unstubAllGlobals();

    const paused = runningSurvey({ status: "paused", published: { ...visitDraft(), closing: "Goodbye." } });
    const second = fakeSurveyApi({ surveys: [paused] });
    await openEditor();
    expect(await screen.findByText("Unpublished changes")).toBeTruthy();
    await userEvent.click(button("Publish changes"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Published. The survey is paused, so resume it to start asking."));
    expect(changes(second)).toEqual([["POST", { action: "publish", draftRevision: 1 }]]);
    expect(screen.getByText("Paused. Version 3 was published Nov 20, 2026.")).toBeTruthy();
    expect(screen.queryByText("Unpublished changes")).toBeNull();
  });

  it("offers to publish again only while the questions differ from the ones running", async () => {
    fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    const publish = (await screen.findAllByRole("button", { name: "Publish changes" }))[0] as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    expect(screen.queryByText("Unpublished changes")).toBeNull();

    // The name and who asks aren't part of what is published: saving them is enough.
    fill(field("Name"), "Clinic visit");
    fill(repeatDays(), "7");
    expect(button("Save").disabled).toBe(false);
    expect(publish.disabled).toBe(true);
    expect(screen.queryByText("Unpublished changes")).toBeNull();

    fill(field("Closing"), "Thanks, that's all.");
    expect(publish.disabled).toBe(false);
    expect(screen.getByText("Unpublished changes")).toBeTruthy();

    // Typed back to what runs, there is nothing to publish.
    fill(field("Closing"), visitDraft().closing);
    expect(publish.disabled).toBe(true);
    expect(screen.queryByText("Unpublished changes")).toBeNull();
  });

  it("says why a publication was refused and keeps the survey as it was", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()], reply: (call) => (call.method === "POST" ? { status: 422, body: { error: "Not yet.", code: "survey_incomplete" } } : undefined) });
    await openEditor();
    await userEvent.click((await screen.findAllByRole("button", { name: "Publish" }))[0]!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(surveysCopy.errors.incomplete));
    expect(toast.success).not.toHaveBeenCalled();
    expect(posts(api)).toEqual([{ action: "publish", draftRevision: 1 }]);
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(button("Publish").disabled).toBe(false);
  });
});

describe("what a survey is doing", () => {
  it("pauses and resumes a running survey from its menu", async () => {
    const api = fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    expect(await screen.findByText("Version 2 is running, published Nov 20, 2026.")).toBeTruthy();
    expect(items(await openMenu())).toEqual(["Pause", "Archive"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Pause" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey paused. Its receptionists answer as usual."));
    expect(screen.getByText("Paused. Version 2 was published Nov 20, 2026.")).toBeTruthy();

    expect(items(await openMenu())).toEqual(["Resume", "Archive"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Resume" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey runs again."));
    expect(screen.getByText("Running")).toBeTruthy();
    expect(posts(api)).toEqual([{ action: "pause" }, { action: "resume" }]);
  });

  it("archives a survey only after its owner confirms, and then only shows it", async () => {
    const api = fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Archive" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Archive Visit survey?")).toBeTruthy();
    expect(within(dialog).getByText(surveysCopy.archive.description)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(posts(api)).toEqual([]);

    await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Archive" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey archived."));
    expect(posts(api)).toEqual([{ action: "archive" }]);
    expect(await screen.findByText("Archived Nov 25, 2026. Restore it to change it.")).toBeTruthy();
    expect(field("Name").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(button("Restore").disabled).toBe(false);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("saves what its owner typed before it archives, so a restore brings it back", async () => {
    const api = fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "To hear what to change");
    await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Archive" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey archived."));
    // The edit goes first, at the revision the editor read, and the archive after it.
    expect(changes(api)).toEqual([["PATCH", { draft: { ...visitDraft(), purpose: "To hear what to change" }, draftRevision: 1 }], ["POST", { action: "archive" }]]);
    expect(field("What the survey is for").value).toBe("To hear what to change");
    expect(asksBeforeLeaving()).toBe(false);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("archives nothing when what was typed can't be saved first, and keeps it", async () => {
    /** A field of the form while the question is still open over it. */
    const behindDialog = (name: string) => screen.getByRole("textbox", { name, hidden: true }) as HTMLInputElement;
    // An edit beside a name that was emptied can't be saved: the editor says so and asks nothing of the server.
    const api = fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "To hear what to change");
    fill(field("Name"), "  ");
    await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Archive" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Give the survey a name."));
    expect(changes(api)).toEqual([]);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    expect(behindDialog("What the survey is for").value).toBe("To hear what to change");
    cleanup();
    closeSurveyPages();
    vi.clearAllMocks();

    // Nor when the server refuses the save: the survey stays as it is, with what was typed.
    const refusing = fakeSurveyApi({ surveys: [runningSurvey()], reply: (call) => (call.method === "PATCH" ? { status: 413, body: { error: "Too large.", code: "survey_too_large" } } : undefined) });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "Something much longer");
    await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Archive" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(surveysCopy.errors.tooLarge));
    expect(posts(refusing)).toEqual([]);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    expect(behindDialog("What the survey is for").value).toBe("Something much longer");
  });

  it("restores an archived survey, which can then be changed again", async () => {
    const api = fakeSurveyApi({ surveys: [runningSurvey({ status: "archived", archivedAt: "2026-11-25T12:00:00Z", receptionistIds: [] })] });
    await openEditor();
    expect(await screen.findByText("Archived Nov 25, 2026. Restore it to change it.")).toBeTruthy();
    expect(field("Name").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Publish changes" })).toBeNull();
    await userEvent.click(button("Restore"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey restored, paused. Choose its receptionists, then resume it."));
    expect(posts(api)).toEqual([{ action: "restore" }]);
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(field("Name").disabled).toBe(false);
    expect(button("Save")).toBeTruthy();
  });

  it("deletes a survey that was never published, after its owner confirms, and goes back to the list", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    const menu = await openMenu();
    expect(items(menu)).toEqual(["Archive", "Delete"]);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Delete Visit survey?")).toBeTruthy();
    expect(api.requests("DELETE", PATH)).toEqual([]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey deleted."));
    expect(api.requests("DELETE", PATH).map((call) => call.query.toString())).toEqual(["businessId=business"]);
    expect(testNavigation.router.push).toHaveBeenCalledWith("/agent/surveys");
  });

  it("says why a change was refused and keeps the question open", async () => {
    fakeSurveyApi({ surveys: [runningSurvey()], reply: (call) => (call.method === "POST" ? { status: 409, body: { error: "Archived already.", code: "survey_archived" } } : undefined) });
    await openEditor();
    await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Archive" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(surveysCopy.errors.archived));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("the same buttons under the last card", () => {
  const RUNNING = ["Results", "Save", "Publish changes", "More options for Visit survey"];
  const again = () => { cleanup(); closeSurveyPages(); vi.unstubAllGlobals(); vi.clearAllMocks(); };
  /** The two rows of buttons, the header's first: each control by its name, with whether it can be pressed. */
  const rows = (names: string[]) => [0, 1].map((row) => names.map((name) => {
    const control = screen.getAllByRole(name === "Results" ? "link" : "button", { name })[row]!;
    return `${name}: ${isOff(control) ? "off" : "on"}`;
  }));
  const comesAfter = (later: Element, earlier: Element) => Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
  const buttons = () => screen.queryAllByRole("button", { name: /^(Save|Publish|Restore|More options)/ });

  it("stand in the header and again below the form, in the same state", async () => {
    fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    await screen.findByRole("heading", { level: 2, name: "Visit survey" });
    for (const name of RUNNING) expect(screen.getAllByRole(name === "Results" ? "link" : "button", { name })).toHaveLength(2);
    const nothingToDo = ["Results: on", "Save: off", "Publish changes: off", "More options for Visit survey: on"];
    expect(rows(RUNNING)).toEqual([nothingToDo, nothingToDo]);
    // One row is above the form's first field, the other below its last one.
    expect(comesAfter(field("Name"), button("Save"))).toBe(true);
    expect(comesAfter(lowerButton("Save"), repeatDays())).toBe(true);
    expect(comesAfter(await resultsLink(1), repeatDays())).toBe(true);

    fill(repeatDays(), "7");
    const toSave = ["Results: on", "Save: on", "Publish changes: off", "More options for Visit survey: on"];
    expect(rows(RUNNING)).toEqual([toSave, toSave]);
    fill(field("Closing"), "Thanks, that's all.");
    const toPublish = ["Results: on", "Save: on", "Publish changes: on", "More options for Visit survey: on"];
    expect(rows(RUNNING)).toEqual([toPublish, toPublish]);
  });

  it("save, publish and pause from the lower row as from the header", async () => {
    const api = fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    fill(await screen.findByRole("spinbutton", { name: "Days before the same person counts again" }), "7");
    await userEvent.click(lowerButton("Save"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved."));
    expect(changes(api)).toEqual([["PATCH", { repeatDays: 7 }]]);
    await waitFor(() => expect(rows(["Save"])).toEqual([["Save: off"], ["Save: off"]]));

    fill(field("Closing"), "Thanks, that's all.");
    await userEvent.click(lowerButton("Publish changes"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Published. New conversations get these questions."));
    expect(changes(api).slice(1)).toEqual([
      ["PATCH", { draft: { ...visitDraft(), closing: "Thanks, that's all." }, draftRevision: 1 }],
      ["POST", { action: "publish", draftRevision: 2 }],
    ]);
    await waitFor(() => expect(rows(["Publish changes"])).toEqual([["Publish changes: off"], ["Publish changes: off"]]));

    expect(items(await openMenu(1))).toEqual(["Pause", "Archive"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Pause" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey paused. Its receptionists answer as usual."));
    expect(posts(api).at(-1)).toEqual({ action: "pause" });
  });

  it("ask once before the lower menu archives, and restore from the lower row", async () => {
    const api = fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    await userEvent.click(within(await openMenu(1)).getByRole("menuitem", { name: "Archive" }));
    const questions = await screen.findAllByRole("alertdialog");
    expect(questions).toHaveLength(1);
    expect(within(questions[0]!).getByText("Archive Visit survey?")).toBeTruthy();
    expect(posts(api)).toEqual([]);
    await userEvent.click(within(questions[0]!).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey archived."));
    expect(posts(api)).toEqual([{ action: "archive" }]);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    // An archived survey keeps its results and has Restore, in both rows.
    expect(rows(["Results", "Restore"])).toEqual([["Results: on", "Restore: on"], ["Results: on", "Restore: on"]]);
    expect(buttons()).toHaveLength(2);
    await userEvent.click(lowerButton("Restore"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey restored, paused. Choose its receptionists, then resume it."));
    expect(posts(api)).toEqual([{ action: "archive" }, { action: "restore" }]);
  });

  it("ask before the lower Results link leaves unsaved changes, as the header's does", async () => {
    fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    expect((await resultsLink(1)).getAttribute("href")).toBe(`/agent/surveys/${ID}/results`);
    fill(field("What the survey is for"), "To hear how your appointment went");
    await userEvent.click(await resultsLink(1));
    const question = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    expect(testNavigation.router.push).not.toHaveBeenCalled();
    await userEvent.click(within(question).getByRole("button", { name: "Leave" }));
    expect(testNavigation.router.push).toHaveBeenCalledWith(`/agent/surveys/${ID}/results`);
    expect(testNavigation.router.push).toHaveBeenCalledTimes(1);
  });

  it("show someone who can't change the survey its results twice, and no row at all before there are results", async () => {
    fakeSurveyApi({ surveys: [runningSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor({ role: "viewer" });
    expect(await screen.findAllByRole("link", { name: "Results" })).toHaveLength(2);
    expect(comesAfter(await resultsLink(1), repeatDays())).toBe(true);
    expect(buttons()).toEqual([]);
    again();

    fakeSurveyApi({ surveys: [draftSurvey()], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor({ role: "viewer" });
    await screen.findByRole("heading", { level: 2, name: "Visit survey" });
    expect(screen.queryAllByRole("link", { name: "Results" })).toEqual([]);
    expect(buttons()).toEqual([]);
    // Nothing stands under the last card, not even an empty row.
    expect(document.querySelector("form")!.lastElementChild!.contains(repeatDays())).toBe(true);
  });

  it("say by both rows that someone else saved first, and announce it once", async () => {
    const theirs = draftSurvey({ draftRevision: 2, draft: { ...visitDraft(), purpose: "Their purpose" } });
    let refused = false;
    fakeSurveyApi({
      surveys: [draftSurvey()],
      reply: (call) => {
        if (call.method === "PATCH" && !refused) {
          refused = true;
          return { status: 409, body: { error: "The survey changed.", code: "survey_draft_conflict" } };
        }
        return refused && call.method === "GET" && call.path === PATH ? { status: 200, body: { survey: theirs } } : undefined;
      },
    });
    await openEditor();
    fill(await screen.findByRole("textbox", { name: "What the survey is for" }), "My purpose");
    await userEvent.click(lowerButton("Save"));
    await waitFor(() => expect(screen.getAllByText(surveysCopy.errors.conflict)).toHaveLength(2));
    const [upper, lower] = screen.getAllByText(surveysCopy.errors.conflict).map((sentence) => sentence.parentElement!) as [HTMLElement, HTMLElement];
    // Only the first is an alert, so a screen reader says it once.
    expect(screen.getAllByRole("alert")).toEqual([upper]);
    expect(lower.getAttribute("role")).toBeNull();
    // The first stands under the header, the second between the last card and the lower buttons.
    expect(comesAfter(field("Name"), upper)).toBe(true);
    expect(comesAfter(lower, repeatDays())).toBe(true);
    expect(comesAfter(lowerButton("Save"), lower)).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    expect(field("What the survey is for").value).toBe("My purpose");

    // Either notice reloads, and both go.
    await userEvent.click(within(lower).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(field("What the survey is for").value).toBe("Their purpose"));
    expect(screen.queryByText(surveysCopy.errors.conflict)).toBeNull();
    expect(rows(["Save"])).toEqual([["Save: off"], ["Save: off"]]);
  });
});
