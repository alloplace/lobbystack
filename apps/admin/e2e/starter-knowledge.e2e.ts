import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { and, eq, sql } from "drizzle-orm";

import { createDatabaseClient, outboxMessages, starterKnowledgeLoads } from "@lobbystack/db";
import { loadStarterKnowledge, type BinaryStorageProvider } from "@lobbystack/domain";
import { STARTER_INDUSTRIES } from "@lobbystack/starter-knowledge/catalog";

import { respectingAuthRateLimit } from "./fixtures/auth-rate-limit";
import { completeSignupEmailVerification, isolateAuthRateLimit } from "./fixtures/email-verification";

// Runs against a server started with industry starter knowledge on, by
// playwright.starter-knowledge.config.ts (docs/features/starter-knowledge.md):
// onboarding's last step asks what kind of business it is, and the Knowledge
// page shows the industry's starter knowledge. That server leaves one
// industry, auto repair, out of what it offers (STARTER_KNOWLEDGE_EXCLUDE), so
// the journey sees the setting reach both pickers. The other journeys' server
// has starter knowledge off, so operator-auth.e2e.ts finishes onboarding on
// the attribution step.

const password = "Replacement-E2E-Password-123!";
const prefix = "starter-e2e";

function databaseUrl(): string {
  const url = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!url) throw new Error("REPLACEMENT_E2E_DATABASE_URL is required.");
  return url;
}

/**
 * Best effort only. The isolated runner builds a fresh database per run, so
 * leftovers are not a correctness concern, and a tidy-up that cannot reach the
 * schema must not fail the assertion it exists to support. The business's
 * starter knowledge goes with it.
 */
async function cleanup(): Promise<void> {
  const url = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!url) return;
  const database = createDatabaseClient("lobbystack_migrator", { DATABASE_URL: url });
  try {
    await database.db.execute(sql`delete from public.businesses where id in (select b.business_id from public.business_memberships b join public.users u on u.id = b.user_id where u.email like ${`${prefix}-%@example.invalid`})`);
    await database.db.execute(sql`delete from public.outbox_messages where aggregate_id in (select id from public.users where email like ${`${prefix}-%@example.invalid`})`);
    await database.db.execute(sql`delete from public.verifications where identifier like ${`email-verification-otp-${prefix}-%@example.invalid`}`);
    await database.db.execute(sql`delete from public.users where email like ${`${prefix}-%@example.invalid`}`);
  } catch {
    // A database this spec cannot reach holds nothing it created.
  } finally {
    await database.pool.end().catch(() => undefined);
  }
}

test.beforeAll(cleanup);
test.afterAll(cleanup);

const emailOf = (identity: string, testInfo: TestInfo) => `${prefix}-${identity}-${testInfo.retry}@example.invalid`;

async function signUp(page: Page, email: string, testInfo: TestInfo): Promise<void> {
  await isolateAuthRateLimit(page, email, testInfo);
  await page.goto("/en/signup");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  const response = await respectingAuthRateLimit(async () => {
    const submitted = page.waitForResponse(response => response.url().endsWith("/api/auth/sign-up/email") && response.request().method() === "POST");
    await page.locator('button[type="submit"]').click();
    return await submitted;
  });
  expect(response.ok()).toBe(true);
  await completeSignupEmailVerification(page, email, password);
  await expect(page).toHaveURL(/\/onboarding\/business$/);
}

/** The person's business as onboarding left it, its starter knowledge loads and the worker's queued jobs for them. */
async function stored(email: string) {
  const database = createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl() });
  try {
    const result = await database.db.execute<{ id: string; industry: string | null; onboarding_stage: string; onboarding_attribution: string | null }>(sql`
      select b.id, b.industry, b.onboarding_stage, b.onboarding_attribution
      from public.users u
      join public.businesses b on b.id = u.active_business_id
      where u.email = ${email}
      limit 1
    `);
    const business = result.rows[0];
    if (!business) throw new Error("The person has no business.");
    const loads = await database.db.select().from(starterKnowledgeLoads).where(eq(starterKnowledgeLoads.businessId, business.id));
    const jobs = await database.db.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, business.id), eq(outboxMessages.topic, "knowledge.loadStarter")));
    return { business, loads, jobs };
  } finally {
    await database.pool.end();
  }
}

