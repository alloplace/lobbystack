import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { and, asc, eq, isNull, sql } from "drizzle-orm";

import { billingAccounts, businesses, createDatabaseClient, outboxMessages, surveyAnswers, surveyCohorts, surveyResponseCohorts, surveyResponses, users } from "@lobbystack/db";
import { createReceptionistInTransaction, createSurveyInTransaction, publishSurveyInTransaction, readSurveyCohortSortJob, sortSurveyCohortsPage, updateSurveyInTransaction } from "@lobbystack/domain";
import { SURVEY_DEFINITION_FORMAT, surveyResultsPath, type SurveyDefinition } from "@lobbystack/shared";

import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };
import settingsCopy from "../public/locales/en/settings.json" with { type: "json" };
import surveysCopy from "../public/locales/en/surveys.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

// A survey's cohorts in the dashboard, end to end (docs/features/surveys.md):
// an owner adds a cohort on the results page with a rule on the survey's
// answers, the survey's earlier responses are sorted by it, the page counts
// them by itself once that is done, the cohort narrows the figures and the
// list, a response says what put it there, the file names each response's
// cohorts, a cohort is asked to alert the team, the address the button in
// its alert's email leads to opens the results at the cohort with the
// response beside them, and a cohort is changed and removed. The owner then
// finds the alert among their own notifications and turns it off for
// themselves. The responses are written straight into the database as a
// settled conversation leaves them. A journey runs no worker, so it runs the
// pages of the sorting job itself, through the function the worker's job
// calls, and no alert is sent in it: what sends one is checked against the
// database (surveyCohortAlerts.integration.test.ts), and the address its
// email's button has by the email's own tests (templates.test.ts).

const password = "Survey-Cohorts-Password-123!";
const copy = surveysCopy.cohorts;
const results = surveysCopy.results;
const fill = (text: string, values: Record<string, string | number>) => Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`{{${key}}}`, String(value)), text);

const ZONE = "America/Regina";

function migrator() {
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("The disposable E2E database is required.");
  return createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
}

type Database = ReturnType<typeof migrator>;

// Removes only this test's user and business, so copies running in parallel keep theirs. The business takes its surveys, their responses and their cohorts with it.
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
  await database.db.update(businesses).set({ onboardingStage: "complete", timezone: ZONE }).where(eq(businesses.id, businessId));
  // Pro has room for a receptionist besides the default one, which a survey needs.
  await database.db.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", billingInterval: "month" })
    .onConflictDoUpdate({ target: billingAccounts.businessId, set: { plan: "pro", subscriptionState: "active", billingInterval: "month" } });
  return businessId;
}

const visitSurvey: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "To hear how your visit went",
  opening: "Thanks for taking our short visit survey.",
  audience: "The clinic's manager",
  closing: "That's everything. Thank you for your time.",
  closings: [],
  maxMinutes: 3,
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true },
    { key: "visit_type", label: "Visit type", ask: "Was your visit a check-up, a treatment or something else?", type: "single_choice", required: false, choices: [{ key: "check_up", label: "Check-up", synonyms: [] }, { key: "treatment", label: "Treatment", synonyms: [] }, { key: "something_else", label: "Something else", synonyms: [] }] },
  ],
};

// Twelve finished phone calls, newest first. Five gave 6 or less, three of them 4 or less, and two of the five came for a treatment.
const CALLS: Array<[score: number, visit: string]> = [
  [2, "treatment"], [3, "treatment"], [4, "check_up"], [5, "check_up"], [6, "check_up"], [7, "treatment"],
  [8, "check_up"], [8, "check_up"], [9, "treatment"], [9, "check_up"], [10, "check_up"], [10, "check_up"],
];

