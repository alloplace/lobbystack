import { createHash, randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { billingAccounts, businesses, createDatabaseClient, knowledgeChunks, knowledgeDocuments, outboxMessages, users, widgetKeys, withBusinessTransaction, type Database } from "@lobbystack/db";
import { createBusiness, createKnowledgeSnippetInTransaction, refreshBusinessSnapshot } from "@lobbystack/domain";
import { startWidgetProvider } from "./fixtures/widget-provider";
import english from "../public/locales/en/widget.json" with { type: "json" };

// Links from the knowledge in the website chat
// (docs/knowledge/architecture.md#give-links-in-answers), end to end: a text
// entry has the documentation's address in its words, and a page of the
// business's website is in the knowledge. For a visitor who asks for a link,
// the stand-in model searches the knowledge and gives both addresses in its
// reply: the one the text entry writes, and the page's own, which only the
// search's result holds. The widget shows them as links inside the reply's
// words, never as cards, and each opens in a new tab. Like the other chat
// journeys, it shows the chain from the widget to the database, never a
// model's judgment.

const DOCS = "https://docs.example.invalid/api/start";
const PAGE = "https://example.invalid/developers/guide";

let provider: Awaited<ReturnType<typeof startWidgetProvider>> | undefined;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => { if (process.env.WIDGET_E2E === "1") provider = await startWidgetProvider(); });
test.afterAll(async () => { if (provider) await new Promise<void>((resolve, reject) => provider!.server.close(error => error ? reject(error) : resolve())); });

async function seedBusiness(database: Database) {
  const userId = randomUUID();
  const email = `${userId}@example.invalid`;
  await database.insert(users).values({ id: userId, email, normalizedEmail: email, name: "Sam Owner" });
  const { businessId } = await createBusiness({ db: database }, { userId, name: "Harbour Software", timezone: "UTC", businessType: "service_company", deploymentMode: "self_hosted_standard" });
  await database.update(businesses).set({ onboardingStage: "complete" }).where(eq(businesses.id, businessId));
  await database.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "self_hosted_standard", subscriptionState: "active" });
  await withBusinessTransaction(database, { businessId, userId, actorType: "operator" }, async (tx) => {
    // A text entry that writes the address in its words, as an owner would.
    await createKnowledgeSnippetInTransaction(tx, { businessId, title: "API documentation", content: `Our API documentation is at ${DOCS}. It covers keys and limits.` });
    // A page of the business's website, as a crawl saves it: its own document, with the page's address.
    const content = "The developer guide explains the API, how to get keys, and the documentation of every endpoint.";
    const [page] = await tx.insert(knowledgeDocuments).values({ businessId, sourceType: "website", title: "Developer guide", sourceUrl: PAGE, status: "indexed", processingProgress: 100 }).returning({ id: knowledgeDocuments.id });
    await tx.insert(knowledgeChunks).values({ businessId, documentId: page!.id, sequence: 0, content, contentHash: createHash("sha256").update(content).digest("hex") });
  });
  const key = `knowledge-link-e2e-${randomUUID()}`;
  await database.insert(widgetKeys).values({ businessId, keyHash: createHash("sha256").update(key).digest("hex"), allowedOrigins: ["http://localhost:18090"], config: { title: "Harbour Software", localeOverride: "en" } });
  await refreshBusinessSnapshot({ db: database }, { businessId });
  return { userId, businessId, key };
}

test("a visitor who asks for a link gets the knowledge's web addresses inside the reply, as links that open a new tab", async ({ browser }) => {
  test.skip(process.env.WIDGET_E2E !== "1", "Requires the isolated local AI endpoint; never run against live provider keys.");
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("Disposable E2E database required.");
  const database = createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
  const { userId, businessId, key } = await seedBusiness(database.db);
  const context = await browser.newContext({ locale: "en", deviceScaleFactor: 2 });
  // The example addresses lead nowhere: the browser gets a stand-in page for them.
  await context.route(/^https:\/\/(docs\.)?example\.invalid\//, route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Documentation</title><h1>Documentation</h1>" }));
  try {
    const page = await context.newPage();
    await page.goto(`http://localhost:18090/widget-host?key=${key}`);
    await page.getByRole("button", { name: "Open chat", exact: true }).click();
    const frame = page.frameLocator('iframe[title="Chat with us"]');
    const composer = frame.getByRole("textbox", { name: english.chat.composerPlaceholder, exact: true });
    await expect(composer).toBeEnabled();

    await composer.fill("Do you have a link to your API documentation?");
    await composer.press("Enter");
    const reply = frame.locator(".widget-message-content").filter({ hasText: "Our API documentation is at" });
    await expect(reply).toBeVisible({ timeout: 20_000 });
    // Both addresses are links inside the reply's words, the sentence's full stop left out of the first.
    const links = reply.getByRole("link");
    await expect(links).toHaveCount(2);
    await expect(reply.getByRole("link", { name: `${DOCS} (${english.chat.opensInNewTab})`, exact: true })).toBeVisible();
    await expect(reply.getByRole("link", { name: `Developer guide (${english.chat.opensInNewTab})`, exact: true })).toBeVisible();
    expect(await links.evaluateAll(anchors => anchors.map(anchor => ({ href: anchor.getAttribute("href"), target: anchor.getAttribute("target"), rel: anchor.getAttribute("rel") })))).toEqual([
      { href: DOCS, target: "_blank", rel: "noreferrer noopener" },
      { href: PAGE, target: "_blank", rel: "noreferrer noopener" },
    ]);
    // What the visitor reads: the reply's words, with each note for screen readers left out.
    expect(await reply.evaluate(element => { const shown = element.cloneNode(true) as HTMLElement; shown.querySelectorAll(".sr-only").forEach(note => note.remove()); return shown.textContent; })).toBe(`Our API documentation is at ${DOCS}. You can also read Developer guide.`);
    // Not a card: the chat shows no download list.
    await expect(frame.getByRole("list", { name: english.chat.packageLinks })).toHaveCount(0);
    await page.locator('iframe[title="Chat with us"]').screenshot({ path: test.info().outputPath("widget-knowledge-link.png") });

    // A link opens a new tab, and the chat stays where it was.
    const opened = await Promise.all([context.waitForEvent("page"), reply.getByRole("link", { name: `${DOCS} (${english.chat.opensInNewTab})`, exact: true }).click()]).then(([tab]) => tab);
    await opened.waitForLoadState();
    expect(opened.url()).toBe(DOCS);
    await expect(opened.getByRole("heading", { name: "Documentation" })).toBeVisible();
    // A page opened from the chat can't reach back into it.
    expect(await opened.evaluate(() => window.opener)).toBeNull();
    await opened.close();
    expect(page.url()).toBe(`http://localhost:18090/widget-host?key=${key}`);
    await expect(reply).toBeVisible();

    // The chat's history brings the links back after a reload.
    await page.reload();
    await page.getByRole("button", { name: "Open chat", exact: true }).click();
    const again = frame.locator(".widget-message-content").filter({ hasText: "Our API documentation is at" });
    await expect(again.getByRole("link")).toHaveCount(2, { timeout: 20_000 });
    expect(await again.getByRole("link").evaluateAll(anchors => anchors.map(anchor => anchor.getAttribute("href")))).toEqual([DOCS, PAGE]);
  } finally {
    await context.close();
    await database.db.delete(outboxMessages).where(eq(outboxMessages.businessId, businessId));
    await database.db.delete(businesses).where(eq(businesses.id, businessId));
    await database.db.delete(users).where(eq(users.id, userId));
    await database.pool.end();
  }
});
