// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SURVEY_MAX_CHOICES, SURVEY_MAX_QUESTIONS, type SurveyDefinition } from "@lobbystack/shared";

import receptionistsCopy from "../../../../../public/locales/en/receptionists.json";
import { closeSurveyPages, openSurveyPage } from "@/components/surveys/survey-page-testing";
import type { SurveyDetail } from "@/components/surveys/survey-queries";
import { fakeSurveyApi, receptionist, surveyDetail, surveyId, surveyVersion, visitDraft } from "@/components/surveys/survey-testing";
import { testNavigation } from "@/lib/navigation-testing";
import AgentLayout from "../../layout";
import AgentSurveyEditorPage from "./page";

// The survey editor's questions, their conditions and choices, and who asks
// them. Opening, saving, publishing and the survey's state are in page.test.tsx.

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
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
const CALLBACKS = receptionist("Callbacks");
const ID = surveyId("b1");
const PATH = `/api/surveys/${ID}`;

const draftSurvey = (values: Partial<SurveyDetail> = {}) => surveyDetail("b1", "Visit survey", { draft: visitDraft(), ...values });
/** Another survey of the business, running on the callbacks receptionist. */
const WAITLIST = surveyDetail("b2", "Waitlist survey", { draft: visitDraft(), status: "active", currentVersion: surveyVersion(1), receptionistIds: [CALLBACKS.id] });

async function openEditor(options: Parameters<typeof openSurveyPage>[1] = {}) {
  testNavigation.reset(`/agent/surveys/${ID}`);
  await openSurveyPage(<AgentLayout>{await AgentSurveyEditorPage({ params: Promise.resolve({ surveyId: ID }) })}</AgentLayout>, options);
  await screen.findByRole("heading", { level: 2, name: "Visit survey" });
}

type Api = ReturnType<typeof fakeSurveyApi>;
/** Saves the draft and gives it as it was sent. */
async function saved(api: Api): Promise<SurveyDefinition> {
  const before = api.requests("PATCH", PATH).length;
  await userEvent.click(screen.getAllByRole("button", { name: "Save" })[0]!);
  await waitFor(() => expect(api.requests("PATCH", PATH)).toHaveLength(before + 1));
  return api.requests("PATCH", PATH).at(-1)!.body!.draft as SurveyDefinition;
}

const question = (number: number) => within(screen.getByRole("listitem", { name: `Question ${number}` }));
const closing = (number: number) => within(screen.getByRole("listitem", { name: `Closing ${number}` }));
type Scope = ReturnType<typeof within>;
const text = (scope: Scope, name: string) => scope.getByRole("textbox", { name }) as HTMLInputElement;
const select = (scope: Scope, name: string) => scope.getByRole("combobox", { name }) as HTMLSelectElement;
const chosen = (scope: Scope, name: string) => select(scope, name).selectedOptions[0]?.textContent;
const toggle = (scope: Scope, name: string) => scope.getByRole("switch", { name }) as HTMLButtonElement;
const isOff = (control: HTMLElement) => (control as HTMLButtonElement).disabled === true || control.getAttribute("aria-disabled") === "true" || control.hasAttribute("data-disabled");
const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const shortNames = () => screen.getAllByRole("textbox", { name: "Short name" }).map((input) => (input as HTMLInputElement).value);
const toFinish = () => within(screen.getByRole("region")).getAllByRole("listitem").map((line) => line.textContent);
const alerts = () => screen.queryAllByRole("alert").map((alert) => alert.textContent);
/** The row under the questions that adds one: its type, then the button. */
async function addQuestion(type: string) {
  await userEvent.selectOptions(screen.getAllByRole("combobox", { name: "Type of answer" }).at(-1)!, type);
  await userEvent.click(screen.getByRole("button", { name: "Add question" }));
}

