import { createHash, randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  billingAccounts,
  businessPublicProfiles,
  businesses,
  createDatabaseClient,
  entryLinkDailyScans,
  phoneNumbers,
  receptionistProfiles,
  rlsContextStatement,
  users,
  widgetKeys,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { MAX_ENTRY_LINKS_PER_BUSINESS } from "@lobbystack/shared";

import { createEntryLinkInTransaction, deleteExpiredEntryLinkScansInTransaction, followEntryLink, getEntryLinkInTransaction, listEntryLinkScansInTransaction, listEntryLinksInTransaction, updateEntryLinkInTransaction } from "./entryLinks";
import { getPublicProfilePage, inactiveReceptionistByHandle } from "./publicProfiles";
import { archiveReceptionistInTransaction, createReceptionistInTransaction, setReceptionistStatusInTransaction, updateReceptionistInTransaction } from "./receptionists";
import { createBusiness } from "./tenancy";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("QR link integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

async function as(tx: DatabaseTransaction, role: "lobbystack_app" | "lobbystack_worker" | null) {
  await tx.execute(sql`reset role`);
  if (role) await tx.execute(sql.raw(`set local role ${role}`));
}

/** Acts as a user in the dashboard: the app role under the business's row level security. */
async function asOwner(tx: DatabaseTransaction, input: { userId: string; businessId: string }) {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: input.userId, businessId: input.businessId, actorType: "operator" }));
}

/** Runs a step that should fail in a savepoint, so the transaction goes on after it. */
async function failure(tx: DatabaseTransaction, run: (inner: DatabaseTransaction) => Promise<unknown>): Promise<unknown> {
  return await tx.transaction(async (inner) => { await run(inner); }).then(() => null, (error: unknown) => error);
}

/** Random indexes that spell the codes given, letter by letter, from the code alphabet. */
function spelling(...codes: string[]) {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const indexes = codes.flatMap((code) => Array.from(code, (letter) => alphabet.indexOf(letter)));
  let next = 0;
  return () => indexes[next++ % indexes.length]!;
}

/**
 * A Pro coffee chain: the front desk, its default receptionist, and a
 * receptionist for its Gastown store. Its page is published with a widget.
 */
async function seedChain(tx: DatabaseTransaction, name = "Kitsilano Coffee") {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name, timezone: "America/Vancouver", businessType: "restaurant", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const [main] = await tx.select().from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  const [business] = await tx.select({ slug: businesses.slug }).from(businesses).where(eq(businesses.id, businessId));
  await asOwner(tx, { userId, businessId });
  const store = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Gastown store", description: "Orders at Gastown", handle: "gastown" } });
  await as(tx, null);
  const keyValue = `wk_test_${randomUUID().replaceAll("-", "")}`;
  const [widget] = await tx.insert(widgetKeys).values({ businessId, keyHash: createHash("sha256").update(keyValue).digest("hex"), keyValue, status: "active" }).returning({ id: widgetKeys.id });
  await tx.insert(businessPublicProfiles).values({ businessId, published: true, publishedAt: new Date(), widgetKeyId: widget!.id });
  return { context, userId, businessId, slug: business!.slug, mainId: main!.id, storeId: store.id, widgetKeyId: widget!.id, keyValue };
}

type Chain = Awaited<ReturnType<typeof seedChain>>;

/** Runs a dashboard step as the chain's owner, then hands the connection back to the migrator. */
async function owner<T>(tx: DatabaseTransaction, chain: Chain, run: () => Promise<T>): Promise<T> {
  await asOwner(tx, { userId: chain.userId, businessId: chain.businessId });
  try {
    return await run();
  } finally {
    await as(tx, null);
  }
}

/** Follows a scan as the public /q/<code> route does: the worker role, with no business context. */
async function scan(tx: DatabaseTransaction, code: string, input: { count?: boolean; now?: Date; listings?: boolean } = {}) {
  await as(tx, "lobbystack_worker");
  try {
    return await followEntryLink({ db: tx as unknown as Database }, { code, ...input });
  } finally {
    await as(tx, null);
  }
}

/** The page a scan opens; undefined when it opens nothing, or a web address. */
const pathOf = (destination: Awaited<ReturnType<typeof scan>>) => destination?.kind === "page" ? destination.path : undefined;

/** Reads a page as /profile/<slug>[/<handle>] does: the worker role. */
async function page(tx: DatabaseTransaction, input: { slug: string; handle?: string; previewUserId?: string; listings?: boolean }) {
  await as(tx, "lobbystack_worker");
  try {
    return await getPublicProfilePage({ db: tx as unknown as Database }, input);
  } finally {
    await as(tx, null);
  }
}

