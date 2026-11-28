import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";

import { businessActivityCoverage, businesses, createDatabaseClient } from "@lobbystack/db";

import dashboard from "../public/locales/en/dashboard.json" with { type: "json" };
import nav from "../public/locales/en/nav.json" with { type: "json" };
import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

const password = "All-Businesses-Password-123!";
const prefix = "all-businesses";
const copy = dashboard.allBusinesses;

function migrator() {
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("The disposable E2E database is required.");
  return createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
}

// Removes only this test's user and businesses, so copies running in parallel keep theirs.
async function removeFixtures(database: ReturnType<typeof migrator>, email: string, businessIds: string[]): Promise<void> {
  for (const businessId of businessIds) {
    await database.db.execute(sql`delete from public.outbox_messages where business_id = ${businessId} or payload->>'businessId' = ${businessId}`);
    await database.db.execute(sql`delete from public.businesses where id = ${businessId}`);
  }
  await database.db.execute(sql`delete from public.outbox_messages where aggregate_id in (select id from public.users where email = ${email})`);
  await database.db.execute(sql`delete from public.verifications where identifier = ${`email-verification-otp-${email}`}`);
  await database.db.execute(sql`delete from public.users where email = ${email}`);
}

// A count takes in every business in the database, and in the test database
// only this journey counts. Copies of it running side by side therefore take
// turns, from before a copy's businesses exist until they are counted, so
// each finds its own not counted yet. The turn is a lock held by a connection
// of its own, which the database lets go of if the test dies.
const TURN = "select pg_advisory_lock(hashtextextended('e2e:all-businesses', 0))";

// What the worker's activity.refresh job does every five minutes. No worker runs
// beside the test server, and the count answers only the worker actor. A pass
// counts the whole database's businesses a batch at a time, so it is asked
// again until this test's own are among those counted.
async function countActivity(database: ReturnType<typeof migrator>, businessIds: string[]): Promise<void> {
  await expect.poll(async () => {
    await database.db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.actor_type', 'worker', true)`);
      await tx.execute(sql`select * from app.refresh_business_activity(true, 100)`);
    });
    return (await database.db.select({ businessId: businessActivityCoverage.businessId }).from(businessActivityCoverage).where(inArray(businessActivityCoverage.businessId, businessIds))).length;
  }, { timeout: 20_000, message: "Wait for the count to reach this test's businesses." }).toBe(businessIds.length);
}

