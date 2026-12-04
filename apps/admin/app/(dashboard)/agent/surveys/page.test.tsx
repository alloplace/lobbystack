// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import agent from "../../../../public/locales/en/agent.json";
import receptionistsCopy from "../../../../public/locales/en/receptionists.json";
import surveysCopy from "../../../../public/locales/en/surveys.json";
import { closeSurveyPages, openSurveyPage } from "@/components/surveys/survey-page-testing";
import { fakeSurveyApi, receptionist, surveyDetail, surveyId, surveyVersion, visitDraft } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../layout";
import AgentSurveysPage from "./page";

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
// The template library is off, as on a deployment that never set SURVEY_TEMPLATES_ENABLED: template-library.test.tsx has it on.
vi.mock("@lobbystack/domain", () => ({ isSurveyTemplatesEnabled: () => false }));

beforeEach(() => { testNavigation.reset("/agent/surveys"); });
afterEach(() => {
  cleanup();
  closeSurveyPages();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const FRONT_DESK = receptionist("Front desk", { isDefault: true });
const SURVEY_LINE = receptionist("Survey line");

const VISIT = surveyDetail("a1", "Visit survey", { draft: visitDraft(), status: "active", currentVersion: surveyVersion(2), unpublishedChanges: true, receptionistIds: [SURVEY_LINE.id] });
const WAITLIST = surveyDetail("a2", "Waitlist survey", { draft: visitDraft(), status: "active", currentVersion: surveyVersion(1) });
const EXIT = surveyDetail("a3", "Exit survey", { draft: visitDraft(), status: "paused", currentVersion: surveyVersion(4) });
const IDEAS = surveyDetail("a4", "Ideas", { draft: { ...visitDraft(), questions: visitDraft().questions.slice(0, 1), closings: [] } });
const OLD = surveyDetail("a5", "Old survey", { draft: visitDraft(), status: "archived", currentVersion: surveyVersion(3), archivedAt: "2026-11-25T12:00:00Z" });
const ABANDONED = surveyDetail("a6", "Abandoned draft", { status: "archived", archivedAt: "2026-11-25T12:00:00Z" });
const ALL = [VISIT, WAITLIST, EXIT, IDEAS, OLD, ABANDONED];

const openPage = (options: Parameters<typeof openSurveyPage>[1] = {}) => openSurveyPage(<AgentLayout><AgentSurveysPage /></AgentLayout>, options);

const rowOf = (name: string) => screen.getByRole("link", { name }).closest("tr")!;
// A row's first link is its survey's name. A published survey's row has a second one, to its results.
const names = () => screen.getAllByRole("row").slice(1).map((row) => within(row).queryAllByRole("link")[0]?.textContent);
async function openMenu(name: string) {
  await userEvent.click(await screen.findByRole("button", { name: `More options for ${name}` }));
  return await screen.findByRole("menu");
}
const items = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((item) => item.textContent);

describe("the Surveys page at /agent/surveys", () => {
  it("opens under its own title with what each survey is doing, who runs it and what was published", async () => {
    const api = fakeSurveyApi({ surveys: ALL, receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openPage();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Surveys");
    await screen.findByRole("link", { name: "Visit survey" });
    expect(names()).toEqual(["Visit survey", "Waitlist survey", "Exit survey", "Ideas"]);

    const visit = within(rowOf("Visit survey"));
    expect(visit.getByRole("link", { name: "Visit survey" }).getAttribute("href")).toBe(`/agent/surveys/${VISIT.id}`);
    expect(visit.getByText("3 questions")).toBeTruthy();
    expect(visit.getByText("Running")).toBeTruthy();
    expect(await visit.findByText("Survey line")).toBeTruthy();
    expect(visit.getByText("Version 2, Nov 20, 2026")).toBeTruthy();
    expect(visit.getByText("Unpublished changes")).toBeTruthy();
    // A published survey links to its results, under a name that says whose they are.
    expect(visit.getByRole("link", { name: "Results: Visit survey" }).getAttribute("href")).toBe(`/agent/surveys/${VISIT.id}/results`);
    expect(visit.getByRole("link", { name: "Results: Visit survey" }).textContent).toBe("Results");

    const waitlist = within(rowOf("Waitlist survey"));
    expect(waitlist.getByText("No receptionist")).toBeTruthy();
    expect(waitlist.getByText("None chosen")).toBeTruthy();
    expect(waitlist.queryByText("Unpublished changes")).toBeNull();
    expect(within(rowOf("Exit survey")).getByText("Paused")).toBeTruthy();

    const ideas = within(rowOf("Ideas"));
    expect(ideas.getByText("1 question")).toBeTruthy();
    expect(ideas.getByText("Draft")).toBeTruthy();
    expect(ideas.getByText("Not published yet")).toBeTruthy();
    // Nobody was asked a survey that was never published, so it has no results to open.
    expect(ideas.getAllByRole("link")).toHaveLength(1);
    expect(api.requests("GET", "/api/surveys").map((call) => call.query.toString())).toEqual(["businessId=business"]);
  });

  it("says how many receptionists run a survey until their names are read, never that the default one does", async () => {
    fakeSurveyApi({ surveys: [VISIT], receptionists: [] });
    await openPage();
    await screen.findByRole("link", { name: "Visit survey" });
    expect(within(rowOf("Visit survey")).getByText("1 receptionist")).toBeTruthy();
    expect(screen.queryByText(receptionistsCopy.names.defaultOnly)).toBeNull();
  });

  it("lists the archived surveys instead when asked, each with the day it was archived", async () => {
    const api = fakeSurveyApi({ surveys: ALL, receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openPage();
    await screen.findByRole("link", { name: "Visit survey" });
    await userEvent.selectOptions(screen.getByLabelText("Show"), "Archived");
    await screen.findByRole("link", { name: "Old survey" });
    expect(names()).toEqual(["Old survey", "Abandoned draft"]);
    const old = within(rowOf("Old survey"));
    expect(old.getByText("Archived")).toBeTruthy();
    expect(old.getByText("Archived Nov 25, 2026")).toBeTruthy();
    expect(old.getByText("None")).toBeTruthy();
    // An archived survey keeps its responses, and its results stay a link away.
    expect(old.getByRole("link", { name: "Results: Old survey" }).getAttribute("href")).toBe(`/agent/surveys/${OLD.id}/results`);
    expect(within(rowOf("Abandoned draft")).getAllByRole("link")).toHaveLength(1);
    expect(api.requests("GET", "/api/surveys").at(-1)!.query.toString()).toBe("businessId=business&view=archived");
  });

  it("offers each survey what its state allows", async () => {
    fakeSurveyApi({ surveys: ALL });
    await openPage();
    expect(items(await openMenu("Visit survey"))).toEqual(["Edit", "Pause", "Archive"]);
    await userEvent.keyboard("{Escape}");
    expect(items(await openMenu("Exit survey"))).toEqual(["Edit", "Resume", "Archive"]);
    await userEvent.keyboard("{Escape}");
    // A draft was never published, so it can be deleted; a published survey is archived instead.
    expect(items(await openMenu("Ideas"))).toEqual(["Edit", "Archive", "Delete"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.selectOptions(screen.getByLabelText("Show"), "Archived");
    expect(items(await openMenu("Old survey"))).toEqual(["Restore"]);
    await userEvent.keyboard("{Escape}");
    expect(items(await openMenu("Abandoned draft"))).toEqual(["Restore", "Delete"]);
  });

  it("opens the editor from the menu", async () => {
    fakeSurveyApi({ surveys: ALL });
    await openPage();
    await userEvent.click(within(await openMenu("Visit survey")).getByRole("menuitem", { name: "Edit" }));
    expect(testNavigation.router.push).toHaveBeenCalledWith(`/agent/surveys/${VISIT.id}`);
  });

  it("pauses and resumes a survey, and reads the list again", async () => {
    const api = fakeSurveyApi({ surveys: ALL });
    await openPage();
    await userEvent.click(within(await openMenu("Visit survey")).getByRole("menuitem", { name: "Pause" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey paused. Its receptionists answer as usual."));
    expect(api.requests("POST", `/api/surveys/${VISIT.id}`).map((call) => call.body)).toEqual([{ action: "pause" }]);
    expect(api.requests("POST", `/api/surveys/${VISIT.id}`)[0]!.query.toString()).toBe("businessId=business");
    await waitFor(() => expect(within(rowOf("Visit survey")).getByText("Paused")).toBeTruthy());

    await userEvent.click(within(await openMenu("Visit survey")).getByRole("menuitem", { name: "Resume" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey runs again."));
    await waitFor(() => expect(within(rowOf("Visit survey")).getByText("Running")).toBeTruthy());
  });

  it("archives a survey only after its owner confirms", async () => {
    const api = fakeSurveyApi({ surveys: ALL });
    await openPage();
    await userEvent.click(within(await openMenu("Visit survey")).getByRole("menuitem", { name: "Archive" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Archive Visit survey?")).toBeTruthy();
    expect(within(dialog).getByText(surveysCopy.archive.description)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.requests("POST", `/api/surveys/${VISIT.id}`)).toEqual([]);

    await userEvent.click(within(await openMenu("Visit survey")).getByRole("menuitem", { name: "Archive" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Visit survey archived."));
    expect(api.requests("POST", `/api/surveys/${VISIT.id}`).map((call) => call.body)).toEqual([{ action: "archive" }]);
    await waitFor(() => expect(screen.queryByRole("link", { name: "Visit survey" })).toBeNull());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("restores an archived survey paused, and one that was never published as a draft", async () => {
    const api = fakeSurveyApi({ surveys: ALL });
    await openPage();
    await userEvent.selectOptions(await screen.findByLabelText("Show"), "Archived");
    await userEvent.click(within(await openMenu("Old survey")).getByRole("menuitem", { name: "Restore" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Old survey restored, paused. Choose its receptionists, then resume it."));
    expect(api.requests("POST", `/api/surveys/${OLD.id}`).map((call) => call.body)).toEqual([{ action: "restore" }]);
    await waitFor(() => expect(screen.queryByRole("link", { name: "Old survey" })).toBeNull());
    await userEvent.click(within(await openMenu("Abandoned draft")).getByRole("menuitem", { name: "Restore" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Abandoned draft restored as a draft."));
    await screen.findByText("No archived surveys.");
  });

  it("deletes a survey that was never published, after its owner confirms", async () => {
    const api = fakeSurveyApi({ surveys: ALL });
    await openPage();
    await userEvent.click(within(await openMenu("Ideas")).getByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Delete Ideas?")).toBeTruthy();
    expect(api.requests("DELETE", `/api/surveys/${IDEAS.id}`)).toEqual([]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ideas deleted."));
    expect(api.requests("DELETE", `/api/surveys/${IDEAS.id}`).map((call) => call.query.toString())).toEqual(["businessId=business"]);
    await waitFor(() => expect(screen.queryByRole("link", { name: "Ideas" })).toBeNull());
  });

  it("says why a change was refused, in the page's words, and keeps the question open", async () => {
    fakeSurveyApi({ surveys: ALL, reply: (call) => (call.method === "POST" && call.body?.action === "archive" ? { status: 409, body: { error: "Archived already.", code: "survey_archived" } } : undefined) });
    await openPage();
    await userEvent.click(within(await openMenu("Visit survey")).getByRole("menuitem", { name: "Archive" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(surveysCopy.errors.archived));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("adds a survey by its name and opens the editor on it", async () => {
    const api = fakeSurveyApi({ surveys: [] });
    await openPage();
    expect(await screen.findByText("No surveys yet. Add one to start asking your questions.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "New survey" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "New survey" })).toBeTruthy();

    await userEvent.click(within(dialog).getByRole("button", { name: "Add survey" }));
    expect(within(dialog).getByRole("alert").textContent).toBe("Give the survey a name.");
    expect(api.requests("POST", "/api/surveys")).toEqual([]);

    await userEvent.type(within(dialog).getByLabelText("Name"), "  Visit   survey ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add survey" }));
    await waitFor(() => expect(testNavigation.router.push).toHaveBeenCalledWith(`/agent/surveys/${surveyId("c1")}`));
    const [created] = api.requests("POST", "/api/surveys");
    expect(created!.body).toEqual({ name: "Visit survey" });
    expect(created!.query.toString()).toBe("businessId=business");
  });

  it("keeps the dialog open with the reason when a survey can't be added", async () => {
    fakeSurveyApi({ surveys: [], reply: (call) => (call.method === "POST" ? { status: 409, body: { error: "Too many.", code: "survey_limit" } } : undefined) });
    await openPage();
    await userEvent.click(await screen.findByRole("button", { name: "New survey" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Name"), "One too many{Enter}");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A business can keep up to 50 surveys. Archive one to add another."));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(testNavigation.router.push).not.toHaveBeenCalled();
  });

  it("shows the rest of the team the surveys without the buttons that change them", async () => {
    for (const role of ["scheduler", "viewer"]) {
      fakeSurveyApi({ surveys: ALL, receptionists: [FRONT_DESK, SURVEY_LINE] });
      await openPage({ role });
      expect((await screen.findByRole("link", { name: "Visit survey" })).getAttribute("href")).toBe(`/agent/surveys/${VISIT.id}`);
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.getAllByRole("columnheader")).toHaveLength(4);
      cleanup();
      vi.unstubAllGlobals();
    }
    fakeSurveyApi({ surveys: [] });
    await openPage({ role: "viewer" });
    expect(await screen.findByText("No surveys yet. An owner or admin of the business can add one.")).toBeTruthy();
  });

  it("asks only for the active business's surveys", async () => {
    const api = fakeSurveyApi({ surveys: [VISIT] });
    await openPage({ businesses: [{ businessId: "other", name: "Other", slug: "other", active: false, role: "business_owner" }, { businessId: "business", name: "Clinic", slug: "clinic", active: true, role: "viewer" }] });
    await screen.findByRole("link", { name: "Visit survey" });
    expect(api.calls.map((call) => `${call.path}?${call.query.toString()}`).sort()).toEqual(["/api/receptionists/choices?businessId=business", "/api/surveys?businessId=business"]);
  });

  it("says the surveys couldn't be loaded when the server fails", async () => {
    fakeSurveyApi({ reply: (call) => (call.path === "/api/surveys" ? { status: 500, body: { error: "Boom." } } : undefined) });
    await openPage();
    expect(await screen.findByText(surveysCopy.page.unavailable)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("says there's no business yet instead of listing surveys", async () => {
    const api = fakeSurveyApi();
    await openPage({ businesses: [] });
    expect(screen.getByText(agent.empty.description)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(api.calls).toEqual([]);
  });
});
