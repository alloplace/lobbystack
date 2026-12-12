import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

// OAuth states and connect links for every calendar integration: Google
// Calendar, Outlook, Cal.com and Calendly. The module keeps the name it had
// when Google was the only one. A state or link names its provider, and one
// made for one provider never passes at another's routes; Google's leave the
// name out, as they did before the others came.

/** The integrations that connect through these states: the path segment of /api/calendar/{provider}/... */
export type CalendarOAuthProvider = "google" | "microsoft" | "calcom" | "calendly";
type CalendarOAuthState = { userId: string; businessId: string; issuedAt: number; nonce: string; provider?: CalendarOAuthProvider };
type CalendarConnectLinkToken = { businessId: string; issuedAt: number; nonce: string; provider?: CalendarOAuthProvider };
type TokenKind = "state" | "link";

/** How long a link from POST /v1/calendars/{provider}/connect works. */
export const CALENDAR_CONNECT_LINK_LIFETIME_MS = 7 * 24 * 60 * 60_000;

function secret(): string {
  return process.env.BETTER_AUTH_SECRET ?? process.env.INTERNAL_SERVICE_SECRET ?? "";
}

/** Whether OAuth states and connect links can be signed: they use the dashboard's auth secret. */
export function calendarSigningConfigured(): boolean {
  return Boolean(secret());
}

export function createCalendarOAuthState(input: Omit<CalendarOAuthState, "issuedAt" | "nonce">): string {
  const { provider, ...rest } = input;
  return signed("state", { ...rest, ...(provider && provider !== "google" ? { provider } : {}), issuedAt: Date.now(), nonce: randomUUID() });
}

/** The provider a state or link was made for. Google's name none. */
function providerOf(payload: Record<string, unknown>): string {
  return typeof payload.provider === "string" ? payload.provider : "google";
}

// Each kind signs under its own domain, so an OAuth state never passes as a link, or a link as a state.
function sign(kind: TokenKind, value: string): string {
  return createHmac("sha256", secret()).update(`google-calendar:${kind}:${value}`).digest("base64url");
}

function signed(kind: TokenKind, payload: Record<string, unknown>): string {
  if (!secret()) throw new Error("Calendar OAuth signing is not configured.");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `v1.${encoded}.${sign(kind, `v1.${encoded}`)}`;
}

/** The payload of a v1 token of this kind with a valid signature, or null. */
function verified(kind: TokenKind, value: string): Record<string, unknown> | null {
  if (value.length > 2048) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [version, encoded, signature] = parts;
  if (version !== "v1" || !encoded || !/^[A-Za-z0-9_-]+$/.test(encoded) || !signature || !/^[A-Za-z0-9_-]{43}$/.test(signature) || !secret()) return null;
  const expected = sign(kind, `${version}.${encoded}`);
  if (expected.length !== signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as unknown;
    return payload && typeof payload === "object" ? payload as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** A fresh nonce, and an issue time within the lifetime and not ahead of the clock by more than 30 seconds. */
function current(payload: Record<string, unknown>, lifetimeMs: number): boolean {
  const { nonce, issuedAt } = payload;
  return typeof nonce === "string" && /^[a-f0-9-]{36}$/i.test(nonce) && typeof issuedAt === "number" && Number.isFinite(issuedAt) && Date.now() - issuedAt <= lifetimeMs && issuedAt <= Date.now() + 30_000;
}

/** Domain-separated lookup digest; never persist the bearer value. */
export function calendarOAuthStateDigest(state: string): string {
  if (!secret()) throw new Error("Calendar OAuth signing is not configured.");
  return createHmac("sha256", secret()).update(`google-calendar:lookup:${state}`).digest("hex");
}

/** A valid, current state for whichever provider it names. The store uses it; a callback checks its own provider. */
export function readCalendarOAuthState(value: string): CalendarOAuthState | null {
  // Cutover intentionally rejects old unversioned states (10-minute lifetime).
  // Users restart authorization; do not restore a public scrypt fallback.
  const state = verified("state", value);
  if (!state || typeof state.userId !== "string" || !state.userId || typeof state.businessId !== "string" || !state.businessId || !current(state, 10 * 60_000)) return null;
  return state as CalendarOAuthState;
}

/** A valid, current state made for this provider, Google's unless named. */
export function verifyCalendarOAuthState(value: string, provider: CalendarOAuthProvider = "google"): CalendarOAuthState | null {
  const state = readCalendarOAuthState(value);
  return state && providerOf(state) === provider ? state : null;
}

/**
 * The PKCE verifier for a state, which Calendly requires: made from the state
 * with the signing secret, so the callback finds it again without storing it.
 */
export function calendarPkceVerifier(state: string): string {
  if (!secret()) throw new Error("Calendar OAuth signing is not configured.");
  return createHmac("sha256", secret()).update(`calendar-oauth:pkce:${state}`).digest("base64url");
}

/** The S256 challenge the sign-in page gets for a state's verifier. */
export function calendarPkceChallenge(state: string): string {
  return createHash("sha256").update(calendarPkceVerifier(state)).digest("base64url");
}

/**
 * The link POST /v1/calendars/{provider}/connect returns. It names only the
 * business: whoever opens it signs in, and must be an owner or admin of that
 * business, before the provider asks them anything. It works until it expires.
 */
export function createCalendarConnectLink(input: { origin: string; businessId: string; provider?: CalendarOAuthProvider }): { url: string; expiresAt: Date } {
  const issuedAt = Date.now();
  const provider = input.provider ?? "google";
  const url = new URL(`/api/calendar/${provider}/connect`, input.origin);
  url.searchParams.set("businessId", input.businessId);
  url.searchParams.set("token", signed("link", { businessId: input.businessId, ...(provider !== "google" ? { provider } : {}), issuedAt, nonce: randomUUID() }));
  return { url: url.toString(), expiresAt: new Date(issuedAt + CALENDAR_CONNECT_LINK_LIFETIME_MS) };
}

export function verifyCalendarConnectLinkToken(value: string, provider: CalendarOAuthProvider = "google"): CalendarConnectLinkToken | null {
  const link = verified("link", value);
  if (!link || typeof link.businessId !== "string" || !link.businessId || !current(link, CALENDAR_CONNECT_LINK_LIFETIME_MS) || providerOf(link) !== provider) return null;
  return link as CalendarConnectLinkToken;
}
