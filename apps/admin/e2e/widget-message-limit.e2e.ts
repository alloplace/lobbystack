import { createHash, randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { billingAccounts, businesses, createDatabaseClient, messages, outboxMessages, widgetKeys } from "@lobbystack/db";
import { WIDGET_CHAT_MESSAGE_MAX_LENGTH as LIMIT } from "@lobbystack/shared/widget";
import { startWidgetProvider } from "./fixtures/widget-provider";
import english from "../public/locales/en/widget.json" with { type: "json" };

// A message's length in the website chat
// (docs/features/website-widget.md#know-the-limits), in a browser: the box
// takes no more than a message holds as the visitor types or pastes, and a
// red line says the limit is reached. A message of exactly the limit is sent
// and saved whole. A longer one, as a chat window older than the limit sends
// it, is refused with words that say how long a message can be, and nothing
// of it is saved.

let provider: Awaited<ReturnType<typeof startWidgetProvider>> | undefined;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => { if (process.env.WIDGET_E2E === "1") provider = await startWidgetProvider(); });
test.afterAll(async () => { if (provider) await new Promise<void>((resolve, reject) => provider!.server.close(error => error ? reject(error) : resolve())); });

const max = new Intl.NumberFormat("en").format(LIMIT);
const limitReached = english.chat.characterLimitReached.replace("{{max}}", max);
const tooLong = english.chat.messageTooLong.replace("{{max}}", max);

test("the chat's box stops at a message's limit, and the server refuses a longer message", async ({ browser }) => {
  test.skip(process.env.WIDGET_E2E !== "1", "Requires the isolated local AI endpoint; never run against live provider keys.");
  const databaseUrl = process.env.REPLACEMENT_E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("Disposable E2E database required.");
  const database = createDatabaseClient("lobbystack_migrator", { DATABASE_URL: databaseUrl });
  const businessId = randomUUID(); const key = `widget-e2e-${randomUUID()}`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "en" });
  const inbound = async () => (await database.db.select().from(messages).where(and(eq(messages.businessId, businessId), eq(messages.direction, "inbound")))).map(message => message.body);
  try {
    await database.db.insert(businesses).values({ id: businessId, name: "Widget certification", slug: key, timezone: "UTC", businessType: "clinic", defaultLocale: "en", onboardingStage: "complete", deploymentMode: "self_hosted_standard" });
    await database.db.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "self_hosted_standard", subscriptionState: "active" });
    await database.db.insert(widgetKeys).values({ businessId, keyHash: createHash("sha256").update(key).digest("hex"), allowedOrigins: ["http://localhost:18090"], config: { title: "Widget certification", localeOverride: "en" } });
    const page = await context.newPage();
    await page.goto(`http://localhost:18090/widget-host?key=${key}`);
    await page.getByRole("button", { name: "Open chat", exact: true }).click();
    const frame = page.frameLocator('iframe[title="Chat with us"]');
    const composer = frame.getByRole("textbox", { name: english.chat.composerPlaceholder, exact: true });
    await expect(composer).toBeEnabled();
    await expect(composer).toHaveAttribute("maxlength", String(LIMIT));

    // Typing stops at the limit, and the red line shows only once it is reached.
    await composer.fill("a".repeat(LIMIT - 1));
    await expect(frame.getByText(limitReached, { exact: true })).toHaveCount(0);
    await composer.pressSequentially("bcd");
    await expect(composer).toHaveValue(`${"a".repeat(LIMIT - 1)}b`);
    await expect(composer).toHaveAccessibleDescription(limitReached);
    const note = frame.locator(`[id="${await composer.getAttribute("aria-describedby")}"]`);
    await expect(note).toBeVisible();
    await expect(note).toHaveText(limitReached);
    await expect(frame.locator("[aria-live='polite']", { hasText: limitReached })).toHaveCount(1);

    // A longer text pasted in is cut at the limit.
    await composer.fill("");
    await expect(note).toHaveCount(0);
    await page.evaluate((text) => {
      const source = document.createElement("textarea");
      source.id = "copied-text";
      source.value = text;
      document.body.append(source);
    }, "x".repeat(LIMIT + 500));
    await page.locator("#copied-text").selectText();
    await page.keyboard.press("ControlOrMeta+C");
    await composer.click();
    await page.keyboard.press("ControlOrMeta+V");
    await expect(composer).toHaveValue("x".repeat(LIMIT));
    await expect(note).toHaveText(limitReached);

    // A message of exactly the limit is sent, answered and saved whole.
    await composer.press("Enter");
    await expect(frame.getByText("We are open weekdays.", { exact: true })).toBeVisible();
    await expect.poll(inbound).toEqual(["x".repeat(LIMIT)]);

    // A chat window older than the limit sends a longer message: the server
    // refuses it, the widget says how long a message can be, and nothing of it is saved.
    await context.route("**/api/widget/chat", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      await route.continue({ postData: JSON.stringify({ ...body, content: "y".repeat(LIMIT + 1) }) });
    });
    const refusal = page.waitForResponse(response => new URL(response.url()).pathname === "/api/widget/chat");
    await composer.fill("One more question.");
    await composer.press("Enter");
    const refused = await refusal;
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toEqual({ code: "chat_message_too_long", error: `A chat message can be up to ${LIMIT} characters.` });
    await expect(frame.getByText(tooLong, { exact: true })).toBeVisible();
    expect(await inbound()).toEqual(["x".repeat(LIMIT)]);
  } finally {
    await context.close();
    await database.db.delete(outboxMessages).where(eq(outboxMessages.businessId, businessId));
    await database.db.delete(businesses).where(eq(businesses.id, businessId));
    await database.pool.end();
  }
});
