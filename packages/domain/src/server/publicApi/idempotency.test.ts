import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("@lobbystack/db", async (original) => ({ ...await original<typeof import("@lobbystack/db")>(), withBusinessTransaction: mocks.transaction }));

import type { DomainContext } from "../context";
import { runIdempotent } from "./idempotency";

type Callback = (inner: unknown) => Promise<unknown>;

const scope = { businessId: "business-1", apiKeyId: "key", operation: "createAppointment", key: "retry-1" };

/** A transaction in which the key is new, so the request runs. */
function newKeyTx() {
  return {
    delete: () => ({ where: async () => undefined }),
    insert: () => ({ values: () => ({ onConflictDoNothing: () => ({ returning: async () => [{ id: "key-1" }] }) }) }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  };
}

it("runs the request on the transaction that keeps its key, with the pool outside it for scheduler tokens", async () => {
  const tx = newKeyTx();
  mocks.transaction.mockImplementation(async (_db: unknown, _scope: unknown, callback: Callback) => await callback(tx));
  const db = { pool: "worker" } as never;
  const run = vi.fn(async () => ({ status: 201, body: "{}" }));
  await expect(runIdempotent({ db }, scope, "hash", run)).resolves.toEqual({ replayed: false, response: { status: 201, body: "{}" } });
  // A token renewed during the request commits on the pool, so a rollback doesn't lose it.
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ db: tx, workerDb: db }));
});

it("undoes what the request did outside the database when it fails after doing it", async () => {
  mocks.transaction.mockImplementation(async (_db: unknown, _scope: unknown, callback: Callback) => await callback(newKeyTx()));
  const undone: string[] = [];
  await expect(runIdempotent({ db: {} as never }, scope, "hash", async (context: DomainContext) => {
    context.onRollback?.(async () => { undone.push("booking-1"); });
    throw new Error("The webhook could not be queued.");
  })).rejects.toThrow("The webhook could not be queued.");
  expect(undone).toEqual(["booking-1"]);
});

it("undoes it when the transaction fails to commit after the request returned", async () => {
  mocks.transaction.mockImplementation(async (_db: unknown, _scope: unknown, callback: Callback) => {
    await callback(newKeyTx());
    throw new Error("The connection closed before COMMIT.");
  });
  const undone: string[] = [];
  await expect(runIdempotent({ db: {} as never }, scope, "hash", async (context: DomainContext) => {
    context.onRollback?.(async () => { undone.push("booking-1"); });
    return { status: 201, body: "{}" };
  })).rejects.toThrow("The connection closed before COMMIT.");
  expect(undone).toEqual(["booking-1"]);
});

it("undoes an attempt the transaction retries before running the request again, and keeps what the committed attempt did", async () => {
  // withBusinessTransaction runs the callback again after a deadlock or a serialization failure.
  mocks.transaction.mockImplementation(async (_db: unknown, _scope: unknown, callback: Callback) => {
    await callback(newKeyTx()).catch(() => undefined);
    return await callback(newKeyTx());
  });
  const events: string[] = [];
  let attempts = 0;
  const result = await runIdempotent({ db: {} as never }, scope, "hash", async (context: DomainContext) => {
    attempts += 1;
    const attempt = attempts;
    events.push(`booked ${attempt}`);
    context.onRollback?.(async () => { events.push(`cancelled ${attempt}`); });
    if (attempt === 1) throw Object.assign(new Error("deadlock detected"), { code: "40P01" });
    return { status: 201, body: "{}" };
  });
  expect(result).toEqual({ replayed: false, response: { status: 201, body: "{}" } });
  expect(events).toEqual(["booked 1", "cancelled 1", "booked 2"]);
});

it("keeps the request's error when an undo fails, and still runs the other undos", async () => {
  mocks.transaction.mockImplementation(async (_db: unknown, _scope: unknown, callback: Callback) => await callback(newKeyTx()));
  const undone: string[] = [];
  await expect(runIdempotent({ db: {} as never }, scope, "hash", async (context: DomainContext) => {
    context.onRollback?.(async () => { undone.push("booking-1"); });
    context.onRollback?.(async () => { throw new Error("The scheduler didn't answer."); });
    throw new Error("The appointment could not be saved.");
  })).rejects.toThrow("The appointment could not be saved.");
  expect(undone).toEqual(["booking-1"]);
});