describe("a survey's questions", () => {
  it("adds a question of the chosen type, and names its answers after its short name", async () => {
    const api = fakeSurveyApi({ surveys: [surveyDetail("b1", "Visit survey")] });
    await openEditor();
    await addQuestion("Score from 0 to 10");
    const card = question(1);
    expect(screen.queryByText("No questions yet.")).toBeNull();
    // A score is the one question everybody is asked, so it starts as one that is asked again.
    expect(toggle(card, "Ask again when the answer is unclear").getAttribute("aria-checked")).toBe("true");
    await userEvent.type(text(card, "Short name"), "Would recommend");
    fill(text(card, "Question"), "From 0 to 10, how likely are you to recommend us?");
    fill(text(card, "What 0 means"), "not at all likely");
    expect((await saved(api)).questions).toEqual([{ key: "would_recommend", label: "Would recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true, lowLabel: "not at all likely" }]);
  });

  it("starts a choice question with two choices to name", async () => {
    const api = fakeSurveyApi({ surveys: [surveyDetail("b1", "Visit survey")] });
    await openEditor();
    await addQuestion("One choice");
    const card = question(1);
    fill(text(card, "Short name"), "Visit type");
    fill(text(card, "Question"), "Was it a check-up or a treatment?");
    fill(text(card, "Question 1, choice 1"), "Check-up");
    fill(text(card, "Question 1, choice 2"), "Treatment");
    // A question keeps at least two choices.
    expect(card.getAllByRole("button", { name: /^Remove choice/ }).every(isOff)).toBe(true);
    expect((await saved(api)).questions).toEqual([{
      key: "visit_type", label: "Visit type", ask: "Was it a check-up or a treatment?", type: "single_choice", required: false,
      choices: [{ key: "check_up", label: "Check-up", synonyms: [] }, { key: "treatment", label: "Treatment", synonyms: [] }],
    }]);
  });

  it("lets a question's key follow its short name until the survey is published, its conditions with it", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    fill(text(question(1), "Short name"), "Score");
    const draft = await saved(api);
    expect(draft.questions.map((entry) => entry.key)).toEqual(["score", "what_went_wrong", "visit_type"]);
    expect(draft.questions[1]!.onlyIf).toEqual({ question: "score", operator: "at_most", value: 6 });
    expect(draft.closings[0]!.when).toEqual({ question: "score", operator: "at_most", value: 6 });
  });

  it("keeps the key of a question conversations already answer, and never gives it to a new one", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey({ status: "active", currentVersion: surveyVersion(2) })] });
    await openEditor();
    fill(text(question(1), "Short name"), "Likely to recommend");
    await userEvent.click(screen.getByRole("button", { name: "Remove question 3" }));
    await addQuestion("One choice");
    fill(text(question(3), "Short name"), "Visit type");
    fill(text(question(3), "Question 3, choice 1"), "Check-up");
    const draft = await saved(api);
    expect(draft.questions.map((entry) => [entry.key, entry.label])).toEqual([["recommend", "Likely to recommend"], ["what_went_wrong", "What went wrong"], ["visit_type_2", "Visit type"]]);
    expect(draft.questions[1]!.onlyIf).toEqual({ question: "recommend", operator: "at_most", value: 6 });
    // The removed question's choices went with it: this is a new choice, whatever it is called.
    expect(draft.questions[2]!.choices![0]).toEqual({ key: "check_up", label: "Check-up", synonyms: [] });
  });

  it("moves a question up and down, and says when one now depends on a later answer", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    expect(isOff(screen.getByRole("button", { name: "Move question 1 up" }))).toBe(true);
    expect(isOff(screen.getByRole("button", { name: "Move question 3 down" }))).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Move question 2 up" }));
    expect(shortNames()).toEqual(["What went wrong", "Recommend", "Visit type"]);
    expect(toFinish()).toEqual(["Question 1, only ask if: This depends on a question that is asked later. Move this question below it."]);
    // The condition still shows the question it names, so nothing looks lost.
    const condition = within(question(1).getByRole("group", { name: "Only ask if" }));
    expect(chosen(condition, "Question")).toBe("Recommend");
    expect(chosen(condition, "Comparison")).toBe("is at most");
    expect(chosen(condition, "Answer")).toBe("6");
    expect(alerts()).toEqual(["This depends on a question that is asked later. Move this question below it."]);

    await userEvent.click(screen.getByRole("button", { name: "Move question 1 down" }));
    expect(shortNames()).toEqual(["Recommend", "What went wrong", "Visit type"]);
    expect(screen.queryByRole("region")).toBeNull();
    // Back where it was, there is nothing to save.
    expect(isOff(screen.getAllByRole("button", { name: "Save" })[0]!)).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Move question 3 up" }));
    expect((await saved(api)).questions.map((entry) => entry.key)).toEqual(["recommend", "visit_type", "what_went_wrong"]);
  });

  it("says what a removed question leaves behind", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    await userEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(shortNames()).toEqual(["What went wrong", "Visit type"]);
    // In the order of the page: the questions, then the closings.
    expect(toFinish()).toEqual([
      "Question 1, only ask if: This depends on a question that was removed. Choose another one.",
      "Closing 1: This depends on a question that was removed. Choose another one.",
    ]);
    expect(chosen(within(question(1).getByRole("group", { name: "Only ask if" })), "Question")).toBe("A question that was removed");
    // Turning the condition off clears it; the closing is removed.
    await userEvent.click(toggle(question(1), "Only ask if"));
    await userEvent.click(screen.getByRole("button", { name: "Remove closing 1" }));
    expect(screen.queryByRole("region")).toBeNull();
    const draft = await saved(api);
    expect(draft.questions.map((entry) => entry.key)).toEqual(["what_went_wrong", "visit_type"]);
    expect("onlyIf" in draft.questions[0]!).toBe(false);
    expect(draft.closings).toEqual([]);
  });

  it("drops what another type has no use for, and points at the conditions that no longer fit", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    await userEvent.selectOptions(select(question(1), "Type of answer"), "Open answer");
    expect(question(1).queryByRole("textbox", { name: "What 0 means" })).toBeNull();
    expect(toFinish()).toEqual([
      "Question 2, only ask if: That question's answers can't be compared this way. Choose another comparison.",
      "Closing 1: That question's answers can't be compared this way. Choose another comparison.",
    ]);
    // The comparison that no longer fits stays in view until another is chosen.
    const condition = within(question(2).getByRole("group", { name: "Only ask if" }));
    expect(chosen(condition, "Comparison")).toBe("is at most");
    await userEvent.selectOptions(select(condition, "Comparison"), "was answered");
    expect(condition.queryByRole("combobox", { name: "Answer" })).toBeNull();
    expect(toFinish()).toEqual(["Closing 1: That question's answers can't be compared this way. Choose another comparison."]);
    await userEvent.selectOptions(select(within(closing(1).getByRole("group", { name: "When" })), "Comparison"), "wasn't answered");
    expect(screen.queryByRole("region")).toBeNull();

    const draft = await saved(api);
    expect(draft.questions[0]).toEqual({ key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "text", required: true });
    expect(draft.questions[1]!.onlyIf).toEqual({ question: "recommend", operator: "answered" });
    expect(draft.closings[0]!.when).toEqual({ question: "recommend", operator: "not_answered" });
  });

  it("takes a number's range and says when it is upside down", async () => {
    const api = fakeSurveyApi({ surveys: [surveyDetail("b1", "Visit survey")] });
    await openEditor();
    await addQuestion("Number");
    const card = question(1);
    fill(text(card, "Short name"), "Party size");
    fill(text(card, "Question"), "How many people came with you?");
    fill(card.getByRole("spinbutton", { name: "Lowest number" }), "8");
    fill(card.getByRole("spinbutton", { name: "Highest number" }), "2");
    expect(alerts()).toEqual(["The lowest number can't be above the highest."]);
    fill(card.getByRole("spinbutton", { name: "Lowest number" }), "");
    expect(alerts()).toEqual([]);
    expect((await saved(api)).questions).toEqual([{ key: "party_size", label: "Party size", ask: "How many people came with you?", type: "number", required: false, max: 2 }]);
  });

  it("offers the keypad, a private answer and the follow-up permission where they apply", async () => {
    const api = fakeSurveyApi({ surveys: [surveyDetail("b1", "Visit survey")] });
    await openEditor();
    await addQuestion("Open answer");
    expect(question(1).queryByRole("switch", { name: "Take the answer on the phone keypad" })).toBeNull();
    expect(question(1).queryByRole("switch", { name: "This question asks whether you may follow up" })).toBeNull();
    await userEvent.click(toggle(question(1), "Don't read the answer back"));

    await addQuestion("Yes or no");
    fill(text(question(2), "Short name"), "May we call");
    await userEvent.click(toggle(question(2), "Take the answer on the phone keypad"));
    await userEvent.click(toggle(question(2), "This question asks whether you may follow up"));
    await userEvent.click(toggle(question(2), "Ask again when the answer is unclear"));
    const draft = await saved(api);
    expect(draft.questions[0]).toEqual({ key: "question", label: "", ask: "", type: "text", required: false, sensitive: true });
    expect(draft.questions[1]).toEqual({ key: "may_we_call", label: "May we call", ask: "", type: "yes_no", required: true, keypad: true, role: "follow_up_consent" });
  });

  it("stops adding questions at the most a survey can have", async () => {
    const questions = Array.from({ length: SURVEY_MAX_QUESTIONS }, (_, index) => ({ key: `q_${index + 1}`, label: `Q ${index + 1}`, ask: `Question ${index + 1}?`, type: "text" as const, required: false }));
    fakeSurveyApi({ surveys: [draftSurvey({ draft: { ...visitDraft(), questions, closings: [] } })] });
    await openEditor();
    expect(isOff(screen.getByRole("button", { name: "Add question" }))).toBe(true);
    expect(screen.getByText(`This survey has all ${SURVEY_MAX_QUESTIONS} questions it can have.`)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(isOff(screen.getByRole("button", { name: "Add question" }))).toBe(false);
  });
});