describe.skipIf(!testUrl)("QR links, against PostgreSQL under RLS", () => {
  it("adds a link with a new code for a receptionist, records who did, and lists it with no scans yet", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.storeId, label: "Front window" } }));
      expect(link).toMatchObject({ label: "Front window", status: "active", receptionistId: chain.storeId, opensReceptionistId: chain.storeId, scansLast30Days: 0, scansKept: 0, lastScannedOn: null });
      expect(link.code).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/);
      const [audit] = await tx.select().from(auditLogs).where(and(eq(auditLogs.businessId, chain.businessId), eq(auditLogs.eventType, "entry_link.created")));
      expect(audit).toMatchObject({ actorUserId: chain.userId, entityType: "entry_link", entityId: link.id, payload: { code: link.code, receptionistId: chain.storeId, label: "Front window" } });
      const listed = await owner(tx, chain, () => listEntryLinksInTransaction(tx, { businessId: chain.businessId }));
      expect(listed).toMatchObject({ total: 1, page: 1, pageSize: 10, links: [{ id: link.id, code: link.code }] });
    });
  });

  it("tries another code when one is taken anywhere on the deployment, and gives up after a few", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const other = await seedChain(tx, "Other Roasters");
      await owner(tx, other, () => createEntryLinkInTransaction(tx, { businessId: other.businessId, actorUserId: other.userId, link: { receptionistId: other.mainId, label: "" }, randomIndex: spelling("aaaaaa") }));
      const link = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "" }, randomIndex: spelling("aaaaaa", "bbbbbb") }));
      expect(link.code).toBe("bbbbbb");
      const error = await owner(tx, chain, () => failure(tx, (inner) => createEntryLinkInTransaction(inner, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "" }, randomIndex: spelling("aaaaaa") })));
      expect(error).toMatchObject({ status: 503, code: "entry_link_code_unavailable" });
    });
  });

  it("only opens the business's own receptionists that aren't archived", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const other = await seedChain(tx, "Other Roasters");
      const add = (receptionistId: string) => owner(tx, chain, () => failure(tx, (inner) => createEntryLinkInTransaction(inner, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId, label: "" } })));
      expect(await add(other.storeId)).toMatchObject({ status: 404, code: "receptionist_not_found" });
      expect(await add(randomUUID())).toMatchObject({ status: 404, code: "receptionist_not_found" });
      await owner(tx, chain, () => archiveReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.storeId }));
      expect(await add(chain.storeId)).toMatchObject({ status: 404, code: "receptionist_not_found" });
    });
  });

  it("keeps at most the links a business may have", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      await tx.execute(sql`insert into public.entry_links (business_id, receptionist_id, code) select ${chain.businessId}::uuid, ${chain.mainId}::uuid, 'zz' || lpad(n::text, 8, '0') from generate_series(1, ${MAX_ENTRY_LINKS_PER_BUSINESS}) as n`);
      const error = await owner(tx, chain, () => failure(tx, (inner) => createEntryLinkInTransaction(inner, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "" } })));
      // A link stays the kind it was made, so the refusal says which paused ones can take its place.
      expect(error).toMatchObject({ status: 409, code: "entry_link_limit", message: `A business can keep up to ${MAX_ENTRY_LINKS_PER_BUSINESS} QR links. Change a paused one of the same kind instead.` });
    });
  });

  it("changes a link's receptionist, label and status with an audit entry each time, and keeps its code", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "Counter" } }));
      const moved = await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: link.id, patch: { receptionistId: chain.storeId, label: "Counter, Gastown" } }));
      expect(moved).toMatchObject({ code: link.code, receptionistId: chain.storeId, opensReceptionistId: chain.storeId, label: "Counter, Gastown" });
      const paused = await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: link.id, patch: { status: "paused" } }));
      // A paused link opens the business page, so a printed sign still reaches someone.
      expect(paused).toMatchObject({ status: "paused", receptionistId: chain.storeId, opensReceptionistId: chain.mainId });
      // Saving what it already has changes nothing and records nothing.
      await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: link.id, patch: { status: "paused" } }));
      // Rows a transaction writes all take its start time as created_at, so the entries come in no set order.
      const audits = await tx.select({ payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, chain.businessId), eq(auditLogs.eventType, "entry_link.updated")));
      expect(audits).toHaveLength(2);
      expect(audits.map((row) => row.payload)).toEqual(expect.arrayContaining([
        { receptionistId: { from: chain.mainId, to: chain.storeId }, label: { from: "Counter", to: "Counter, Gastown" } },
        { status: { from: "active", to: "paused" } },
      ]));
      expect(await owner(tx, chain, () => failure(tx, (inner) => updateEntryLinkInTransaction(inner, { businessId: chain.businessId, actorUserId: chain.userId, linkId: randomUUID(), patch: { label: "x" } })))).toMatchObject({ status: 404, code: "entry_link_not_found" });
    });
  });

  it("keeps each business's links to itself", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const other = await seedChain(tx, "Other Roasters");
      const link = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "Counter" } }));
      // The other business's owner, in their own business, can't see or change it by naming it.
      expect(await owner(tx, other, () => listEntryLinksInTransaction(tx, { businessId: chain.businessId }))).toMatchObject({ total: 0, links: [] });
      expect(await owner(tx, other, () => failure(tx, (inner) => updateEntryLinkInTransaction(inner, { businessId: other.businessId, actorUserId: other.userId, linkId: link.id, patch: { label: "Mine" } })))).toMatchObject({ status: 404 });
    });
  });

  it("follows a scan to the receptionist's page and counts it per day, with nothing about the visitor", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.storeId, label: "Front window" } }));
      const monday = new Date("2026-11-02T18:00:00Z");
      const tuesday = new Date("2026-11-03T09:00:00Z");
      expect(await scan(tx, link.code.toUpperCase(), { now: monday })).toEqual({ kind: "page", businessId: chain.businessId, entryLinkId: link.id, code: link.code, receptionistId: chain.storeId, path: `/profile/${chain.slug}/gastown`, survey: false, inactiveReceptionistId: null });
      await scan(tx, ` ${link.code} `, { now: monday });
      await scan(tx, link.code, { now: tuesday });
      // A request that only looks, such as a link preview, isn't a scan.
      await scan(tx, link.code, { now: tuesday, count: false });
      const days = await tx.select({ day: entryLinkDailyScans.day, scans: entryLinkDailyScans.scans }).from(entryLinkDailyScans).where(eq(entryLinkDailyScans.entryLinkId, link.id)).orderBy(entryLinkDailyScans.day);
      expect(days).toEqual([{ day: "2026-11-02", scans: 2 }, { day: "2026-11-03", scans: 1 }]);
      const columns = await tx.execute<{ column_name: string }>(sql`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'entry_link_daily_scans' order by column_name`);
      expect(columns.rows.map((row) => row.column_name)).toEqual(["business_id", "day", "entry_link_id", "scans"]);
      const listed = await owner(tx, chain, () => listEntryLinksInTransaction(tx, { businessId: chain.businessId, now: tuesday }));
      expect(listed.links[0]).toMatchObject({ scansLast30Days: 3, scansKept: 3, lastScannedOn: "2026-11-03" });
      // A count for each of the chart's 30 days, today last.
      expect(listed.links[0]!.recentScans).toEqual({ from: "2026-10-05", counts: [...Array.from({ length: 28 }, () => 0), 2, 1] });
      expect((await owner(tx, chain, () => getEntryLinkInTransaction(tx, { businessId: chain.businessId, linkId: link.id, now: new Date("2026-11-04T01:00:00Z") })))?.recentScans).toEqual({ from: "2026-10-06", counts: [...Array.from({ length: 27 }, () => 0), 2, 1, 0] });
      expect(await owner(tx, chain, () => listEntryLinkScansInTransaction(tx, { businessId: chain.businessId, linkId: link.id, now: tuesday }))).toEqual([{ day: "2026-11-02", scans: 2 }, { day: "2026-11-03", scans: 1 }]);
      // Days before the chart's start, and scans more than 30 days old, stay out of those numbers.
      await tx.insert(entryLinkDailyScans).values({ businessId: chain.businessId, entryLinkId: link.id, day: "2026-08-01", scans: 7 });
      const later = (await owner(tx, chain, () => listEntryLinksInTransaction(tx, { businessId: chain.businessId, now: tuesday }))).links[0]!;
      expect(later).toMatchObject({ scansLast30Days: 3, scansKept: 10 });
      expect(later.recentScans.counts.reduce((sum, count) => sum + count, 0)).toBe(3);
      expect(await owner(tx, chain, () => listEntryLinkScansInTransaction(tx, { businessId: chain.businessId, linkId: link.id, days: 30, now: tuesday }))).toHaveLength(2);
    });
  });

  it("sends a scan to the business page when the link or its receptionist is paused or archived, or the link opens the default", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const businessPage = `/profile/${chain.slug}`;
      const store = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.storeId, label: "" } }));
      const desk = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "" } }));
      // The default receptionist's page is the business page, whatever its own handle.
      await owner(tx, chain, () => updateReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.mainId, patch: { handle: "front-desk" } }));
      expect(pathOf(await scan(tx, desk.code))).toBe(businessPage);
      await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: store.id, patch: { status: "paused" } }));
      expect(await scan(tx, store.code)).toMatchObject({ receptionistId: chain.mainId, path: businessPage });
      await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: store.id, patch: { status: "active" } }));
      await owner(tx, chain, () => setReceptionistStatusInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.storeId, status: "paused" }));
      expect(pathOf(await scan(tx, store.code))).toBe(businessPage);
      await owner(tx, chain, () => archiveReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.storeId }));
      expect(pathOf(await scan(tx, store.code))).toBe(businessPage);
      // Every scan counted, wherever it went.
      const [counted] = await tx.select({ scans: sql<number>`sum(${entryLinkDailyScans.scans})::int` }).from(entryLinkDailyScans).where(eq(entryLinkDailyScans.businessId, chain.businessId));
      expect(counted?.scans).toBe(4);
    });
  });

  it("finds nothing for an unknown or malformed code, or a business that isn't active", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.storeId, label: "" } }));
      expect(await scan(tx, "zzzzzz")).toBeNull();
      expect(await scan(tx, "no")).toBeNull();
      expect(await scan(tx, "../profile")).toBeNull();
      await tx.update(businesses).set({ status: "suspended" }).where(eq(businesses.id, chain.businessId));
      expect(await scan(tx, link.code)).toBeNull();
      expect(await tx.select().from(entryLinkDailyScans).where(eq(entryLinkDailyScans.entryLinkId, link.id))).toEqual([]);
    });
  });

  it("opens nothing and counts nothing while the business page isn't published, since the page would answer 404", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.storeId, label: "Front window" } }));
      const desk = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "Counter" } }));
      const counted = async () => (await tx.select({ scans: entryLinkDailyScans.scans }).from(entryLinkDailyScans).where(eq(entryLinkDailyScans.businessId, chain.businessId))).map((row) => row.scans);
      await tx.update(businessPublicProfiles).set({ published: false }).where(eq(businessPublicProfiles.businessId, chain.businessId));
      expect(await page(tx, { slug: chain.slug, handle: "gastown" })).toBeNull();
      expect(await scan(tx, link.code)).toBeNull();
      expect(await scan(tx, desk.code)).toBeNull();
      expect(await scan(tx, link.code, { count: false })).toBeNull();
      // A business that never set up its page has none to open either.
      await tx.delete(businessPublicProfiles).where(eq(businessPublicProfiles.businessId, chain.businessId));
      expect(await scan(tx, link.code)).toBeNull();
      expect(await counted()).toEqual([]);
      // Once the page is published, the same sign opens it and counts.
      await tx.insert(businessPublicProfiles).values({ businessId: chain.businessId, published: true, publishedAt: new Date(), widgetKeyId: chain.widgetKeyId });
      expect(pathOf(await scan(tx, link.code))).toBe(`/profile/${chain.slug}/gastown`);
      expect(await counted()).toEqual([1]);
    });
  });

  it("filters the list by receptionist, status and a search of the label and code, a page at a time", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const add = (receptionistId: string, label: string) => owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId, label } }));
      const window = await add(chain.storeId, "Front window");
      await add(chain.storeId, "Patio 100%");
      const counter = await add(chain.mainId, "Counter");
      await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: counter.id, patch: { status: "paused" } }));
      const list = (input: Partial<Parameters<typeof listEntryLinksInTransaction>[1]>) => owner(tx, chain, () => listEntryLinksInTransaction(tx, { businessId: chain.businessId, ...input }));
      expect((await list({ receptionistId: chain.storeId })).total).toBe(2);
      expect((await list({ status: "paused" })).links.map((link) => link.id)).toEqual([counter.id]);
      expect((await list({ search: "WINDOW" })).links.map((link) => link.id)).toEqual([window.id]);
      expect((await list({ search: window.code })).links.map((link) => link.id)).toEqual([window.id]);
      // A wildcard in the search is taken as it is.
      expect((await list({ search: "100%" })).total).toBe(1);
      const second = await list({ pageSize: 2, page: 2 });
      expect(second).toMatchObject({ total: 3, page: 2, pageSize: 2 });
      expect(second.links).toHaveLength(1);
    });
  });

  it("deletes scan days older than 13 months for the privacy sweep, and keeps the rest", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "" } }));
      await tx.insert(entryLinkDailyScans).values(["2025-10-02", "2025-10-03", "2026-11-03"].map((day) => ({ businessId: chain.businessId, entryLinkId: link.id, day, scans: 1 })));
      await as(tx, "lobbystack_worker");
      await tx.execute(rlsContextStatement({ businessId: chain.businessId, actorType: "worker" }));
      expect(await deleteExpiredEntryLinkScansInTransaction(tx, { businessId: chain.businessId, now: new Date("2026-11-03T12:00:00Z") })).toBe(1);
      await as(tx, null);
      const days = await tx.select({ day: entryLinkDailyScans.day }).from(entryLinkDailyScans).where(eq(entryLinkDailyScans.entryLinkId, link.id)).orderBy(entryLinkDailyScans.day);
      expect(days.map((row) => row.day)).toEqual(["2025-10-03", "2026-11-03"]);
    });
  });
});