/** The clinic's visit survey, published for a receptionist of its own, with the twelve calls' responses. */
async function seedSurvey(database: Database, businessId: string, email: string): Promise<{ surveyId: string; newestId: string }> {
  const [owner] = await database.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  const actor = { businessId, actorUserId: owner!.id };
  return await database.db.transaction(async (tx) => {
    const receptionist = await createReceptionistInTransaction(tx, { ...actor, receptionist: { name: "Survey line", description: "Asks our visit survey", handle: `visits-${randomUUID().slice(0, 8)}` } });
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit survey", draft: visitSurvey } });
    await updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { receptionistIds: [receptionist.id] } });
    const published = await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
    const now = Date.now();
    const ids: string[] = [];
    for (const [index, [score, visit]] of CALLS.entries()) {
      // A minute apart, so the list has one order.
      const startedAt = new Date(now - (index + 1) * 60_000);
      const [response] = await tx.insert(surveyResponses).values({ businessId, surveyId: published.id, surveyVersionId: published.currentVersion!.id, receptionistId: receptionist.id, channel: "voice", status: "completed", language: "en", startedAt, endedAt: new Date(startedAt.getTime() + 45_000) }).returning({ id: surveyResponses.id });
      await tx.insert(surveyAnswers).values([
        { businessId, responseId: response!.id, questionKey: "recommend", status: "answered" as const, value: score, quote: `I'd say ${score}`, source: "voice" as const },
        { businessId, responseId: response!.id, questionKey: "visit_type", status: "answered" as const, value: visit, quote: null, source: "voice" as const },
      ]);
      ids.push(response!.id);
    }
    return { surveyId: published.id, newestId: ids[0]! };
  });
}

/**
 * The worker's part: runs the queued pages of the job that sorts a survey's
 * earlier responses, each through the function the job calls, until none is
 * left. Says how many responses joined a cohort.
 */
async function sortEarlierResponses(database: Database, businessId: string): Promise<number> {
  let joined = 0;
  for (let rounds = 0; rounds < 10; rounds += 1) {
    const queued = await database.db.select({ id: outboxMessages.id, payload: outboxMessages.payload }).from(outboxMessages)
      .where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "survey.sortCohorts"), isNull(outboxMessages.publishedAt)))
      .orderBy(asc(outboxMessages.createdAt), asc(outboxMessages.id));
    if (!queued.length) return joined;
    for (const message of queued) {
      const job = readSurveyCohortSortJob(message.payload);
      if (!job) throw new Error("A queued sorting job couldn't be read.");
      joined += (await sortSurveyCohortsPage({ db: database.db }, { businessId, ...job })).joined;
      await database.db.update(outboxMessages).set({ publishedAt: new Date() }).where(eq(outboxMessages.id, message.id));
    }
  }
  throw new Error("The sorting of earlier responses didn't end.");
}