/** How many columns a picker's cards sit in: the distinct left edges among them. */
async function cardColumns(cards: ReturnType<Page["locator"]>): Promise<number> {
  return await cards.evaluateAll((all) => new Set(all.map((card) => Math.round(card.getBoundingClientRect().left))).size);
}

/**
 * How each row of a picker's cards is filled: "two" for a pair, "whole" for
 * one card as wide as the grid, and "hole" for one card beside an empty place.
 */
async function rowFill(cards: ReturnType<Page["locator"]>): Promise<string[]> {
  return await cards.evaluateAll((all) => {
    const boxes = all.map((card) => card.getBoundingClientRect());
    const left = Math.round(Math.min(...boxes.map((box) => box.left)));
    const right = Math.round(Math.max(...boxes.map((box) => box.right)));
    const rows = new Map<number, DOMRect[]>();
    for (const box of boxes) rows.set(Math.round(box.top), [...(rows.get(Math.round(box.top)) ?? []), box]);
    return [...rows.values()].map((row) => row.length === 2 ? "two" : row.length === 1 && Math.round(row[0]!.left) === left && Math.round(row[0]!.right) === right ? "whole" : "hole");
  });
}

/** The leftmost and rightmost edges among some elements, to the pixel. */
async function outerEdges(elements: ReturnType<Page["locator"]>): Promise<{ left: number; right: number }> {
  return await elements.evaluateAll((all) => {
    const boxes = all.map((element) => element.getBoundingClientRect());
    return { left: Math.round(Math.min(...boxes.map((box) => box.left))), right: Math.round(Math.max(...boxes.map((box) => box.right))) };
  });
}

/** Where the worker would put the starter guides; nothing in this journey reads them back. */
function memoryStorage(): BinaryStorageProvider {
  const objects = new Map<string, Uint8Array>();
  return {
    putObject: async ({ key, body }) => { objects.set(key, body); },
    createUpload: async () => ({ url: "https://storage.invalid/upload" }),
    headObject: async () => null,
    deleteObject: async ({ key }) => { objects.delete(key); },
    createDownloadUrl: async () => "https://storage.invalid/download",
  };
}

