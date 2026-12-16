import { randomUUID } from "node:crypto";

import { weekdays } from "@lobbystack/shared";

import type { Client } from "./client";
import { ApiError } from "./errors";
import { nameKey, type Manifest, type ManifestFile } from "./manifest";
import type { Row } from "./operations";

// What every step of lobbystack onboard shares: the run it works in, the
// state file it keeps, and the ways a step compares, logs and makes a change.
// onboard.ts runs the steps; a step with much to it, such as the
// receptionists', has a module of its own.

/** What a run made, and the requests it sent but hasn't seen land. */
export type OnboardState = {
  version: 1;
  /** The dashboard the ids belong to, so staging's state is never used against production. */
  url: string;
  /** Seeds the business's Idempotency-Key, which the API makes the business's id from, so every rerun gets the same business. */
  run_id: string;
  business_id?: string;
  /** Uploaded documents, by their path from the manifest's folder. */
  uploads: Record<string, { sha256: string; source_id: string; title?: string; tags?: string[] }>;
  /** Uploads reserved and maybe sent, which a rerun completes before it sends the file again. */
  pending_uploads: Record<string, { sha256: string; upload_id: string }>;
  /** Earlier copies of documents that changed, still to delete. */
  replaced: string[];
  /** Sources read again after they failed, with the plan and the reason, so the same failure isn't retried every run. */
  retried: Record<string, string>;
  /** The Idempotency-Key of each request sent whose answer isn't saved yet. */
  keys: Record<string, string>;
  /** The number someone said yes to, until its claim is made. */
  offer?: { phone_number: string; offer_token: string; expires_at: string };
  claim_id?: string;
  checkout_id?: string;
  /** Who has a claim link, so a run after they accept it can say why the key no longer reaches the business. */
  handed_over_to?: string;
};

export type Change = { step: string; action: string; detail: string };

export type Billing = { plan: string; managed: boolean; billing_interval: string | null };

export type Run = {
  manifest: Manifest;
  files: ManifestFile[];
  plan: boolean;
  yes: boolean;
  /** Acts on the business once there is one. */
  client: Client;
  /**
   * The key's reach. An operator's platform key ("all") keeps reaching a
   * business after its owner claims it; a partner's ("partner") and the
   * business's own key don't.
   */
  access: "all" | "partner" | "business";
  state: OnboardState;
  statePath: string;
  /** The business's plan, when the key may read it. */
  billing?: Billing | undefined;
  baseUrl: string;
  fetch: typeof fetch;
  sleep(milliseconds: number): Promise<void>;
  confirm?(question: string): Promise<boolean>;
  log(change: Change): void;
  save(): Promise<void>;
  /** Whether the manifest asks for a paid plan the business doesn't have yet. */
  planPending: boolean;
  /** What someone else has to do before a rerun can finish. */
  waiting: string[];
  /** Steps that failed without stopping the run, which the next run tries again. */
  failed: string[];
  /** Differences the run leaves as they are, which someone may want to know about. */
  notes: string[];
  handedOver: boolean;
};

export const sameName = (left: unknown, right: string) => typeof left === "string" && nameKey(left) === nameKey(right);

/** Opening windows in the order the API keeps them: by day, Sunday first, then by opening time. */
export function sortedHours<Day extends string>(hours: ReadonlyArray<{ day: Day; open: string; close: string }>): Array<{ day: Day; open: string; close: string }> {
  return [...hours].sort((left, right) => weekdays.indexOf(left.day as never) - weekdays.indexOf(right.day as never) || left.open.localeCompare(right.open)).map(({ day, open, close }) => ({ day, open, close }));
}

export function sameValue(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((item, index) => sameValue(item, right[index]));
  if (left && right && typeof left === "object" && typeof right === "object") {
    const keys = Object.keys(left as Row);
    return keys.every((key) => sameValue((left as Row)[key], (right as Row)[key]));
  }
  return left === right;
}

export function fail(run: Run, reason: string): void {
  if (!run.failed.includes(reason)) run.failed.push(reason);
}

/**
 * Sends a request that makes something, with an Idempotency-Key saved before
 * it goes, so a rerun after a lost answer sends the same key and gets the same
 * thing back instead of a second one. The key is dropped once the answer is
 * in, so a later run that has to make it again, say after someone deleted it,
 * makes a new one. Callers save the state with what they made.
 */
export async function sendOnce<T>(run: Run, step: string, send: (key: string) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    let key = run.state.keys[step];
    if (!key) {
      key = `onboard-${randomUUID()}`;
      run.state.keys[step] = key;
      await run.save();
    }
    try {
      const result = await send(key);
      delete run.state.keys[step];
      return result;
    } catch (error) {
      // The manifest changed since a run sent this key, so this is a new request.
      if (attempt === 0 && error instanceof ApiError && error.code === "idempotency_key_reused") {
        delete run.state.keys[step];
        continue;
      }
      throw error;
    }
  }
}

/** Logs a step's changes, and makes them unless --plan. */
export async function apply(run: Run, step: string, fields: string[], change: () => Promise<void>): Promise<void> {
  if (!fields.length) return run.log({ step, action: "unchanged", detail: "" });
  if (run.plan) return run.log({ step, action: "would update", detail: fields.join(", ") });
  await change();
  run.log({ step, action: "updated", detail: fields.join(", ") });
}