describe("asking a question only after a certain answer", () => {
  it("has nothing to depend on for the first question", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    expect(isOff(toggle(question(1), "Only ask if"))).toBe(true);
    expect(question(1).getByText("This is the first question, so there is no earlier answer for it to depend on.")).toBeTruthy();
    expect(isOff(toggle(question(2), "Only ask if"))).toBe(false);
  });

  it("starts on the question before, and offers what that question's answers can be compared with", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    await userEvent.click(toggle(question(3), "Only ask if"));
    const condition = within(question(3).getByRole("group", { name: "Only ask if" }));
    expect(chosen(condition, "Question")).toBe("What went wrong");
    expect(Array.from(select(condition, "Question").options, (option) => option.textContent)).toEqual(["Recommend", "What went wrong"]);
    // An open answer is only ever answered or not.
    expect(Array.from(select(condition, "Comparison").options, (option) => option.textContent)).toEqual(["was answered", "wasn't answered"]);
    expect(condition.queryByRole("combobox", { name: "Answer" })).toBeNull();

    await userEvent.selectOptions(select(condition, "Question"), "Recommend");
    await userEvent.selectOptions(select(condition, "Comparison"), "is at least");
    expect(chosen(condition, "Answer")).toBe("9");
    await userEvent.selectOptions(select(condition, "Answer"), "8");
    expect((await saved(api)).questions[2]!.onlyIf).toEqual({ question: "recommend", operator: "at_least", value: 8 });

    await userEvent.click(toggle(question(3), "Only ask if"));
    expect(question(3).queryByRole("group", { name: "Only ask if" })).toBeNull();
    expect("onlyIf" in (await saved(api)).questions[2]!).toBe(false);
  });

  it("compares a choice question with its choices, a yes or no with yes or no, and a date with days", async () => {
    const api = fakeSurveyApi({ surveys: [surveyDetail("b1", "Visit survey")] });
    await openEditor();
    for (const [type, name] of [["One choice", "Plan"], ["Yes or no", "Member"], ["Date", "Next visit"], ["Open answer", "Notes"]] as const) {
      await addQuestion(type);
      fill(screen.getAllByRole("textbox", { name: "Short name" }).at(-1)!, name);
    }
    fill(text(question(1), "Question 1, choice 1"), "Basic");
    fill(text(question(1), "Question 1, choice 2"), "Plus");

    await userEvent.click(toggle(question(2), "Only ask if"));
    const onPlan = within(question(2).getByRole("group", { name: "Only ask if" }));
    expect(chosen(onPlan, "Comparison")).toBe("is");
    expect(Array.from(select(onPlan, "Answer").options, (option) => option.textContent)).toEqual(["Basic", "Plus"]);
    await userEvent.selectOptions(select(onPlan, "Answer"), "Plus");

    await userEvent.click(toggle(question(3), "Only ask if"));
    const onMember = within(question(3).getByRole("group", { name: "Only ask if" }));
    expect(Array.from(select(onMember, "Answer").options, (option) => option.textContent)).toEqual(["Yes", "No"]);
    await userEvent.selectOptions(select(onMember, "Answer"), "No");

    await userEvent.click(toggle(question(4), "Only ask if"));
    const onDate = within(question(4).getByRole("group", { name: "Only ask if" }));
    expect(Array.from(select(onDate, "Comparison").options, (option) => option.textContent)).toEqual(["is on or after", "is on or before", "is within the next (days)", "was answered", "wasn't answered"]);
    fill(onDate.getByLabelText("Answer"), "2027-01-15");
    await userEvent.selectOptions(select(onDate, "Comparison"), "is within the next (days)");
    // A date isn't a number of days, so the field starts again from a week.
    expect((onDate.getByRole("spinbutton", { name: "Days" }) as HTMLInputElement).value).toBe("7");
    fill(onDate.getByRole("spinbutton", { name: "Days" }), "30");

    const draft = await saved(api);
    expect(draft.questions.map((entry) => entry.onlyIf)).toEqual([
      undefined,
      { question: "plan", operator: "equals", value: "plus" },
      { question: "member", operator: "equals", value: false },
      { question: "next_visit", operator: "within_days", value: 30 },
    ]);
  });

  it("follows a choice that is renamed before the survey is published", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    await addQuestion("Open answer");
    fill(text(question(4), "Short name"), "Treatment notes");
    await userEvent.click(toggle(question(4), "Only ask if"));
    const condition = within(question(4).getByRole("group", { name: "Only ask if" }));
    await userEvent.selectOptions(select(condition, "Answer"), "Treatment");
    fill(text(question(3), "Question 3, choice 2"), "Procedure");
    expect(chosen(condition, "Answer")).toBe("Procedure");
    const draft = await saved(api);
    expect(draft.questions[2]!.choices![1]).toEqual({ key: "procedure", label: "Procedure", synonyms: [] });
    expect(draft.questions[3]!.onlyIf).toEqual({ question: "visit_type", operator: "equals", value: "procedure" });
  });
});