describe.skipIf(!testUrl)("external QR links, against PostgreSQL under RLS", () => {
  const ownHosts = ["dashboard.example.org"];
  const addExternal = (tx: DatabaseTransaction, chain: Chain, externalUrl: string, label = "Menu") =>
    owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { externalUrl, label }, ownHosts }));

  it("adds a link that opens a web address, tidied, names no receptionist, and records the address", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await addExternal(tx, chain, " Example.com/menu ");
      expect(link).toMatchObject({ label: "Menu", status: "active", receptionistId: null, externalUrl: "https://example.com/menu", opensReceptionistId: null, scansLast30Days: 0, scansKept: 0, lastScannedOn: null });
      expect(link.code).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/);
      const [audit] = await tx.select().from(auditLogs).where(and(eq(auditLogs.businessId, chain.businessId), eq(auditLogs.eventType, "entry_link.created")));
      expect(audit).toMatchObject({ actorUserId: chain.userId, entityType: "entry_link", entityId: link.id, payload: { code: link.code, externalUrl: "https://example.com/menu", label: "Menu" } });
      expect(audit!.payload).not.toHaveProperty("receptionistId");
    });
  });

  it("refuses a web address that isn't https on a public domain, or is on the dashboard's own domain, and adds nothing", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const add = (externalUrl: string) => owner(tx, chain, () => failure(tx, (inner) => createEntryLinkInTransaction(inner, { businessId: chain.businessId, actorUserId: chain.userId, link: { externalUrl, label: "" }, ownHosts })));
      expect(await add("http://example.com/")).toMatchObject({ status: 400, code: "invalid_external_url", message: "The web address must start with https://." });
      expect(await add("https://192.168.0.10/")).toMatchObject({ status: 400, code: "invalid_external_url" });
      expect(await add("javascript:alert(1)")).toMatchObject({ status: 400, code: "invalid_external_url" });
      expect(await add("https://Dashboard.example.org/q/abcdef")).toMatchObject({ status: 400, code: "external_url_own_site" });
      expect(await owner(tx, chain, () => listEntryLinksInTransaction(tx, { businessId: chain.businessId }))).toMatchObject({ total: 0 });
    });
  });

  it("holds every row to a receptionist or an https address, never both or neither", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const insert = (receptionistId: string | null, externalUrl: string | null) => failure(tx, (inner) => inner.execute(sql`insert into public.entry_links (business_id, receptionist_id, external_url, code) values (${chain.businessId}::uuid, ${receptionistId}::uuid, ${externalUrl}, 'zz' || substr(md5(random()::text), 1, 8))`));
      expect(await insert(chain.mainId, "https://example.com/")).toMatchObject({ cause: { constraint: "entry_links_opens_one" } });
      expect(await insert(null, null)).toMatchObject({ cause: { constraint: "entry_links_opens_one" } });
      expect(await insert(null, "http://example.com/")).toMatchObject({ cause: { constraint: "entry_links_external_url_check" } });
      expect(await insert(null, `https://example.com/${"a".repeat(2_000)}`)).toMatchObject({ cause: { constraint: "entry_links_external_url_check" } });
      expect(await insert(null, "https://example.com/")).toBeNull();
      expect(await insert(chain.mainId, null)).toBeNull();
    });
  });

  it("follows a scan to the web address and counts it per day like any link's, with nothing about the visitor", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await addExternal(tx, chain, "https://example.com/menu?table=4");
      const monday = new Date("2026-11-02T18:00:00Z");
      expect(await scan(tx, link.code.toUpperCase(), { now: monday })).toEqual({ kind: "external", businessId: chain.businessId, entryLinkId: link.id, code: link.code, url: "https://example.com/menu?table=4" });
      await scan(tx, link.code, { now: monday });
      // A request that only looks, such as a link preview, goes to the same address and isn't a scan.
      expect(await scan(tx, link.code, { now: monday, count: false })).toMatchObject({ kind: "external", url: "https://example.com/menu?table=4" });
      const days = await tx.select({ day: entryLinkDailyScans.day, scans: entryLinkDailyScans.scans }).from(entryLinkDailyScans).where(eq(entryLinkDailyScans.entryLinkId, link.id));
      expect(days).toEqual([{ day: "2026-11-02", scans: 2 }]);
      const listed = await owner(tx, chain, () => listEntryLinksInTransaction(tx, { businessId: chain.businessId, now: monday }));
      expect(listed.links[0]).toMatchObject({ id: link.id, scansLast30Days: 2, scansKept: 2, lastScannedOn: "2026-11-02" });
    });
  });

  it("opens the business page while it's paused, and nothing, counting nothing, while the page isn't published", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await addExternal(tx, chain, "https://example.com/menu");
      const paused = await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: link.id, patch: { status: "paused" } }));
      expect(paused).toMatchObject({ status: "paused", receptionistId: null, externalUrl: "https://example.com/menu", opensReceptionistId: chain.mainId });
      expect(await scan(tx, link.code)).toMatchObject({ kind: "page", receptionistId: chain.mainId, path: `/profile/${chain.slug}`, inactiveReceptionistId: null, survey: false });
      // Where receptionists are listings, a paused web address names no listing either.
      expect(await scan(tx, link.code, { listings: true })).toMatchObject({ kind: "page", path: `/profile/${chain.slug}`, inactiveReceptionistId: null });
      await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: link.id, patch: { status: "active" } }));
      await tx.update(businessPublicProfiles).set({ published: false }).where(eq(businessPublicProfiles.businessId, chain.businessId));
      expect(await scan(tx, link.code)).toBeNull();
      const counted = await tx.select({ scans: entryLinkDailyScans.scans }).from(entryLinkDailyScans).where(eq(entryLinkDailyScans.entryLinkId, link.id));
      expect(counted.map((row) => row.scans)).toEqual([2]);
    });
  });

  it("changes the web address and the label with an audit entry, and keeps each link the kind it was made", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await addExternal(tx, chain, "https://example.com/menu");
      const desk = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "Counter" } }));
      const update = (linkId: string, patch: Parameters<typeof updateEntryLinkInTransaction>[1]["patch"]) => owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId, patch, ownHosts }));
      const refused = (linkId: string, patch: Parameters<typeof updateEntryLinkInTransaction>[1]["patch"]) => owner(tx, chain, () => failure(tx, (inner) => updateEntryLinkInTransaction(inner, { businessId: chain.businessId, actorUserId: chain.userId, linkId, patch, ownHosts })));
      const moved = await update(link.id, { externalUrl: "example.com/winter-menu", label: "Winter menu" });
      expect(moved).toMatchObject({ code: link.code, externalUrl: "https://example.com/winter-menu", label: "Winter menu", receptionistId: null });
      // The same address typed another way changes nothing and records nothing.
      await update(link.id, { externalUrl: "HTTPS://EXAMPLE.COM/winter-menu" });
      expect(await refused(link.id, { receptionistId: chain.mainId })).toMatchObject({ status: 400, code: "invalid_body", message: "This QR link opens a web address. Change its web address, or make a new link for a receptionist's page." });
      expect(await refused(desk.id, { externalUrl: "https://example.com/" })).toMatchObject({ status: 400, code: "invalid_body", message: "This QR link opens a receptionist's page. Change its receptionist, or make a new external link for a web address." });
      expect(await refused(link.id, { externalUrl: "http://example.com/" })).toMatchObject({ status: 400, code: "invalid_external_url" });
      expect(await refused(link.id, { externalUrl: "https://dashboard.example.org/profile/x" })).toMatchObject({ status: 400, code: "external_url_own_site" });
      const audits = await tx.select({ payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, chain.businessId), eq(auditLogs.eventType, "entry_link.updated")));
      expect(audits.map((row) => row.payload)).toEqual([{ externalUrl: { from: "https://example.com/menu", to: "https://example.com/winter-menu" }, label: { from: "Menu", to: "Winter menu" } }]);
    });
  });

  it("finds an external link by its web address, and leaves it out of a receptionist's links", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const link = await addExternal(tx, chain, "https://shop.example.com/gift-cards", "Gift cards");
      await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.mainId, label: "Counter" } }));
      const list = (input: Partial<Parameters<typeof listEntryLinksInTransaction>[1]>) => owner(tx, chain, () => listEntryLinksInTransaction(tx, { businessId: chain.businessId, ...input }));
      expect((await list({ search: "SHOP.example" })).links.map((found) => found.id)).toEqual([link.id]);
      expect((await list({ receptionistId: chain.mainId })).links.map((found) => found.label)).toEqual(["Counter"]);
      expect((await list({})).total).toBe(2);
    });
  });
});

