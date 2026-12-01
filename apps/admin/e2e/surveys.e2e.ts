import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";

import { billingAccounts, businesses, createDatabaseClient, surveyPlacements, surveys, surveyVersions } from "@lobbystack/db";

import agent from "../public/locales/en/agent.json" with { type: "json" };
import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };
import surveysCopy from "../public/locales/en/surveys.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

const password = "Surveys-Password-123!";
const prefix = "surveys";
const copy = surveysCopy;
const fill = (text: string, values: Record<string, string | number>) => Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`{{${key}}}`, String(value)), text);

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
    await expect(page.getByText(copy.table.empty, { exact: true })).toBeVisible();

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

    // Saving keeps the draft; no conversation uses it yet.
    let saved = changed(surveyId, "PATCH");
    await page.getByRole("button", { name: copy.editor.save, exact: true }).click();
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

    // Publishing saves that first, then makes the draft the questions new conversations get.
    saved = changed(surveyId, "PATCH");
    const published = changed(surveyId, "POST");
    await page.getByRole("button", { name: copy.editor.publish, exact: true }).click();
    expect((await saved).ok()).toBe(true);
    expect((await published).ok()).toBe(true);
    await expect(page.getByText(copy.toast.published, { exact: true })).toBeVisible();
    await expect(page.getByText(copy.status.running, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: copy.editor.publishChanges, exact: true })).toBeDisabled();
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
    await expect(page.getByRole("button", { name: copy.editor.publishChanges, exact: true })).toBeDisabled();
    await expect(page.getByText(copy.table.unpublishedChanges, { exact: true })).toHaveCount(0);

    // A question that conversations already answer keeps its key under a new short name, and the published version doesn't change.
    await question(1).getByLabel(copy.questions.label, { exact: true }).fill("Likely to recommend");
    await expect(page.getByText(copy.table.unpublishedChanges, { exact: true })).toBeVisible();
    saved = changed(surveyId, "PATCH");
    await page.getByRole("button", { name: copy.editor.save, exact: true }).click();
    expect((await saved).ok()).toBe(true);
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

    // A survey that was never published can be deleted from its editor, which goes back to the list.
    const scratchId = await addSurvey("Scratch");
    await menuOf("Scratch").click();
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