describe("a question's choices", () => {
  it("takes other words between commas, adds and removes choices, and reads them in a new order when asked", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    const card = question(3);
    const words = text(card, "Other words for choice 2 of question 3");
    await userEvent.type(words, "procedure, filling, ");
    // The field keeps the comma and the space being typed.
    expect(words.value).toBe("procedure, filling, ");
    await userEvent.click(card.getByRole("button", { name: "Add choice" }));
    await userEvent.type(text(card, "Question 3, choice 4"), "Emergency");
    await userEvent.click(card.getByRole("button", { name: "Remove choice 3 of question 3" }));
    expect(text(card, "Question 3, choice 3").value).toBe("Emergency");
    await userEvent.click(toggle(card, "Read the choices in a different order each time"));
    expect((await saved(api)).questions[2]).toEqual({
      ...visitDraft().questions[2],
      rotateChoices: true,
      choices: [
        { key: "check_up", label: "Check-up", synonyms: ["exam"] },
        { key: "treatment", label: "Treatment", synonyms: ["procedure", "filling"] },
        { key: "emergency", label: "Emergency", synonyms: [] },
      ],
    });
  });

  it("says when two choices share a name, and stops at the most a question can have", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    const card = question(3);
    fill(text(card, "Question 3, choice 2"), "check-up");
    expect(alerts()).toEqual(["Another choice has this name."]);
    expect(toFinish()).toEqual(["Question 3, choice 2: Another choice has this name."]);
    fill(text(card, "Question 3, choice 2"), "Treatment");
    expect(alerts()).toEqual([]);

    for (let count = 3; count < SURVEY_MAX_CHOICES; count += 1) await userEvent.click(card.getByRole("button", { name: "Add choice" }));
    expect(isOff(card.getByRole("button", { name: "Add choice" }))).toBe(true);
    expect(card.getAllByRole("textbox", { name: /^Question 3, choice \d+$/ })).toHaveLength(SURVEY_MAX_CHOICES);
  });

  it("says a keypad question has too many choices to press, in the keypad's own words", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    const card = question(3);
    await userEvent.click(toggle(card, "Take the answer on the phone keypad"));
    for (let count = 3; count < SURVEY_MAX_CHOICES; count += 1) await userEvent.click(card.getByRole("button", { name: "Add choice" }));
    const sentence = "The keypad takes a number, a yes or no, a score, or one of up to 9 choices. Turn it off for this question.";
    expect(alerts()).toContain(sentence);
    // The switch stays in view while it is on, so it can be turned off.
    await userEvent.click(toggle(card, "Take the answer on the phone keypad"));
    expect(alerts()).not.toContain(sentence);
    expect(card.queryByRole("switch", { name: "Take the answer on the phone keypad" })).toBeNull();
  });
});

