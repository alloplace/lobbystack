import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { afterAll, describe, expect, it } from "vitest";
import { billingAccounts, billingPackPlans, billingPacks, billingUsageMonths, businessActivityCoverage, businessActivityDaily, businessMemberships, businesses, calls, conversations, createDatabaseClient, inboxItems, phoneNumbers, unansweredQuestions, users, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { listAccountBusinesses, type AccountBusiness, type AccountBusinessListOptions } from "./accountOverview";
import { readBillingPlanLimits } from "./billingPlans";
import { periodKeyFor } from "./usage";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Account overview integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  try {
    await client!.db.transaction(async (tx) => {
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

/** Runs as the dashboard's own database login, which is the only one the read answers. */
async function asApp<T>(tx: DatabaseTransaction, run: (db: Database) => Promise<T>): Promise<T> {
  await tx.execute(sql`set local role lobbystack_app`);
  try {
    return await run(tx as unknown as Database);
  } finally {
    await tx.execute(sql`reset role`);
  }
}

const overview = async (tx: DatabaseTransaction, userId: string, options: AccountBusinessListOptions = {}) => await asApp(tx, (db) => listAccountBusinesses(db, userId, { sort: "name", ...options }));

async function person(tx: DatabaseTransaction) {
  const id = randomUUID();
  await tx.insert(users).values({ id, email: `${id}@example.invalid`, normalizedEmail: `${id}@example.invalid` });
  return id;
}

async function business(tx: DatabaseTransaction, input: { name: string; member?: string; role?: string; timezone?: string; stage?: string; deploymentMode?: string }) {
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: input.name, timezone: input.timezone ?? "UTC", businessType: "test", telemetryEnabled: false, onboardingStage: input.stage ?? "complete", ...(input.deploymentMode ? { deploymentMode: input.deploymentMode } : {}) });
  if (input.member) await tx.insert(businessMemberships).values({ businessId, userId: input.member, role: input.role ?? "business_owner" });
  return businessId;
}

async function plan(tx: DatabaseTransaction, businessId: string, account: { plan: string; state?: string | null; code?: string | null }) {
  await tx.insert(billingAccounts).values({ businessId, billingKey: `test:${businessId}`, plan: account.plan, planCode: account.code ?? null, subscriptionState: account.state === undefined ? "active" : account.state, subscriptionId: account.state === null ? null : `sub_${businessId}` });
}

async function usage(tx: DatabaseTransaction, businessId: string, input: { seconds: number; blocked?: boolean; plan: string; periodKey?: string }) {
  await tx.insert(billingUsageMonths).values({ businessId, periodKey: input.periodKey ?? periodKeyFor(), planAtSnapshot: input.plan, voiceSecondsUsed: input.seconds, voiceBlocked: input.blocked ?? false });
}

async function number(tx: DatabaseTransaction, businessId: string, input: { minutesAgo: number; status?: string; reclaim?: boolean }) {
  const e164 = `+1604${String(Math.floor(Math.random() * 10_000_000)).padStart(7, "0")}`;
  await tx.insert(phoneNumbers).values({ businessId, e164, status: input.status ?? "active", reclaimScheduledAt: input.reclaim ? new Date() : null, createdAt: new Date(Date.now() - input.minutesAgo * 60_000) });
  return e164;
}

/** The start of the test's transaction, which is the read's "now", so the days below are the ones the database sees. */
async function today(tx: DatabaseTransaction, zone: string) {
  const result = await tx.execute<{ now: Date | string }>(sql`select now() as now`);
  const now = DateTime.fromJSDate(new Date(result.rows[0]!.now)).setZone(zone);
  return { day: (daysAgo: number) => now.minus({ days: daysAgo }).toISODate()!, noon: (daysAgo: number) => DateTime.fromISO(`${now.minus({ days: daysAgo }).toISODate()}T12:00:00`, { zone }).toJSDate() };
}

const byName = (items: AccountBusiness[]) => Object.fromEntries(items.map((item) => [item.name, item]));

describe.skipIf(!client)("the All businesses read", () => {
  it("lists the account's open businesses, each with the role it has there, and nobody else's", async () => {
    await rollbackTest(async (tx) => {
      const manager = await person(tx);
      const other = await person(tx);
      const owned = await business(tx, { name: "Alder Court", member: manager });
      const viewed = await business(tx, { name: "Birch Place", member: manager, role: "viewer", timezone: "America/Vancouver" });
      const closed = await business(tx, { name: "Closed Tower", member: manager });
      await tx.update(businesses).set({ status: "canceled" }).where(eq(businesses.id, closed));
      const left = await business(tx, { name: "Left Building", member: manager });
      await tx.update(businessMemberships).set({ status: "removed" }).where(eq(businessMemberships.businessId, left));
      await business(tx, { name: "Someone else's", member: other });
      // Another member of a shared business sees it, and only it.
      await tx.insert(businessMemberships).values({ businessId: owned, userId: other, role: "business_admin" });

      const mine = await overview(tx, manager);
      expect(mine.items.map((item) => [item.name, item.businessId, item.role, item.timezone])).toEqual([["Alder Court", owned, "business_owner", "UTC"], ["Birch Place", viewed, "viewer", "America/Vancouver"]]);
      expect(mine.totals.businesses).toBe(2);
      expect(mine.page).toMatchObject({ from: 1, to: 2, matched: 2, nextCursor: null, previousCursor: null });
      expect((await overview(tx, other)).items.map((item) => [item.name, item.role])).toEqual([["Alder Court", "business_admin"], ["Someone else's", "business_owner"]]);
      // Someone who belongs to no business has an empty page, not an error.
      expect(await overview(tx, await person(tx))).toMatchObject({ items: [], totals: { businesses: 0 }, page: { matched: 0 } });
    });
  });

  it("reads the last 30 days and the 30 before from the rollup, on the business's own calendar", async () => {
    await rollbackTest(async (tx) => {
      const manager = await person(tx);
      const zone = "Asia/Tokyo";
      const counted = await business(tx, { name: "Counted", member: manager, timezone: zone });
      await business(tx, { name: "Never counted", member: manager });
      const clock = await today(tx, zone);
      const row = (daysAgo: number, callCount: number, chats: number) => ({ businessId: counted, day: clock.day(daysAgo), calls: callCount, chatMessages: chats, messages: chats + 100, lastActivityAt: clock.noon(daysAgo) });
      // Today and 29 days back are the last 30 days; 30 to 59 days back are the 30 before; 60 is neither.
      await tx.insert(businessActivityDaily).values([row(0, 1, 10), row(29, 2, 20), row(30, 4, 40), row(59, 8, 80), row(60, 16, 160)]);
      const countedAt = new Date("2026-01-15T10:00:00.000Z");
      await tx.insert(businessActivityCoverage).values({ businessId: counted, timezone: zone, countedAt });

      const list = await overview(tx, manager);
      expect(byName(list.items).Counted).toMatchObject({ calls30d: 3, callsPrevious30d: 12, chatMessages30d: 30, chatMessagesPrevious30d: 120, lastActivityAt: clock.noon(0).toISOString(), activityCounted: true });
      expect(byName(list.items)["Never counted"]).toMatchObject({ calls30d: 0, callsPrevious30d: 0, chatMessages30d: 0, lastActivityAt: null, activityCounted: false });
      expect(list.totals).toMatchObject({ calls30d: 3, callsPrevious30d: 12, chatMessages30d: 30, chatMessagesPrevious30d: 120 });
      expect(list.activity).toEqual({ pending: 1, countedAt: countedAt.toISOString() });
    });
  });

  it("counts what waits for a person now as Home does, and calls in progress", async () => {
    await rollbackTest(async (tx) => {
      const manager = await person(tx);
      const businessId = await business(tx, { name: "Busy", member: manager });
      const viewerOf = await business(tx, { name: "Viewed", member: manager, role: "scheduler" });

      // Chats waiting: handed to a person, open and not archived.
      await tx.insert(conversations).values([
        { businessId, channel: "web_chat", automationState: "human_handoff" },
        { businessId, channel: "sms", automationState: "human_handoff" },
        { businessId, channel: "web_chat", automationState: "human_handoff", status: "closed" },
        { businessId, channel: "web_chat", automationState: "human_handoff", archivedAt: new Date() },
        { businessId, channel: "web_chat", automationState: "ai_active" },
      ]);
      // Calls: two in progress, one ended, and one from before GPT-Live that never got an end.
      const call = async (input: { ended?: boolean; provider?: string; status?: string }) => (await tx.insert(calls).values({ businessId, provider: input.provider ?? "openai_live", providerCallId: `rtc_${randomUUID()}`, transport: "voice", status: input.status ?? "started", startedAt: new Date(), endedAt: input.ended ? new Date() : null }).returning({ id: calls.id }))[0]!.id;
      const first = await call({});
      await call({});
      const ended = await call({ ended: true, status: "completed" });
      await call({ provider: "twilio" });
      // Follow-ups: a call's two messages are one follow-up, a request is its own, and one that was dealt with is done.
      const item = (input: { callId?: string; request?: boolean; status?: string; kind?: string }) => ({ businessId, kind: input.kind ?? "voice_message", title: "Message", body: "Please call back", relatedCallId: input.callId ?? null, status: input.status ?? "open", metadata: input.request ? { request: "callback" } : null });
      await tx.insert(inboxItems).values([item({ callId: first }), item({ callId: first }), item({ callId: first, request: true }), item({ callId: ended }), item({}), item({ callId: ended, status: "done" }), item({ kind: "booking_request" })]);
      const question = (target: string, text: string, status = "open") => ({ businessId: target, question: text, normalizedQuestion: text.toLowerCase(), lastChannel: "voice", status });
      await tx.insert(unansweredQuestions).values([question(businessId, "Is parking free?"), question(businessId, "Do you allow pets?"), question(businessId, "Old one", "answered"), question(businessId, "Not ours", "dismissed"), question(viewerOf, "Is the gym open?")]);

      const list = await overview(tx, manager);
      expect(byName(list.items).Busy).toMatchObject({ open: { chats: 2, followUps: 4, questions: 2, total: 8 }, liveCalls: 2 });
      // A scheduler doesn't see questions on Home, so they don't count here either.
      expect(byName(list.items).Viewed).toMatchObject({ open: { chats: 0, followUps: 0, questions: null, total: 0 }, liveCalls: 0 });
      expect(list.totals).toMatchObject({ needsAttention: 1, openItems: 8, liveCalls: 2, liveBusinesses: 1 });
      expect(list.counts).toMatchObject({ all: 2, attention: 1, live: 1 });
      expect((await overview(tx, manager, { filter: "live" })).items.map((entry) => entry.name)).toEqual(["Busy"]);
    });
  });

  it("gives a business's numbers, the oldest first, and searches by any of them", async () => {
    await rollbackTest(async (tx) => {
      const manager = await person(tx);
      const businessId = await business(tx, { name: "Two lines", member: manager });
      const bare = await business(tx, { name: "No line", member: manager });
      await plan(tx, businessId, { plan: "pro" });
      await plan(tx, bare, { plan: "pro" });
      const second = await number(tx, businessId, { minutesAgo: 10 });
      const firstNumber = await number(tx, businessId, { minutesAgo: 60 });
      await number(tx, businessId, { minutesAgo: 90, reclaim: true });
      await number(tx, businessId, { minutesAgo: 120, status: "reclaimed" });

      const list = await overview(tx, manager);
      expect(byName(list.items)["Two lines"]).toMatchObject({ phoneNumbers: [firstNumber, second], setup: "ready" });
      // Pro includes a number, so a business without one is not set up yet.
      expect(byName(list.items)["No line"]).toMatchObject({ phoneNumbers: [], setup: "number" });
      expect(list.totals).toMatchObject({ ready: 1, notSetUp: 1 });
      expect((await overview(tx, manager, { q: second.slice(-7) })).items.map((entry) => entry.name)).toEqual(["Two lines"]);
    });
  });

  it("works out each business's minutes from its plan in force, its packs and its top-ups", async () => {
    await rollbackTest(async (tx) => {
      const manager = await person(tx);
      const pro = await business(tx, { name: "A Pro", member: manager });
      const free = await business(tx, { name: "B Free blocked", member: manager });
      const lapsed = await business(tx, { name: "C Lapsed", member: manager });
      const promo = await business(tx, { name: "D Promo", member: manager });
      const packed = await business(tx, { name: "E Pack", member: manager });
      const topped = await business(tx, { name: "F Top-up", member: manager });
      await business(tx, { name: "G Self-hosted", member: manager, deploymentMode: "self_hosted_standard" });
      await business(tx, { name: "H New", member: manager, stage: "website" });

      await plan(tx, pro, { plan: "pro" });
      await usage(tx, pro, { seconds: 24_360, plan: "pro" });
      // Last month's usage is not this month's.
      await usage(tx, pro, { seconds: 99_999, blocked: true, plan: "pro", periodKey: "2001-01" });

      await usage(tx, free, { seconds: 1_800, blocked: true, plan: "free_cloud" });

      // A subscription that ended leaves the business on Free, whatever its account still names.
      await plan(tx, lapsed, { plan: "pro", state: "canceled" });

      const promoNames = { en: "Strata launch", fr: "Lancement Strata", es: "Lanzamiento Strata", sr: "Strata početak" };
      await tx.execute(sql`insert into public.billing_plans (code, tier, status, access, sold, overage, src, names, voice_sec, sms_seg, calls_out, chat_units, kb_bytes, numbers, voice_rate, sms_rate, call_rate, terms_hash)
        values ('strata-overview-test', 'starter', 'active', 'code', true, true, 'api', ${JSON.stringify(promoNames)}::jsonb, 60000, 1, 1, 1, 1, 2, 1, 1, 1, ${"a".repeat(64)})`);
      await plan(tx, promo, { plan: "starter", code: "strata-overview-test" });
      await usage(tx, promo, { seconds: 12_000, plan: "starter" });

      await tx.insert(billingPackPlans).values({ code: "overview_test_pack", status: "active", names: { en: "Test", fr: "Test", es: "Test", sr: "Test" }, voiceSec: 30_000, days: 90, smsSeg: 50, callsOut: 20, chatUnits: 50, kbBytes: 20 * 1_048_576, numbers: 1, receptionists: 1, termsHash: "0".repeat(64) });
      const pack = (input: { used: number; refunded?: number; endsAt: Date; status?: string }) => ({ businessId: packed, pack: "overview_test_pack", days: 90, provider: "stripe", providerRef: `pi_${randomUUID()}`, amountCents: 9_900, refundedCents: input.refunded ?? 0, currency: "cad", secondsTotal: 30_000, secondsUsed: input.used, smsSeg: 50, callsOut: 20, chatUnits: 50, kbBytes: 20 * 1_048_576, numbers: 1, receptionists: 1, paidAt: new Date(Date.now() - 86_400_000), endsAt: input.endsAt, status: input.status ?? "active" });
      const later = new Date(Date.now() + 30 * 86_400_000);
      // Two live packs, one half refunded; a pack that ended doesn't count.
      await tx.insert(billingPacks).values([pack({ used: 30_000, endsAt: later }), pack({ used: 6_000, refunded: 4_950, endsAt: later }), pack({ used: 100, endsAt: new Date(Date.now() - 1_000) })]);

      await usage(tx, topped, { seconds: 1_800, blocked: true, plan: "free_cloud" });
      const keyId = randomUUID();
      await tx.execute(sql`insert into public.billing_top_ups (business_id, source, key_id, partner, voice_sec, voice_used) values (${topped}::uuid, 'grant', ${keyId}::uuid, 'lobbystack', 600, 120)`);
      // A top-up that ended holds nothing.
      await tx.execute(sql`insert into public.billing_top_ups (business_id, source, key_id, partner, voice_sec, starts_at, ends_at) values (${topped}::uuid, 'grant', ${keyId}::uuid, 'lobbystack', 6000, now() - interval '2 days', now() - interval '1 day')`);

      const tiers = await asApp(tx, async (db) => await (db as unknown as DatabaseTransaction).transaction(async (inner) => await readBillingPlanLimits(inner)));
      const list = await overview(tx, manager);
      const items = byName(list.items);
      expect(items["A Pro"]).toMatchObject({ plan: { slug: "pro", names: null }, minutes: { usedSeconds: 24_360, includedSeconds: tiers.pro.voiceSecondsIncluded, extraSecondsLeft: 0, blocked: false } });
      expect(items["B Free blocked"]).toMatchObject({ plan: { slug: "free_cloud" }, minutes: { usedSeconds: 1_800, includedSeconds: tiers.free_cloud.voiceSecondsIncluded, blocked: true, nearLimit: true } });
      expect(items["C Lapsed"]).toMatchObject({ plan: { slug: "free_cloud" }, minutes: { usedSeconds: 0, includedSeconds: tiers.free_cloud.voiceSecondsIncluded, blocked: false } });
      expect(items["D Promo"]).toMatchObject({ plan: { slug: "starter", names: promoNames }, minutes: { usedSeconds: 12_000, includedSeconds: 60_000, nearLimit: false }, setup: "number" });
      expect(items["E Pack"]).toMatchObject({ plan: { slug: "prepaid" }, minutes: { usedSeconds: 36_000, includedSeconds: 45_000, blocked: false, nearLimit: true }, setup: "number" });
      expect(items["F Top-up"]).toMatchObject({ plan: { slug: "free_cloud" }, minutes: { usedSeconds: 1_800, extraSecondsLeft: 480, blocked: false, nearLimit: true } });
      expect(items["G Self-hosted"]).toMatchObject({ plan: { slug: "self_host" }, minutes: null, setup: "ready" });
      expect(items["H New"]).toMatchObject({ setup: "onboarding" });
      // Pro, the promo plan and the pack each include a number none of these has claimed; Free and self-hosting include none to wait for.
      expect(list.items.filter((entry) => entry.setup !== "ready").map((entry) => entry.name)).toEqual(["A Pro", "D Promo", "E Pack", "H New"]);
      expect(list.counts).toMatchObject({ all: 8, setup: 4 });
      // Four fifths of the minutes or more: 81% of Pro's, all of Free's twice, and 80% of the packs'.
      expect((await overview(tx, manager, { filter: "minutes" })).items.map((entry) => entry.name)).toEqual(["A Pro", "B Free blocked", "E Pack", "F Top-up"]);
      expect((await overview(tx, manager, { sort: "minutes", limit: 25 })).items.map((entry) => entry.name).slice(0, 3)).toEqual(["B Free blocked", "F Top-up", "A Pro"]);
    });
  });

  it("answers only the signed-in account, and only the dashboard", async () => {
    await rollbackTest(async (tx) => {
      const manager = await person(tx);
      const other = await person(tx);
      await business(tx, { name: "Mine", member: manager });
      const rows = async (role: string, context: { userId: string; actor: string }, asked: string) => {
        let outcome: number | string = "";
        try {
          // A savepoint, so a refusal doesn't end the test's transaction.
          outcome = await tx.transaction(async (inner) => {
            await inner.execute(sql`select set_config('app.user_id', ${context.userId}, true), set_config('app.actor_type', ${context.actor}, true)`);
            await inner.execute(sql.raw(`set local role ${role}`));
            return (await inner.execute(sql`select business_id from app.list_account_business_stats(${asked}::uuid, ${periodKeyFor()})`)).rows.length;
          });
        } catch (error) {
          outcome = String((error as { cause?: { message?: string } }).cause?.message ?? (error as Error).message);
        }
        await tx.execute(sql`reset role`);
        return outcome;
      };
      expect(await rows("lobbystack_app", { userId: manager, actor: "operator" }, manager)).toBe(1);
      // Asking for another account's businesses, whoever is signed in, returns nothing.
      expect(await rows("lobbystack_app", { userId: other, actor: "operator" }, manager)).toBe(0);
      expect(await rows("lobbystack_app", { userId: "", actor: "operator" }, manager)).toBe(0);
      // Nor does any actor but the dashboard: a public page, the API's system actor.
      expect(await rows("lobbystack_app", { userId: manager, actor: "system" }, manager)).toBe(0);
      expect(await rows("lobbystack_app", { userId: manager, actor: "" }, manager)).toBe(0);
      // And no other login may call it at all.
      expect(await rows("lobbystack_worker", { userId: manager, actor: "worker" }, manager)).toMatch(/permission denied for function list_account_business_stats/);
      expect(await rows("lobbystack_dispatcher", { userId: manager, actor: "dispatcher" }, manager)).toMatch(/permission denied for function list_account_business_stats/);
      expect(await rows("lobbystack_readonly", { userId: manager, actor: "operator" }, manager)).toMatch(/permission denied/);
    });
  });
});
