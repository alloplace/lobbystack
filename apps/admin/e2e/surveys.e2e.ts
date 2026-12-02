import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";

import { billingAccounts, businesses, createDatabaseClient, surveyPlacements, surveys, surveyVersions } from "@lobbystack/db";
import { surveyFirstDraftFrom } from "@lobbystack/shared";
import { findSurveyTemplate, SURVEY_TEMPLATE_KEYS } from "@lobbystack/survey-templates";

import agent from "../public/locales/en/agent.json" with { type: "json" };
import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };
import surveysCopy from "../public/locales/en/surveys.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

const password = "Surveys-Password-123!";
const prefix = "surveys";
const copy = surveysCopy;
const fill = (text: string, values: Record<string, string | number>) => Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`{{${key}}}`, String(value)), text);
// The editor's buttons stand twice: in its header, and again under its last card for whoever stopped typing there.
const headerButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first();
const lowerButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).last();

function migrator() {
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("The disposable E2E database is required.");
  return createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
}

type Database = ReturnType<typeof migrator>;
type StoredQuestion = { key: string; label: string; type: string; onlyIf?: { question: string; operator: string; value?: unknown } };
type StoredDefinition = { purpose: string; questions: StoredQuestion[]; closings: Array<{ say: string }> };

// Removes only this test's user and business, so copies running in parallel keep theirs. The business takes its surveys with it.
async function removeFixtures(database: Database, email: string, businessId: string | undefined): Promise<void> {
  if (businessId) {
    await database.db.execute(sql`delete from public.outbox_messages where business_id = ${businessId}`);
    await database.db.execute(sql`delete from public.businesses where id = ${businessId}`);
  }
  await database.db.execute(sql`delete from public.outbox_messages where aggregate_id in (select id from public.users where email = ${email})`);
  await database.db.execute(sql`delete from public.verifications where identifier = ${`email-verification-otp-${email}`}`);
  await database.db.execute(sql`delete from public.users where email = ${email}`);
}

/** Signs up, names the business, and skips the rest of onboarding, which has its own journeys. */
async function signUpWithBusiness(page: Page, testInfo: TestInfo, database: Database, email: string, name: string): Promise<string> {
  await page.addInitScript(() => localStorage.setItem("lobbystack.locale", "en"));
  await isolateAuthRateLimit(page, email, testInfo);
  await page.goto("/en/signup");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  const signedUp = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up/email") && response.request().method() === "POST");
  await page.locator('button[type="submit"]').click();
  expect((await signedUp).ok()).toBe(true);
  await completeSignupEmailVerification(page, email, password);
  await expect(page).toHaveURL(/\/onboarding\/business$/);
  await page.getByLabel(onboarding.businessName.label).fill(name);
  const created = page.waitForResponse((response) => response.url().endsWith("/api/businesses") && response.request().method() === "POST");
  await page.getByRole("button", { name: onboarding.businessName.continue }).click();
  const businessId = (await (await created).json() as { businessId: string }).businessId;
  await database.db.update(businesses).set({ onboardingStage: "complete", timezone: "America/Vancouver" }).where(eq(businesses.id, businessId));
  return businessId;
}

/** Puts the business on Pro, whose plan has room for a receptionist besides the default one, as Polar's webhook would. */
async function subscribeToPro(database: Database, businessId: string): Promise<void> {
  await database.db.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", billingInterval: "month" })
    .onConflictDoUpdate({ target: billingAccounts.businessId, set: { plan: "pro", subscriptionState: "active", billingInterval: "month" } });
}

