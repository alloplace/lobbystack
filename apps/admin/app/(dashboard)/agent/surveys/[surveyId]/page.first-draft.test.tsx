// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { emptySurveyDefinition, type SurveyDefinition } from "@lobbystack/shared";

import { closeSurveyPages, openSurveyPage } from "@/components/surveys/survey-page-testing";
import type { SurveyDetail } from "@/components/surveys/survey-queries";
import { fakeSurveyApi, surveyDetail, surveyId, surveyVersion, visitDraft, type SurveyApiCall } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../../layout";
import AgentSurveyEditorPage from "./page";

// The survey editor's first draft written by AI: who is offered one, what is
// sent, how the draft lands in the editor and what its owner is told when
// none comes back. The rest of the editor is in page.test.tsx and
// page.questions.test.tsx.

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => {
  cleanup();
  closeSurveyPages();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const ID = surveyId("b1");
const PATH = `/api/surveys/${ID}`;
const FIRST_DRAFT = "/api/surveys/first-draft";
const WORDS = "We are a dental clinic. After a visit we want to know whether people would recommend us, and why.";

/** What the server makes of a model's proposal for those words. */
const written = (): SurveyDefinition => ({
  ...emptySurveyDefinition(),
  purpose: "To hear how your visit went",
  opening: "Thanks for taking our short visit survey.",
  audience: "Our team",
  closing: "That's everything. Thank you for your time.",
  maxMinutes: 1,
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true },
    { key: "main_reason", label: "Main reason", ask: "What is the main reason for your score?", type: "text", required: false },
  ],
});

type Reply = { status: number; body: unknown };
/** The surveys API with one survey, which answers a request for a first draft as the test says. */
function api(survey: SurveyDetail, answer: (call: SurveyApiCall) => Reply | Promise<Reply> = () => ({ status: 200, body: { draft: written(), omitted: 0 } })) {
  return fakeSurveyApi({ surveys: [survey], reply: (call) => (call.path === FIRST_DRAFT ? answer(call) : undefined) });
}
const newSurvey = (values: Partial<SurveyDetail> = {}) => surveyDetail("b1", "Visit survey", values);

async function openEditor(options: Parameters<typeof openSurveyPage>[1] = {}) {
  testNavigation.reset(`/agent/surveys/${ID}`);
  await openSurveyPage(<AgentLayout>{await AgentSurveyEditorPage({ params: Promise.resolve({ surveyId: ID }) })}</AgentLayout>, options);
  await screen.findByRole("heading", { level: 2, name: "Visit survey" });
}

