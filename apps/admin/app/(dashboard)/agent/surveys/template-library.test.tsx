// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { findSurveyTemplate } from "@lobbystack/survey-templates";

import surveysCopy from "../../../../public/locales/en/surveys.json";
import { closeSurveyPages, openSurveyPage } from "@/components/surveys/survey-page-testing";
import { fakeSurveyApi, surveyDetail, surveyId, templateSummary, visitDraft } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../layout";
import AgentSurveysPage from "./page";

// The template library under the Surveys page's table
// (docs/features/surveys.md#start-from-a-template): what it lists and in what
// order, who sees which button, the preview, and Install. page.test.tsx has
// the page with the library off.

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const switches = vi.hoisted(() => ({ templates: true }));
vi.mock("@lobbystack/domain", () => ({ isSurveyTemplatesEnabled: () => switches.templates }));

beforeEach(() => {
  testNavigation.reset("/agent/surveys");
  switches.templates = true;
});
afterEach(() => {
  cleanup();
  closeSurveyPages();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// What a real estate agency is offered: its own kind first, then those for any business, then the rest.
const OFFERED = [
  templateSummary("showing_feedback", { ownGroup: true }),
  templateSummary("open_house_visitors", { ownGroup: true }),
  templateSummary("after_the_sale", { ownGroup: true }),
  templateSummary("customer_satisfaction"),
  templateSummary("quick_rating"),
  templateSummary("after_a_repair"),
];
const VISIT = surveyDetail("a1", "Visit survey", { draft: visitDraft() });
const SATISFACTION = findSurveyTemplate("customer_satisfaction")!;
const FRENCH = SATISFACTION.definitions.fr!;

const openPage = (options: Parameters<typeof openSurveyPage>[1] = {}) => openSurveyPage(<AgentLayout><AgentSurveysPage /></AgentLayout>, options);
const findLibrary = async () => within(await screen.findByRole("region", { name: "Survey templates" }));
const queryLibrary = () => screen.queryByRole("region", { name: "Survey templates" });
// A row's first button is its template's name, which opens the preview.
const templateNames = () => within(screen.getByRole("region", { name: "Survey templates" })).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("button")[0]!.textContent);
const templateRow = (key: string) => within(document.querySelector<HTMLElement>(`tr[data-template="${key}"]`)!);
const questionCards = (dialog: HTMLElement) => [...dialog.querySelectorAll<HTMLElement>("[data-question]")];

describe("the template library on the Surveys page", () => {
  it("lists the templates under the surveys in use, the business's own kind first, each with what it is for and how long it takes", async () => {
    const api = fakeSurveyApi({ surveys: [VISIT], templates: OFFERED });
    await openPage();
    const library = await findLibrary();
    expect(library.getByRole("heading", { level: 2 }).textContent).toBe("Survey templates");
    expect(library.getByText(surveysCopy.templates.description)).toBeTruthy();
    expect(templateNames()).toEqual(["Showing feedback", "Open house visitors", "After the sale", "Customer satisfaction", "Quick rating", "After a repair"]);
    expect(library.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["Template", "For", "Length", "Actions"]);

    const showing = templateRow("showing_feedback");
    expect(showing.getByText(findSurveyTemplate("showing_feedback")!.summaries.en)).toBeTruthy();
    expect(showing.getByText("Real estate")).toBeTruthy();
    expect(showing.getByText("5 questions · about 2 minutes")).toBeTruthy();
    expect(templateRow("quick_rating").getByText("Any business")).toBeTruthy();
    expect(templateRow("quick_rating").getByText("2 questions · about 1 minute")).toBeTruthy();
    expect(templateRow("after_a_repair").getByText("Property management")).toBeTruthy();
    // Each button names its template, so 21 of them can be told apart.
    expect(library.getAllByRole("button", { name: /^Preview / })).toHaveLength(6);
    expect(library.getAllByRole("button", { name: /^Install / })).toHaveLength(6);

    // The business's own surveys stay the first table.
    expect(within(screen.getAllByRole("table")[0]!).getByRole("link", { name: "Visit survey" })).toBeTruthy();
    expect(api.requests("GET", "/api/surveys/templates").map((call) => call.query.toString())).toEqual(["businessId=business"]);
    // The list has no questions: a template's are read when its preview opens.
    expect(api.calls.filter((call) => call.path.startsWith("/api/surveys/templates/"))).toEqual([]);
  });

  it("shows one kind of business at a time when asked, and has no filter where only one kind is offered", async () => {
    fakeSurveyApi({ surveys: [VISIT], templates: OFFERED });
    await openPage();
    const library = await findLibrary();
    const filter = library.getByRole("combobox", { name: "Kind of business" });
    expect(within(filter).getAllByRole("option").map((option) => option.textContent)).toEqual(["All kinds", "Real estate", "Any business", "Property management"]);
    await userEvent.selectOptions(filter, "Real estate");
    expect(templateNames()).toEqual(["Showing feedback", "Open house visitors", "After the sale"]);
    await userEvent.selectOptions(filter, "All kinds");
    expect(templateNames()).toHaveLength(6);
    cleanup();
    vi.unstubAllGlobals();

    fakeSurveyApi({ surveys: [VISIT], templates: [templateSummary("customer_satisfaction"), templateSummary("quick_rating")] });
    await openPage();
    await findLibrary();
    expect(templateNames()).toEqual(["Customer satisfaction", "Quick rating"]);
    expect(screen.queryByRole("combobox", { name: "Kind of business" })).toBeNull();
  });

  it("shows the rest of the team the library and its previews, without Install", async () => {
    for (const role of ["scheduler", "viewer"]) {
      fakeSurveyApi({ surveys: [VISIT], templates: OFFERED });
      await openPage({ role });
      const library = await findLibrary();
      expect(library.getAllByRole("button", { name: /^Preview / })).toHaveLength(6);
      expect(library.queryAllByRole("button", { name: /^Install / })).toEqual([]);
      expect(screen.queryByRole("button", { name: "New survey" })).toBeNull();
      expect(screen.getByRole("link", { name: "Browse templates" })).toBeTruthy();

      await userEvent.click(library.getByRole("button", { name: "Preview Quick rating" }));
      const dialog = await screen.findByRole("dialog");
      expect(await within(dialog).findByText(findSurveyTemplate("quick_rating")!.definitions.en.opening)).toBeTruthy();
      expect(within(dialog).queryByRole("button", { name: "Install" })).toBeNull();
      cleanup();
      closeSurveyPages();
      vi.unstubAllGlobals();
    }
  });

  it("is left out while it is off, in the archived view, and where the deployment offers no template", async () => {
    switches.templates = false;
    const off = fakeSurveyApi({ surveys: [], templates: OFFERED });
    await openPage();
    expect(await screen.findByText(surveysCopy.table.empty)).toBeTruthy();
    expect(queryLibrary()).toBeNull();
    expect(screen.queryByRole("link", { name: "Browse templates" })).toBeNull();
    // Nothing asks a server whose library is off.
    expect(off.requests("GET", "/api/surveys/templates")).toEqual([]);
    cleanup();
    closeSurveyPages();
    vi.unstubAllGlobals();

    switches.templates = true;
    const none = fakeSurveyApi({ surveys: [], templates: [] });
    await openPage();
    await waitFor(() => expect(none.requests("GET", "/api/surveys/templates")).toHaveLength(1));
    expect(await screen.findByText(surveysCopy.table.empty)).toBeTruthy();
    expect(queryLibrary()).toBeNull();
    expect(screen.queryByRole("link", { name: "Browse templates" })).toBeNull();
    cleanup();
    closeSurveyPages();
    vi.unstubAllGlobals();

    fakeSurveyApi({ surveys: [VISIT], templates: OFFERED });
    await openPage();
    await findLibrary();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Show" }), "Archived");
    expect(await screen.findByText(surveysCopy.table.emptyArchived)).toBeTruthy();
    expect(queryLibrary()).toBeNull();
    expect(screen.queryByRole("link", { name: "Browse templates" })).toBeNull();
  });

  it("is a jump away from the button beside New survey, and an empty list points to it", async () => {
    fakeSurveyApi({ surveys: [], templates: OFFERED });
    await openPage();
    expect(await screen.findByText("No surveys yet. Install a template below, or add an empty survey.")).toBeTruthy();
    const browse = screen.getByRole("link", { name: "Browse templates" });
    expect(browse.getAttribute("href")).toBe("#survey-templates");
    expect(document.getElementById("survey-templates")).toBe(screen.getByRole("region", { name: "Survey templates" }));
    // Beside New survey, in the row above the table.
    expect(browse.parentElement).toBe(screen.getByRole("button", { name: "New survey" }).parentElement);
  });

  it("says the templates couldn't be loaded, and keeps the surveys", async () => {
    fakeSurveyApi({ surveys: [VISIT], templates: OFFERED, reply: (call) => (call.path === "/api/surveys/templates" ? { status: 500, body: { error: "Boom." } } : undefined) });
    await openPage();
    const library = await findLibrary();
    expect(library.getByText(surveysCopy.templates.unavailable)).toBeTruthy();
    expect(library.queryByRole("table")).toBeNull();
    expect(screen.getByRole("link", { name: "Visit survey" })).toBeTruthy();
  });
});

describe("a template's preview", () => {
  it("shows the whole survey as it is heard, in the language the business's calls open in, and another on request", async () => {
    const api = fakeSurveyApi({ surveys: [], templates: OFFERED });
    await openPage();
    await userEvent.click((await findLibrary()).getByRole("button", { name: "Preview Customer satisfaction" }));
    const dialog = await screen.findByRole("dialog");
    const preview = within(dialog);
    expect(preview.getByRole("heading", { name: "Customer satisfaction" })).toBeTruthy();
    expect(preview.getByText(SATISFACTION.summaries.en)).toBeTruthy();
    expect(preview.getByText("Any business · 4 questions · about 2 minutes")).toBeTruthy();

    const en = SATISFACTION.definitions.en;
    expect(await preview.findByText(en.opening)).toBeTruthy();
    expect(preview.getByText(surveysCopy.templates.dialog.notice)).toBeTruthy();
    const cards = questionCards(dialog);
    expect(cards.map((card) => card.dataset.question)).toEqual(en.questions.map((question) => question.key));
    const first = within(cards[0]!);
    expect(first.getByText("Question 1 · Rating from 1 to 5")).toBeTruthy();
    expect(first.getByText(en.questions[0]!.ask)).toBeTruthy();
    expect(first.getByText("1 means very dissatisfied, 5 means very satisfied.")).toBeTruthy();
    expect(first.getByText("Asked again when the answer is unclear.")).toBeTruthy();
    expect(within(cards[1]!).getByText("Question 2 · Open answer")).toBeTruthy();
    expect(within(cards[1]!).queryByText("Asked again when the answer is unclear.")).toBeNull();
    const last = within(cards[3]!);
    expect(last.getByText("Only asked when Overall satisfaction is at most 3.")).toBeTruthy();
    expect(last.getByText(surveysCopy.templates.dialog.consent)).toBeTruthy();
    expect(preview.getByText(en.closing)).toBeTruthy();
    expect(preview.getByText("Instead, when Overall satisfaction is at most 2:")).toBeTruthy();
    expect(preview.getByText(en.closings[0]!.say)).toBeTruthy();

    const language = preview.getByRole<HTMLSelectElement>("combobox", { name: "Language of the survey" });
    expect(language.value).toBe("en");
    expect(within(language).getAllByRole("option").map((option) => option.textContent)).toEqual(["English", "French"]);
    await userEvent.selectOptions(language, "fr");
    expect(await preview.findByText(FRENCH.opening)).toBeTruthy();
    expect(preview.queryByText(en.opening)).toBeNull();
    expect(api.requests("GET", "/api/surveys/templates/customer_satisfaction").map((call) => call.query.toString())).toEqual(["businessId=business", "businessId=business&locale=fr"]);
  });

  it("opens from a template's name too, and starts in French where the business's calls do", async () => {
    fakeSurveyApi({ surveys: [], templates: OFFERED, callLocale: "fr" });
    await openPage();
    await userEvent.click((await findLibrary()).getByRole("button", { name: "Customer satisfaction" }));
    const preview = within(await screen.findByRole("dialog"));
    expect(await preview.findByText(FRENCH.opening)).toBeTruthy();
    expect(preview.getByRole<HTMLSelectElement>("combobox", { name: "Language of the survey" }).value).toBe("fr");
    // The dashboard's own words stay English, and so do the template's name and summary.
    expect(preview.getByRole("heading", { name: "Customer satisfaction" })).toBeTruthy();
    expect(preview.getByText("Question 1 · Rating from 1 to 5")).toBeTruthy();
  });

  it("says a template is no longer offered, without Install, and the list drops it", async () => {
    const offered = [...OFFERED];
    const api = fakeSurveyApi({ surveys: [], templates: offered, reply: (call) => {
      if (call.method !== "GET" || call.path !== "/api/surveys/templates/quick_rating") return undefined;
      offered.splice(offered.findIndex((template) => template.key === "quick_rating"), 1);
      return { status: 404, body: { error: "Survey template not found.", code: "survey_template_not_found" } };
    } });
    await openPage();
    const library = await findLibrary();
    await userEvent.click(library.getByRole("button", { name: "Preview Quick rating" }));
    const preview = within(await screen.findByRole("dialog"));
    expect(await preview.findByText(surveysCopy.templates.errors.gone)).toBeTruthy();
    expect(preview.queryByRole("button", { name: "Install" })).toBeNull();
    await waitFor(() => expect(api.requests("GET", "/api/surveys/templates")).toHaveLength(2));
    await waitFor(() => expect(library.queryByRole("button", { name: "Preview Quick rating" })).toBeNull());
  });
});

describe("installing a template", () => {
  it("takes one click, one request however often it is pressed, and opens the editor on the copy", async () => {
    let release = () => {};
    const api = fakeSurveyApi({ surveys: [], templates: OFFERED, reply: (call) => (call.method === "POST" ? new Promise((resolve) => { release = () => resolve(undefined); }) : undefined) });
    await openPage();
    const library = await findLibrary();
    const install = library.getByRole("button", { name: "Install Customer satisfaction" });
    await userEvent.click(install);
    await waitFor(() => expect(install.getAttribute("aria-busy")).toBe("true"));
    await userEvent.click(install);
    // One install at a time: the other buttons wait too.
    expect(library.getByRole("button", { name: "Install Quick rating" }).hasAttribute("disabled")).toBe(true);
    release();

    await waitFor(() => expect(testNavigation.router.push).toHaveBeenCalledWith(`/agent/surveys/${surveyId("e1")}`));
    expect(toast.success).toHaveBeenCalledWith("Installed. This copy is yours: change anything, choose who asks, then publish.");
    const posts = api.requests("POST", "/api/surveys/templates/customer_satisfaction");
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({});
    expect(posts[0]!.query.toString()).toBe("businessId=business");
    // The copy has the template's whole survey, and the list of surveys is read again.
    expect(api.survey(surveyId("e1"))!.draft).toEqual(SATISFACTION.definitions.en);
    await waitFor(() => expect(api.requests("GET", "/api/surveys")).toHaveLength(2));
  });

  it("installs from the preview in the language it shows", async () => {
    const api = fakeSurveyApi({ surveys: [], templates: OFFERED });
    await openPage();
    await userEvent.click((await findLibrary()).getByRole("button", { name: "Preview Customer satisfaction" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Language of the survey" }), "fr");
    await within(dialog).findByText(FRENCH.opening);
    await userEvent.click(within(dialog).getByRole("button", { name: "Install" }));
    await waitFor(() => expect(testNavigation.router.push).toHaveBeenCalledWith(`/agent/surveys/${surveyId("e1")}`));
    expect(api.requests("POST", "/api/surveys/templates/customer_satisfaction").map((call) => call.body)).toEqual([{ locale: "fr" }]);
    expect(api.survey(surveyId("e1"))!.name).toBe(SATISFACTION.names.fr);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says why an install was refused, and keeps the page", async () => {
    const offered = [...OFFERED];
    let refusal: { status: number; body: unknown } = { status: 409, body: { error: "Too many.", code: "survey_limit" } };
    const api = fakeSurveyApi({ surveys: [], templates: offered, reply: (call) => (call.method === "POST" ? refusal : undefined) });
    await openPage();
    const library = await findLibrary();
    await userEvent.click(library.getByRole("button", { name: "Install Customer satisfaction" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A business can keep up to 50 surveys. Archive one to add another."));

    refusal = { status: 500, body: { error: "Boom." } };
    await userEvent.click(library.getByRole("button", { name: "Install Customer satisfaction" }));
    await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith(surveysCopy.templates.errors.install));

    // Withdrawn since the page read the list: the list is read again without it.
    refusal = { status: 404, body: { error: "Survey template not found.", code: "survey_template_not_found" } };
    offered.splice(offered.findIndex((template) => template.key === "customer_satisfaction"), 1);
    await userEvent.click(library.getByRole("button", { name: "Install Customer satisfaction" }));
    await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith(surveysCopy.templates.errors.gone));
    await waitFor(() => expect(library.queryByRole("button", { name: "Install Customer satisfaction" })).toBeNull());
    expect(api.requests("GET", "/api/surveys/templates")).toHaveLength(2);
    expect(testNavigation.router.push).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