describe("closings by answer", () => {
  it("needs a question to depend on", async () => {
    fakeSurveyApi({ surveys: [surveyDetail("b1", "Visit survey")] });
    await openEditor();
    expect(isOff(screen.getByRole("button", { name: "Add closing" }))).toBe(true);
    expect(screen.getByText("Add a question first. A closing depends on an answer.")).toBeTruthy();
  });

  it("starts a closing on the first score, a low one, and saves what the receptionist says", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey()] });
    await openEditor();
    await userEvent.click(screen.getByRole("button", { name: "Add closing" }));
    const when = within(closing(2).getByRole("group", { name: "When" }));
    expect([chosen(when, "Question"), chosen(when, "Comparison"), chosen(when, "Answer")]).toEqual(["Recommend", "is at most", "6"]);
    // What it says is still to write: the list above says so, the field only once its owner asks to publish.
    expect(toFinish()).toEqual(["Closing 2: Write what the receptionist says."]);
    expect(alerts()).toEqual([]);

    await userEvent.selectOptions(select(when, "Comparison"), "is at least");
    await userEvent.selectOptions(select(when, "Answer"), "9");
    fill(text(closing(2), "The receptionist says"), "Thank you, that means a lot to us.");
    const draft = await saved(api);
    expect(draft.closings).toEqual([
      visitDraft().closings[0],
      { when: { question: "recommend", operator: "at_least", value: 9 }, say: "Thank you, that means a lot to us." },
    ]);

    await userEvent.click(screen.getByRole("button", { name: "Remove closing 1" }));
    expect((await saved(api)).closings).toEqual([{ when: { question: "recommend", operator: "at_least", value: 9 }, say: "Thank you, that means a lot to us." }]);
  });
});

