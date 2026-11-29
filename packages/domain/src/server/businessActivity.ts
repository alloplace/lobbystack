import { sql } from "drizzle-orm";

import { withBusinessTransaction } from "@lobbystack/db";

import type { DomainContext } from "./context";

// The All businesses page (docs/features/all-businesses.md) reads each
// business's calls and chats from business_activity_daily, one row for a
// business and a day of its own calendar, so the page costs the same however
// many calls an account's businesses took. app.refresh_business_activity
// (migration 0157) counts those rows, and only the worker may call it.
//
// A regular pass counts the last days again for every business that is up to
// date, all of them in one statement. A business that was never counted, whose
// time zone changed or that fell behind is counted from as far as 400 days
// back, which reads every call and message it has from then on. Those go a
// batch at a time, each batch in a transaction of its own, so a deployment
// with thousands of businesses is caught up in steps and a failure loses one.
//
// A pass never waits for another transaction: it holds each business it
// counts until it ends, and leaves one that is held at that moment, as a
// business being deleted is, for the next pass.

/** Businesses one catch-up statement counts from the start. */
export const ACTIVITY_CATCH_UP_BATCH = 100;

/**
 * How long one run goes on catching up. The job runs every five minutes, and a
 * worker that is asked to stop waits for it, so what is left waits for the
 * next run.
 */
export const ACTIVITY_CATCH_UP_BUDGET_MS = 45_000;

export type BusinessActivityRefresh = {
  /** Businesses whose last days were counted again. */
  counted: number;
  /** Businesses counted from the start by this run. */
  caughtUp: number;
  /** Businesses still to be counted from the start. */
  waiting: number;
};

async function refreshPass(context: DomainContext, catchUp: boolean, batch: number): Promise<{ counted: number; waiting: number }> {
  const rows = await withBusinessTransaction(context.db, { actorType: "worker" }, async (tx) => (await tx.execute<{ counted: number | string; waiting: number | string }>(sql`
    select counted, waiting from app.refresh_business_activity(${catchUp}, ${batch})
  `)).rows);
  return { counted: Number(rows[0]?.counted ?? 0), waiting: Number(rows[0]?.waiting ?? 0) };
}

/**
 * Brings business_activity_daily up to date for the whole deployment: one
 * regular pass, then catch-up batches until no business waits, a batch counts
 * none (another worker holds the count, or every business still waiting is
 * held by another transaction) or the time is spent.
 */
export async function refreshBusinessActivity(context: DomainContext, options: { batch?: number; budgetMs?: number; clock?: () => number } = {}): Promise<BusinessActivityRefresh> {
  const clock = options.clock ?? Date.now;
  const size = options.batch ?? ACTIVITY_CATCH_UP_BATCH;
  const deadline = clock() + (options.budgetMs ?? ACTIVITY_CATCH_UP_BUDGET_MS);
  const regular = await refreshPass(context, false, size);
  let caughtUp = 0;
  let waiting = regular.waiting;
  while (waiting > 0 && clock() < deadline) {
    const batch = await refreshPass(context, true, size);
    if (batch.counted === 0) break;
    caughtUp += batch.counted;
    waiting = batch.waiting;
  }
  return { counted: regular.counted, caughtUp, waiting };
}
