import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("@lobbystack/db", async (original) => ({ ...await original<typeof import("@lobbystack/db")>(), withBusinessTransaction: mocks.transaction }));

import { runIdempotent } from "./idempotency";

it("runs the request on the transaction that keeps its key, with the pool outside it for scheduler tokens", async () => {
  const tx = {
    delete: () => ({ where: async () => undefined }),
    insert: () => ({ values: () => ({ onConflictDoNothing: () => ({ returning: async () => [{ id: "key-1" }] }) }) }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  };
  mocks.transaction.mockImplementation(async (_db: unknown, _scope: unknown, callback: (inner: unknown) => Promise<unknown>) => await callback(tx));
  const db = { pool: "worker" } as never;
  const run = vi.fn(async () => ({ status: 201, body: "{}" }));
  await expect(runIdempotent({ db }, { businessId: "business-1", apiKeyId: "key", operation: "createAppointment", key: "retry-1" }, "hash", run)).resolves.toEqual({ replayed: false, response: { status: 201, body: "{}" } });
  // A token renewed during the request commits on the pool, so a rollback doesn't lose it.
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ db: tx, workerDb: db }));
});