test("an account with several businesses sees them all on one page and opens any of them", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const database = migrator();
  const email = `${prefix}-${randomUUID()}@example.invalid`;
  const suffix = randomUUID().slice(0, 8);
  const main = `Main ${suffix}`;
  const studio = `Studio ${suffix}`;
  const annex = `Annex ${suffix}`;
  const open = (name: string) => copy.row.openBusiness.replace("{{name}}", name);
  const finishSetup = copy.row.finishSetupBusiness.replace("{{name}}", annex);
  const created: string[] = [];
  const turn = await database.pool.connect();
  try {
    await turn.query(TURN);
    await page.addInitScript(() => localStorage.setItem("lobbystack.locale", "en"));
    // Wide enough for the table. A narrower screen lists the same businesses as cards, which is checked below.
    await page.setViewportSize({ width: 1440, height: 900 });
    await isolateAuthRateLimit(page, email, testInfo);
    await page.goto("/en/signup");
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    const signedUp = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up/email") && response.request().method() === "POST");
    await page.locator('button[type="submit"]').click();
    expect((await signedUp).ok()).toBe(true);
    await completeSignupEmailVerification(page, email, password);
    await expect(page).toHaveURL(/\/onboarding\/business$/);

    // Main, the account's first business, and Studio are set up. Annex is left on the second step of its setup.
    const createBusiness = async (name: string, setUp: boolean) => {
      await page.getByLabel(onboarding.businessName.label).fill(name);
      const posted = page.waitForResponse((response) => response.url().endsWith("/api/businesses") && response.request().method() === "POST");
      await page.getByRole("button", { name: onboarding.businessName.continue }).click();
      const businessId = (await (await posted).json() as { businessId: string }).businessId;
      created.push(businessId);
      // The rest of onboarding has its own journeys; the dashboard opens once it's complete.
      if (setUp) await database.db.update(businesses).set({ onboardingStage: "complete" }).where(eq(businesses.id, businessId));
    };
    await createBusiness(main, true);
    await expect(page).toHaveURL(/\/onboarding\/website$/);
    await page.goto("/onboarding/business?create=true");
    await createBusiness(studio, true);
    await page.goto("/onboarding/business?create=true");
    await createBusiness(annex, false);
    await expect(page).toHaveURL(/\/onboarding\/website$/);

    // Annex is the active business and has no dashboard yet. The way back to the others is at the top right of its setup.
    const switched = page.waitForResponse((response) => response.url().endsWith("/api/businesses/switch") && response.request().method() === "POST");
    await page.getByRole("button", { name: onboarding.shell.allBusinesses, exact: true }).click();
    expect((await switched).request().postDataJSON()).toEqual({ businessId: created[0] });
    await expect(page).toHaveURL(/\/businesses$/);
    await expect(page.getByRole("heading", { name: copy.title, exact: true })).toBeVisible();

    // One row for each business: the two that are set up open, and the third goes on with its setup.
    const table = page.getByRole("table");
    await expect(table.getByRole("row")).toHaveCount(4);
    await expect(table.getByRole("button", { name: open(main), exact: true })).toBeVisible();
    await expect(table.getByRole("button", { name: open(studio), exact: true })).toBeVisible();
    await expect(table.getByRole("button", { name: finishSetup, exact: true })).toBeVisible();

    // Their 30-day numbers are counted ahead of time, and nobody has counted these yet.
    const counting = page.getByText(copy.notices.counting_other.replace("{{total}}", "3"), { exact: true });
    await expect(counting).toBeVisible();
    await expect(table.getByText(copy.row.noActivity, { exact: true })).toHaveCount(0);
    await countActivity(database, created);
    await page.reload();
    await expect(table.getByText(copy.row.noActivity, { exact: true })).toHaveCount(3);
    await expect(counting).toHaveCount(0);
    await turn.query("select pg_advisory_unlock_all()");

    // A phone has no room for the table and shows a card for each business instead.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(table).toBeHidden();
    await expect(page.getByRole("button", { name: open(main), exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: finishSetup, exact: true })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(table).toBeVisible();

    // The search narrows the list to a name, and the address keeps it.
    await page.getByRole("searchbox", { name: copy.search.label, exact: true }).fill(studio);
    await expect(table.getByRole("row")).toHaveCount(2);
    await expect(page).toHaveURL(new RegExp(`/businesses\\?q=Studio\\+${suffix}$`));

    // Open makes the business the active one and shows its Home.
    await table.getByRole("button", { name: open(studio), exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.locator('[data-slot="sidebar-header"]')).toContainText(studio);

    // From inside a business, the account menu leads back to the page.
    await page.locator('[data-slot="sidebar-footer"]').getByRole("button", { name: /@/ }).click();
    await page.getByRole("menuitem", { name: new RegExp(`^${nav.sidebar.allBusinesses}`) }).click();
    await expect(page).toHaveURL(/\/businesses$/);

    // A business whose setup isn't finished is among those not set up, and its button goes on with the setup.
    await page.getByRole("group", { name: copy.filters.label, exact: true }).getByRole("button", { name: new RegExp(`^${copy.filters.setup}`) }).click();
    await expect(page).toHaveURL(/\/businesses\?filter=setup$/);
    await table.getByRole("button", { name: finishSetup, exact: true }).click();
    await expect(page).toHaveURL(/\/onboarding\/website$/);
    await expect(page.getByRole("button", { name: onboarding.shell.allBusinesses, exact: true })).toBeVisible();
  } finally {
    // Closing the connection ends its turn, wherever the test stopped.
    turn.release(true);
    await removeFixtures(database, email, created);
    await database.pool.end();
  }
});
