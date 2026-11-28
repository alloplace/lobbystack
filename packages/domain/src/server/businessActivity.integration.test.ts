import { randomUUID } from "node:crypto";

import { asc, eq, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { afterAll, describe, expect, it } from "vitest";
import { appointments, businessActivityCoverage, businessActivityDaily, businesses, calls, contacts, conversations, createDatabaseClient, messages, services, staff, type Database, type DatabaseTransaction } from "@lobbystack/db";

import { refreshBusinessActivity } from "./businessActivity";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Business activity integration tests require a dedicated local test database.");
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

/**
 * The businesses this transaction did not write, as a value that changes when
 * another transaction adds, changes or removes one.
 */
async function others(tx: DatabaseTransaction) {
  const result = await tx.execute<{ mark: string }>(sql`
    select count(*) || ':' || coalesce(sum(hashtextextended(business.id::text || business.xmin::text, 0)), 0) as mark
    from public.businesses business
    where business.xmin::text <> pg_current_xact_id()::xid::text
  `);
  return result.rows[0]!.mark;
}

/**
 * A pass counts every business there is, so its numbers are the whole test
 * database's, and other test files commit businesses of their own while this
 * one runs. A test here first counts what the database holds, so the numbers
 * after that are its own, and is run again when another file added, changed or
 * removed a business in the meantime.
 */
async function countingTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  for (let attempt = 1; ; attempt += 1) {
    let disturbed = false;
    try {
      await rollbackTest(async (tx) => {
        const before = await others(tx);
        for (let pass = 1; (await count(tx)).waiting > 0; pass += 1) {
          // A pass leaves a business another transaction holds at that moment for the next one.
          if (pass === 40) throw new Error("The test database's other businesses could not all be counted.");
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        try {
          await run(tx);
        } finally {
          // After a statement failed there is nothing left to compare: the transaction is over.
          disturbed = await others(tx).then((after) => after !== before, () => false);
        }
      });
      return;
    } catch (error) {
      if (!disturbed || attempt === 5) throw error;
    }
  }
}

/** Counts as the worker's own login does, which is the only one allowed to. */
async function count(tx: DatabaseTransaction, options: Parameters<typeof refreshBusinessActivity>[1] = {}) {
  await tx.execute(sql`set local session authorization lobbystack_worker`);
  try {
    return await refreshBusinessActivity({ db: tx as unknown as Database }, options);
  } finally {
    await tx.execute(sql`reset session authorization`);
  }
}

/**
 * The count's "now" is the start of the test's transaction, so every moment
 * here is worked out from it: a test that starts a second before midnight
 * still sees the same days the database does.
 */
async function clockOf(tx: DatabaseTransaction) {
  const result = await tx.execute<{ now: Date | string }>(sql`select now() as now`);
  const now = DateTime.fromJSDate(new Date(result.rows[0]!.now));
  return {
    /** A date `daysAgo` days back on the calendar of `zone`. */
    day: (zone: string, daysAgo = 0) => now.setZone(zone).minus({ days: daysAgo }).toISODate()!,
    /** A wall-clock time on that date in `zone`. */
    at: (zone: string, daysAgo: number, time: string) => DateTime.fromISO(`${now.setZone(zone).minus({ days: daysAgo }).toISODate()}T${time}`, { zone }).toJSDate(),
  };
}

async function business(tx: DatabaseTransaction, timezone: string) {
  const businessId = randomUUID();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Activity test", timezone, businessType: "test", telemetryEnabled: false });
  return businessId;
}

async function call(tx: DatabaseTransaction, businessId: string, startedAt: Date, input: { endedAt?: Date; providerDurationSeconds?: number } = {}) {
  const [row] = await tx.insert(calls).values({ businessId, provider: "openai_live", providerCallId: `rtc_${randomUUID()}`, transport: "voice", status: input.endedAt ? "completed" : "started", startedAt, endedAt: input.endedAt ?? null, providerDurationSeconds: input.providerDurationSeconds ?? null }).returning({ id: calls.id });
  return row!.id;
}

async function conversation(tx: DatabaseTransaction, businessId: string, channel: string) {
  const [row] = await tx.insert(conversations).values({ businessId, channel }).returning({ id: conversations.id });
  return row!.id;
}

async function message(tx: DatabaseTransaction, businessId: string, conversationId: string, channel: string, createdAt: Date) {
  const [row] = await tx.insert(messages).values({ businessId, conversationId, channel, direction: "inbound", body: "Hello", createdAt }).returning({ id: messages.id });
  return row!.id;
}

async function appointment(tx: DatabaseTransaction, businessId: string, createdAt: Date) {
  const [contact] = await tx.insert(contacts).values({ businessId, name: "Activity test" }).returning({ id: contacts.id });
  const [employee] = await tx.insert(staff).values({ businessId, name: "Sam", timezone: "UTC" }).returning({ id: staff.id });
  const [service] = await tx.insert(services).values({ businessId, name: "Visit", slug: `visit-${randomUUID()}`, durationMinutes: 30 }).returning({ id: services.id });
  const startsAt = new Date(createdAt.getTime() + 7 * 86_400_000);
  await tx.insert(appointments).values({ businessId, contactId: contact!.id, staffId: employee!.id, serviceId: service!.id, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000), timezone: "UTC", sourceChannel: "voice", createdAt });
}

