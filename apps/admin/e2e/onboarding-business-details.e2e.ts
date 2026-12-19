import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";

import { businesses, businessPublicProfiles, createDatabaseClient } from "@lobbystack/db";

import onboarding from "../public/locales/en/onboarding.json" with { type: "json" };

import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

// The first onboarding step's owner's name and address
// (docs/features/onboarding.md#name-the-business): the country guessed from
// the browser's time zone, the details saved with the new business, shown
// again on a return to the step and saved again with the name.

const password = "Business-Details-Password-123!";
const prefix = "business-details";

function migrator() {
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("The disposable E2E database is required.");
  return createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
}

// Removes only this test's user and business, so copies running in parallel keep theirs.
async function removeFixtures(database: ReturnType<typeof migrator>, email: string, businessId: string | undefined): Promise<void> {
  if (businessId) await database.db.execute(sql`delete from public.businesses where id = ${businessId}`);
  await database.db.execute(sql`delete from public.outbox_messages where aggregate_id in (select id from public.users where email = ${email})`);
  await database.db.execute(sql`delete from public.verifications where identifier = ${`email-verification-otp-${email}`}`);
  await database.db.execute(sql`delete from public.users where email = ${email}`);
}

// A browser in Toronto, whose time zone is in Canada.
test.use({ timezoneId: "America/Toronto" });

test("the first step keeps the owner's name and the address, with the country from the browser's time zone", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const database = migrator();
  const email = `${prefix}-${randomUUID()}@example.invalid`;
  const copy = onboarding.businessName;
  let businessId: string | undefined;
  try {
    const saved = async (id: string) => ({
      ownerName: (await database.db.select({ ownerName: businesses.ownerName }).from(businesses).where(eq(businesses.id, id)))[0]?.ownerName,
      page: (await database.db.select({ published: businessPublicProfiles.published, settingsSaved: businessPublicProfiles.settingsSaved, line1: businessPublicProfiles.addressLine1, postalCode: businessPublicProfiles.postalCode, countryCode: businessPublicProfiles.countryCode })
        .from(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, id)))[0],
    });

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

    // Only the name is required, and the country starts as the time zone's.
    await expect(page.getByTestId("required-note")).toHaveText(copy.requiredNote);
    const country = page.getByLabel(copy.countryLabel, { exact: true });
    await expect(country).toHaveValue("CA");
    await page.getByLabel(copy.label).fill(`Business Details ${randomUUID().slice(0, 8)}`);
    await page.getByLabel(copy.ownerLabel, { exact: true }).fill("Jordan Lee");
    await page.getByLabel(copy.streetLabel, { exact: true }).fill("418 Larkspur Street");
    await page.getByLabel(copy.postalCodeLabel, { exact: true }).fill("M5V 2T6");
    await page.screenshot({ path: testInfo.outputPath("onboarding-business-details.png"), fullPage: true });
    const created = page.waitForResponse((response) => response.url().endsWith("/api/businesses") && response.request().method() === "POST");
    await page.getByRole("button", { name: copy.continue }).click();
    const createdResponse = await created;
    expect(createdResponse.status()).toBe(201);
    businessId = (await createdResponse.json() as { businessId: string }).businessId;
    expect(await saved(businessId)).toEqual({ ownerName: "Jordan Lee", page: { published: false, settingsSaved: false, line1: "418 Larkspur Street", postalCode: "M5V 2T6", countryCode: "CA" } });
    await expect(page).toHaveURL(/\/onboarding\/(plan|website)$/);

    // The browser's Back draws the step as it was before the business was made.
    // The saved details still show, once the server sends them, and Continue keeps them.
    await page.goBack();
    await expect(page).toHaveURL(/\/onboarding\/business$/);
    await expect(page.getByLabel(copy.ownerLabel, { exact: true })).toHaveValue("Jordan Lee");
    await expect(page.getByLabel(copy.streetLabel, { exact: true })).toHaveValue("418 Larkspur Street");
    await expect(page.getByLabel(copy.postalCodeLabel, { exact: true })).toHaveValue("M5V 2T6");
    const updatedAfterBack = page.waitForResponse((response) => response.url().includes("/api/businesses?") && response.request().method() === "PATCH");
    const movedAfterBack = page.waitForResponse((response) => response.url().includes("/api/onboarding/stage?") && response.request().method() === "POST");
    await page.getByRole("button", { name: copy.continue }).click();
    expect((await updatedAfterBack).ok()).toBe(true);
    expect((await movedAfterBack).ok()).toBe(true);
    await expect(page).toHaveURL(/\/onboarding\/(plan|website)$/);
    expect(await saved(businessId)).toEqual({ ownerName: "Jordan Lee", page: { published: false, settingsSaved: false, line1: "418 Larkspur Street", postalCode: "M5V 2T6", countryCode: "CA" } });

    // Back on the step, the details show again, and Continue saves what changed with the name.
    await page.goto("/onboarding/business");
    await expect(page.getByLabel(copy.ownerLabel, { exact: true })).toHaveValue("Jordan Lee");
    await expect(page.getByLabel(copy.streetLabel, { exact: true })).toHaveValue("418 Larkspur Street");
    await expect(country).toHaveValue("CA");
    await country.selectOption("US");
    await page.getByLabel(copy.postalCodeLabel, { exact: true }).fill("98101");
    const updated = page.waitForResponse((response) => response.url().includes("/api/businesses?") && response.request().method() === "PATCH");
    // After the save, Continue moves the stage on and opens the next step. The
    // business is removed below, so wait for both, or the move finds no business.
    const moved = page.waitForResponse((response) => response.url().includes("/api/onboarding/stage?") && response.request().method() === "POST");
    await page.getByRole("button", { name: copy.continue }).click();
    expect((await updated).ok()).toBe(true);
    expect((await moved).ok()).toBe(true);
    await expect(page).toHaveURL(/\/onboarding\/(plan|website)$/);
    expect(await saved(businessId)).toEqual({ ownerName: "Jordan Lee", page: { published: false, settingsSaved: false, line1: "418 Larkspur Street", postalCode: "98101", countryCode: "US" } });
  } finally {
    await removeFixtures(database, email, businessId);
    await database.pool.end();
  }
});