describe("who asks", () => {
  it("offers the receptionists that are free: never the default one, nor one that runs another survey", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey(), WAITLIST], receptionists: [FRONT_DESK, SURVEY_LINE, CALLBACKS] });
    await openEditor();
    const picker = await screen.findByRole("combobox", { name: /^Receptionists/ });
    await userEvent.click(picker);
    expect(within(screen.getByRole("listbox")).getAllByRole("option")).toHaveLength(1);
    expect(screen.getByText("Already running another survey: Callbacks (Waitlist survey).")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add a receptionist" }).getAttribute("href")).toBe("/agent/receptionists?add=1");

    await userEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name: /Survey line/ }));
    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[0]!);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved."));
    expect(api.requests("PATCH", PATH).map((call) => call.body)).toEqual([{ receptionistIds: [SURVEY_LINE.id] }]);
    expect(api.requests("GET", "/api/surveys").map((call) => call.query.toString())).toContain("businessId=business");
  });

  it("shows who runs the survey now, and lets one go", async () => {
    const api = fakeSurveyApi({ surveys: [draftSurvey({ status: "active", currentVersion: surveyVersion(1), receptionistIds: [SURVEY_LINE.id] })], receptionists: [FRONT_DESK, SURVEY_LINE] });
    await openEditor();
    await userEvent.click(await screen.findByRole("button", { name: "Remove Survey line" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Save" })[0]!);
    await waitFor(() => expect(api.requests("PATCH", PATH).map((call) => call.body)).toEqual([{ receptionistIds: [] }]));
    expect(await screen.findByText("No receptionist")).toBeTruthy();
  });

  it("says there is nobody to ask when every receptionist is the default one or taken", async () => {
    fakeSurveyApi({ surveys: [draftSurvey()], receptionists: [FRONT_DESK] });
    await openEditor();
    expect(await screen.findByText("Add a receptionist for this survey. The default one can't run it.")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /^Receptionists/ })).toBeNull();
    cleanup();
    closeSurveyPages();
    vi.unstubAllGlobals();

    fakeSurveyApi({ surveys: [draftSurvey(), WAITLIST], receptionists: [FRONT_DESK, CALLBACKS] });
    await openEditor();
    expect(await screen.findByText("Every receptionist already runs another survey.")).toBeTruthy();
    expect(screen.getByText("Already running another survey: Callbacks (Waitlist survey).")).toBeTruthy();
  });

  it("says nothing about receptionists until they are read, and says so when they can't be", async () => {
    let answer: (reply: { status: number; body: unknown }) => void = () => undefined;
    fakeSurveyApi({ surveys: [draftSurvey()], reply: (call) => (call.path === "/api/receptionists/choices" ? new Promise((resolve) => { answer = resolve; }) : undefined) });
    await openEditor();
    expect(screen.queryByText("Add a receptionist for this survey. The default one can't run it.")).toBeNull();
    expect(screen.queryByRole("combobox", { name: /^Receptionists/ })).toBeNull();
    answer({ status: 500, body: { error: "Boom." } });
    expect(await screen.findByText(receptionistsCopy.page.unavailable)).toBeTruthy();
    expect(screen.queryByText("Add a receptionist for this survey. The default one can't run it.")).toBeNull();
  });
});