const field = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement;
const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const offer = () => screen.queryByRole("button", { name: "Write a draft" });
const dialog = () => screen.findByRole("dialog", { name: "Write a first draft" });
const words = (scope: HTMLElement) => within(scope).getByRole("textbox", { name: "What should the survey ask about?" }) as HTMLTextAreaElement;
const alerts = (scope: HTMLElement) => within(scope).queryAllByRole("alert").map((alert) => alert.textContent);
/** The questions in the editor by their short names, also while the dialog is open in front of them. */
const shortNames = () => screen.getAllByRole("textbox", { name: "Short name", hidden: true }).map((input) => (input as HTMLInputElement).value);
/** Opens the dialog, writes the description and gives the dialog. */
async function describe_(text: string): Promise<HTMLElement> {
  await userEvent.click(offer()!);
  const open = await dialog();
  fill(words(open), text);
  return open;
}
const write = (scope: HTMLElement) => userEvent.click(within(scope).getByRole("button", { name: "Write draft" }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("who is offered a first draft", () => {
  it("offers one above the fields of a survey that was never published", async () => {
    api(newSurvey());
    await openEditor();
    expect(screen.getByText("Start with a first draft")).toBeTruthy();
    expect(screen.getByText("Say what you want to learn, or paste the questions you already ask, and AI writes a draft for you to change.")).toBeTruthy();
    expect(offer()).toBeTruthy();
    // The card comes before the survey's own fields.
    expect(offer()!.compareDocumentPosition(field("Name")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Nothing is asked for until its owner opens the dialog.
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("still offers one for a draft that has questions, and says what the new draft replaces", async () => {
    api(newSurvey({ draft: visitDraft() }));
    await openEditor();
    await userEvent.click(offer()!);
    expect(within(await dialog()).getByRole("note").textContent).toBe("The new draft takes the place of the wording, questions and closings by answer that are in the editor now. The survey's name and who asks it stay.");
  });

  it("warns of nothing to replace in an empty draft", async () => {
    api(newSurvey());
    await openEditor();
    await userEvent.click(offer()!);
    expect(within(await dialog()).queryByRole("note")).toBeNull();
  });

  it("offers none for a survey conversations already answer, whose questions keep their names", async () => {
    api(newSurvey({ draft: visitDraft(), status: "active", currentVersion: surveyVersion(1) }));
    await openEditor();
    expect(offer()).toBeNull();
    expect(screen.queryByText("Start with a first draft")).toBeNull();
  });

  it("offers none to someone who can't change the survey, nor for an archived one", async () => {
    api(newSurvey());
    await openEditor({ role: "scheduler" });
    expect(offer()).toBeNull();
    cleanup();
    closeSurveyPages();
    api(newSurvey({ status: "archived", archivedAt: "2026-11-25T12:00:00Z" }));
    await openEditor();
    expect(offer()).toBeNull();
  });
});

describe("writing a first draft", () => {
  it("sends the owner's words with the survey's name, and puts the draft into the editor without saving it", async () => {
    const surveys = api(newSurvey());
    await openEditor();
    fill(field("Name"), "  Dental   visit ");
    const open = await describe_(`  ${WORDS}\n\n\n\nThanks!  `);
    await write(open);
    await closed();

    const [request] = surveys.requests("POST", FIRST_DRAFT);
    expect(request!.query.get("businessId")).toBe("business");
    expect(request!.body).toEqual({ source: `${WORDS}\n\nThanks!`, name: "Dental visit" });
    // The draft is in the fields.
    expect(field("What the survey is for").value).toBe("To hear how your visit went");
    expect(field("Opening").value).toBe("Thanks for taking our short visit survey.");
    expect(field("Closing").value).toBe("That's everything. Thank you for your time.");
    expect(field("Who reads the answers").value).toBe("Our team");
    expect(shortNames()).toEqual(["Recommend", "Main reason"]);
    expect(toast.success).toHaveBeenCalledWith("The draft is in the editor. Read it through, then save.");
    // Nothing was saved: that is its owner's to do.
    expect(surveys.calls.filter((call) => call.method !== "GET").map((call) => call.path)).toEqual([FIRST_DRAFT]);
    expect(surveys.survey(ID)!.draft.questions).toEqual([]);

    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[0]!);
    await waitFor(() => expect(surveys.requests("PATCH", PATH)).toHaveLength(1));
    expect(surveys.requests("PATCH", PATH)[0]!.body).toMatchObject({ name: "Dental visit", draft: written() });
  });

  it("replaces the wording, questions and closings of the draft in the editor, and keeps who asks and the days", async () => {
    const surveys = api(newSurvey({ draft: visitDraft(), repeatDays: 14 }));
    await openEditor();
    await write(await describe_(WORDS));
    await closed();
    expect(shortNames()).toEqual(["Recommend", "Main reason"]);
    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[0]!);
    await waitFor(() => expect(surveys.requests("PATCH", PATH)).toHaveLength(1));
    const patch = surveys.requests("PATCH", PATH)[0]!.body!;
    expect(patch.draft).toEqual(written());
    // Only the draft changed.
    expect(Object.keys(patch).sort()).toEqual(["draft", "draftRevision"]);
  });

  it("says how many proposed questions a survey had no room for", async () => {
    let omitted = 3;
    api(newSurvey(), () => ({ status: 200, body: { draft: written(), omitted } }));
    await openEditor();
    await write(await describe_(WORDS));
    await closed();
    expect(toast.success).toHaveBeenLastCalledWith("The draft is in the editor. 3 more questions were left out, because a survey can have up to 20.");
    omitted = 1;
    await userEvent.click(offer()!);
    await write(await dialog());
    await closed();
    expect(toast.success).toHaveBeenLastCalledWith("The draft is in the editor. 1 more question was left out, because a survey can have up to 20.");
  });

  it("keeps what was written for another try, while the page is open", async () => {
    api(newSurvey());
    await openEditor();
    const open = await describe_(WORDS);
    await userEvent.click(within(open).getByRole("button", { name: "Cancel" }));
    await closed();
    await userEvent.click(offer()!);
    expect(words(await dialog()).value).toBe(WORDS);
  });
});

describe("what a first draft is not written for", () => {
  it("asks for a sentence before it sends anything, and only once its owner asks for a draft", async () => {
    const surveys = api(newSurvey());
    await openEditor();
    const open = await describe_("Hi");
    expect(alerts(open)).toEqual([]);
    await write(open);
    expect(alerts(open)).toEqual(["Say what the survey should ask about, in a sentence or more."]);
    expect(words(open).getAttribute("aria-invalid")).toBe("true");
    expect(surveys.requests("POST", FIRST_DRAFT)).toEqual([]);
    // A sentence is enough.
    fill(words(open), WORDS);
    expect(alerts(open)).toEqual([]);
  });

  it("says at once that a text is too long, and sends none of it", async () => {
    const surveys = api(newSurvey());
    await openEditor();
    const open = await describe_("x".repeat(6_001));
    expect(alerts(open)).toEqual(["This can be up to 6,000 characters long. Shorten it."]);
    await write(open);
    expect(surveys.requests("POST", FIRST_DRAFT)).toEqual([]);
    fill(words(open), "x".repeat(6_000));
    expect(alerts(open)).toEqual([]);
  });

  it.each([
    [{ status: 422, body: { error: "Nothing to ask about was found.", code: "survey_first_draft_empty" } }, "Nothing to ask about was found in what you wrote. Say what you want to learn, or list your questions."],
    [{ status: 429, body: { error: "Too many first drafts were asked for.", code: "survey_first_draft_rate_limited" } }, "Many drafts were asked for in a short time. Try again later, or write the survey yourself."],
    [{ status: 503, body: { error: "No AI model is set up to write a draft.", code: "ai_provider_unavailable" } }, "A draft can't be written right now. You can still write the survey yourself."],
    [{ status: 502, body: { error: "A draft couldn't be written. Try again.", code: "survey_first_draft_failed", errorId: "err_123" } }, "That didn't work. Try again in a moment. Error ID: err_123"],
    [{ status: 500, body: { error: "Request failed." } }, "That didn't work. Try again in a moment."],
  ])("says why no draft came back (%j), and keeps the words and the editor as they were", async (reply, sentence) => {
    const surveys = api(newSurvey({ draft: visitDraft() }), () => reply);
    await openEditor();
    const open = await describe_(WORDS);
    await write(open);
    await waitFor(() => expect(alerts(open)).toEqual([sentence]));
    // The words aren't at fault, so their field isn't marked.
    expect(words(open).getAttribute("aria-invalid")).toBeNull();
    expect(words(open).value).toBe(WORDS);
    expect(shortNames()).toEqual(["Recommend", "What went wrong", "Visit type"]);
    expect(toast.success).not.toHaveBeenCalled();
    // The sentence goes once the words change, and the next try is sent.
    fill(words(open), `${WORDS} And how long they waited.`);
    expect(alerts(open)).toEqual([]);
    await write(open);
    await waitFor(() => expect(surveys.requests("POST", FIRST_DRAFT)).toHaveLength(2));
  });
});

describe("waiting for a first draft", () => {
  /** A request for a first draft that is answered when the test says. */
  function pending() {
    let answer!: (reply: Reply) => void;
    const reply = new Promise<Reply>((resolve) => { answer = resolve; });
    return { reply, answer };
  }
  const signal = () => vi.mocked(fetch).mock.calls.find(([url]) => String(url).startsWith(FIRST_DRAFT))?.[1]?.signal as AbortSignal;

  it("says that it takes a while, takes no second request, and stays open when Escape is pressed", async () => {
    const wait = pending();
    const surveys = api(newSurvey(), () => wait.reply);
    await openEditor();
    const open = await describe_(WORDS);
    await write(open);
    const busy = await within(open).findByRole("button", { name: "Writing the draft" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(within(open).getByText("This can take up to a minute.")).toBeTruthy();
    expect(words(open).readOnly).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeTruthy();
    expect(signal().aborted).toBe(false);

    wait.answer({ status: 200, body: { draft: written(), omitted: 0 } });
    await closed();
    expect(surveys.requests("POST", FIRST_DRAFT)).toHaveLength(1);
    expect(shortNames()).toEqual(["Recommend", "Main reason"]);
  });

  it("stops the request when its owner cancels, and leaves the editor as it was even if a draft still arrives", async () => {
    const wait = pending();
    api(newSurvey({ draft: visitDraft() }), () => wait.reply);
    await openEditor();
    const open = await describe_(WORDS);
    await write(open);
    await within(open).findByRole("button", { name: "Writing the draft" });
    await userEvent.click(within(open).getByRole("button", { name: "Cancel" }));
    await closed();
    expect(signal().aborted).toBe(true);

    wait.answer({ status: 200, body: { draft: written(), omitted: 0 } });
    await waitFor(() => expect(vi.mocked(fetch).mock.results.at(-1)?.type).toBe("return"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(shortNames()).toEqual(["Recommend", "What went wrong", "Visit type"]);
    expect(toast.success).not.toHaveBeenCalled();
    // The next draft can be asked for at once.
    await userEvent.click(offer()!);
    const again = await dialog();
    expect(alerts(again)).toEqual([]);
    expect((within(again).getByRole("button", { name: "Write draft" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("stops the request when the page is left", async () => {
    const wait = pending();
    api(newSurvey(), () => wait.reply);
    await openEditor();
    await write(await describe_(WORDS));
    await waitFor(() => expect(signal()).toBeTruthy());
    cleanup();
    expect(signal().aborted).toBe(true);
  });
});