describe.skipIf(!testUrl)("receptionist pages, against PostgreSQL under RLS", () => {
  it("names the default receptionist on the business page, and offers the listed, active ones", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const billing = await owner(tx, chain, () => createReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionist: { name: "Billing", handle: "billing", listed: false } }));
      const found = await page(tx, { slug: chain.slug });
      expect(found).toMatchObject({ kind: "page", access: { businessId: chain.businessId, widgetKeyId: chain.widgetKeyId, receptionistId: chain.mainId, listed: true } });
      if (found?.kind !== "page") throw new Error("no page");
      expect(found.profile.receptionist).toMatchObject({ handle: null, isDefault: true });
      expect(found.profile.receptionists.map((entry) => entry.handle)).toEqual([null, "gastown"]);
      expect(found.profile.receptionists.map((entry) => entry.handle)).not.toContain(billing.handle);
    });
  });

  it("shows a receptionist's page with its own name, booking, transfer and number, under the business page's switch and widget", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      await tx.update(receptionistProfiles).set({ bookingMode: "request", transferMode: "always", transferNumber: "+16045550188" }).where(eq(receptionistProfiles.id, chain.storeId));
      await tx.update(receptionistProfiles).set({ bookingMode: "instant", transferMode: "never", transferNumber: null }).where(eq(receptionistProfiles.id, chain.mainId));
      await tx.insert(phoneNumbers).values([
        { businessId: chain.businessId, e164: "+16045550111", receptionistId: chain.mainId, createdAt: new Date(Date.now() - 1000) },
        { businessId: chain.businessId, e164: "+16045550122", receptionistId: chain.storeId, createdAt: new Date(Date.now() - 2000) },
      ]);
      const store = await page(tx, { slug: chain.slug, handle: "GASTOWN" });
      if (store?.kind !== "page") throw new Error("no page");
      expect(store.profile).toMatchObject({ name: "Kitsilano Coffee", phone: "+16045550122", bookingMode: "request", personRequests: "any_time", widgetKey: chain.keyValue, receptionist: { name: "Gastown store", description: "Orders at Gastown", handle: "gastown", isDefault: false } });
      expect(store.access).toEqual({ businessId: chain.businessId, widgetKeyId: chain.widgetKeyId, receptionistId: chain.storeId, listed: true });
      const desk = await page(tx, { slug: chain.slug });
      if (desk?.kind !== "page") throw new Error("no page");
      expect(desk.profile).toMatchObject({ phone: "+16045550111", bookingMode: "instant", personRequests: "never" });
    });
  });

  it("opens an unlisted receptionist's page from its address, and says it isn't listed", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      await owner(tx, chain, () => createReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionist: { name: "Billing", handle: "billing", listed: false } }));
      const found = await page(tx, { slug: chain.slug, handle: "billing" });
      expect(found).toMatchObject({ kind: "page", access: { listed: false }, profile: { receptionist: { name: "Billing" } } });
    });
  });

  it("names the paused or archived listing a sign or an old page address belongs to, only where receptionists are listings", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      const businessPage = `/profile/${chain.slug}`;
      const inactive = async (handle: string) => {
        await as(tx, "lobbystack_worker");
        try {
          return await inactiveReceptionistByHandle(chain.context, { businessId: chain.businessId, handle });
        } finally {
          await as(tx, null);
        }
      };
      const store = await owner(tx, chain, () => createEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, link: { receptionistId: chain.storeId, label: "" } }));
      // An active listing answers its own sign and page: nothing to name.
      expect(await scan(tx, store.code, { listings: true })).toMatchObject({ receptionistId: chain.storeId, inactiveReceptionistId: null });
      expect(await inactive("gastown")).toBeNull();
      // A paused sign names nothing: its listing is still taking questions.
      await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: store.id, patch: { status: "paused" } }));
      expect(await scan(tx, store.code, { listings: true })).toMatchObject({ receptionistId: chain.mainId, path: businessPage, inactiveReceptionistId: null });
      await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: store.id, patch: { status: "active" } }));

      await owner(tx, chain, () => setReceptionistStatusInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.storeId, status: "paused" }));
      expect(await scan(tx, store.code, { listings: true })).toMatchObject({ receptionistId: chain.mainId, path: businessPage, inactiveReceptionistId: chain.storeId });
      expect(await scan(tx, store.code, { listings: false })).toMatchObject({ receptionistId: chain.mainId, inactiveReceptionistId: null });
      expect(await page(tx, { slug: chain.slug, handle: "gastown", listings: true })).toEqual({ kind: "businessPage", slug: chain.slug, fromHandle: "gastown" });
      expect(await page(tx, { slug: chain.slug, handle: "gastown", listings: false })).toEqual({ kind: "businessPage", slug: chain.slug });
      expect(await inactive("gastown")).toBe(chain.storeId);

      await owner(tx, chain, () => archiveReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.storeId }));
      expect(await scan(tx, store.code, { listings: true })).toMatchObject({ receptionistId: chain.mainId, inactiveReceptionistId: chain.storeId });
      // A sold listing's sign, paused too, still names it: the person who scanned it asks about that home.
      await owner(tx, chain, () => updateEntryLinkInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, linkId: store.id, patch: { status: "paused" } }));
      expect(await scan(tx, store.code, { listings: true })).toMatchObject({ receptionistId: chain.mainId, path: businessPage, inactiveReceptionistId: chain.storeId });
      expect(await scan(tx, store.code, { listings: false })).toMatchObject({ receptionistId: chain.mainId, inactiveReceptionistId: null });
      expect(await page(tx, { slug: chain.slug, handle: "gastown", listings: true })).toEqual({ kind: "businessPage", slug: chain.slug, fromHandle: "gastown" });
      expect(await inactive("gastown")).toBe(chain.storeId);
      // The default's own address is the business page by another name: it names nothing.
      await owner(tx, chain, () => updateReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.mainId, patch: { handle: "front-desk" } }));
      expect(await page(tx, { slug: chain.slug, handle: "front-desk", listings: true })).toEqual({ kind: "businessPage", slug: chain.slug });
      expect(await inactive("front-desk")).toBeNull();
      // A live receptionist that takes the archived one's address answers it, so that address names nothing either.
      await owner(tx, chain, () => createReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionist: { name: "Gastown, reopened", handle: "gastown" } }));
      expect(await inactive("gastown")).toBeNull();
      expect(await inactive("nobody")).toBeNull();
      expect(await inactive("Not a handle!")).toBeNull();
    });
  });

  it("sends visitors of a paused, archived or default receptionist's address to the business page, and finds no other handle", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      await owner(tx, chain, () => updateReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.mainId, patch: { handle: "front-desk" } }));
      expect(await page(tx, { slug: chain.slug, handle: "front-desk" })).toEqual({ kind: "businessPage", slug: chain.slug });
      await owner(tx, chain, () => setReceptionistStatusInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.storeId, status: "paused" }));
      expect(await page(tx, { slug: chain.slug, handle: "gastown" })).toEqual({ kind: "businessPage", slug: chain.slug });
      await owner(tx, chain, () => archiveReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionistId: chain.storeId }));
      expect(await page(tx, { slug: chain.slug, handle: "gastown" })).toEqual({ kind: "businessPage", slug: chain.slug });
      // A new receptionist may take an archived one's address; the live one wins.
      const again = await owner(tx, chain, () => createReceptionistInTransaction(tx, { businessId: chain.businessId, actorUserId: chain.userId, receptionist: { name: "Gastown, reopened", handle: "gastown" } }));
      expect(await page(tx, { slug: chain.slug, handle: "gastown" })).toMatchObject({ kind: "page", access: { receptionistId: again.id } });
      expect(await page(tx, { slug: chain.slug, handle: "nobody" })).toBeNull();
      expect(await page(tx, { slug: chain.slug, handle: "Not a handle!" })).toBeNull();
    });
  });

  it("keeps a receptionist's page private while the business page is, except as a member's preview", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      await tx.update(businessPublicProfiles).set({ published: false }).where(eq(businessPublicProfiles.businessId, chain.businessId));
      expect(await page(tx, { slug: chain.slug, handle: "gastown" })).toBeNull();
      const preview = await page(tx, { slug: chain.slug, handle: "gastown", previewUserId: chain.userId });
      expect(preview).toMatchObject({ kind: "page", profile: { published: false, receptionist: { handle: "gastown" } } });
      const strangerId = randomUUID();
      await tx.insert(users).values({ id: strangerId, email: `${strangerId}@example.invalid`, normalizedEmail: `${strangerId}@example.invalid` });
      // Someone signed in who isn't on the business's team gets no preview.
      expect(await page(tx, { slug: chain.slug, handle: "gastown", previewUserId: strangerId })).toBeNull();
    });
  });

  it("names no widget for the token when the page shows no chat", async () => {
    await rollbackTest(async (tx) => {
      const chain = await seedChain(tx);
      await tx.update(widgetKeys).set({ status: "revoked" }).where(eq(widgetKeys.id, chain.widgetKeyId));
      expect(await page(tx, { slug: chain.slug, handle: "gastown" })).toMatchObject({ kind: "page", profile: { widgetKey: null }, access: { widgetKeyId: null } });
    });
  });
});