test("a new owner picks the industry at the end of onboarding and finds its starter knowledge on the Knowledge page", async ({ page }, testInfo) => {
  // Signup runs a full email round trip, and the walk opens every step.
  test.setTimeout(240_000);
  const email = emailOf("owner", testInfo);
  const name = `Harbour Strata ${testInfo.retry}`;
  await signUp(page, email, testInfo);
  await page.getByLabel("Business name").fill(name);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL("/onboarding/website");
  await page.getByRole("button", { name: "I don't have a website" }).click();
  await expect(page).toHaveURL("/onboarding/knowledge");
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page).toHaveURL("/onboarding/greeting");
  await page.getByLabel("Greeting").fill("Thanks for calling. How can we help?");
  await page.getByRole("button", { name: "Continue" }).click();

  // Free has no number to pick, so the last step follows the greeting: the
  // industry step, in the attribution step's place and on its dot.
  await expect(page).toHaveURL("/onboarding/industry");
  await expect(page.getByRole("heading", { name: `What kind of business is ${name}?` })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Onboarding progress: step 7 of 7" })).toBeVisible();
  await page.goto("/onboarding/attribution");
  await expect(page).toHaveURL("/onboarding/industry");

  // Strata property management is the first industry offered, and its card says under the name what its starter knowledge covers.
  const cards = page.locator("button[aria-pressed]");
  await expect(cards.first()).toHaveAccessibleName("Strata property management");
  await expect(cards.first()).toHaveAccessibleDescription(/^Leaks and building emergencies/);
  await expect(cards.first().getByText("Leaks and building emergencies", { exact: false })).toBeVisible();
  // Real estate comes right after property management, and other local business last. The server leaves auto
  // repair out, so its card is gone, and every other industry is there.
  await expect(cards.nth(2)).toHaveAccessibleName("Real estate brokerage");
  await expect(cards.nth(3)).toHaveAccessibleName("Real estate agent");
  await expect(cards.last()).toHaveAccessibleName("Other local business");
  await expect(page.getByRole("button", { name: "Auto repair" })).toHaveCount(0);
  await expect(cards).toHaveCount(STARTER_INDUSTRIES.length - 1);
  // One grid, with no group headings between the cards: two cards to a row, never more, and no row with a hole.
  await expect(page.getByRole("heading", { level: 3 })).toHaveCount(0);
  expect(await cardColumns(cards)).toBe(2);
  const offered = STARTER_INDUSTRIES.length - 1;
  expect(await rowFill(cards)).toEqual([...Array<string>(Math.floor(offered / 2)).fill("two"), ...(offered % 2 ? ["whole"] : [])]);
  const finish = page.getByRole("button", { name: "Finish", exact: true });
  await expect(finish).toBeDisabled();
  await page.getByRole("button", { name: "Strata property management" }).click();
  const starter = page.getByRole("checkbox", { name: "Add starter answers for this industry" });
  await expect(starter).toBeChecked();
  // Its card is as wide as the two columns of industry cards above it: its edges are theirs, and its label starts where their names do.
  const starterCard = page.locator("[data-slot=surface]").filter({ has: starter });
  await expect(starterCard).toHaveCount(1);
  expect(await outerEdges(starterCard)).toEqual(await outerEdges(cards));
  expect((await outerEdges(starterCard.locator("label"))).left).toBe((await outerEdges(cards.first().locator('[id$="-name"]'))).left);
  // The step doesn't ask how the owner heard about the app: the cards, the checkbox, Finish and Skip are all of it.
  await expect(page.getByText(/How did you hear about/)).toHaveCount(0);
  await expect(page.locator("main select, main [role=combobox]")).toHaveCount(0);
  await finish.click();
  await expect(page).toHaveURL("/");

  // Finishing saved the industry, with no answer to that question, and queued the starter knowledge for the worker.
  const finished = await stored(email);
  expect(finished.business).toMatchObject({ industry: "strata_management", onboarding_stage: "complete", onboarding_attribution: null });
  expect(finished.loads).toEqual([expect.objectContaining({ industry: "strata_management", status: "queued", origin: "onboarding" })]);
  const loadId = finished.loads[0]!.id;
  expect(finished.jobs).toEqual([{ payload: { loadId } }]);

  // The worker's job, run here with the worker's role and code, as no worker runs beside this server.
  const worker = createDatabaseClient("lobbystack_worker");
  try {
    expect(await loadStarterKnowledge({ db: worker.db }, { businessId: finished.business.id, loadId }, memoryStorage())).toMatchObject({ status: "loaded", failed: 0 });
  } finally {
    await worker.pool.end();
  }

  await page.goto("/agent/knowledge");
  const card = page.locator("[data-slot=card]").filter({ hasText: "Starter knowledge: Strata property management" });
  await expect(card.getByText("Ready", { exact: true })).toBeVisible();
  await expect(card.getByText("Callers already get these answers.", { exact: false })).toBeVisible();
  // Each starter guide and answer in the list carries the badge.
  const list = page.getByRole("table");
  await expect(list.getByText("Starter", { exact: true }).first()).toBeVisible();
  await card.getByRole("button", { name: "Mark as reviewed" }).click();
  await expect(card.getByText(/^Reviewed on /)).toBeVisible();

  // Removing it deletes what the owner hadn't changed, and the card offers it again.
  await card.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Add starter knowledge for your industry")).toBeVisible();
  // Its picker offers the same industries the same way, starting on the one picked at onboarding.
  await page.getByRole("button", { name: "Choose an industry" }).click();
  const picker = page.getByRole("dialog");
  await expect(picker.getByRole("button", { name: "Strata property management" })).toHaveAttribute("aria-pressed", "true");
  await expect(picker.getByRole("button", { name: "Auto repair" })).toHaveCount(0);
  await expect(picker.locator("button[aria-pressed]")).toHaveCount(STARTER_INDUSTRIES.length - 1);
  expect(await cardColumns(picker.locator("button[aria-pressed]"))).toBe(2);
  expect(await rowFill(picker.locator("button[aria-pressed]"))).not.toContain("hole");
  await picker.getByRole("button", { name: "Cancel" }).click();
  await expect(picker).toBeHidden();
  // The owner skipped the knowledge step, so nothing is left in the list.
  await expect(list.getByText("No knowledge added yet.")).toBeVisible();
  await expect(list.getByText("Starter", { exact: true })).toHaveCount(0);
  expect((await stored(email)).loads).toEqual([expect.objectContaining({ id: loadId, status: "removed" })]);
});