async function days(tx: DatabaseTransaction, businessId: string) {
  return await tx.select({ day: businessActivityDaily.day, calls: businessActivityDaily.calls, callSeconds: businessActivityDaily.callSeconds, messages: businessActivityDaily.messages, chatMessages: businessActivityDaily.chatMessages, appointments: businessActivityDaily.appointments, lastActivityAt: businessActivityDaily.lastActivityAt })
    .from(businessActivityDaily).where(eq(businessActivityDaily.businessId, businessId)).orderBy(asc(businessActivityDaily.day));
}

async function coverage(tx: DatabaseTransaction, businessId: string) {
  const [row] = await tx.select({ timezone: businessActivityCoverage.timezone }).from(businessActivityCoverage).where(eq(businessActivityCoverage.businessId, businessId));
  return row;
}

const VANCOUVER = "America/Vancouver";

describe.skipIf(!client)("counting business activity by day", () => {
  it("counts a business's days on its own calendar, as Home and Analytics count them", async () => {
    await countingTest(async (tx) => {
      const clock = await clockOf(tx);
      const businessId = await business(tx, VANCOUVER);

      // Ten to midnight in Vancouver is already the next day in UTC.
      await call(tx, businessId, clock.at(VANCOUVER, 1, "23:50:00"), { endedAt: clock.at(VANCOUVER, 0, "00:20:00"), providerDurationSeconds: 300 });
      // Without the provider's duration, a call lasted from its start to its end.
      await call(tx, businessId, clock.at(VANCOUVER, 1, "10:00:00"), { endedAt: clock.at(VANCOUVER, 1, "10:02:05") });
      // A call still in progress has no length yet.
      await call(tx, businessId, clock.at(VANCOUVER, 0, "00:05:00"));

      const voice = await conversation(tx, businessId, "voice");
      const texts = await conversation(tx, businessId, "sms");
      const chat = await conversation(tx, businessId, "web_chat");
      // What a caller said is a message, but not a chat or a text.
      await message(tx, businessId, voice, "voice", clock.at(VANCOUVER, 1, "23:55:00"));
      // A team member's reply from the dashboard counts with its conversation, as in Analytics.
      await message(tx, businessId, chat, "dashboard", clock.at(VANCOUVER, 1, "12:00:00"));
      await message(tx, businessId, texts, "sms", clock.at(VANCOUVER, 0, "00:01:00"));
      await appointment(tx, businessId, clock.at(VANCOUVER, 1, "15:00:00"));

      expect(await count(tx)).toMatchObject({ caughtUp: 1, waiting: 0 });
      expect(await days(tx, businessId)).toEqual([
        { day: clock.day(VANCOUVER, 1), calls: 2, callSeconds: 425, messages: 2, chatMessages: 1, appointments: 1, lastActivityAt: clock.at(VANCOUVER, 1, "23:55:00") },
        { day: clock.day(VANCOUVER, 0), calls: 1, callSeconds: 0, messages: 1, chatMessages: 1, appointments: 0, lastActivityAt: clock.at(VANCOUVER, 0, "00:05:00") },
      ]);
      expect(await coverage(tx, businessId)).toEqual({ timezone: VANCOUVER });
    });
  });

  it("counts the last days again on a regular pass, and drops a day that holds nothing any more", async () => {
    await countingTest(async (tx) => {
      const clock = await clockOf(tx);
      const businessId = await business(tx, VANCOUVER);
      const early = await call(tx, businessId, clock.at(VANCOUVER, 1, "09:00:00"), { endedAt: clock.at(VANCOUVER, 1, "09:01:00") });
      const today = await call(tx, businessId, clock.at(VANCOUVER, 0, "00:00:30"));
      await count(tx);
      expect((await days(tx, businessId)).map((row) => [row.day, row.calls, row.callSeconds])).toEqual([[clock.day(VANCOUVER, 1), 1, 60], [clock.day(VANCOUVER, 0), 1, 0]]);

      // Yesterday's call gets its length from the provider, and today's call is erased.
      await tx.update(calls).set({ providerDurationSeconds: 95 }).where(eq(calls.id, early));
      await tx.delete(calls).where(eq(calls.id, today));
      // Up to date, so the regular pass counts it and no catch-up is needed.
      expect(await count(tx)).toMatchObject({ caughtUp: 0, waiting: 0 });
      expect((await days(tx, businessId)).map((row) => [row.day, row.calls, row.callSeconds])).toEqual([[clock.day(VANCOUVER, 1), 1, 95]]);
    });
  });

  it("catches businesses up a batch at a time, and says how many still wait", async () => {
    await countingTest(async (tx) => {
      const clock = await clockOf(tx);
      const ids = [await business(tx, "UTC"), await business(tx, "UTC"), await business(tx, "UTC")];
      for (const businessId of ids) await call(tx, businessId, clock.at("UTC", 0, "00:00:01"));

      // No time for catching up: the regular pass alone, which has nothing to count for a new business.
      expect(await count(tx, { budgetMs: 0 })).toMatchObject({ caughtUp: 0, waiting: 3 });
      // Time runs out after the first batch of two.
      const ticks = [0, 0, 60_000];
      expect(await count(tx, { batch: 2, budgetMs: 1_000, clock: () => ticks.shift() ?? 60_000 })).toMatchObject({ caughtUp: 2, waiting: 1 });
      expect(await count(tx, { batch: 2 })).toMatchObject({ caughtUp: 1, waiting: 0 });
      for (const businessId of ids) expect(await days(tx, businessId)).toHaveLength(1);
      // Counted businesses are in the regular pass from then on.
      expect(await count(tx)).toMatchObject({ caughtUp: 0, waiting: 0 });
    });
  });

  it("counts a business's days again when its time zone changes", async () => {
    await countingTest(async (tx) => {
      const clock = await clockOf(tx);
      const businessId = await business(tx, VANCOUVER);
      // Three in the afternoon in Vancouver is the next morning in Tokyo.
      const startedAt = clock.at(VANCOUVER, 2, "15:00:00");
      await call(tx, businessId, startedAt, { endedAt: new Date(startedAt.getTime() + 60_000) });
      await count(tx);
      expect((await days(tx, businessId)).map((row) => row.day)).toEqual([clock.day(VANCOUVER, 2)]);

      await tx.update(businesses).set({ timezone: "Asia/Tokyo" }).where(eq(businesses.id, businessId));
      expect(await count(tx)).toMatchObject({ caughtUp: 1, waiting: 0 });
      const tokyoDay = DateTime.fromJSDate(startedAt).setZone("Asia/Tokyo").toISODate();
      expect(tokyoDay).not.toBe(clock.day(VANCOUVER, 2));
      expect((await days(tx, businessId)).map((row) => row.day)).toEqual([tokyoDay]);
      expect(await coverage(tx, businessId)).toEqual({ timezone: "Asia/Tokyo" });
    });
  });

  it("counts in UTC for a time zone name PostgreSQL does not know, instead of stopping the count", async () => {
    await countingTest(async (tx) => {
      const clock = await clockOf(tx);
      const businessId = await business(tx, "Nowhere/Unknown");
      await call(tx, businessId, clock.at("UTC", 1, "23:59:00"));

      expect(await count(tx)).toMatchObject({ caughtUp: 1, waiting: 0 });
      expect((await days(tx, businessId)).map((row) => row.day)).toEqual([clock.day("UTC", 1)]);
      expect(await coverage(tx, businessId)).toEqual({ timezone: "UTC" });
      // It stays counted: the name is not taken for a change of time zone on every pass.
      expect(await count(tx)).toMatchObject({ caughtUp: 0, waiting: 0 });
    });
  });

  it("catches a business up from where the count stopped, and lets days older than 400 go", async () => {
    await countingTest(async (tx) => {
      const clock = await clockOf(tx);
      const businessId = await business(tx, "UTC");
      await call(tx, businessId, clock.at("UTC", 6, "12:00:00"));
      await count(tx);

      // The worker was stopped for three days, during which calls came in.
      await tx.update(businessActivityCoverage).set({ countedAt: clock.at("UTC", 3, "12:00:00") }).where(eq(businessActivityCoverage.businessId, businessId));
      await call(tx, businessId, clock.at("UTC", 2, "12:00:00"));
      await tx.insert(businessActivityDaily).values([
        { businessId, day: clock.day("UTC", 450), calls: 9, lastActivityAt: clock.at("UTC", 450, "12:00:00") },
        { businessId, day: clock.day("UTC", 399), calls: 7, lastActivityAt: clock.at("UTC", 399, "12:00:00") },
      ]);

      // Not up to date, so the regular pass leaves it to the catch-up.
      expect(await count(tx, { budgetMs: 0 })).toMatchObject({ caughtUp: 0, waiting: 1 });
      expect((await days(tx, businessId)).map((row) => row.day)).toEqual([clock.day("UTC", 450), clock.day("UTC", 399), clock.day("UTC", 6)]);

      expect(await count(tx)).toMatchObject({ caughtUp: 1, waiting: 0 });
      expect((await days(tx, businessId)).map((row) => [row.day, row.calls])).toEqual([[clock.day("UTC", 399), 7], [clock.day("UTC", 6), 1], [clock.day("UTC", 2), 1]]);
    });
  });

  it("leaves a closed business alone", async () => {
    await countingTest(async (tx) => {
      const clock = await clockOf(tx);
      const businessId = await business(tx, "UTC");
      await call(tx, businessId, clock.at("UTC", 0, "00:00:01"));
      await tx.update(businesses).set({ status: "canceled" }).where(eq(businesses.id, businessId));

      expect(await count(tx)).toMatchObject({ caughtUp: 0, waiting: 0 });
      expect(await days(tx, businessId)).toEqual([]);
    });
  });

  it("leaves a business that is being deleted for the next pass, and doesn't wait for it", async () => {
    const businessId = randomUUID();
    // Two transactions must both see it, so this one is saved for real and removed at the end.
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Activity test", timezone: "UTC", businessType: "test", telemetryEnabled: false });
    try {
      await rollbackTest(async (deletion) => {
        // Deleting a business takes its row first (businessDeletion.ts).
        await deletion.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, businessId)).for("update");
        await rollbackTest(async (tx) => {
          // A pass that waited for the deletion would fail here instead of holding the test up.
          await tx.execute(sql`set local lock_timeout = '2s'`);
          expect((await count(tx)).waiting).toBeGreaterThanOrEqual(1);
          expect(await coverage(tx, businessId)).toBeUndefined();
        });
      });
      // The deletion was given up, so the next pass counts the business.
      await rollbackTest(async (tx) => {
        await count(tx);
        expect(await coverage(tx, businessId)).toEqual({ timezone: "UTC" });
      });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("keeps a business it counts from being deleted until the pass ends", async () => {
    const businessId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Activity test", timezone: "UTC", businessType: "test", telemetryEnabled: false });
    const deleting = async (tx: DatabaseTransaction) => {
      let code: unknown;
      try {
        // A savepoint, so a refusal doesn't end the transaction around it.
        await tx.transaction(async (inner) => {
          await inner.execute(sql`set local lock_timeout = '200ms'`);
          await inner.delete(businesses).where(eq(businesses.id, businessId));
          // Only tried: the fixture stays for the rest of the test.
          throw new Error("undo the deletion");
        });
      } catch (error) {
        code = (error as { cause?: { code?: unknown }; code?: unknown }).cause?.code ?? (error as { code?: unknown }).code ?? (error as Error).message;
      }
      return code;
    };
    try {
      await rollbackTest(async (tx) => {
        await count(tx);
        expect(await coverage(tx, businessId)).toEqual({ timezone: "UTC" });
        // The days the pass wrote are not saved yet, so a deletion now would leave them behind or fail on them. It waits instead: lock_not_available once its patience runs out.
        await rollbackTest(async (other) => { expect(await deleting(other)).toBe("55P03"); });
      });
      // The pass is over, and the business can go.
      await rollbackTest(async (other) => { expect(await deleting(other)).toBe("undo the deletion"); });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("lets only the worker count", async () => {
    await rollbackTest(async (tx) => {
      const refused = async (prepare: ReturnType<typeof sql>, actor: string) => {
        let message = "";
        try {
          // A savepoint, so the refusal doesn't end the test's transaction.
          await tx.transaction(async (inner) => {
            await inner.execute(prepare);
            await inner.execute(sql`select set_config('app.actor_type', ${actor}, true)`);
            await inner.execute(sql`select * from app.refresh_business_activity()`);
          });
        } catch (error) {
          message = String((error as { cause?: { message?: string }; message?: string }).cause?.message ?? (error as Error).message);
        }
        return message;
      };
      // The dashboard's and the dispatcher's logins cannot call it at all.
      expect(await refused(sql`set local role lobbystack_app`, "worker")).toMatch(/permission denied for function refresh_business_activity/);
      expect(await refused(sql`set local role lobbystack_dispatcher`, "worker")).toMatch(/permission denied for function refresh_business_activity/);
      // And the worker's login only as the worker actor.
      expect(await refused(sql`set local role lobbystack_worker`, "operator")).toMatch(/Only the worker counts business activity/);
      expect(await refused(sql`set local role lobbystack_worker`, "")).toMatch(/Only the worker counts business activity/);
    });
  });
});