test("an owner adds a cohort to a survey, sees its earlier responses sorted, narrows the results to it, and changes and removes it", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const database = migrator();
  const email = `survey-cohorts-${randomUUID()}@example.invalid`;
  let businessId: string | undefined;
  try {
    businessId = await signUpWithBusiness(page, testInfo, database, email, `Kitsilano Dental ${randomUUID().slice(0, 8)}`);
    const seeded = await seedSurvey(database, businessId, email);
    const cohortsPath = `/api/surveys/${seeded.surveyId}/cohorts`;

    const tile = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) }).first();
    const card = page.locator('[data-slot="card"]').filter({ has: page.locator('[data-slot="card-title"]', { hasText: new RegExp(`^${copy.title}$`) }) });
    const row = (name: string) => card.locator("[data-cohort]").filter({ has: page.getByRole("button", { name, exact: true }) });
    const list = page.getByRole("table", { name: results.responses.title, exact: true });
    const figures = page.locator("[aria-busy]");
    const settled = () => expect(figures).toHaveAttribute("aria-busy", "false");
    const changed = (method: string) => page.waitForResponse((response) => new URL(response.url()).pathname.startsWith(cohortsPath) && response.request().method() === method);
    /** How many places in cohorts the survey's responses have, as the database holds them. */
    const places = async () => (await database.db.select({ id: surveyResponseCohorts.responseId }).from(surveyResponseCohorts).where(eq(surveyResponseCohorts.businessId, businessId!))).length;

    await page.goto(`/agent/surveys/${seeded.surveyId}/results`);
    await expect(page.getByRole("heading", { level: 2, name: fill(results.heading, { name: "Visit survey" }), exact: true })).toBeVisible();
    await expect(tile(results.summary.responses)).toContainText("12");
    // A survey without cohorts invites its owner to add one, and has none to choose above the results.
    await expect(card.getByText(copy.empty, { exact: true })).toBeVisible();
    await expect(page.getByLabel(copy.filter, { exact: true })).toHaveCount(0);
    await expect(list.locator("thead")).not.toContainText(copy.title);

    // A new cohort starts from the survey's first question: a score of 6 or less.
    await card.getByRole("button", { name: copy.add, exact: true }).click();
    const adding = page.getByRole("dialog", { name: copy.dialog.addTitle, exact: true });
    await adding.getByLabel(copy.dialog.name, { exact: true }).fill("Detractors");
    await adding.getByLabel(copy.dialog.about, { exact: true }).fill("Gave 0 to 6");
    await expect(adding.getByRole("group", { name: fill(copy.dialog.condition, { number: 1 }), exact: true }).getByRole("combobox")).toHaveCount(3);
    await page.screenshot({ path: testInfo.outputPath("survey-cohort-dialog.png") });
    let saved = changed("POST");
    await adding.getByRole("button", { name: copy.dialog.add, exact: true }).click();
    const detractorsId = (await (await saved).json() as { cohort: { id: string; sorting: boolean } }).cohort.id;
    await expect(adding).toHaveCount(0);
    await expect(page.getByText(fill(copy.toast.added, { name: "Detractors" }), { exact: true })).toBeVisible();

    // Until the worker has applied the rule, the cohort says so and nothing is in it.
    await expect(row("Detractors")).toContainText(copy.sorting);
    await expect(row("Detractors").locator("[data-rule]")).toHaveText("Recommend is at most 6");
    await expect(row("Detractors")).toContainText("Gave 0 to 6");
    await expect(row("Detractors").locator("[data-count]")).toHaveText("0");
    expect(await places()).toBe(0);

    // The worker's job sorts the twelve responses, and the page counts them without being asked.
    expect(await sortEarlierResponses(database, businessId)).toBe(5);
    await expect(row("Detractors").locator("[data-count]")).toHaveText("5", { timeout: 20_000 });
    await expect(row("Detractors")).not.toContainText(copy.sorting);
    await expect(list.locator("thead")).toContainText(copy.title);
    await expect(list.locator("tbody tr")).toHaveCount(12);
    await expect(list.locator("tbody tr").filter({ hasText: "Detractors" })).toHaveCount(5);
    await card.screenshot({ path: testInfo.outputPath("survey-cohorts-card.png") });

    // The cohort's name narrows every figure and the list to its responses.
    const narrowedRead = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/surveys/${seeded.surveyId}/results` && new URL(response.url()).searchParams.get("cohort") === detractorsId);
    await row("Detractors").getByRole("button", { name: "Detractors", exact: true }).click();
    await narrowedRead;
    await settled();
    await expect(tile(results.summary.responses)).toContainText("5");
    await expect(list.locator("tbody tr")).toHaveCount(5);
    await expect(page.getByLabel(copy.filter, { exact: true })).toHaveValue(detractorsId);
    await expect(row("Detractors").getByRole("button", { name: "Detractors", exact: true })).toHaveAttribute("aria-pressed", "true");

    // The newest response gave a 2: its panel names the cohort and the answer that put it there.
    await expect(list.locator("tbody tr").first()).toHaveAttribute("data-response", seeded.newestId);
    await list.locator("tbody tr").first().getByRole("button").click();
    const panel = page.getByRole("dialog", { name: results.response.title, exact: true });
    await expect(panel.locator("[data-cohort]")).toHaveCount(1);
    await expect(panel.locator("[data-cohort]")).toContainText("Detractors");
    await expect(panel.locator("[data-cohort] .ph-mask")).toHaveText("Recommend is at most 6");
    // The panel fades in, and the picture is of it once it has.
    await expect(panel).toHaveCSS("opacity", "1");
    await page.screenshot({ path: testInfo.outputPath("survey-cohort-response.png") });
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // A second cohort with two conditions that a response must meet both of.
    await card.getByRole("button", { name: copy.add, exact: true }).click();
    await adding.getByLabel(copy.dialog.name, { exact: true }).fill("Unhappy after treatment");
    await adding.getByRole("button", { name: copy.dialog.addCondition, exact: true }).click();
    const second = adding.getByRole("group", { name: fill(copy.dialog.condition, { number: 2 }), exact: true });
    await second.getByLabel(surveysCopy.condition.question, { exact: true }).selectOption("visit_type");
    await second.getByLabel(surveysCopy.condition.value, { exact: true }).selectOption("treatment");
    await expect(adding.getByLabel(copy.dialog.match, { exact: true })).toHaveValue("all");
    // A cohort tells nobody until its owner asks. This one is to alert the team to each new response that joins.
    const alerting = adding.getByRole("switch", { name: copy.dialog.alert, exact: true });
    await expect(alerting).not.toBeChecked();
    await alerting.click();
    await expect(alerting).toBeChecked();
    // The switch slides over, and the picture is of it once it has.
    await page.screenshot({ path: testInfo.outputPath("survey-cohort-dialog-alert.png"), animations: "disabled" });
    saved = changed("POST");
    await adding.getByRole("button", { name: copy.dialog.add, exact: true }).click();
    const unhappy = await saved;
    expect(unhappy.status()).toBe(201);
    const unhappyCohort = (await unhappy.json() as { cohort: { id: string; alert: string } }).cohort;
    expect(unhappyCohort.alert).toBe("team");
    await expect(adding).toHaveCount(0);
    await expect(row("Unhappy after treatment").locator("[data-rule]")).toHaveText("Recommend is at most 6 and Visit type is Treatment");
    // The card marks the cohort that alerts the team, and only that one.
    await expect(row("Unhappy after treatment").locator("[data-alert]")).toHaveText(copy.alerts);
    await expect(row("Detractors").locator("[data-alert]")).toHaveCount(0);
    await card.screenshot({ path: testInfo.outputPath("survey-cohorts-card-alert.png") });
    expect(await sortEarlierResponses(database, businessId)).toBe(2);
    // The view is still the detractors', so the new cohort shows how far it overlaps them: all of it.
    await expect(row("Unhappy after treatment").locator("[data-count]")).toHaveText("2", { timeout: 20_000 });
    expect(await places()).toBe(7);

    // The button in the email of this cohort's alert leads to the response itself: the results open at the cohort, with the response beside them.
    await page.goto(surveyResultsPath(seeded.surveyId, { cohortId: unhappyCohort.id, responseId: seeded.newestId }));
    await expect(panel.locator("[data-cohort]")).toHaveCount(2);
    await expect(panel.locator("[data-cohort]").filter({ hasText: "Unhappy after treatment" }).locator(".ph-mask")).toHaveText("Recommend is at most 6 and Visit type is Treatment");
    await expect(panel).toHaveCSS("opacity", "1");
    await page.screenshot({ path: testInfo.outputPath("survey-cohort-linked-response.png") });
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    // Behind it the page is the cohort's: its two responses, and its name where a cohort is chosen.
    await expect(page.getByLabel(copy.filter, { exact: true })).toHaveValue(unhappyCohort.id);
    await expect(list.locator("tbody tr")).toHaveCount(2);
    await expect(list.locator("tbody tr").first()).toHaveAttribute("data-response", seeded.newestId);

    // Every response again: the file names each one's cohorts in one column.
    await page.getByRole("button", { name: results.filters.clear, exact: true }).click();
    await settled();
    await expect(list.locator("tbody tr")).toHaveCount(12);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: results.export.button, exact: true }).click();
    const lines = (await readFile(await (await download).path())).subarray(3).toString("utf8").split("\r\n");
    expect(lines[0]).toBe([...Object.values(results.export.columns).map((heading) => fill(heading, { zone: ZONE })), "Recommend", "Visit type"].join(","));
    expect(lines.filter((line) => line.includes(",No,Detractors; Unhappy after treatment,"))).toHaveLength(2);
    expect(lines.filter((line) => line.includes(",No,Detractors,"))).toHaveLength(3);
    expect(lines.slice(1, -1).filter((line) => line.includes(",No,,"))).toHaveLength(7);

    // A changed rule is applied to the earlier responses again: 4 or less leaves three.
    await card.getByRole("button", { name: fill(copy.moreOptions, { name: "Detractors" }), exact: true }).click();
    await page.getByRole("menuitem", { name: copy.edit, exact: true }).click();
    const editing = page.getByRole("dialog", { name: copy.dialog.editTitle, exact: true });
    await expect(editing.getByLabel(copy.dialog.name, { exact: true })).toHaveValue("Detractors");
    await editing.getByRole("group", { name: fill(copy.dialog.condition, { number: 1 }), exact: true }).getByLabel(surveysCopy.condition.value, { exact: true }).selectOption("4");
    saved = changed("PATCH");
    await editing.getByRole("button", { name: copy.dialog.save, exact: true }).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByText(fill(copy.toast.savedSorting, { name: "Detractors" }), { exact: true })).toBeVisible();
    await expect(row("Detractors")).toContainText(copy.sorting);
    await expect(row("Detractors").locator("[data-rule]")).toHaveText("Recommend is at most 4");
    await sortEarlierResponses(database, businessId);
    await expect(row("Detractors").locator("[data-count]")).toHaveText("3", { timeout: 20_000 });
    await expect(row("Detractors")).not.toContainText(copy.sorting);
    expect(await places()).toBe(5);

    // Removing a cohort asks first, and takes its places with it. The responses stay.
    await card.getByRole("button", { name: fill(copy.moreOptions, { name: "Unhappy after treatment" }), exact: true }).click();
    await page.getByRole("menuitem", { name: copy.remove, exact: true }).click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText(fill(copy.removal.title, { name: "Unhappy after treatment" }));
    saved = changed("DELETE");
    await question.getByRole("button", { name: copy.removal.confirm, exact: true }).click();
    expect((await saved).ok()).toBe(true);
    await expect(row("Unhappy after treatment")).toHaveCount(0);
    await expect(card.locator("[data-cohort]")).toHaveCount(1);
    await expect(tile(results.summary.responses)).toContainText("12");
    expect(await places()).toBe(3);
    expect((await database.db.select({ name: surveyCohorts.name }).from(surveyCohorts).where(eq(surveyCohorts.businessId, businessId))).map((cohort) => cohort.name)).toEqual(["Detractors"]);
    await page.screenshot({ path: testInfo.outputPath("survey-cohorts.png"), fullPage: true });

    // Each person takes the alert or not: it is listed with their other alerts, by email until they say otherwise, and their choice is kept.
    await page.goto("/settings/notifications");
    const mine = page.getByRole("checkbox", { name: `${settingsCopy.notifications.sources.email.title} - ${settingsCopy.notifications.events.surveyCohort.title}`, exact: true });
    await expect(mine).toBeChecked();
    // The alert for many responses from one QR sign is listed after it, and starts the same way.
    const burst = page.getByRole("checkbox", { name: `${settingsCopy.notifications.sources.email.title} - ${settingsCopy.notifications.events.surveyBurst.title}`, exact: true });
    await expect(burst).toBeChecked();
    await expect(page.getByText(settingsCopy.notifications.events.surveyBurst.description, { exact: true })).toBeVisible();
    await mine.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("survey-cohort-notifications.png") });
    const saving = () => page.waitForResponse((response) => new URL(response.url()).pathname === "/api/notification-preferences" && response.request().method() === "PUT");
    const chosen = saving();
    await mine.click();
    expect((await chosen).ok()).toBe(true);
    await page.reload();
    await expect(mine).not.toBeChecked();
    // The other alert came back as it was, and is theirs to turn off too.
    await expect(burst).toBeChecked();
    const quieted = saving();
    await burst.click();
    expect((await quieted).ok()).toBe(true);
    await page.reload();
    await expect(burst).not.toBeChecked();
    await expect(mine).not.toBeChecked();
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});
