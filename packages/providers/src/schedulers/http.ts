import { createHmac, timingSafeEqual } from "node:crypto";

import { fetchWithTimeout } from "@lobbystack/shared";

import { SchedulerError, type SchedulerErrorKind } from "./types";

/** fetchWithTimeout, with a stalled or unreachable scheduler as a SchedulerError. */
export async function schedulerFetch(label: string, url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetchWithTimeout(url, init);
  } catch {
    throw new SchedulerError("unavailable", `${label} didn't answer.`);
  }
}

/**
 * The kind of failure an HTTP status means. A refused grant (401) needs a new
 * connection; 429 is a limit; 5xx is the scheduler's own trouble; any other
 * refusal is about the request, such as a time that is no longer open.
 */
export function failureKind(status: number): SchedulerErrorKind {
  if (status === 401) return "reconnect";
  if (status === 429) return "limit";
  if (status >= 500) return "unavailable";
  return "rejected";
}

/** Names only the call and the status: an answer's text can carry the person's details. */
export function schedulerFailure(label: string, action: string, status: number, kind: SchedulerErrorKind = failureKind(status)): SchedulerError {
  return new SchedulerError(kind, `${label} ${action} failed with status ${status}.`, status);
}

/** The JSON body, or an empty object when there is none or it isn't JSON. */
export async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  const payload: unknown = await response.json().catch(() => ({}));
  return payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
}

export function hexHmac(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

/** Compares two hex digests without leaking where they differ. */
export function sameHex(expected: string, received: string): boolean {
  if (!/^[0-9a-f]+$/i.test(received) || received.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(received.toLowerCase(), "hex"));
}

export const text = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value : undefined;

/** A time the scheduler gave, as UTC ISO, or undefined when it isn't one. */
export function utcIso(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}