test("an owner writes a survey, publishes it for a receptionist of its own, then pauses, archives and restores it", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const database = migrator();
  const email = `${prefix}-${randomUUID()}@example.invalid`;
  let businessId: string | undefined;
  try {
    businessId = await signUpWithBusiness(page, testInfo, database, email, `Kitsilano Dental ${randomUUID().slice(0, 8)}`);
    await subscribeToPro(database, businessId);
    const origin = new URL(page.url()).origin;
    // A survey runs for a receptionist of its own, never the default one.
    const added = await page.request.fetch(`/api/receptionists?businessId=${encodeURIComponent(businessId)}`, { method: "POST", headers: { origin }, data: { name: "Survey line", description: "Asks our visit survey" } });
    expect(added.ok(), `POST /api/receptionists: ${added.status()} ${await added.text()}`).toBe(true);
    const surveyLine = (await added.json() as { receptionist: { id: string } }).receptionist;

    const sidebar = page.locator('[data-slot="sidebar"]');
    const rowOf = (name: string) => page.getByRole("row").filter({ has: page.getByRole("link", { name, exact: true }) });
    const menuOf = (name: string) => page.getByRole("button", { name: fill(copy.table.moreOptions, { name }), exact: true });
    const toFinish = page.locator("#survey-issues");
    const surveyRows = async () => await database.db.select().from(surveys).where(eq(surveys.businessId, businessId!));
    const stored = async (id: string) => (await database.db.select().from(surveys).where(eq(surveys.id, id)))[0]!;
    const versionsOf = async (id: string) => await database.db.select().from(surveyVersions).where(eq(surveyVersions.surveyId, id)).orderBy(surveyVersions.version);
    const placementsOf = async (id: string) => await database.db.select().from(surveyPlacements).where(eq(surveyPlacements.surveyId, id));
    const changed = (id: string, method: "PATCH" | "POST" | "DELETE") => page.waitForResponse((response) => new URL(response.url()).pathname === `/api/surveys/${id}` && response.request().method() === method);
    const addSurvey = async (name: string): Promise<string> => {
      await page.getByRole("button", { name: copy.page.new, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: copy.create.title });
      await dialog.getByLabel(copy.create.name, { exact: true }).fill(name);
      const created = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/surveys" && response.request().method() === "POST");
      await dialog.getByRole("button", { name: copy.create.add, exact: true }).click();
      const response = await created;
      expect(response.status()).toBe(201);
      const id = (await response.json() as { survey: { id: string } }).survey.id;
      // A new survey opens in its editor.
      await expect(page).toHaveURL(new RegExp(`/agent/surveys/${id}$`));
      await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
      return id;
    };

    // The page sits right below Rules in the sidebar.
    await page.goto("/");
    await sidebar.getByRole("link", { name: agent.sections.surveys.title, exact: true }).click();
    await expect(page).toHaveURL(/\/agent\/surveys$/);
    await expect(page.getByRole("heading", { level: 1, name: agent.sections.surveys.title, exact: true })).toBeVisible();
    const labels = (await sidebar.getByRole("link").allInnerTexts()).map((label) => label.trim());
    expect(labels.indexOf(agent.sections.surveys.title)).toBe(labels.indexOf(agent.sections.rules.title) + 1);
    // The journeys' server has the template library on, so an empty list points to it.
    await expect(page.getByText(copy.table.emptyTemplates, { exact: true })).toBeVisible();

    // A new survey is a draft with everything still to write, and the editor lists it.
    const surveyId = await addSurvey("Visit survey");
    await expect(toFinish.getByRole("heading", { name: fill(copy.issues.title_other, { count: 5 }), exact: true })).toBeVisible();
    await expect(page.getByText(copy.editor.state.draft, { exact: true })).toBeVisible();
    expect(await surveyRows()).toEqual([expect.objectContaining({ id: surveyId, name: "Visit survey", status: "draft", currentVersionId: null, draftRevision: 1 })]);

    // What it is for, what the receptionist says around it, and how long it takes.
    await page.getByLabel(copy.fields.purpose, { exact: true }).fill("To hear how your visit went");
    await page.getByLabel(copy.fields.audience, { exact: true }).fill("The clinic's manager");
    await page.getByLabel(copy.fields.minutes, { exact: true }).selectOption("3");
    await page.getByLabel(copy.fields.opening, { exact: true }).fill("Thanks for taking our short visit survey.");
    await page.getByLabel(copy.fields.closing, { exact: true }).fill("That's everything. Thank you for your time.");

    // A score everybody is asked, then a question only for a low score.
    const addQuestion = async (type: string) => {
      await page.getByLabel(copy.questions.addType, { exact: true }).last().selectOption(type);
      await page.getByRole("button", { name: copy.questions.add, exact: true }).click();
    };
    const question = (number: number) => page.getByRole("listitem", { name: fill(copy.questions.numbered, { number }), exact: true });
    await addQuestion("nps");
    await question(1).getByLabel(copy.questions.label, { exact: true }).fill("Recommend");
    await question(1).getByRole("textbox", { name: copy.questions.ask, exact: true }).fill("From 0 to 10, how likely are you to recommend us?");
    await addQuestion("text");
    await question(2).getByLabel(copy.questions.label, { exact: true }).fill("What went wrong");
    await question(2).getByRole("textbox", { name: copy.questions.ask, exact: true }).fill("What could we have done better?");
    await question(2).getByRole("switch", { name: copy.questions.onlyIf, exact: true }).click();
    const onlyIf = question(2).getByRole("group", { name: copy.questions.onlyIf, exact: true });
    await expect(onlyIf.getByLabel(copy.condition.question, { exact: true })).toHaveValue("recommend");
    await expect(onlyIf.getByLabel(copy.condition.operator, { exact: true })).toHaveValue("at_most");
    await expect(onlyIf.getByLabel(copy.condition.value, { exact: true })).toHaveValue("6");

    // An apology at the end for the same low score.
    await page.getByRole("button", { name: copy.closings.add, exact: true }).click();
    await page.getByRole("listitem", { name: fill(copy.closings.numbered, { number: 1 }), exact: true }).getByLabel(copy.closings.say, { exact: true }).fill("I'm sorry we fell short.");
    await expect(toFinish).toHaveCount(0);

    // The way back to the list asks before it leaves what isn't saved, and staying keeps it.
    const backToList = page.locator("form").getByRole("link", { name: copy.editor.back, exact: true });
    await backToList.click();
    const leaving = page.getByRole("alertdialog", { name: copy.leave.title, exact: true });
    await expect(leaving).toContainText(copy.leave.description);
    await leaving.getByRole("button", { name: copy.leave.stay, exact: true }).click();
    await expect(leaving).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/agent/surveys/${surveyId}$`));
    await expect(page.getByLabel(copy.fields.purpose, { exact: true })).toHaveValue("To hear how your visit went");

    // Saving keeps the draft; no conversation uses it yet. The header and the end of the form both offer it.
    await expect(page.getByRole("button", { name: copy.editor.save, exact: true })).toHaveCount(2);
    let saved = changed(surveyId, "PATCH");
    await headerButton(page, copy.editor.save).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByText(copy.toast.saved, { exact: true })).toBeVisible();
    let row = await stored(surveyId);
    expect(row).toEqual(expect.objectContaining({ status: "draft", draftRevision: 2, currentVersionId: null }));
    let draft = row.draft as unknown as StoredDefinition;
    expect(draft.questions.map((entry) => [entry.key, entry.type])).toEqual([["recommend", "nps"], ["what_went_wrong", "text"]]);
    expect(draft.questions[1]!.onlyIf).toEqual({ question: "recommend", operator: "at_most", value: 6 });
    expect(draft.closings.map((entry) => entry.say)).toEqual(["I'm sorry we fell short."]);
    expect(await versionsOf(surveyId)).toEqual([]);

    // Who asks: the survey line, the only receptionist offered. The default one never is.
    await page.getByRole("combobox", { name: new RegExp(`^${copy.placement.receptionists}\\b`) }).click();
    const offered = page.getByRole("listbox").getByRole("option");
    await expect(offered).toHaveCount(1);
    await offered.filter({ hasText: "Survey line" }).click();
    await page.keyboard.press("Escape");

    // Publishing saves that first, then makes the draft the questions new conversations get. The buttons under the
    // last card do it from where the receptionist was chosen, with nothing to scroll back to.
    saved = changed(surveyId, "PATCH");
    const published = changed(surveyId, "POST");
    await lowerButton(page, copy.editor.publish).click();
    expect((await saved).ok()).toBe(true);
    expect((await published).ok()).toBe(true);
    await expect(page.getByText(copy.toast.published, { exact: true })).toBeVisible();
    await expect(page.getByText(copy.status.running, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: copy.editor.publishChanges, exact: true })).toHaveCount(2);
    await expect(headerButton(page, copy.editor.publishChanges)).toBeDisabled();
    await expect(lowerButton(page, copy.editor.publishChanges)).toBeDisabled();
    row = await stored(surveyId);
    let versions = await versionsOf(surveyId);
    expect(versions.map((entry) => entry.version)).toEqual([1]);
    expect(row).toEqual(expect.objectContaining({ status: "active", currentVersionId: versions[0]!.id }));
    expect((await placementsOf(surveyId)).map((entry) => entry.receptionistId)).toEqual([surveyLine.id]);
    await page.screenshot({ path: testInfo.outputPath("survey-editor.png"), fullPage: true });

    // After a reload the editor holds what was saved and nothing to publish.
    await page.reload();
    await expect(page.getByLabel(copy.fields.purpose, { exact: true })).toHaveValue("To hear how your visit went");
    await expect(question(2).getByLabel(copy.questions.label, { exact: true })).toHaveValue("What went wrong");
    await expect(page.getByText(/^Version 1 is running, published /)).toBeVisible();
    await expect(headerButton(page, copy.editor.publishChanges)).toBeDisabled();
    await expect(page.getByText(copy.table.unpublishedChanges, { exact: true })).toHaveCount(0);

    // A question that conversations already answer keeps its key under a new short name, and the published version doesn't change.
    await question(1).getByLabel(copy.questions.label, { exact: true }).fill("Likely to recommend");
    await expect(page.getByText(copy.table.unpublishedChanges, { exact: true })).toBeVisible();
    saved = changed(surveyId, "PATCH");
    await lowerButton(page, copy.editor.save).click();
    expect((await saved).ok()).toBe(true);
    // The message that it was saved shows at the far end of the window's foot. The lower buttons start their row, so it
    // covers none of them, the menu at the row's end included.
    const message = page.locator("[data-sonner-toast]").filter({ hasText: copy.toast.saved }).last();
    await expect(message).toBeVisible();
    const [messageBox, menuBox] = [await message.boundingBox(), await menuOf("Visit survey").last().boundingBox()];
    expect(menuBox!.x + menuBox!.width).toBeLessThan(messageBox!.x);
    draft = (await stored(surveyId)).draft as unknown as StoredDefinition;
    expect(draft.questions.map((entry) => [entry.key, entry.label])).toEqual([["recommend", "Likely to recommend"], ["what_went_wrong", "What went wrong"]]);
    versions = await versionsOf(surveyId);
    expect((versions[0]!.definition as unknown as StoredDefinition).questions[0]!.label).toBe("Recommend");

    // The list says what the survey is doing, who runs it and what was published. With everything saved, the way back asks nothing.
    await backToList.click();
    await expect(page).toHaveURL(/\/agent\/surveys$/);
    await expect(rowOf("Visit survey")).toContainText(copy.status.running);
    await expect(rowOf("Visit survey")).toContainText("Survey line");
    await expect(rowOf("Visit survey")).toContainText(fill(copy.table.questions_other, { count: 2 }));
    await expect(rowOf("Visit survey")).toContainText(copy.table.unpublishedChanges);
    await page.screenshot({ path: testInfo.outputPath("surveys-page.png"), fullPage: true });

    // Pausing keeps the survey and its receptionist; the receptionist answers as usual meanwhile.
    await menuOf("Visit survey").click();
    await page.getByRole("menuitem", { name: copy.actions.pause, exact: true }).click();
    await expect(page.getByText(fill(copy.toast.paused, { name: "Visit survey" }), { exact: true })).toBeVisible();
    await expect(rowOf("Visit survey")).toContainText(copy.status.paused);
    expect((await stored(surveyId)).status).toBe("paused");
    expect(await placementsOf(surveyId)).toHaveLength(1);

    // Archiving asks first; Cancel keeps the survey.
    await menuOf("Visit survey").click();
    await page.getByRole("menuitem", { name: copy.actions.archive, exact: true }).click();
    let confirm = page.getByRole("alertdialog");
    await expect(confirm.getByText(fill(copy.archive.title, { name: "Visit survey" }), { exact: true })).toBeVisible();
    await confirm.getByRole("button", { name: copy.actions.cancel, exact: true }).click();
    await expect(confirm).toHaveCount(0);
    expect((await stored(surveyId)).status).toBe("paused");

    // Confirming archives it: it leaves the list, lets go of its receptionist and keeps what was published.
    await menuOf("Visit survey").click();
    await page.getByRole("menuitem", { name: copy.actions.archive, exact: true }).click();
    confirm = page.getByRole("alertdialog");
    await confirm.getByRole("button", { name: copy.archive.confirm, exact: true }).click();
    await expect(page.getByText(fill(copy.toast.archived, { name: "Visit survey" }), { exact: true })).toBeVisible();
    await expect(rowOf("Visit survey")).toHaveCount(0);
    row = await stored(surveyId);
    expect(row.status).toBe("archived");
    expect(row.archivedAt).toBeInstanceOf(Date);
    expect(await placementsOf(surveyId)).toEqual([]);
    expect(await versionsOf(surveyId)).toHaveLength(1);

    // It waits under Archived, and Restore brings it back paused.
    await page.getByLabel(copy.page.view, { exact: true }).selectOption("archived");
    await expect(rowOf("Visit survey")).toContainText(copy.status.archived);
    await menuOf("Visit survey").click();
    await page.getByRole("menuitem", { name: copy.actions.restore, exact: true }).click();
    await expect(page.getByText(fill(copy.toast.restored, { name: "Visit survey" }), { exact: true })).toBeVisible();
    await expect(page.getByText(copy.table.emptyArchived, { exact: true })).toBeVisible();
    expect(await stored(surveyId)).toEqual(expect.objectContaining({ status: "paused", archivedAt: null }));
    await page.getByLabel(copy.page.view, { exact: true }).selectOption("current");
    await expect(rowOf("Visit survey")).toContainText(copy.table.noReceptionists);

    // A survey that was never published can be deleted from its editor, which goes back to the list. The editor has
    // its menu twice, and this is the one under the last card.
    const scratchId = await addSurvey("Scratch");
    await expect(menuOf("Scratch")).toHaveCount(2);
    await menuOf("Scratch").last().click();
    await page.getByRole("menuitem", { name: copy.actions.delete, exact: true }).click();
    confirm = page.getByRole("alertdialog");
    await expect(confirm.getByText(fill(copy.delete.title, { name: "Scratch" }), { exact: true })).toBeVisible();
    const deleted = changed(scratchId, "DELETE");
    await confirm.getByRole("button", { name: copy.delete.confirm, exact: true }).click();
    expect((await deleted).ok()).toBe(true);
    await expect(page).toHaveURL(/\/agent\/surveys$/);
    await expect(rowOf("Visit survey")).toBeVisible();
    await expect(rowOf("Scratch")).toHaveCount(0);
    expect((await surveyRows()).map((entry) => entry.name)).toEqual(["Visit survey"]);
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});

/** What a careful text model proposes for a clinic that wants to hear about a visit. */
const proposal = {
  purpose: "To hear how your visit went",
  audience: "Our team",
  opening: "Thanks for taking our short visit survey.",
  closing: "That's everything. Thank you for your time.",
  minutes: 2,
  questions: [
    { label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, choices: null, min: null, max: null, lowLabel: null, highLabel: null, followUpConsent: false },
    { label: "Main reason", ask: "What is the main reason for your score?", type: "text", required: false, choices: null, min: null, max: null, lowLabel: null, highLabel: null, followUpConsent: false },
    { label: "Visit type", ask: "Was your visit a check-up, a treatment or something else?", type: "single_choice", required: false, choices: ["Check-up", "Treatment", "Something else"], min: null, max: null, lowLabel: null, highLabel: null, followUpConsent: false },
    { label: "Wait", ask: "About how many minutes did you wait?", type: "number", required: false, choices: null, min: 0, max: 180, lowLabel: null, highLabel: null, followUpConsent: false },
  ],
};

test("an owner has AI write a survey's first draft, changes it, saves it and publishes it", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const database = migrator();
  const email = `${prefix}-draft-${randomUUID()}@example.invalid`;
  let businessId: string | undefined;
  try {
    businessId = await signUpWithBusiness(page, testInfo, database, email, `Kitsilano Dental ${randomUUID().slice(0, 8)}`);
    const origin = new URL(page.url()).origin;
    const added = await page.request.fetch(`/api/surveys?businessId=${encodeURIComponent(businessId)}`, { method: "POST", headers: { origin }, data: { name: "Visit survey" } });
    expect(added.status(), `POST /api/surveys: ${await added.text()}`).toBe(201);
    const surveyId = (await added.json() as { survey: { id: string } }).survey.id;
    const stored = async () => (await database.db.select().from(surveys).where(eq(surveys.id, surveyId)))[0]!;
    const changed = (method: "PATCH" | "POST") => page.waitForResponse((response) => new URL(response.url()).pathname === `/api/surveys/${surveyId}` && response.request().method() === method);
    const firstDraft = (url: string) => new URL(url).pathname === "/api/surveys/first-draft";
    const question = (number: number) => page.getByRole("listitem", { name: fill(copy.questions.numbered, { number }), exact: true });

    await page.goto(`/agent/surveys/${surveyId}`);
    await expect(page.getByRole("heading", { level: 2, name: "Visit survey", exact: true })).toBeVisible();

    // A survey that was never published offers a first draft above its fields.
    const offer = page.getByRole("button", { name: copy.firstDraft.open, exact: true });
    await expect(page.getByText(copy.firstDraft.title, { exact: true })).toBeVisible();
    await offer.click();
    const dialog = page.getByRole("dialog", { name: copy.firstDraft.dialog.title, exact: true });
    const words = dialog.getByLabel(copy.firstDraft.dialog.source, { exact: true });
    const write = dialog.getByRole("button", { name: copy.firstDraft.dialog.write, exact: true });
    // The editor is empty, so the dialog warns of nothing to replace.
    await expect(dialog.getByRole("note")).toHaveCount(0);

    // A word is nothing to write a survey from, and nothing is sent for it.
    await words.fill("Visits");
    await write.click();
    await expect(dialog.getByRole("alert")).toHaveText(copy.firstDraft.dialog.tooShort);

    const description = "We are a dental clinic. After a visit we want to know whether people would recommend us, why, what kind of visit it was and how long they waited.";
    await words.fill(description);
    // The journeys' server has no text model unless one is handed to it. It says so, and the survey can still be written by hand.
    if (![process.env.AI_CHAT_API_KEY, process.env.OPENAI_API_KEY, process.env.AI_CHAT_BASE_URL].some((value) => value?.trim())) {
      const refused = page.waitForResponse((response) => firstDraft(response.url()));
      await write.click();
      const response = await refused;
      expect(response.status()).toBe(503);
      expect(await response.json()).toEqual(expect.objectContaining({ code: "ai_provider_unavailable" }));
      await expect(dialog.getByRole("alert")).toHaveText(copy.firstDraft.errors.unavailable);
    }

    // With a model, the server answers with the draft it made of the model's proposal. A careful proposal stands in for the model here.
    let asked: unknown;
    await page.route((url) => firstDraft(url.href), async (route) => {
      asked = route.request().postDataJSON();
      await route.fulfill({ json: surveyFirstDraftFrom(proposal) });
    });
    await write.click();
    await expect(dialog).toBeHidden();
    expect(asked).toEqual({ source: description, name: "Visit survey" });
    await expect(page.getByText(copy.firstDraft.toast.ready, { exact: true })).toBeVisible();

    // The draft is in the editor with nothing left to finish, and nothing of it is saved yet.
    await expect(page.getByLabel(copy.fields.purpose, { exact: true })).toHaveValue("To hear how your visit went");
    await expect(page.getByLabel(copy.fields.opening, { exact: true })).toHaveValue("Thanks for taking our short visit survey.");
    await expect(page.getByLabel(copy.fields.minutes, { exact: true })).toHaveValue("2");
    await expect(question(1).getByLabel(copy.questions.label, { exact: true })).toHaveValue("Recommend");
    await expect(question(3).getByRole("textbox", { name: copy.questions.ask, exact: true })).toHaveValue("Was your visit a check-up, a treatment or something else?");
    await expect(question(4).getByLabel(copy.questions.label, { exact: true })).toHaveValue("Wait");
    await expect(question(5)).toHaveCount(0);
    await expect(page.locator("#survey-issues")).toHaveCount(0);
    expect(await stored()).toEqual(expect.objectContaining({ draftRevision: 1, currentVersionId: null }));
    expect(((await stored()).draft as unknown as StoredDefinition).questions).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("survey-first-draft.png"), fullPage: true });

    // Its owner changes what the model wrote, and saves the draft as any other.
    await question(2).getByLabel(copy.questions.label, { exact: true }).fill("Why");
    const saved = changed("PATCH");
    await headerButton(page, copy.editor.save).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByText(copy.toast.saved, { exact: true })).toBeVisible();
    const draft = (await stored()).draft as unknown as StoredDefinition;
    expect(draft.purpose).toBe("To hear how your visit went");
    expect(draft.questions.map((entry) => [entry.key, entry.label, entry.type])).toEqual([["recommend", "Recommend", "nps"], ["why", "Why", "text"], ["visit_type", "Visit type", "single_choice"], ["wait", "Wait", "number"]]);
    expect(draft.closings).toEqual([]);

    // Asking again says what a new draft would take the place of.
    await offer.click();
    await expect(dialog.getByRole("note")).toHaveText(copy.firstDraft.dialog.replaces);
    await expect(words).toHaveValue(description);
    await dialog.getByRole("button", { name: copy.actions.cancel, exact: true }).click();
    await expect(dialog).toBeHidden();

    // Once conversations can answer the survey, its questions keep their names, so no new draft is offered.
    const published = changed("POST");
    await headerButton(page, copy.editor.publish).click();
    expect((await published).ok()).toBe(true);
    await expect(page.getByText(copy.toast.publishedUnassigned, { exact: true })).toBeVisible();
    await expect(offer).toHaveCount(0);
    await expect(page.getByText(copy.firstDraft.title, { exact: true })).toHaveCount(0);
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});

test("an owner previews a template, installs a copy with one click and publishes it unchanged", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const database = migrator();
  const email = `${prefix}-template-${randomUUID()}@example.invalid`;
  let businessId: string | undefined;
  try {
    businessId = await signUpWithBusiness(page, testInfo, database, email, `Kitsilano Realty ${randomUUID().slice(0, 8)}`);
    // A real estate agency, as the industry step would have it: its own templates come first.
    await database.db.update(businesses).set({ industry: "real_estate_agent" }).where(eq(businesses.id, businessId));
    const template = findSurveyTemplate("customer_satisfaction")!;
    const library = page.getByRole("region", { name: copy.templates.title, exact: true });
    const names = library.locator("tbody tr td:first-child button");
    const dialog = page.getByRole("dialog", { name: template.names.en, exact: true });

    // An empty list points to the library, and the button beside New survey jumps to it.
    await page.goto("/agent/surveys");
    await expect(page.getByText(copy.table.emptyTemplates, { exact: true })).toBeVisible();
    await page.getByRole("link", { name: copy.templates.browse, exact: true }).click();
    await expect(page).toHaveURL(/\/agent\/surveys#survey-templates$/);
    await expect(library.getByRole("heading", { level: 2, name: copy.templates.title, exact: true })).toBeInViewport();
    await expect(names).toHaveCount(SURVEY_TEMPLATE_KEYS.length);
    expect((await names.allInnerTexts()).slice(0, 3)).toEqual(["Showing feedback", "Open house visitors", "After the sale"]);
    await page.screenshot({ path: testInfo.outputPath("survey-template-library.png"), fullPage: true });

    // The preview reads the whole survey as it is heard, in English, and in French on request.
    await library.getByRole("button", { name: fill(copy.templates.previewNamed, { name: template.names.en }), exact: true }).click();
    await expect(dialog.getByText(template.definitions.en.opening, { exact: true })).toBeVisible();
    await expect(dialog.locator("[data-question]")).toHaveCount(template.definitions.en.questions.length);
    await expect(dialog.getByText(template.definitions.en.questions[0]!.ask, { exact: true })).toBeVisible();
    const language = dialog.getByRole("combobox", { name: copy.templates.dialog.language, exact: true });
    await expect(language).toHaveValue("en");
    await language.selectOption("fr");
    await expect(dialog.getByText(template.definitions.fr!.opening, { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("survey-template-preview.png") });
    // The dialog's corner X is named Close too: the button under the survey is the last of the two.
    await dialog.getByRole("button", { name: copy.templates.dialog.close, exact: true }).last().click();
    await expect(dialog).toBeHidden();

    // One click on the row installs the copy in the language the business's calls open in, and opens the editor on it.
    const installed = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/surveys/templates/customer_satisfaction" && response.request().method() === "POST");
    await library.getByRole("button", { name: fill(copy.templates.installNamed, { name: template.names.en }), exact: true }).click();
    const response = await installed;
    expect(response.status()).toBe(201);
    const surveyId = (await response.json() as { survey: { id: string } }).survey.id;
    await expect(page).toHaveURL(new RegExp(`/agent/surveys/${surveyId}$`));
    await expect(page.getByText(copy.templates.installed, { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: template.names.en, exact: true })).toBeVisible();
    await expect(page.getByLabel(copy.fields.opening, { exact: true })).toHaveValue(template.definitions.en.opening);
    await expect(page.locator("#survey-issues")).toHaveCount(0);
    const [row] = await database.db.select().from(surveys).where(eq(surveys.id, surveyId));
    expect(row).toEqual(expect.objectContaining({ businessId, name: template.names.en, status: "draft", currentVersionId: null }));
    expect(row!.draft).toEqual(template.definitions.en);

    // The copy is the business's own survey, ready to publish without a change.
    const published = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/surveys/${surveyId}` && response.request().method() === "POST");
    await headerButton(page, copy.editor.publish).click();
    expect((await published).ok()).toBe(true);
    await expect(page.getByText(copy.toast.publishedUnassigned, { exact: true })).toBeVisible();
    const versions = await database.db.select().from(surveyVersions).where(eq(surveyVersions.surveyId, surveyId));
    expect(versions.map((version) => [version.version, version.definition])).toEqual([[1, template.definitions.en]]);
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});
